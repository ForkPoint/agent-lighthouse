import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  BrowserSnapshotSchema,
  isSafeUrl,
  PageTypeSource,
  runScan,
  snapshotUrlKey,
  type BrowserSnapshot,
  type ScanOptions,
} from "@forkpoint/agent-lighthouse-core";
import { InMemoryTaskStore, type TaskStore } from "./task-store";
import { startScanTask, type RunningTask } from "./scan-task";
import { openTaskStream } from "./sse";
import {
  MAX_BODY_BYTES,
  MAX_PAYLOAD_BODY_BYTES,
  MAX_READING_TASK_BODIES,
  MAX_RUNNING_DETECTS,
  MAX_RUNNING_TASKS,
  MAX_STREAMS,
} from "./limits";
import { FailureReason, TaskStatus } from "./task-types";
import { PAGE_HTML } from "./page";
import { InMemoryPayloadStore, type PayloadStore } from "./payload-store";
import { DetectError, detectSnapshot, detectUrl } from "./detect";

export interface TaskServerOptions {
  store?: TaskStore;
  /** Where `POST /detect` keeps payloads for a later scan. */
  payloads?: PayloadStore;
  /** When set, POST and DELETE need `Authorization: Bearer <token>`. */
  token?: string;
  scan?: typeof runScan;
  page?: string;
  /**
   * `Host` header values (`host:port`, lower case) the server answers. Any
   * other value gets 421. `startServer` sets it on a loopback bind so a DNS
   * rebinding page cannot read tasks. Absent: no Host check, for callers that
   * mount the handler behind their own routing.
   */
  allowedHosts?: string[];
  /**
   * Foreign origins, such as `chrome-extension://<id>`, that may call the
   * server from a browser. Exact match only. Such an origin passes the
   * foreign-Origin check, gets CORS headers and a preflight answer.
   */
  allowedOrigins?: string[];
}

export interface TaskServer {
  handle(req: IncomingMessage, res: ServerResponse): void;
  /** Cancels running scans. Call before closing the HTTP server. */
  close(): void;
}

const TASK_PATH = /^\/tasks\/([^/]+)(\/stream|\/updates|\/result)?$/;
const DETECT_PATH = /^\/detect\/([^/]+)$/;

/** Routes whose body may carry a page payload. */
const PAYLOAD_ROUTES = new Set(["/detect", "/tasks"]);

function json(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...headers,
  });
  res.end(JSON.stringify(body));
}

class BodyTooLarge extends Error {}

async function readJson(req: IncomingMessage, limit: number): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new BodyTooLarge("body too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** The body as an object, or a response already sent and undefined. */
async function readBody(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<Record<string, unknown> | undefined> {
  try {
    const body = await readJson(req, MAX_PAYLOAD_BODY_BYTES);
    if (typeof body === "object" && body !== null && !Array.isArray(body))
      return body as Record<string, unknown>;
  } catch (error) {
    if (error instanceof BodyTooLarge) {
      json(res, 413, { error: "payload_too_large" });
      return undefined;
    }
  }
  json(res, 400, { error: "invalid_request" });
  return undefined;
}

const sha256 = (value: string) => createHash("sha256").update(value).digest();

/** Constant-time string compare; digests give both sides the same length. */
function sameSecret(presented: string, expected: string): boolean {
  return timingSafeEqual(sha256(presented), sha256(expected));
}

/**
 * True when the request carries no `Origin`, or one whose host is the request's
 * own `Host`. Browsers send `Origin` on every cross-origin POST and DELETE, so
 * this refuses a page on another site that tries to start or cancel a scan.
 */
function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === req.headers.host?.toLowerCase();
  } catch {
    // `Origin: null` and other opaque origins are never the server itself.
    return false;
  }
}

/** The target as a task shows it: without a `user:password@` part. */
function publicUrl(url: URL): string {
  const copy = new URL(url);
  copy.username = "";
  copy.password = "";
  return copy.href;
}

type ScanInput =
  | { target: URL; scanOptions: ScanOptions }
  | { status: number; error: string; message?: string };

/**
 * What a `POST /tasks` body asks to scan. One of three shapes:
 * `{detectionId}` alone reuses a stored detection; `{url}` scans a URL;
 * `{snapshot}`, with or without the `url` it was captured from, scans that
 * URL with the snapshot.
 */
function scanInput(
  body: Record<string, unknown>,
  payloads: PayloadStore,
): ScanInput {
  const { url, snapshot, detectionId } = body;
  if (detectionId !== undefined) {
    if (url !== undefined || snapshot !== undefined)
      return {
        status: 400,
        error: "invalid_request",
        message: "detectionId must come alone",
      };
    if (typeof detectionId !== "string")
      return {
        status: 400,
        error: "invalid_request",
        message: "detectionId must be a string",
      };
    const entry = payloads.get(detectionId);
    if (!entry)
      return {
        status: 404,
        error: "detection_expired",
        message: "detection expired; detect again or send the payload",
      };
    const pageIdentity = {
      type: entry.identity.type,
      // Detection is the classifier's claim, never a person's statement.
      source: PageTypeSource.Detected,
      detectionId: entry.detectionId,
      payloadSha256: entry.payload.sha256,
      origin: entry.payload.origin,
    };
    // A fetched payload is the server's own HTTP response and replaces the
    // scan's target fetch. A supplied one is the client's capture: it runs as
    // the scan's snapshot, and the crawler reads the page over HTTP, because
    // no status, header or redirect may come from a snapshot.
    return {
      target: new URL(entry.target),
      scanOptions: entry.response
        ? { targetPage: entry.response, pageIdentity }
        : {
            snapshots: { version: 1, pages: [entry.snapshot!] },
            pageIdentity,
          },
    };
  }
  let capture: BrowserSnapshot | undefined;
  if (snapshot !== undefined) {
    const parsed = BrowserSnapshotSchema.safeParse(snapshot);
    if (!parsed.success)
      return {
        status: 400,
        error: "invalid_snapshot",
        message: firstIssue(parsed.error.issues),
      };
    capture = parsed.data;
  }
  let target: URL;
  try {
    const raw = url ?? capture?.requestedUrl;
    if (typeof raw !== "string") throw new Error("no url");
    target = new URL(raw);
  } catch {
    return { status: 400, error: "invalid_request" };
  }
  if (!capture) return { target, scanOptions: {} };
  if (snapshotUrlKey(capture.requestedUrl) !== snapshotUrlKey(target.href))
    return {
      status: 400,
      error: "invalid_request",
      message: "snapshot requestedUrl is not the url",
    };
  return {
    target,
    scanOptions: { snapshots: { version: 1, pages: [capture] } },
  };
}

/** A schema issue as one line: its path, then its message. */
function firstIssue(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): string {
  const issue = issues[0]!;
  return issue.path.length
    ? `${issue.path.map(String).join(".")}: ${issue.message}`
    : issue.message;
}

export function createTaskServer(options: TaskServerOptions = {}): TaskServer {
  const store = options.store ?? new InMemoryTaskStore();
  const payloads = options.payloads ?? new InMemoryPayloadStore();
  const scan = options.scan ?? runScan;
  const page = options.page ?? PAGE_HTML;
  const running = new Map<string, RunningTask>();
  const allowedHosts =
    options.allowedHosts &&
    new Set(options.allowedHosts.map((h) => h.toLowerCase()));
  const allowedOrigins = new Set(options.allowedOrigins ?? []);
  let streams = 0;
  let detecting = 0;
  let readingTasks = 0;

  const authorized = (req: IncomingMessage) =>
    options.token === undefined ||
    sameSecret(req.headers.authorization ?? "", `Bearer ${options.token}`);

  // A cross-site form or no-cors fetch cannot send this type without a
  // preflight, which the server answers only for an allowed origin.
  const declaresJson = (req: IncomingMessage) =>
    req.headers["content-type"]?.toLowerCase().startsWith("application/json");

  async function create(req: IncomingMessage, res: ServerResponse) {
    if (!authorized(req)) {
      json(res, 401, { error: "unauthorized" });
      return;
    }
    if (!declaresJson(req)) {
      json(res, 415, { error: "unsupported_media_type" });
      return;
    }
    // Checked before the DNS lookup too, so refused requests cost no lookup.
    if (running.size >= MAX_RUNNING_TASKS) {
      json(res, 429, { error: "too_many_tasks" });
      return;
    }
    // The scan cap counts scans; this counts the bodies being read, each up
    // to MAX_PAYLOAD_BODY_BYTES, so many slow uploads cannot pile up.
    if (readingTasks >= MAX_READING_TASK_BODIES) {
      json(res, 429, { error: "too_many_tasks" }, { "retry-after": "1" });
      return;
    }
    readingTasks++;
    let body;
    try {
      body = await readBody(req, res);
    } finally {
      readingTasks--;
    }
    if (!body) return;
    const input = scanInput(body, payloads);
    if ("status" in input) {
      json(res, input.status, {
        error: input.error,
        ...(input.message !== undefined && { message: input.message }),
      });
      return;
    }
    const { target, scanOptions } = input;
    if (!(await isSafeUrl(target.href))) {
      json(res, 422, { error: FailureReason.UnsafeTarget });
      return;
    }
    // Counts scan promises, not task status: a cancelled task is terminal at
    // once, but its scan holds a slot until the promise settles. Checked again
    // because other requests may have filled the cap during the lookup.
    if (running.size >= MAX_RUNNING_TASKS) {
      json(res, 429, { error: "too_many_tasks" });
      return;
    }
    const snapshot = store.create(publicUrl(target));
    if (!snapshot) {
      json(res, 429, { error: "too_many_tasks" });
      return;
    }
    const task = startScanTask(
      store,
      snapshot.taskId,
      target.href,
      scan,
      scanOptions,
    );
    running.set(snapshot.taskId, task);
    void task.done.then(() => running.delete(snapshot.taskId));
    json(res, 202, {
      taskId: snapshot.taskId,
      snapshot: store.get(snapshot.taskId),
    });
  }

  async function detect(req: IncomingMessage, res: ServerResponse) {
    if (!authorized(req)) {
      json(res, 401, { error: "unauthorized" });
      return;
    }
    if (!declaresJson(req)) {
      json(res, 415, { error: "unsupported_media_type" });
      return;
    }
    // The slot covers the body read too, so the cap also bounds the memory
    // that bodies in flight hold.
    if (detecting >= MAX_RUNNING_DETECTS) {
      json(res, 429, { error: "too_many_detections" }, { "retry-after": "1" });
      return;
    }
    detecting++;
    try {
      const body = await readBody(req, res);
      if (!body) return;
      const { url, snapshot } = body;
      if ((url === undefined) === (snapshot === undefined)) {
        json(res, 400, {
          error: "invalid_request",
          message: "send exactly one of url or snapshot",
        });
        return;
      }
      let detected;
      if (snapshot !== undefined) {
        const parsed = BrowserSnapshotSchema.safeParse(snapshot);
        if (!parsed.success) {
          json(res, 400, {
            error: "invalid_snapshot",
            message: firstIssue(parsed.error.issues),
          });
          return;
        }
        detected = detectSnapshot(parsed.data);
      } else {
        let target: URL;
        try {
          if (typeof url !== "string") throw new Error("no url");
          target = new URL(url);
        } catch {
          json(res, 400, { error: "invalid_request" });
          return;
        }
        detected = await detectUrl(target, publicUrl(target));
      }
      const detectionId = payloads.put(detected);
      // Not kept means no id to hand out: a page this large cannot be reused.
      if (detectionId === undefined) {
        json(res, 413, {
          error: "payload_too_large",
          message: "page too large to keep",
        });
        return;
      }
      json(res, 200, { detectionId, ...detected.identity });
      return;
    } catch (error) {
      if (!(error instanceof DetectError)) throw error;
      json(res, error.status, {
        error: error.code,
        message: error.message,
      });
      return;
    } finally {
      detecting--;
    }
  }

  // Async so a synchronous throw becomes a rejection that `handle` catches.
  async function route(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://localhost");
    } catch {
      json(res, 400, { error: "invalid_request" });
      return;
    }
    if (
      allowedHosts &&
      !allowedHosts.has(req.headers.host?.toLowerCase() ?? "")
    ) {
      json(res, 421, { error: "misdirected_request" });
      return;
    }

    const origin = req.headers.origin;
    const allowedOrigin = origin !== undefined && allowedOrigins.has(origin);
    if (req.method === "OPTIONS") {
      if (!allowedOrigin) {
        json(res, 403, { error: "forbidden_origin" });
        return;
      }
      res.writeHead(204, {
        "access-control-allow-origin": origin,
        "access-control-allow-headers": "Authorization, Content-Type",
        "access-control-allow-methods": "GET, POST, DELETE",
        vary: "Origin",
      });
      res.end();
      return;
    }
    if (allowedOrigin) {
      // Every answer, errors included, so the extension can read why.
      res.setHeader("access-control-allow-origin", origin);
      res.setHeader("access-control-expose-headers", "Retry-After");
      res.setHeader("vary", "Origin");
    }
    if (
      (req.method === "POST" || req.method === "DELETE") &&
      !allowedOrigin &&
      !sameOrigin(req)
    ) {
      json(res, 403, { error: "forbidden_origin" });
      return;
    }

    // A declared length over the route's limit is refused before any read.
    // The two payload routes also count the bytes as they stream in.
    const bodyLimit =
      req.method === "POST" && PAYLOAD_ROUTES.has(url.pathname)
        ? MAX_PAYLOAD_BODY_BYTES
        : MAX_BODY_BYTES;
    if (Number(req.headers["content-length"] ?? 0) > bodyLimit) {
      json(res, 413, { error: "payload_too_large" });
      return;
    }

    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(page);
      return;
    }
    if (req.method === "POST" && url.pathname === "/tasks") {
      await create(req, res);
      return;
    }
    if (req.method === "POST" && url.pathname === "/detect") {
      await detect(req, res);
      return;
    }

    const detection = DETECT_PATH.exec(url.pathname);
    if (detection) {
      if (req.method !== "DELETE") {
        json(res, 405, { error: "method_not_allowed" });
        return;
      }
      if (!authorized(req)) {
        json(res, 401, { error: "unauthorized" });
        return;
      }
      if (!payloads.delete(detection[1]!)) {
        json(res, 404, { error: "not_found" });
        return;
      }
      res.writeHead(204, { "cache-control": "no-store" });
      res.end();
      return;
    }

    const match = TASK_PATH.exec(url.pathname);
    if (!match) {
      json(res, 404, { error: "not_found" });
      return;
    }
    const [, taskId, sub] = match as unknown as [
      string,
      string,
      string | undefined,
    ];
    const snapshot = store.get(taskId);
    if (!snapshot) {
      json(res, 404, { error: "not_found" });
      return;
    }

    if (req.method === "DELETE" && sub === undefined) {
      if (!authorized(req)) {
        json(res, 401, { error: "unauthorized" });
        return;
      }
      running.get(taskId)?.cancel();
      // A scan that ignores its signal still ends as cancelled for viewers.
      store.append(taskId, { type: "task.cancelled" });
      json(res, 202, { snapshot: store.get(taskId) });
      return;
    }
    if (req.method !== "GET") {
      json(res, 405, { error: "method_not_allowed" });
      return;
    }

    switch (sub) {
      case undefined: {
        json(res, 200, snapshot);
        return;
      }
      case "/stream":
        if (streams >= MAX_STREAMS) {
          json(res, 429, { error: "too_many_streams" });
          return;
        }
        streams++;
        openTaskStream(store, taskId, res, () => streams--);
        return;
      case "/updates": {
        const after = Number(url.searchParams.get("after") ?? "0");
        const batch = store.eventsAfter(
          taskId,
          Number.isInteger(after) ? after : -1,
        )!;
        json(res, 200, { ...batch, snapshot: store.get(taskId) });
        return;
      }
      case "/result": {
        const result = store.result(taskId);
        if (snapshot.status !== TaskStatus.Succeeded || !result) {
          json(res, 409, {
            error: "not_ready",
            status: snapshot.status,
          });
          return;
        }
        json(res, 200, result);
        return;
      }
    }
  }

  return {
    handle(req, res) {
      route(req, res).catch(() => {
        if (!res.headersSent) json(res, 500, { error: "internal" });
        else res.destroy();
      });
    },
    close() {
      for (const [taskId, task] of running) {
        task.cancel();
        store.append(taskId, {
          type: "task.failed",
          reasonCode: FailureReason.Shutdown,
        });
      }
    },
  };
}
