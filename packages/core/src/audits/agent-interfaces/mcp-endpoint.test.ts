import { describe, it, expect, vi } from "vitest";
import { McpEndpointAudit } from "./mcp-endpoint";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import { CheckStatus, HttpMethod } from "#core/types";

// isSafeUrl performs a real DNS lookup before the audit POSTs to the declared
// endpoint. Stub it with an offline stand-in that still blocks loopback and
// private ranges, so the refusal test below proves the gate rather than the mock.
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

function serversFile(url = "https://example.com/mcp"): string {
  return JSON.stringify({ servers: [{ name: "MCP", url }] });
}

function initializeResult(capabilities?: Record<string, unknown>): string {
  return JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    result: {
      protocolVersion: "2026-07-28",
      serverInfo: { name: "s", version: "1" },
      ...(capabilities ? { capabilities } : {}),
    },
  });
}

function toolsListResult(tools: unknown[]): string {
  return JSON.stringify({ jsonrpc: "2.0", id: 2, result: { tools } });
}

/** Route by JSON-RPC method so a test can answer initialize and tools/list differently. */
function rpcRouter(handlers: {
  initialize: () => FetchResult;
  toolsList?: () => FetchResult;
}): (options: FetchOptions) => Promise<FetchResult> {
  return async (options) => {
    const method = options.body?.includes('"tools/list"')
      ? "tools/list"
      : "initialize";
    if (method === "tools/list") {
      return handlers.toolsList
        ? handlers.toolsList()
        : mockFetchResult("", 404);
    }
    return handlers.initialize();
  };
}

const ctxWithServers = (url?: string) =>
  mockCheckContext([], {
    "/.well-known/mcp/servers.json": mockFetchResult(serversFile(url), 200),
  });

describe("McpEndpointAudit", () => {
  const audit = new McpEndpointAudit();

  // ── the handshake itself ────────────────────────────────────

  it("passes when the endpoint returns a valid JSON-RPC initialize result", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = rpcRouter({
      initialize: () =>
        mockFetchResult(initializeResult({ resources: {} }), 200),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("valid JSON-RPC");
  });

  it("sends a spec-compliant Accept header and a current protocolVersion", async () => {
    const ctx = ctxWithServers();
    let seen: FetchOptions | undefined;
    ctx.fetch = async (options) => {
      seen ??= options;
      return mockFetchResult(initializeResult(), 200);
    };
    await audit.audit(ctx);
    expect(seen!.acceptHeader).toBe("application/json, text/event-stream");
    expect(seen!.body).not.toContain("2024-11-05");
  });

  it("unwraps an SSE-framed initialize response", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = rpcRouter({
      initialize: () =>
        mockFetchResult(
          `event: message\ndata: ${initializeResult({ resources: {} })}\n\n`,
          200,
          "text/event-stream",
        ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("treats 401 with WWW-Authenticate as a present, authorization-protected server", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = async () => {
      const r = mockFetchResult("", 401);
      r.headers["www-authenticate"] =
        'Bearer resource_metadata="https://example.com/.well-known"';
      return r;
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("authorization required");
  });

  it("still fails on a bare 401 with no WWW-Authenticate challenge", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = async () => mockFetchResult("", 401);
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Fail);
  });

  it("refuses to POST to a private-network endpoint", async () => {
    const ctx = ctxWithServers("http://127.0.0.1:8080/mcp");
    let called = false;
    ctx.fetch = async () => {
      called = true;
      return mockFetchResult(initializeResult(), 200);
    };
    const result = await audit.audit(ctx);
    expect(called).toBe(false);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("not safe to probe");
  });

  it("warns when the endpoint returns 200 but not valid JSON-RPC", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = async () => mockFetchResult("<html>not json-rpc</html>", 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("not valid JSON-RPC");
  });

  it("fails when the endpoint returns a non-200 status", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = async () => mockFetchResult("", 500);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("HTTP 500");
  });

  it("fails when the endpoint is unreachable", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = async () => {
      throw new Error("network");
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("not reachable");
  });

  // ── endpoint discovery ──────────────────────────────────────

  // Absent artifact, absent verdict: a site with no MCP server has done
  // nothing wrong.
  it("is not applicable when no endpoint is declared anywhere", async () => {
    const ctx = mockCheckContext([], {});
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.NotApplicable);
  });

  it("fails when no server URL is present", async () => {
    const ctx = mockCheckContext([], {
      "/.well-known/mcp/servers.json": mockFetchResult(
        JSON.stringify({ servers: [{ name: "no-url" }] }),
        200,
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No server URL");
  });

  it("fails when servers.json has no servers array", async () => {
    const ctx = mockCheckContext([], {
      "/.well-known/mcp/servers.json": mockFetchResult(
        JSON.stringify({ name: "x" }),
        200,
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("no servers array");
  });

  // servers.json that redirects to the homepage declares nothing; it is not
  // a servers.json without a servers array.
  it("reads an HTML page at servers.json as no declaration", async () => {
    const ctx = mockCheckContext([], {
      "/.well-known/mcp/servers.json": mockFetchResult(
        '<!DOCTYPE html>\n<html lang="fr"><head><title>Home</title></head><body>Shop</body></html>',
        200,
        "text/html",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.message).toContain("No MCP endpoint is declared");
  });

  // An ai-catalog MCP entry's `url` addresses the Server Card, not the
  // endpoint; the endpoint is the card's `remotes[].url`.
  const catalogCtx = () =>
    mockCheckContext([], {
      "/.well-known/ai-catalog.json": mockFetchResult(
        JSON.stringify({
          entries: [
            {
              type: "application/mcp-server-card+json",
              url: "https://example.com/.well-known/mcp/server-card.json",
            },
          ],
        }),
        200,
        "application/ai-catalog+json",
      ),
    });

  const serverCard = (remotes: unknown) =>
    JSON.stringify({ name: "io.example/server", version: "1.0.0", remotes });

  it("initializes the Server Card's remote, not the card URL itself", async () => {
    const ctx = catalogCtx();
    const posted: string[] = [];
    ctx.fetch = async (options) => {
      if (options.url.endsWith("server-card.json")) {
        if (options.method === HttpMethod.Post) {
          posted.push(options.url);
          return mockFetchResult("", 405);
        }
        return mockFetchResult(
          serverCard([
            { type: "streamable-http", url: "https://example.com/mcp" },
          ]),
          200,
          "application/json",
        );
      }
      posted.push(options.url);
      return mockFetchResult(initializeResult({ resources: {} }), 200);
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(posted).toEqual(["https://example.com/mcp"]);
    expect(result.message).toContain("https://example.com/mcp");
  });

  // A malformed servers.json (a file no client reads, per mcp-discovery)
  // must not mask a valid Server Card published in the catalog.
  it("reads the catalog Server Card when servers.json is malformed", async () => {
    const ctx = catalogCtx();
    ctx.rootFiles["/.well-known/mcp/servers.json"] = mockFetchResult(
      "{}",
      200,
      "application/json",
    );
    ctx.fetch = async (options) => {
      if (options.url.endsWith("server-card.json")) {
        return mockFetchResult(
          serverCard([
            { type: "streamable-http", url: "https://example.com/mcp" },
          ]),
          200,
          "application/json",
        );
      }
      return mockFetchResult(initializeResult({ resources: {} }), 200);
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("https://example.com/mcp");
  });

  it("fails when the Server Card declares no remote endpoint", async () => {
    const ctx = catalogCtx();
    ctx.fetch = async () =>
      mockFetchResult(serverCard([]), 200, "application/json");
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("remotes");
  });

  it("fails when the Server Card is unreachable", async () => {
    const ctx = catalogCtx();
    ctx.fetch = async () => mockFetchResult("", 404);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Server Card");
  });

  // ── absorbed mcp-capabilities (5.14): capabilities off the wire ──

  it("reports the capabilities negotiated in the initialize response", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = rpcRouter({
      initialize: () =>
        mockFetchResult(initializeResult({ tools: {}, resources: {} }), 200),
      toolsList: () => mockFetchResult(toolsListResult([]), 200),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("tools");
    expect(result.found).toContain("resources");
  });

  it("warns when a reachable server negotiates no capabilities at all", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = rpcRouter({
      initialize: () => mockFetchResult(initializeResult({}), 200),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("no capabilities");
  });

  it("does not count a null capability value as declared", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = rpcRouter({
      initialize: () => mockFetchResult(initializeResult({ tools: null }), 200),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("no capabilities");
  });

  // ── absorbed webmcp-tool-annotations (5.24): annotations off tools/list ──

  it("passes when every listed tool carries a boolean readOnlyHint", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = rpcRouter({
      initialize: () => mockFetchResult(initializeResult({ tools: {} }), 200),
      toolsList: () =>
        mockFetchResult(
          toolsListResult([
            { name: "search", annotations: { readOnlyHint: true } },
            {
              name: "addToCart",
              annotations: { readOnlyHint: false, destructiveHint: false },
            },
          ]),
          200,
        ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("2/2");
  });

  it("warns when only some tools carry a readOnlyHint", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = rpcRouter({
      initialize: () => mockFetchResult(initializeResult({ tools: {} }), 200),
      toolsList: () =>
        mockFetchResult(
          toolsListResult([
            { name: "search", annotations: { readOnlyHint: true } },
            { name: "deleteAccount" },
          ]),
          200,
        ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("readOnlyHint");
  });

  it("rejects a non-boolean readOnlyHint rather than counting its presence", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = rpcRouter({
      initialize: () => mockFetchResult(initializeResult({ tools: {} }), 200),
      toolsList: () =>
        mockFetchResult(
          toolsListResult([
            { name: "search", annotations: { readOnlyHint: null } },
          ]),
          200,
        ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("0/1");
  });

  it("does not punish a server whose tools/list call fails", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = rpcRouter({
      initialize: () => mockFetchResult(initializeResult({ tools: {} }), 200),
      toolsList: () => mockFetchResult("", 500),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("tools/list not answered");
  });

  it("does not call tools/list when the server declares no tools capability", async () => {
    const ctx = ctxWithServers();
    let toolsListCalls = 0;
    ctx.fetch = async (options) => {
      if (options.body?.includes('"tools/list"')) toolsListCalls++;
      return mockFetchResult(initializeResult({ resources: {} }), 200);
    };
    const result = await audit.audit(ctx);
    expect(toolsListCalls).toBe(0);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // ── evidence and test pass 2026-12-24 ──

  it("warns when the initialize result carries no protocolVersion", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = async () =>
      mockFetchResult(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          result: { capabilities: { tools: {} } },
        }),
        200,
      );
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe(
      "https://example.com/mcp -> HTTP 200, non-JSON-RPC response",
    );
  });

  it("warns on a JSON-RPC error answered with HTTP 200", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = async () =>
      mockFetchResult(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          error: { code: -32601, message: "nope" },
        }),
        200,
      );
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Warn);
  });

  it.each([
    ["an empty body", ""],
    ["a JSON array", "[]"],
    ["truncated JSON", '{"jsonrpc":"2.0","id":1,"result":{'],
    ["an HTML page", "<!doctype html><html></html>"],
  ])("warns, without throwing, on a 200 carrying %s", async (_label, body) => {
    const ctx = ctxWithServers();
    ctx.fetch = async () => mockFetchResult(body, 200);
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Warn);
  });

  it.each([302, 404, 500])("fails on HTTP %i and names it", async (status) => {
    const ctx = ctxWithServers();
    ctx.fetch = async () => mockFetchResult("", status);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe(`https://example.com/mcp -> HTTP ${status}`);
  });

  it("refuses a non-HTTP endpoint scheme without fetching it", async () => {
    const ctx = ctxWithServers("ftp://example.com/mcp");
    let calls = 0;
    ctx.fetch = async () => {
      calls += 1;
      return mockFetchResult(initializeResult({ tools: {} }), 200);
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("ftp://example.com/mcp -> refused");
    expect(calls).toBe(0);
  });

  it("does not count 0, empty-string or false capability values", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = rpcRouter({
      initialize: () =>
        mockFetchResult(
          initializeResult({ tools: 0, resources: "", prompts: false }),
          200,
        ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("negotiated no capabilities");
  });

  it("reads a non-object capabilities value as no capabilities", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = rpcRouter({
      initialize: () =>
        mockFetchResult(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: { protocolVersion: "2026-07-28", capabilities: ["tools"] },
          }),
          200,
        ),
    });
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Warn);
  });

  it("ignores capability keys other than tools, resources and prompts", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = rpcRouter({
      initialize: () =>
        mockFetchResult(
          initializeResult({ logging: {}, completions: {} }),
          200,
        ),
    });
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Warn);
  });

  it("passes prompts alone without calling tools/list", async () => {
    const ctx = ctxWithServers();
    let listed = false;
    ctx.fetch = rpcRouter({
      initialize: () => mockFetchResult(initializeResult({ prompts: {} }), 200),
      toolsList: () => {
        listed = true;
        return mockFetchResult(toolsListResult([]), 200);
      },
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe(
      "https://example.com/mcp -> HTTP 200, valid JSON-RPC, capabilities: prompts",
    );
    expect(listed).toBe(false);
  });

  it("reports annotations as not assessed when tools/list throws or answers non-200", async () => {
    for (const toolsList of [
      () => {
        throw new Error("reset");
      },
      () => mockFetchResult("", 500),
      () =>
        mockFetchResult(
          JSON.stringify({ jsonrpc: "2.0", id: 2, result: { tools: {} } }),
          200,
        ),
    ]) {
      const ctx = ctxWithServers();
      ctx.fetch = rpcRouter({
        initialize: () => mockFetchResult(initializeResult({ tools: {} }), 200),
        toolsList,
      });
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("annotations not assessed");
    }
  });

  it("passes an empty tools list with 0/0 coverage", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = rpcRouter({
      initialize: () => mockFetchResult(initializeResult({ tools: {} }), 200),
      toolsList: () => mockFetchResult(toolsListResult([]), 200),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("0/0 tools with a boolean readOnlyHint");
    // Nothing was listed, so the message must not claim every tool is annotated.
    expect(result.message ?? "").not.toContain("annotates every listed tool");
    expect(result.message ?? "").toContain("lists no tools");
  });

  it("counts a non-object tool entry as unannotated", async () => {
    const ctx = ctxWithServers();
    ctx.fetch = rpcRouter({
      initialize: () => mockFetchResult(initializeResult({ tools: {} }), 200),
      toolsList: () =>
        mockFetchResult(
          toolsListResult([
            "search",
            { name: "a", annotations: { readOnlyHint: true } },
          ]),
          200,
        ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("1 of its 2 tool(s)");
    expect(result.found).toContain("1/2 tools");
  });

  it("passes five thousand annotated tools", async () => {
    const tools = Array.from({ length: 5000 }, (_, i) => ({
      name: `t${i}`,
      annotations: { readOnlyHint: i % 2 === 0 },
    }));
    const ctx = ctxWithServers();
    ctx.fetch = rpcRouter({
      initialize: () => mockFetchResult(initializeResult({ tools: {} }), 200),
      toolsList: () => mockFetchResult(toolsListResult(tools), 200),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("5000/5000");
  });
});
