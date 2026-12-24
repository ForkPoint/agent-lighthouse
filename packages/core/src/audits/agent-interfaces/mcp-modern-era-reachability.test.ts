import { describe, it, expect, vi } from "vitest";
import { McpModernEraReachabilityAudit } from "./mcp-modern-era-reachability";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { CheckContext } from "#core/check-context";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import { CheckStatus, HttpMethod } from "#core/types";

// isSafeUrl resolves DNS before the client POSTs to a URL read out of a
// site-controlled root file. Offline stand-in, still blocking loopback and
// private ranges.
vi.mock("#core/fetcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#core/fetcher")>();
  return {
    ...actual,
    isSafeUrl: async (url: string) => {
      try {
        const { protocol, hostname } = new URL(url);
        if (protocol !== "http:" && protocol !== "https:") return false;
        return !/^(localhost$|127\.|\[?::1\]?$|10\.|192\.168\.)/.test(hostname);
      } catch {
        return false;
      }
    },
  };
});

const ENDPOINT = "https://api.example.com/mcp";

function servers(url = ENDPOINT): Record<string, FetchResult> {
  return {
    "/.well-known/mcp/servers.json": mockFetchResult(
      JSON.stringify({ servers: [{ url }] }),
      200,
      "application/json",
    ),
  };
}

function json(payload: unknown, status = 200): FetchResult {
  return mockFetchResult(JSON.stringify(payload), status, "application/json");
}

/** Run the audit against a wire handler. Unhandled methods answer 405. */
function run(
  handler: (o: FetchOptions) => FetchResult,
  files = servers(),
): Promise<unknown> {
  const ctx: CheckContext = mockCheckContext([], files);
  ctx.fetch = async (o: FetchOptions) => handler(o);
  return new McpModernEraReachabilityAudit().audit(ctx);
}

const DISCOVER_OK = {
  jsonrpc: "2.0",
  id: "al-1",
  result: {
    supportedVersions: ["2025-11-25", "2026-07-28"],
    capabilities: {
      tools: {},
      resources: {},
      extensions: { "io.example/search": {} },
    },
    instructions: "Use searchProducts before addToCart.",
    serverInfo: { name: "example-shop", version: "2.1.0" },
  },
};

/** A modern server: discover succeeds, GET and DELETE are 405 as the spec says. */
function modernWire(o: FetchOptions): FetchResult {
  if (o.method === HttpMethod.Post) return json(DISCOVER_OK);
  return mockFetchResult("", 405);
}

type Result = { status: string; message: string; found: string };

describe("McpModernEraReachabilityAudit", () => {
  const audit = new McpModernEraReachabilityAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when the site declares no MCP endpoint", async () => {
    const result = (await run(modernWire, {})) as Result;
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("passes a modern server and records capabilities, extensions, instructions and serverInfo", async () => {
    const result = (await run(modernWire)) as Result;
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("tools");
    expect(result.found).toContain("resources");
    expect(result.found).toContain("io.example/search");
    expect(result.found).toContain("instructions");
    expect(result.found).toContain("example-shop");
  });

  it("parses an SSE-framed success exactly like the JSON one", async () => {
    const sse = `event: message\ndata: {"jsonrpc":"2.0","id":"al-1","result":{"supportedVersions":["2026-07-28"],"capabilities":{"tools":{}},"serverInfo":{"name":"example-shop","version":"2.1.0"}}}\n\n`;
    const result = (await run((o) =>
      o.method === HttpMethod.Post
        ? mockFetchResult(sse, 200, "text/event-stream")
        : mockFetchResult("", 405),
    )) as Result;
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("example-shop");
  });

  // A ternary audit has no "pass at a lower score": the dual-era classification
  // is a warn, and the message must name the newest revision the server takes.
  it("warns on a -32022 version rejection and names the newest supported revision", async () => {
    const result = (await run((o) =>
      o.method === HttpMethod.Post
        ? json(
            {
              jsonrpc: "2.0",
              id: "al-1",
              error: {
                code: -32022,
                message: "unsupported protocol version",
                data: {
                  supported: ["2025-03-26", "2025-11-25"],
                  requested: "2026-07-28",
                },
              },
            },
            400,
          )
        : mockFetchResult("", 405),
    )) as Result;
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("2025-11-25");
  });

  it("warns on a 401 challenge and hands off to the OAuth chain audit by name", async () => {
    const result = (await run((o) => {
      if (o.method !== HttpMethod.Post) return mockFetchResult("", 405);
      const res = mockFetchResult("", 401, "text/plain");
      res.headers["www-authenticate"] =
        'Bearer resource_metadata="https://api.example.com/.well-known/oauth-protected-resource"';
      return res;
    })) as Result;
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain(
      "agent-interfaces/mcp-oauth-discovery-chain",
    );
  });

  it("fails a -32601 on server/discover as a MUST violation", async () => {
    const result = (await run((o) =>
      o.method === HttpMethod.Post
        ? json(
            {
              jsonrpc: "2.0",
              id: "al-1",
              error: { code: -32601, message: "Method not found" },
            },
            404,
          )
        : mockFetchResult("", 405),
    )) as Result;
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("MUST");
  });

  it("classifies a server that demands initialize and mints a session id as LEGACY-ONLY", async () => {
    const result = (await run((o) => {
      if (o.method !== HttpMethod.Post) return mockFetchResult("", 405);
      const body = o.body ?? "";
      if (body.includes('"initialize"')) {
        const res = json({
          jsonrpc: "2.0",
          id: 1,
          result: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            serverInfo: { name: "old" },
          },
        });
        res.headers["mcp-session-id"] = "1868a90c-0e2f";
        return res;
      }
      return mockFetchResult(
        "Bad Request: expected initialize as the first request",
        400,
        "text/plain",
      );
    })) as Result;
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("LEGACY-ONLY");
    expect(result.message).toContain("Mcp-Session-Id");
  });

  it("fails a GET whose first SSE event is endpoint as the deprecated 2024-11-05 transport", async () => {
    const result = (await run((o) => {
      if (o.method === HttpMethod.Get) {
        return mockFetchResult(
          "event: endpoint\ndata: /messages?sessionId=abc\n\n",
          200,
          "text/event-stream",
        );
      }
      return mockFetchResult("Not Found", 404, "text/plain");
    })) as Result;
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("2024-11-05");
  });

  it("reports legacy residue when a modern server answers GET with something other than 405", async () => {
    const result = (await run((o) => {
      if (o.method === HttpMethod.Post) return json(DISCOVER_OK);
      if (o.method === "GET")
        return mockFetchResult("", 200, "text/event-stream");
      return mockFetchResult("", 405);
    })) as Result;
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("GET");
    expect(result.message).toContain("405");
  });

  it("reports legacy residue when DELETE is not 405 either", async () => {
    const result = (await run((o) => {
      if (o.method === HttpMethod.Post) return json(DISCOVER_OK);
      if (o.method === "DELETE") return mockFetchResult("", 204);
      return mockFetchResult("", 405);
    })) as Result;
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("DELETE");
  });

  it("fails a declared endpoint that does not answer at all", async () => {
    const ctx: CheckContext = mockCheckContext([], servers());
    ctx.fetch = async () => {
      throw new Error("socket hang up");
    };
    const result = (await audit.audit(ctx)) as Result;
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("did not answer");
  });

  it("fails a declared endpoint on a private address without probing it", async () => {
    const seen: FetchOptions[] = [];
    const ctx: CheckContext = mockCheckContext(
      [],
      servers("http://10.0.0.4/mcp"),
    );
    ctx.fetch = async (o: FetchOptions) => {
      seen.push(o);
      return mockFetchResult("", 200);
    };
    const result = (await audit.audit(ctx)) as Result;
    expect(result.status).toBe(CheckStatus.Fail);
    expect(seen).toEqual([]);
  });

  // The site said it has a server and got the shape wrong. There is still no
  // URL to probe, so this audit declines and names the malformation.
  it("is notApplicable on a malformed declaration and names the defect", async () => {
    const files = {
      "/.well-known/mcp/servers.json": json({ servers: [{ name: "x" }] }),
    };
    const result = (await run(modernWire, files)) as Result;
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("Malformed declaration (no-url)");
  });

  it("does not read a plain 200 GET as the deprecated SSE transport", async () => {
    const result = (await run((o) => {
      if (o.method === HttpMethod.Post) return json(DISCOVER_OK);
      if (o.method === HttpMethod.Get)
        return mockFetchResult("<html>docs</html>", 200, "text/html");
      return mockFetchResult("", 405);
    })) as Result;
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("era=modern");
    expect(result.message).toContain("GET returns HTTP 200 rather than 405");
  });

  it("warns on a -32022 rejection that names no supported revision", async () => {
    const result = (await run((o) =>
      o.method === HttpMethod.Post
        ? json(
            {
              jsonrpc: "2.0",
              id: "al-1",
              error: { code: -32022, message: "unsupported protocol version" },
            },
            400,
          )
        : mockFetchResult("", 405),
    )) as Result;
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("no revision it would name");
    expect(result.message).not.toContain("newest");
    expect(result.found).toContain("era=dual-era; newest supported unknown");
  });

  it("ignores a -32022 data.supported that is not a list", async () => {
    const result = (await run((o) =>
      o.method === HttpMethod.Post
        ? json(
            {
              jsonrpc: "2.0",
              id: "al-1",
              error: {
                code: -32022,
                message: "unsupported protocol version",
                data: { supported: "2025-11-25" },
              },
            },
            400,
          )
        : mockFetchResult("", 405),
    )) as Result;
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("newest supported unknown");
  });

  it("classifies LEGACY-ONLY without claiming an initialize demand the body never made", async () => {
    const result = (await run((o) => {
      if (o.method !== HttpMethod.Post) return mockFetchResult("", 405);
      if ((o.body ?? "").includes('"initialize"')) {
        const res = json({ jsonrpc: "2.0", id: 1, result: {} });
        res.headers["mcp-session-id"] = "abc";
        return res;
      }
      return mockFetchResult("", 400, "text/plain");
    })) as Result;
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("LEGACY-ONLY");
    expect(result.message).toContain("(HTTP 400)");
    expect(result.message).not.toContain("demanding");
  });

  it("fails as unusable when neither server/discover nor a legacy initialize answers", async () => {
    const result = (await run((o) =>
      o.method === HttpMethod.Post
        ? mockFetchResult("<html>Not Found</html>", 404, "text/html")
        : mockFetchResult("", 405),
    )) as Result;
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain(
      "HTTP 404: response is not valid JSON-RPC",
    );
    expect(result.found).toContain("era=unusable");
  });

  // A well-formed DiscoverResult on a non-200 status is not a modern answer.
  it("fails as unusable when a DiscoverResult arrives on a non-200 status", async () => {
    const result = (await run((o) => {
      if (o.method !== HttpMethod.Post) return mockFetchResult("", 405);
      if ((o.body ?? "").includes('"initialize"'))
        return mockFetchResult("", 400);
      return json(DISCOVER_OK, 202);
    })) as Result;
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("HTTP 202: unexpected status");
    expect(result.found).toContain("era=unusable");
  });

  it("warns when the DiscoverResult carries no supportedVersions, and reports the gaps", async () => {
    const result = (await run((o) =>
      o.method === HttpMethod.Post
        ? json({ jsonrpc: "2.0", id: "al-1", result: { capabilities: [] } })
        : mockFetchResult("", 405),
    )) as Result;
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("no `supportedVersions`");
    expect(result.found).toContain("supportedVersions absent");
    expect(result.found).toContain("capabilities none");
    expect(result.found).toContain("extensions none");
    expect(result.found).toContain("instructions absent");
    expect(result.found).toContain("serverInfo no serverInfo");
  });

  it("warns when supportedVersions omits the current revision", async () => {
    const result = (await run((o) =>
      o.method === HttpMethod.Post
        ? json({
            jsonrpc: "2.0",
            id: "al-1",
            result: {
              supportedVersions: ["2025-11-25", 7],
              capabilities: { tools: {} },
              serverInfo: { version: "1.0" },
            },
          })
        : mockFetchResult("", 405),
    )) as Result;
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("lists 2025-11-25 without 2026-07-28");
    expect(result.found).toContain("serverInfo unnamed 1.0");
  });

  it("reports a session id minted by server/discover as residue", async () => {
    const result = (await run((o) => {
      if (o.method !== HttpMethod.Post) return mockFetchResult("", 405);
      const res = json(DISCOVER_OK);
      res.headers["mcp-session-id"] = "abc";
      return res;
    })) as Result;
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("mints an `Mcp-Session-Id`");
    expect(result.found).toContain("residue: 1");
  });

  it("passes without an extension count when the server declares none", async () => {
    const result = (await run((o) =>
      o.method === HttpMethod.Post
        ? json({
            jsonrpc: "2.0",
            id: "al-1",
            result: {
              supportedVersions: ["2026-07-28"],
              capabilities: { tools: {} },
              serverInfo: { name: "example-shop" },
            },
          })
        : mockFetchResult("", 405),
    )) as Result;
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("1 capability group(s), and no legacy");
    expect(result.found).toMatch(/serverInfo example-shop$/);
  });
  it("records the challenge scheme of a 401 in found", async () => {
    const result = (await run((o) => {
      if (o.method !== HttpMethod.Post) return mockFetchResult("", 405);
      const res = mockFetchResult("", 401, "text/plain");
      res.headers["www-authenticate"] = 'DPoP realm="mcp"';
      return res;
    })) as Result;
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("era=auth-gated; challenge=DPoP");
  });

  // Without a challenge, a 401 is not the auth-gated branch: nothing modern
  // came back, so the audit probes for a legacy server.
  it("treats a 401 without WWW-Authenticate as an unusable endpoint", async () => {
    const result = (await run((o) =>
      o.method === HttpMethod.Post
        ? mockFetchResult("", 401, "text/plain")
        : mockFetchResult("", 405),
    )) as Result;
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("HTTP 401: empty response body");
    expect(result.found).toContain("era=unusable");
  });

  it("does not read an SSE GET whose first event is not endpoint as the deprecated transport", async () => {
    const result = (await run((o) => {
      if (o.method === HttpMethod.Post) return json(DISCOVER_OK);
      if (o.method === HttpMethod.Get)
        return mockFetchResult(
          "event: message\ndata: {}\n\nevent: endpoint\ndata: /x\n\n",
          200,
          "text/event-stream",
        );
      return mockFetchResult("", 405);
    })) as Result;
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("era=modern");
  });

  it("does not read an endpoint event on a non-200 GET as the deprecated transport", async () => {
    const result = (await run((o) => {
      if (o.method === HttpMethod.Post) return json(DISCOVER_OK);
      if (o.method === HttpMethod.Get)
        return mockFetchResult(
          "event: endpoint\ndata: /x\n\n",
          500,
          "text/event-stream",
        );
      return mockFetchResult("", 405);
    })) as Result;
    expect(result.found).toContain("era=modern");
    expect(result.message).toContain("GET returns HTTP 500");
  });

  it("is notApplicable when servers.json has no servers array", async () => {
    const files = {
      "/.well-known/mcp/servers.json": mockFetchResult(
        "{not json",
        200,
        "application/json",
      ),
    };
    const result = (await run(modernWire, files)) as Result;
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("Malformed declaration (no-array)");
  });

  it("fails as unusable on a huge non-JSON body without throwing", async () => {
    const big = "x".repeat(2_000_000);
    const result = (await run((o) =>
      o.method === HttpMethod.Post
        ? mockFetchResult(big, 200, "application/json")
        : mockFetchResult("", 405),
    )) as Result;
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("era=unusable");
  });

  it("fails as unusable on a JSON-RPC error that is neither -32022 nor -32601", async () => {
    const result = (await run((o) =>
      o.method === HttpMethod.Post
        ? json(
            {
              jsonrpc: "2.0",
              id: "al-1",
              error: { code: -32603, message: "Internal error" },
            },
            200,
          )
        : mockFetchResult("", 405),
    )) as Result;
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("JSON-RPC error -32603");
  });

  it("names the newest revision from an unsorted -32022 list", async () => {
    const result = (await run((o) =>
      o.method === HttpMethod.Post
        ? json(
            {
              jsonrpc: "2.0",
              id: "al-1",
              error: {
                code: -32022,
                message: "unsupported",
                data: { supported: ["2025-11-25", "2025-03-26", 4] },
              },
            },
            400,
          )
        : mockFetchResult("", 405),
    )) as Result;
    expect(result.found).toContain("newest supported 2025-11-25");
    expect(result.message).toContain("2025-11-25, 2025-03-26");
  });
});
