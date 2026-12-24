import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { ServerResponsivenessAudit } from "./server-responsiveness";
import {
  attributableFixture,
  mockCheckContext,
  mockPageContext,
  shellSiteContext,
  unreachedSiteContext,
  walledSiteContext,
} from "#core/__tests__/test-utils";
import type { PageContext } from "#core/check-context";
import { CheckPriority, CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

/** A page whose fetch recorded `ttfb` milliseconds to first byte. */
function timedPage(ttfb: number, path = "/"): PageContext {
  const page = mockPageContext(
    `https://example.com${path}`,
    "<html><body>ok</body></html>",
    1,
  );
  page.fetchResult.ttfbMs = ttfb;
  page.fetchResult.totalMs = ttfb;
  return page;
}

/** A page whose fetch failed: the fetcher reports ttfbMs = the full timeout. */
function failedPage(path = "/down"): PageContext {
  const page = timedPage(10_000, path);
  page.fetchResult.status = 0;
  page.fetchResult.error = "ECONNRESET";
  return page;
}

const run = (...pages: PageContext[]) =>
  new ServerResponsivenessAudit().audit(mockCheckContext(pages));

describe("ServerResponsivenessAudit", () => {
  describe("when there is nothing to measure", () => {
    it("is not applicable when no pages were scanned", () => {
      expect(run().status).toBe(CheckStatus.NotApplicable);
    });

    it("is not applicable when the scan was blocked by a WAF", () => {
      const ctx = mockCheckContext([timedPage(5000)]);
      ctx.wafProtection = {
        isBlocked: true,
        name: "Cloudflare",
        reason: "challenge",
      };
      const result = new ServerResponsivenessAudit().audit(ctx);
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.message).toContain("Cloudflare");
    });

    it("is not applicable when every fetch failed", () => {
      const result = run(failedPage("/a"), failedPage("/b"));
      expect(result.status).toBe(CheckStatus.NotApplicable);
    });
  });

  describe("median, not a single sample", () => {
    it("passes when the median is fast even though one page is very slow", () => {
      const result = run(
        timedPage(120, "/a"),
        timedPage(140, "/b"),
        timedPage(5000, "/c"),
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("140ms");
    });

    it("does not let a slow average drag a fast median down", () => {
      const result = run(
        timedPage(100, "/a"),
        timedPage(100, "/b"),
        timedPage(9000, "/c"),
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("excludes failed fetches from the sample instead of charging them the timeout", () => {
      const result = run(
        timedPage(150, "/a"),
        timedPage(160, "/b"),
        failedPage("/c"),
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("1 page(s) could not be measured");
    });

    it("averages the two middle samples on an even count", () => {
      const result = run(timedPage(100, "/a"), timedPage(300, "/b"));
      expect(result.found).toContain("200ms");
    });
  });

  describe("banded verdict", () => {
    it("passes at exactly the fast threshold", () => {
      expect(run(timedPage(800)).status).toBe(CheckStatus.Pass);
    });

    it("warns just above the fast threshold", () => {
      const result = run(timedPage(801));
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.priority).toBe(CheckPriority.Medium);
    });

    it("warns at exactly the slow threshold", () => {
      expect(run(timedPage(2500)).status).toBe(CheckStatus.Warn);
    });

    it("fails above the slow threshold", () => {
      const result = run(timedPage(2501));
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.priority).toBe(CheckPriority.High);
    });

    it("no longer fails on a single page above 1800ms with a fast median", () => {
      const result = run(
        timedPage(200, "/a"),
        timedPage(210, "/b"),
        timedPage(1900, "/c"),
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });
  });

  it("discloses that the figure includes connection setup from the scanner location", () => {
    const result = run(timedPage(200));
    expect(result.found).toContain("connection setup");
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new ServerResponsivenessAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      ServerResponsivenessAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === ServerResponsivenessAudit.meta.id)
        ?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
  // Ordering: a walled scan gets the reason it could not be measured, which
  // names the wall. A guard above that branch would replace it with the
  // generic attribution message and lose the wall.
  it("names the wall as the reason it could not measure a walled scan", () => {
    const result = new ServerResponsivenessAudit().audit(walledSiteContext());
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("could not be measured");
    expect(result.message).toContain("Cloudflare");
  });

  // `requires` deliberately omits `rendered-body`: TTFB is measured from the
  // response, and a shell answers as fast or as slow as anything else.
  it("still judges a page that served no readable text", async () => {
    const result = new ServerResponsivenessAudit().audit(shellSiteContext());
    expect(result.status).not.toBe(CheckStatus.NotApplicable);
  });
});

describe("ServerResponsivenessAudit sample handling and hostile input", () => {
  it("excludes a status-0 fetch even without an error string", () => {
    const zero = timedPage(9_000, "/zero");
    zero.fetchResult.status = 0;
    const result = run(timedPage(200, "/a"), zero);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("1 page(s) could not be measured");
  });

  it("measures non-200 responses: an error page is still a server answer", () => {
    const page = timedPage(3_000, "/missing");
    page.fetchResult.status = 404;
    expect(run(page).status).toBe(CheckStatus.Fail);
  });

  it("points a fail at the slowest page and parses through the schema", () => {
    const result = run(
      timedPage(2_600, "/a"),
      timedPage(9_000, "/slowest"),
      timedPage(3_000, "/c"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.priority).toBe(CheckPriority.High);
    expect(result.pageUrl).toBe("https://example.com/slowest");
    expect(result.found).toContain("slowest 9000ms, 3 over 2500ms");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("warns at medium priority inside the band and parses through the schema", () => {
    const result = run(timedPage(1_200));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.priority).toBe(CheckPriority.Medium);
    expect(result.message).toContain("above the 800ms target");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("rounds a fractional median", () => {
    const result = run(timedPage(800.4, "/a"));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("800ms");
  });

  it("does not throw on a very large sample", () => {
    const pages = Array.from({ length: 500 }, (_, i) =>
      timedPage(i * 10, `/p${i}`),
    );
    expect(() => run(...pages)).not.toThrow();
    expect(run(...pages).message).toContain("2495ms");
  });
});
