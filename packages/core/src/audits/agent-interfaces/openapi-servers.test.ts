import { describe, it, expect, vi } from "vitest";
import { OpenApiServersAudit } from "./openapi-servers";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { CheckStatus } from "#core/types";

// probeOpenApiServer gates every server URL with isSafeUrl, which performs a
// real DNS lookup. Stub it with an offline stand-in that still refuses
// non-HTTP schemes, unparseable URLs, loopback and private ranges.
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

function specWithServers(servers: unknown): string {
  return JSON.stringify({ openapi: "3.0.3", servers, paths: {} });
}

describe("OpenApiServersAudit", () => {
  const audit = new OpenApiServersAudit();

  it("passes when the first server URL is reachable", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(
        specWithServers([{ url: "https://example.com/api" }]),
        200,
      ),
    });
    ctx.fetch = async () => mockFetchResult("", 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("reachable");
  });

  it("warns when the server URL returns a 5xx status", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(
        specWithServers([{ url: "https://example.com/api" }]),
        200,
      ),
    });
    ctx.fetch = async () => mockFetchResult("", 503);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("HTTP 503");
  });

  // 401, 403, 404 and 405 are ordinary answers at an API root; no consumer
  // treats a bare GET on the base URL as a validity test.
  it("passes when the server URL answers with a 4xx status", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(
        specWithServers([{ url: "https://example.com/api" }]),
        200,
      ),
    });
    ctx.fetch = async () => mockFetchResult("", 404);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("HTTP 404");
  });

  it("warns when the server URL cannot be reached", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(
        specWithServers([{ url: "https://example.com/api" }]),
        200,
      ),
    });
    ctx.fetch = async () => {
      throw new Error("network");
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("could not be reached");
  });

  // Absent artifact, absent verdict: a site that publishes no OpenAPI
  // document has not written a bad `servers` array. This used to be a
  // high-priority `fail` on every site without an API.
  it("declines when there is no spec", async () => {
    const ctx = mockCheckContext([], {});
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("No readable OpenAPI document");
  });

  it("declines on a scan that read nothing", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  // OpenAPI 3.0 and 3.1 default an absent or empty `servers` array to `/`.
  // This used to fail; the omission is legal and the base URL is derivable.
  it("passes when there is no servers array, which defaults to /", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(
        JSON.stringify({ openapi: "3.0.3", paths: {} }),
        200,
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("No servers array (defaults to /)");
  });

  it("passes when the servers array is empty, which defaults to /", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(specWithServers([]), 200),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails when servers is not an array", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(
        specWithServers("https://example.com/api"),
        200,
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("servers is not an array");
  });

  it("fails when servers entries have no url", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(
        specWithServers([{ description: "no url" }]),
        200,
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("no entries with a url");
  });

  // A body that will not parse is a document this audit never read, so it is
  // the same absence. `openapi-exists` is the audit that reports a spec
  // advertised but unreadable, and it reports it once.
  it("declines when openapi.json contains invalid JSON", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult("invalid json {{{", 200),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });
  function ctxWithServers(servers: unknown, status = 200) {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(specWithServers(servers), 200),
    });
    const seen: string[] = [];
    ctx.fetch = async ({ url }) => {
      seen.push(url);
      return mockFetchResult("", status);
    };
    return { ctx, seen };
  }

  it("passes on 499 and warns on 500 (status boundary)", async () => {
    for (const status of [400, 401, 403, 405, 499]) {
      const ok = ctxWithServers([{ url: "https://example.test/api" }], status);
      expect((await audit.audit(ok.ctx)).status).toBe(CheckStatus.Pass);
    }
    const bad = ctxWithServers([{ url: "https://example.test/api" }], 500);
    const result = await audit.audit(bad.ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("https://example.test/api -> HTTP 500");
  });

  it("passes on a 2xx at the lower boundary and on a redirect", async () => {
    for (const status of [200, 204, 301]) {
      const { ctx } = ctxWithServers(
        [{ url: "https://example.test/" }],
        status,
      );
      expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
    }
  });

  it("probes only the first entry with a url, skipping entries without one", async () => {
    const { ctx, seen } = ctxWithServers([
      { description: "no url" },
      "not an object",
      { url: "" },
      { url: "https://first.example.test/v1" },
      { url: "https://second.example.test/v1" },
    ]);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(seen).toEqual(["https://first.example.test/v1"]);
  });

  it("fails on servers that is null, an object or a string", async () => {
    for (const servers of [
      null,
      { url: "https://example.test" },
      "https://example.test",
    ]) {
      const { ctx } = ctxWithServers(servers);
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toBe("servers is not an array");
    }
  });

  it("fails when every url is a non-string", async () => {
    const { ctx } = ctxWithServers([{ url: 42 }, { url: null }]);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("No url in servers entries");
  });

  // A relative url is legal OpenAPI: it resolves against the document's
  // location, which was just read. It cannot be fetched literally.
  it("passes without fetching on a relative server url", async () => {
    const { ctx, seen } = ctxWithServers([{ url: "/api" }]);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("/api -> relative, not probed");
    expect(seen).toEqual([]);
  });

  // A templated url needs its `variables` defaults filled in first; probing
  // the braces literally tests nothing.
  it("passes without fetching on a templated server url", async () => {
    const { ctx, seen } = ctxWithServers([
      { url: "https://{region}.api.example.com/v1" },
    ]);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe(
      "https://{region}.api.example.com/v1 -> templated, not probed",
    );
    expect(seen).toEqual([]);
  });

  it("refuses a private server url without fetching it", async () => {
    const { ctx, seen } = ctxWithServers([
      { url: "http://127.0.0.1:8080/api" },
    ]);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(seen).toEqual([]);
  });

  it("declines a non-200 or HTML openapi.json", async () => {
    for (const file of [
      mockFetchResult(specWithServers([{ url: "https://example.test" }]), 404),
      mockFetchResult("<html><body>spa shell</body></html>", 200),
    ]) {
      const result = await audit.audit(
        mockCheckContext([], { "/openapi.json": file }),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
    }
  });
});
