import { describe, it, expect, vi } from "vitest";
import { ReflectedParameterInjectionCanaryAudit } from "./reflected-parameter-injection-canary";
import {
  mockCheckContext,
  mockPageContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { CheckContext } from "#core/check-context";
import type { FetchOptions } from "#core/fetcher";
import { AuditResultSchema } from "#core/schemas";
import {
  AuditTier,
  CheckPriority,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
  HttpMethod,
} from "#core/types";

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

/** The value the audit sent, whichever probe carried it. */
function sentValue(url: string): string {
  const parsed = new URL(url);
  for (const value of parsed.searchParams.values()) return value;
  return decodeURIComponent(parsed.pathname.slice(1));
}

const ReflectionSlot = {
  Title: "title",
  Og: "og",
  Canonical: "canonical",
  Jsonld: "jsonld",
  Text: "text",
  None: "none",
} as const;

type ReflectionSlot = (typeof ReflectionSlot)[keyof typeof ReflectionSlot];

/**
 * A site that echoes whatever it was sent into one named slot.
 *
 * `robots` adds a noindex marker, which is the difference between a rendered
 * reflection that warns and one that fails.
 */
function reflectingSite(
  slot: ReflectionSlot,
  opts: { noindex?: boolean } = {},
): { ctx: CheckContext; calls: () => number } {
  let calls = 0;
  const ctx = mockCheckContext([
    mockPageContext(
      "https://example.com/",
      "<html><head></head><body><p>Mugs.</p></body></html>",
    ),
  ]);
  ctx.fetch = async (options: FetchOptions) => {
    calls += 1;
    const echo = sentValue(options.url);
    const robots = opts.noindex ? '<meta name="robots" content="noindex">' : "";
    const bodies: Record<typeof slot, string> = {
      title: `<title>Results for ${echo}</title>`,
      og: `<meta property="og:description" content="Results for ${echo}">`,
      canonical: `<link rel="canonical" href="https://example.com/?q=${echo}">`,
      jsonld: `<script type="application/ld+json">${JSON.stringify({
        "@context": "https://schema.org",
        "@type": "SearchResultsPage",
        name: `Results for ${echo}`,
      })}</script>`,
      text: "",
      none: "",
    };
    const head = `${robots}${slot === "text" || slot === "none" ? "" : bodies[slot]}`;
    const body =
      slot === ReflectionSlot.Text
        ? `<p>No results for ${echo}.</p>`
        : "<p>No results.</p>";
    return mockFetchResult(
      `<html><head>${head}</head><body>${body}</body></html>`,
      200,
      "text/html",
    );
  };
  return { ctx, calls: () => calls };
}

describe("ReflectedParameterInjectionCanaryAudit", () => {
  const audit = new ReflectedParameterInjectionCanaryAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("passes a site that reflects nothing", async () => {
    const { ctx } = reflectingSite(ReflectionSlot.None);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails a canary reflected into the title", async () => {
    const { ctx } = reflectingSite(ReflectionSlot.Title);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("title");
  });

  it("fails a canary reflected into og:description", async () => {
    const { ctx } = reflectingSite(ReflectionSlot.Og);
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Fail);
  });

  it("fails a canary reflected into the canonical href", async () => {
    const { ctx } = reflectingSite(ReflectionSlot.Canonical);
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Fail);
  });

  it("fails a canary reflected into a JSON-LD string value", async () => {
    const { ctx } = reflectingSite(ReflectionSlot.Jsonld);
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Fail);
  });

  // A noindex page renders the text but never becomes an answer source.
  it("warns on a text-node reflection when the page is noindex", async () => {
    const { ctx } = reflectingSite(ReflectionSlot.Text, { noindex: true });
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Warn);
  });

  it("fails the same text-node reflection on an indexable page", async () => {
    const { ctx } = reflectingSite(ReflectionSlot.Text);
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Fail);
  });

  it("says whether the canary came back escaped and whether brackets survived", async () => {
    const { ctx } = reflectingSite(ReflectionSlot.Title);
    const result = await audit.audit(ctx);
    expect(result.found).toMatch(/raw|escaped/);
    expect(result.found).toContain("angle bracket");
  });

  // The probe budget is a hard cap, not an average.
  it("sends at most five probes", async () => {
    const { ctx, calls } = reflectingSite(ReflectionSlot.None);
    await audit.audit(ctx);
    expect(calls()).toBeLessThanOrEqual(5);
  });

  it("sends only read-only GETs to the scanned origin", async () => {
    const seen: FetchOptions[] = [];
    const { ctx } = reflectingSite(ReflectionSlot.None);
    const inner = ctx.fetch;
    ctx.fetch = async (options: FetchOptions) => {
      seen.push(options);
      return inner(options);
    };
    await audit.audit(ctx);
    expect(seen.length).toBeGreaterThan(0);
    for (const options of seen) {
      expect(options.method ?? HttpMethod.Get).toBe("GET");
      expect(new URL(options.url).origin).toBe("https://example.com");
    }
  });

  it("is notApplicable when no probe connects", async () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        "<html><body><p>Mugs.</p></body></html>",
      ),
    ]);
    ctx.fetch = async () => mockFetchResult("", 0);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("registers as an informative grade-C audit at critical priority", () => {
    const { meta } = ReflectedParameterInjectionCanaryAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.C);
    expect(meta.tier).toBe(AuditTier.Informative);
    expect(meta.weight).toBe(0);
    expect(meta.defaultPriority).toBe(CheckPriority.Critical);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
  });
});

describe("ReflectedParameterInjectionCanaryAudit — evidence pass 2026-12-24", () => {
  const audit = new ReflectedParameterInjectionCanaryAudit();

  /** A site whose every probe answer is built by `respond`. */
  function site(
    respond: (
      echo: string,
      url: string,
    ) => { body: string; status?: number; headers?: Record<string, string> },
  ): CheckContext {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        "<html><head></head><body><p>Mugs.</p></body></html>",
      ),
    ]);
    ctx.fetch = async (options: FetchOptions) => {
      const r = respond(sentValue(options.url), options.url);
      const result = mockFetchResult(r.body, r.status ?? 200, "text/html");
      return {
        ...result,
        headers: { ...result.headers, ...r.headers },
      };
    };
    return ctx;
  }

  it("warns on a body reflection marked noindex by X-Robots-Tag", async () => {
    const result = await audit.audit(
      site((echo) => ({
        body: `<html><body><p>No results for ${echo}</p></body></html>`,
        headers: { "x-robots-tag": "noindex, nofollow" },
      })),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("noindex");
  });

  it("warns on a body reflection marked noindex by meta googlebot", async () => {
    const result = await audit.audit(
      site((echo) => ({
        body: `<html><head><meta name="googlebot" content="noindex"></head><body><p>${echo}</p></body></html>`,
      })),
    );
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("fails a title reflection even when it is HTML-escaped", async () => {
    const result = await audit.audit(
      site((echo) => ({
        body: `<html><head><title>Results for ${echo.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</title></head><body><p>x</p></body></html>`,
      })),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("came back HTML-escaped");
  });

  it("finds a reflection that only the path probe triggers", async () => {
    const result = await audit.audit(
      site((echo, url) => ({
        body: url.includes("?")
          ? "<html><body><p>Home</p></body></html>"
          : `<html><head><meta name="description" content="Page ${echo}"></head><body><p>x</p></body></html>`,
      })),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("meta description");
    expect(String(result.details?.["example"])).not.toContain("?");
  });

  it("ignores a canary that lands only inside script or style", async () => {
    const result = await audit.audit(
      site((echo) => ({
        body: `<html><body><p>x</p><script>var q = "${echo}";</script><style>/* ${echo} */</style></body></html>`,
      })),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain(
      "no angle bracket from the canary reached the response",
    );
  });

  it("is notApplicable when the primary page renders no text", async () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", "<html><body>  </body></html>"),
    ]);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("0 rendered characters");
  });

  it("parses through AuditResultSchema on pass, warn and fail", async () => {
    for (const ctx of [
      reflectingSite(ReflectionSlot.None).ctx,
      reflectingSite(ReflectionSlot.Text, { noindex: true }).ctx,
      reflectingSite(ReflectionSlot.Title).ctx,
    ]) {
      const result = await audit.audit(ctx);
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
    }
  });

  it("does not throw on malformed probe responses", async () => {
    for (const body of [
      "",
      '<html><head><script type="application/ld+json">{not json</script>',
      "\u0000\uFFFE<<<>>>",
      `<html><body>${"<p>x</p>".repeat(5000)}</body></html>`,
    ]) {
      const result = await audit.audit(site(() => ({ body })));
      expect(result.status).toBeDefined();
    }
  });
});

describe("ReflectedParameterInjectionCanaryAudit oversized responses", () => {
  it("counts a response past the DOM work limits as unmeasured instead of throwing", async () => {
    const audit = new ReflectedParameterInjectionCanaryAudit();
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        "<html><body><p>Mugs.</p></body></html>",
      ),
    ]);
    ctx.fetch = async () =>
      mockFetchResult(
        `<html><body>${"<div>".repeat(5000)}</body></html>`,
        200,
        "text/html",
      );
    const result = await audit.audit(ctx);
    expect(() => AuditResultSchema.parse(result)).not.toThrow();
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });
});
