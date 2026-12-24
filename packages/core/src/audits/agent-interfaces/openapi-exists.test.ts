import { describe, it, expect, vi } from "vitest";
import { OpenApiExistsAudit } from "./openapi-exists";
import {
  mockCheckContext,
  mockPageContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

// isSafeUrl performs a real DNS lookup before the audit follows an advertised
// <link>. Stub it with an offline stand-in that still blocks loopback and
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

const SPEC = JSON.stringify({
  openapi: "3.0.3",
  info: { title: "API" },
  paths: { "/x": {} },
});
const YAML_SPEC = "openapi: 3.0.3\ninfo:\n  title: API\npaths:\n  /x: {}\n";

const CATALOG = JSON.stringify({
  linkset: [
    {
      anchor: "https://example.com/api",
      "service-desc": [{ href: "https://example.com/openapi.json" }],
    },
  ],
});

const page = (head: string) =>
  mockPageContext(
    "https://example.com/",
    `<html><head>${head}</head><body></body></html>`,
  );

describe("OpenApiExistsAudit", () => {
  const audit = new OpenApiExistsAudit();

  // ── RFC 9727 /.well-known/api-catalog — the absorbed grade-B path ──

  it("passes on an RFC 9727 linkset at /.well-known/api-catalog", async () => {
    const ctx = mockCheckContext([], {
      "/.well-known/api-catalog": mockFetchResult(
        CATALOG,
        200,
        'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"',
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("api-catalog");
  });

  it("prefers the api-catalog over a root spec when both are present", async () => {
    const ctx = mockCheckContext([], {
      "/.well-known/api-catalog": mockFetchResult(
        CATALOG,
        200,
        "application/linkset+json",
      ),
      "/openapi.json": mockFetchResult(SPEC, 200, "application/json"),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("api-catalog");
  });

  it("rejects an HTML 200 at /.well-known/api-catalog and falls through", async () => {
    const ctx = mockCheckContext([], {
      "/.well-known/api-catalog": mockFetchResult(
        "<html><body>Page not found</body></html>",
        200,
        "text/html",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("rejects a JSON 200 at /.well-known/api-catalog that carries no linkset", async () => {
    const ctx = mockCheckContext([], {
      "/.well-known/api-catalog": mockFetchResult(
        JSON.stringify({ hello: 1 }),
        200,
        "application/json",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).not.toBe(CheckStatus.Pass);
  });

  // ── root OpenAPI document ───────────────────────────────────

  it("passes with a valid JSON spec at /openapi.json", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(SPEC, 200, "application/json"),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("/openapi.json");
  });

  it("names the string version when openapi is a malformed object", async () => {
    const spec = JSON.stringify({
      openapi: { major: 3 },
      swagger: "2.0",
      paths: { "/x": {} },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200, "application/json"),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("/openapi.json -> OpenAPI 2.0");
  });

  it("passes with a Swagger 2.0 document", async () => {
    const swagger = JSON.stringify({
      swagger: "2.0",
      info: {},
      paths: { "/x": {} },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(swagger, 200, "application/json"),
    });
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
  });

  it("warns when /openapi.json serves a JSON object that is not an OpenAPI document", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(
        JSON.stringify({ hello: 1 }),
        200,
        "application/json",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("not a valid OpenAPI");
  });

  it("passes with a YAML spec at /openapi.yaml", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.yaml": mockFetchResult(YAML_SPEC, 200, "application/yaml"),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("/openapi.yaml");
  });

  it('rejects an HTML soft-404 at /openapi.yaml that merely contains "openapi:"', async () => {
    const ctx = mockCheckContext([], {
      "/openapi.yaml": mockFetchResult(
        "<html><body><code>openapi: 3.0.3</code> is what we would serve</body></html>",
        200,
        "text/html",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("rejects a YAML body with no paths key", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.yaml": mockFetchResult("foo: bar\n", 200, "application/yaml"),
    });
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.NotApplicable);
  });

  // ── absorbed openapi-link (4.18): the head link is a hint, not a gate ──

  it('follows a <link rel="service-desc"> to a spec that is not at a probed root path', async () => {
    const ctx = mockCheckContext([
      page(
        '<link rel="service-desc" type="application/json" href="/api/v2/openapi.json">',
      ),
    ]);
    ctx.fetch = async () => mockFetchResult(SPEC, 200, "application/json");
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("/api/v2/openapi.json");
  });

  it("accepts a title-less alternate link matched on href", async () => {
    const ctx = mockCheckContext([
      page(
        '<link rel="alternate" type="application/json" href="/openapi.json">',
      ),
    ]);
    ctx.fetch = async () => mockFetchResult(SPEC, 200, "application/json");
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
  });

  it("accepts a YAML link and a charset-parameterised MIME type", async () => {
    const ctx = mockCheckContext([
      page(
        '<link rel="alternate" type="application/yaml; charset=utf-8" href="/spec/openapi.yaml">',
      ),
    ]);
    ctx.fetch = async () => mockFetchResult(YAML_SPEC, 200, "application/yaml");
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
  });

  it("accepts an alternate link typed application/vnd.oai.openapi whatever the href", async () => {
    const ctx = mockCheckContext([
      page(
        '<link rel="alternate" type="application/vnd.oai.openapi+json" href="/spec/api">',
      ),
    ]);
    ctx.fetch = async () => mockFetchResult(SPEC, 200, "application/json");
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
  });

  it("finds the link on a developer page rather than only the homepage", async () => {
    const ctx = mockCheckContext([
      page(""),
      mockPageContext(
        "https://example.com/developers",
        '<html><head><link rel="service-desc" href="/openapi.json"></head><body></body></html>',
        1,
      ),
    ]);
    ctx.fetch = async () => mockFetchResult(SPEC, 200, "application/json");
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
  });

  it("warns when an advertised spec URL does not resolve to a spec", async () => {
    const ctx = mockCheckContext([
      page(
        '<link rel="service-desc" type="application/json" href="/api/openapi.json">',
      ),
    ]);
    ctx.fetch = async () =>
      mockFetchResult("<html><body>404</body></html>", 404, "text/html");
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("advertised");
  });

  it("refuses to follow a link pointing at a private address, without fetching it", async () => {
    const ctx = mockCheckContext([
      page(
        '<link rel="service-desc" type="application/json" href="http://127.0.0.1:8080/openapi.json">',
      ),
    ]);
    let called = false;
    ctx.fetch = async () => {
      called = true;
      return mockFetchResult(SPEC, 200, "application/json");
    };
    const result = await audit.audit(ctx);
    expect(called).toBe(false);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("not safe to probe");
  });

  it("ignores an unrelated alternate link (RSS)", async () => {
    const ctx = mockCheckContext([
      page(
        '<link rel="alternate" type="application/rss+xml" href="/feed.xml">',
      ),
    ]);
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.NotApplicable);
  });

  // ── applicability and verifiability ─────────────────────────

  it("is not applicable to a site with no API surface at all", async () => {
    const ctx = mockCheckContext([page("")], {});
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No API surface");
  });

  it("warns rather than failing when a WAF blocked the scan", async () => {
    const ctx = mockCheckContext([page("")], {});
    ctx.wafProtection = {
      isBlocked: true,
      name: "Cloudflare",
      reason: "challenge",
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Cloudflare");
  });

  it("warns when /openapi.json is served but unparseable", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult("not json {{{", 200, "application/json"),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
  });
  // ── boundaries and hostile input ────────────────────────────

  it("counts linkset entries in the pass message", async () => {
    const two = JSON.stringify({ linkset: [{ anchor: "a" }, { anchor: "b" }] });
    const ctx = mockCheckContext([], {
      "/.well-known/api-catalog": mockFetchResult(
        two,
        200,
        "application/linkset+json",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("2 linkset entries");
  });

  it("rejects an api-catalog with an empty linkset, a non-array linkset or a non-JSON body", async () => {
    for (const body of [
      '{"linkset": []}',
      '{"linkset": {"anchor": "x"}}',
      "not json at all",
      "   ",
    ]) {
      const ctx = mockCheckContext([], {
        "/.well-known/api-catalog": mockFetchResult(
          body,
          200,
          "application/linkset+json",
        ),
      });
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.NotApplicable);
    }
  });

  it("ignores a non-200 api-catalog", async () => {
    const ctx = mockCheckContext([], {
      "/.well-known/api-catalog": mockFetchResult(
        CATALOG,
        404,
        "application/linkset+json",
      ),
    });
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.NotApplicable);
  });

  it("falls through an HTML /openapi.json to a valid /openapi.yaml", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult("<html></html>", 200, "text/html"),
      "/openapi.yaml": mockFetchResult(YAML_SPEC, 200, "application/yaml"),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("/openapi.yaml");
  });

  it("falls through a non-200 /openapi.json", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(SPEC, 500, "application/json"),
    });
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.NotApplicable);
  });

  it("warns on a version key that is not a string or a paths that is not an object", async () => {
    for (const doc of [
      { openapi: 3.1, paths: {} },
      { openapi: "3.1.0", paths: [] },
      { openapi: "3.1.0" },
      [],
    ]) {
      const ctx = mockCheckContext([], {
        "/openapi.json": mockFetchResult(
          JSON.stringify(doc),
          200,
          "application/json",
        ),
      });
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.found).toBe(
        "/openapi.json -> 200, not an OpenAPI document",
      );
    }
  });

  it("rejects YAML served as text/html", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.yaml": mockFetchResult(YAML_SPEC, 200, "text/html"),
    });
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.NotApplicable);
  });

  it("ignores an alternate link whose href looks like a spec but whose type is unrelated", async () => {
    const ctx = mockCheckContext([
      page('<link rel="alternate" type="text/html" href="/openapi.json">'),
    ]);
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.NotApplicable);
  });

  it("ignores a service-desc link with an empty href", async () => {
    const ctx = mockCheckContext([page('<link rel="service-desc" href="">')]);
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.NotApplicable);
  });

  it("resolves a relative href against the base URL and reports the page", async () => {
    const ctx = mockCheckContext([
      page('<link rel="service-desc" href="spec/openapi.json">'),
    ]);
    const seen: string[] = [];
    ctx.fetch = async ({ url }) => {
      seen.push(url);
      return mockFetchResult(SPEC, 200, "application/json");
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(seen).toEqual(["https://example.com/spec/openapi.json"]);
    expect(result.found).toBe(
      "<link> -> https://example.com/spec/openapi.json -> valid OpenAPI document",
    );
  });

  it("warns without throwing when following the link throws", async () => {
    const ctx = mockCheckContext([
      page('<link rel="service-desc" href="/broken/openapi.json">'),
    ]);
    ctx.fetch = async () => {
      throw new Error("socket hang up");
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("no valid OpenAPI document");
  });

  it("warns when the linked spec is served as HTML", async () => {
    const ctx = mockCheckContext([
      page('<link rel="service-desc" href="/openapi.json">'),
    ]);
    ctx.fetch = async () => mockFetchResult(SPEC, 200, "text/html");
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Warn);
  });

  it("refuses a non-HTTP link scheme", async () => {
    const ctx = mockCheckContext([
      page('<link rel="service-desc" href="ftp://example.test/openapi.json">'),
    ]);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("refused");
  });

  it("does not let a WAF block override a found document", async () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(SPEC, 200, "application/json"),
    });
    ctx.wafProtection = { isBlocked: true, name: "Edge", reason: "challenge" };
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
  });
});
