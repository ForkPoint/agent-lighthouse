import { describe, it, expect, vi } from "vitest";
import { CorsApiRoutesAudit } from "./cors-api-routes";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import {
  AuditTier,
  CheckPriority,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
  HttpMethod,
} from "#core/types";

// isSafeUrl performs a real DNS lookup before the audit probes a `servers[].url`
// it read out of a site-controlled document. Stub it with an offline stand-in
// that still blocks loopback and private ranges, so the refusal test proves the
// gate rather than the mock.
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

function spec(doc: Record<string, unknown>): FetchResult {
  return mockFetchResult(JSON.stringify(doc), 200, "application/json");
}

const simpleSpec = spec({
  openapi: "3.1.0",
  info: { title: "API", version: "1" },
  servers: [{ url: "https://example.com/api" }],
  paths: { "/products": { get: {} } },
});

/** A fetch stub that records every probed URL and answers with the given ACAO. */
function corsFetch(acao?: string, status = 204) {
  const seen: string[] = [];
  const fetch = async (options: FetchOptions): Promise<FetchResult> => {
    seen.push(`${options.method ?? "GET"} ${options.url}`);
    const r = mockFetchResult("", status);
    if (acao !== undefined) r.headers["access-control-allow-origin"] = acao;
    return r;
  };
  return { fetch, seen };
}

describe("CorsApiRoutesAudit", () => {
  const audit = new CorsApiRoutesAudit();

  it("returns na on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  describe("applicability — no API surface, nothing to say", () => {
    // Every ordinary content site used to lose half a point on an API check
    // that did not apply to it.
    it("is na when no OpenAPI document is published", async () => {
      const result = await audit.audit(mockCheckContext([], {}));
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.status).not.toBe(CheckStatus.Warn);
    });

    it("is na when /openapi.json is an SPA HTML soft-404", async () => {
      const ctx = mockCheckContext([], {
        "/openapi.json": mockFetchResult(
          "<!doctype html><html></html>",
          200,
          "text/html",
        ),
      });
      expect((await audit.audit(ctx)).status).toBe(CheckStatus.NotApplicable);
    });

    it("is na when /openapi.json is served but is not an OpenAPI document", async () => {
      const ctx = mockCheckContext([], {
        "/openapi.json": mockFetchResult(
          '{"hello":1}',
          200,
          "application/json",
        ),
      });
      expect((await audit.audit(ctx)).status).toBe(CheckStatus.NotApplicable);
    });

    it("is na when /openapi.json is not valid JSON", async () => {
      const ctx = mockCheckContext([], {
        "/openapi.json": mockFetchResult(
          '{"openapi": "3.1.0",',
          200,
          "application/json",
        ),
      });
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.found).toBe("No OpenAPI document at /openapi.json");
    });

    it("is na when /openapi.json is a JSON array", async () => {
      const ctx = mockCheckContext([], {
        "/openapi.json": mockFetchResult("[]", 200, "application/json"),
      });
      expect((await audit.audit(ctx)).status).toBe(CheckStatus.NotApplicable);
    });

    it("is na when no declared server resolves to a URL", async () => {
      const { fetch, seen } = corsFetch("*");
      const ctx = mockCheckContext([], {
        "/openapi.json": spec({
          openapi: "3.1.0",
          servers: [{ url: "http://[bad" }],
          paths: { "/ping": { get: {} } },
        }),
      });
      ctx.fetch = fetch;
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.found).toBe(
        "No resolvable endpoint in the OpenAPI document",
      );
      expect(seen).toHaveLength(0);
    });

    // The dead gate arm: /swagger.json is not in the orchestrator's
    // rootFilePaths, so ctx.rootFiles['/swagger.json'] was always undefined.
    it("does not reference /swagger.json at all", () => {
      expect(JSON.stringify(CorsApiRoutesAudit.meta)).not.toContain(
        "swagger.json",
      );
    });

    it("never returns fail", async () => {
      const { fetch } = corsFetch(undefined);
      const ctx = mockCheckContext([], { "/openapi.json": simpleSpec });
      ctx.fetch = fetch;
      expect((await audit.audit(ctx)).status).not.toBe(CheckStatus.Fail);
    });
  });

  describe("spec-driven probing", () => {
    it("probes the declared server and path, not a hardcoded /api/", async () => {
      const { fetch, seen } = corsFetch("*");
      const ctx = mockCheckContext([], {
        "/openapi.json": spec({
          openapi: "3.1.0",
          servers: [{ url: "https://api.example.com/v1" }],
          paths: { "/products": { get: {} } },
        }),
      });
      ctx.fetch = fetch;
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(seen.join(" ")).toContain("https://api.example.com/v1/products");
      expect(seen.join(" ")).not.toContain("https://example.com/api/");
    });

    it("resolves a relative server url against the site base", async () => {
      const { fetch, seen } = corsFetch("*");
      const ctx = mockCheckContext([], {
        "/openapi.json": spec({
          openapi: "3.1.0",
          servers: [{ url: "/v2" }],
          paths: { "/orders": { get: {} } },
        }),
      });
      ctx.fetch = fetch;
      await audit.audit(ctx);
      expect(seen.join(" ")).toContain("https://example.com/v2/orders");
    });

    it("defaults to the site root when the spec declares no servers", async () => {
      const { fetch, seen } = corsFetch("*");
      const ctx = mockCheckContext([], {
        "/openapi.json": spec({
          openapi: "3.1.0",
          paths: { "/ping": { get: {} } },
        }),
      });
      ctx.fetch = fetch;
      await audit.audit(ctx);
      expect(seen.join(" ")).toContain("https://example.com/ping");
    });

    it("skips templated paths and probes a concrete one", async () => {
      const { fetch, seen } = corsFetch("*");
      const ctx = mockCheckContext([], {
        "/openapi.json": spec({
          openapi: "3.1.0",
          servers: [{ url: "https://example.com/api" }],
          paths: { "/products/{id}": { get: {} }, "/products": { get: {} } },
        }),
      });
      ctx.fetch = fetch;
      await audit.audit(ctx);
      expect(seen).toContain("OPTIONS https://example.com/api/products");
      expect(seen.join(" ")).not.toContain("{id}");
    });

    it("substitutes server variable defaults", async () => {
      const { fetch, seen } = corsFetch("*");
      const ctx = mockCheckContext([], {
        "/openapi.json": spec({
          openapi: "3.1.0",
          servers: [
            {
              url: "https://{region}.example.com/v1",
              variables: { region: { default: "eu" } },
            },
          ],
          paths: { "/ping": { get: {} } },
        }),
      });
      ctx.fetch = fetch;
      await audit.audit(ctx);
      expect(seen.join(" ")).toContain("https://eu.example.com/v1/ping");
    });

    it("drops a server template whose variable has no string default", async () => {
      const { fetch, seen } = corsFetch("*");
      const ctx = mockCheckContext([], {
        "/openapi.json": spec({
          openapi: "3.1.0",
          servers: [
            {
              url: "https://{region}.example.com/v1",
              variables: { region: { enum: ["eu", "us"] } },
            },
            { url: "https://{zone}.example.com/v1", variables: { zone: "eu" } },
            { url: "https://{tenant}.example.com/v1" },
          ],
          paths: { "/ping": { get: {} } },
        }),
      });
      ctx.fetch = fetch;
      await audit.audit(ctx);
      // Every server is unresolvable, so the OpenAPI default of "/" applies.
      expect(seen.join(" ")).not.toContain("{");
      expect(seen).toContain("OPTIONS https://example.com/ping");
    });

    it("ignores a server entry with no url", async () => {
      const { fetch, seen } = corsFetch("*");
      const ctx = mockCheckContext([], {
        "/openapi.json": spec({
          openapi: "3.1.0",
          servers: [{ description: "no url" }, { url: 42 }],
          paths: { "/ping": { get: {} } },
        }),
      });
      ctx.fetch = fetch;
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(seen).toContain("OPTIONS https://example.com/ping");
    });

    it("probes the server base itself when every path is templated", async () => {
      const { fetch, seen } = corsFetch("*");
      const ctx = mockCheckContext([], {
        "/openapi.json": spec({
          openapi: "3.1.0",
          servers: [{ url: "https://api.example.com/v1" }],
          paths: { "/products/{id}": { get: {} } },
        }),
      });
      ctx.fetch = fetch;
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(seen).toContain("OPTIONS https://api.example.com/v1");
      expect(seen.join(" ")).not.toContain("{id}");
    });

    it("probes a URL declared by two servers only once", async () => {
      const { fetch, seen } = corsFetch(undefined);
      const ctx = mockCheckContext([], {
        "/openapi.json": spec({
          openapi: "3.1.0",
          servers: [
            { url: "https://example.com/api" },
            { url: "https://example.com/api/" },
          ],
          paths: { "/products": { get: {} } },
        }),
      });
      ctx.fetch = fetch;
      const result = await audit.audit(ctx);
      expect(
        seen.filter((s) => s === "OPTIONS https://example.com/api/products"),
      ).toHaveLength(1);
      expect(result.found).toContain("1 of 1 endpoint(s) answered");
    });

    it("sends OPTIONS first and falls back to GET when the preflight carries no ACAO", async () => {
      const seen: string[] = [];
      const ctx = mockCheckContext([], { "/openapi.json": simpleSpec });
      ctx.fetch = async (options) => {
        seen.push(options.method ?? "GET");
        const r = mockFetchResult("", 204);
        if (options.method === HttpMethod.Get)
          r.headers["access-control-allow-origin"] = "*";
        return r;
      };
      const result = await audit.audit(ctx);
      expect(seen).toContain("OPTIONS");
      expect(seen).toContain("GET");
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("sends Origin and Access-Control-Request-Method on the preflight, and Origin on the GET", async () => {
      const seen: FetchOptions[] = [];
      const ctx = mockCheckContext([], { "/openapi.json": simpleSpec });
      ctx.fetch = async (options) => {
        seen.push(options);
        return mockFetchResult("", 204);
      };
      await audit.audit(ctx);
      const preflight = seen.find((o) => o.method === HttpMethod.Options);
      const get = seen.find((o) => o.method === HttpMethod.Get);
      expect(preflight?.headers?.["Origin"]).toMatch(/^https:\/\//);
      expect(preflight?.headers?.["Access-Control-Request-Method"]).toBe("GET");
      expect(get?.headers?.["Origin"]).toMatch(/^https:\/\//);
    });

    it("passes an API that emits ACAO only when Origin is present", async () => {
      const ctx = mockCheckContext([], { "/openapi.json": simpleSpec });
      ctx.fetch = async (options) => {
        const r = mockFetchResult("", 204);
        if (options.headers?.["Origin"])
          r.headers["access-control-allow-origin"] = "*";
        return r;
      };
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("refuses to probe a private-address server url", async () => {
      const { fetch, seen } = corsFetch("*");
      const ctx = mockCheckContext([], {
        "/openapi.json": spec({
          openapi: "3.1.0",
          servers: [{ url: "http://192.168.1.10/internal" }],
          paths: { "/ping": { get: {} } },
        }),
      });
      ctx.fetch = fetch;
      const result = await audit.audit(ctx);
      expect(seen).toHaveLength(0);
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("not safe to probe");
    });

    it("warns when every probe throws", async () => {
      const ctx = mockCheckContext([], { "/openapi.json": simpleSpec });
      ctx.fetch = async () => {
        throw new Error("network");
      };
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("could not be reached");
    });
  });

  describe("an ACAO that actually admits a third-party origin", () => {
    it("passes on a wildcard", async () => {
      const { fetch } = corsFetch("*");
      const ctx = mockCheckContext([], { "/openapi.json": simpleSpec });
      ctx.fetch = fetch;
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("*");
    });

    // The old test asserted this passes. A single named origin admits that
    // origin and nothing else, so no agent sandbox matches it.
    it("warns on a narrow named origin", async () => {
      const { fetch } = corsFetch("https://trusted.example.com");
      const ctx = mockCheckContext([], { "/openapi.json": simpleSpec });
      ctx.fetch = fetch;
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("one named origin");
    });

    it("warns on a same-origin-only ACAO", async () => {
      const { fetch } = corsFetch("https://example.com");
      const ctx = mockCheckContext([], { "/openapi.json": simpleSpec });
      ctx.fetch = fetch;
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("own origin");
    });

    it("warns on an ACAO that is not a URL, quoting it as given", async () => {
      const { fetch } = corsFetch("null");
      const ctx = mockCheckContext([], { "/openapi.json": simpleSpec });
      ctx.fetch = fetch;
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("one named origin (null)");
      expect(result.found).toContain("access-control-allow-origin: null");
    });

    it("warns when no probed endpoint carries an ACAO", async () => {
      const { fetch } = corsFetch(undefined);
      const ctx = mockCheckContext([], { "/openapi.json": simpleSpec });
      ctx.fetch = fetch;
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.found).toContain("1 of 1 endpoint(s) answered");
      expect(result.found).toContain("none with Access-Control-Allow-Origin");
    });
  });

  // A finding that says "none of them" when half the probes never landed
  // describes a site that was never measured.
  describe("unreachable probes are not counted as answers", () => {
    it("names how many endpoints answered and how many did not", async () => {
      const { fetch } = corsFetch(undefined);
      const ctx = mockCheckContext([], {
        "/openapi.json": spec({
          openapi: "3.1.0",
          servers: [
            { url: "https://example.com/api" },
            { url: "http://192.168.1.10/internal" },
          ],
          paths: { "/products": { get: {} } },
        }),
      });
      ctx.fetch = fetch;
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.found).toContain("1 of 2 endpoint(s) answered");
      expect(result.found).toContain("1 unreachable");
    });
  });

  describe("meta contract", () => {
    const meta = CorsApiRoutesAudit.meta;

    it("is grade C, informative, weight 0", () => {
      expect(meta.id).toBe("agent-interfaces/cors-api-routes");
      expect(meta.evidenceGrade).toBe(EvidenceGrade.C);
      expect(meta.tier).toBe(AuditTier.Informative);
      expect(meta.weight).toBe(0);
      expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
    });

    // "Blocks all agentic workflows" is false: every server-side crawler and
    // MCP client is a non-browser HTTP client, unaffected by CORS.
    it("scopes the claim to browser-sandboxed agents", () => {
      const copy = JSON.stringify(meta);
      expect(copy).not.toContain("blocks all agentic workflows");
      // MCP clients may still be named — but only to say they are unaffected,
      // which is the correction, not the original claim.
      expect(copy).toContain("MCP clients are not browsers");
      expect(copy).toContain("Apps SDK");
    });

    it("drops the priority to low", () => {
      expect(meta.defaultPriority).toBe(CheckPriority.Low);
    });
  });
  describe("boundaries and hostile input", () => {
    const threePaths = spec({
      openapi: "3.1.0",
      servers: [{ url: "https://example.com/api" }],
      paths: { "/a": { get: {} }, "/b": { get: {} }, "/c": { get: {} } },
    });

    it("probes at most two endpoints", async () => {
      const { fetch, seen } = corsFetch(undefined);
      const ctx = mockCheckContext([], { "/openapi.json": threePaths });
      ctx.fetch = fetch;
      const result = await audit.audit(ctx);
      expect(result.found).toBe(
        "2 of 2 endpoint(s) answered, none with Access-Control-Allow-Origin",
      );
      const urls = new Set(seen.map((line) => line.split(" ")[1]));
      expect([...urls]).toEqual([
        "https://example.com/api/a",
        "https://example.com/api/b",
      ]);
    });

    it("passes on a wildcard from the second endpoint beside a named origin on the first", async () => {
      const ctx = mockCheckContext([], { "/openapi.json": threePaths });
      ctx.fetch = async ({ url }) => {
        const r = mockFetchResult("", 204);
        r.headers["access-control-allow-origin"] = url.endsWith("/b")
          ? "*"
          : "https://partner.example.test";
        return r;
      };
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toBe(
        "https://example.com/api/b -> access-control-allow-origin: *",
      );
    });

    it("trims a padded wildcard and treats a blank header as absent", async () => {
      const padded = corsFetch("  *  ");
      const ctx = mockCheckContext([], { "/openapi.json": simpleSpec });
      ctx.fetch = padded.fetch;
      expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);

      const blank = corsFetch("   ");
      const ctx2 = mockCheckContext([], { "/openapi.json": simpleSpec });
      ctx2.fetch = blank.fetch;
      const result = await audit.audit(ctx2);
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.found).toContain("none with Access-Control-Allow-Origin");
    });

    it("reads the header on a non-2xx answer", async () => {
      const { fetch } = corsFetch("*", 401);
      const ctx = mockCheckContext([], { "/openapi.json": simpleSpec });
      ctx.fetch = fetch;
      expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
    });

    it("reports unreachable when one target is refused and the other throws", async () => {
      const ctx = mockCheckContext([], {
        "/openapi.json": spec({
          openapi: "3.1.0",
          servers: [
            { url: "http://10.0.0.5/api" },
            { url: "https://example.com/api" },
          ],
          paths: {},
        }),
      });
      ctx.fetch = async () => {
        throw new Error("ECONNRESET");
      };
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("could not be reached");
      expect(result.found).toBe("http://10.0.0.5/api -> unreachable");
    });

    it("accepts a Swagger 2.0 version key", async () => {
      const { fetch } = corsFetch("*");
      const ctx = mockCheckContext([], {
        "/openapi.json": spec({ swagger: "2.0", paths: { "/x": { get: {} } } }),
      });
      ctx.fetch = fetch;
      expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
    });

    it("is na on a non-200, a blank body or a non-string version", async () => {
      for (const file of [
        mockFetchResult(
          JSON.stringify({ openapi: "3.1.0", paths: {} }),
          404,
          "application/json",
        ),
        mockFetchResult("   ", 200, "application/json"),
        spec({ openapi: 3, paths: {} }),
        spec({ openapi: "3.1.0", paths: [] }),
      ]) {
        const result = await audit.audit(
          mockCheckContext([], { "/openapi.json": file }),
        );
        expect(result.status).toBe(CheckStatus.NotApplicable);
      }
    });

    it("ignores a non-array servers value and falls back to the site root", async () => {
      const { fetch, seen } = corsFetch("*");
      const ctx = mockCheckContext([], {
        "/openapi.json": spec({
          openapi: "3.1.0",
          servers: { url: "https://elsewhere.example.test" },
          paths: { "/x": { get: {} } },
        }),
      });
      ctx.fetch = fetch;
      expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
      expect(seen[0]).toBe("OPTIONS https://example.com/x");
    });
  });
});
