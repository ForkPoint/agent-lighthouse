import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { CrawlDelayAudit } from "./crawl-delay";
import {
  attributableFixture,
  mockCheckContext,
  mockFetchResult,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { AuditResultSchema } from "#core/schemas";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";
import { weightForGrade } from "#core/scorer";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";

describe("CrawlDelayAudit", () => {
  const audit = new CrawlDelayAudit();

  // Absent artifact, absent verdict: a robots.txt without the directive has
  // nothing for this audit to judge, and must not read as a pass.
  it("is not applicable when no Crawl-delay directive is present", () => {
    const robots = "User-agent: *\nAllow: /";
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("no Crawl-delay");
  });

  it("passes when Crawl-delay is reasonable (<= 10s)", () => {
    const robots = "User-agent: *\nCrawl-delay: 5\nAllow: /";
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("reasonable");
    expect(result.message).toContain("5s");
  });

  it("fails when Crawl-delay is excessive (> 10s)", () => {
    const robots = "User-agent: *\nCrawl-delay: 30\nAllow: /";
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Excessive Crawl-delay");
    expect(result.message).toContain("30s");
  });

  // Google, Amazonbot and Applebot document that they ignore Crawl-delay, so a
  // large value addressed only to them costs the site nothing.
  it("is not applicable when only ignoring crawlers carry a Crawl-delay", () => {
    const robots = [
      "User-agent: Googlebot",
      "Crawl-delay: 30",
      "",
      "User-agent: Amazonbot",
      "Crawl-delay: 60",
      "",
      "User-agent: Applebot",
      "Crawl-delay: 20",
      "",
      "User-agent: *",
      "Allow: /",
    ].join("\n");
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("Bingbot does not read");
  });

  it("judges only the groups Bingbot reads", () => {
    const robots = [
      "User-agent: Googlebot",
      "Crawl-delay: 30",
      "",
      "User-agent: ClaudeBot",
      "Crawl-delay: 60",
      "",
      "User-agent: bingbot",
      "Crawl-delay: 2",
    ].join("\n");
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("bingbot: 2s");
    expect(result.message).not.toContain("Googlebot");
    expect(result.message).not.toContain("ClaudeBot");
  });

  // Scored at grade B on Bing's documented cost. Anthropic's crawlers, CCBot
  // and YouBot honour Crawl-delay, but no source says a long delay costs the
  // site anything with them, so a long delay in their groups is not judged.
  it.each(["ClaudeBot", "CCBot", "YouBot", "notgoogle"])(
    "does not judge a long delay in a %s group",
    (token) => {
      const robots = [`User-agent: ${token}`, "Crawl-delay: 60"].join("\n");
      const result = audit.audit(
        mockCheckContext([], { "/robots.txt": mockFetchResult(robots, 200) }),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.found).toContain(`${token}: 60s`);
    },
  );

  it.each(["bingbot", "msnbot", "Bingbot/2.0"])(
    "fails a long delay in a %s group",
    (token) => {
      const robots = [`User-agent: ${token}`, "Crawl-delay: 30"].join("\n");
      const result = audit.audit(
        mockCheckContext([], { "/robots.txt": mockFetchResult(robots, 200) }),
      );
      expect(result.status).toBe(CheckStatus.Fail);
    },
  );

  it("is scored at grade B", () => {
    expect(CrawlDelayAudit.meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(CrawlDelayAudit.meta.tier).toBe(AuditTier.Scored);
    expect(CrawlDelayAudit.meta.weight).toBe(
      weightForGrade(EvidenceGrade.B, AuditTier.Scored),
    );
  });

  // Google's crawlers document that they ignore Crawl-delay, and Bingbot does
  // not read their groups.
  it.each([
    "AdsBot-Google",
    "AdsBot-Google-Mobile",
    "AdsBot-Google-Mobile-Apps",
    "Storebot-Google",
    "GoogleOther",
    "Google-Extended",
  ])("does not judge the Google crawler token %s", (token) => {
    const robots = [`User-agent: ${token}`, "Crawl-delay: 30"].join("\n");
    const result = audit.audit(
      mockCheckContext([], { "/robots.txt": mockFetchResult(robots, 200) }),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("states no unsourced indexing-delay claim", () => {
    const robots = "User-agent: *\nCrawl-delay: 30";
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(JSON.stringify(result)).not.toMatch(/days or weeks/);
    expect(JSON.stringify(CrawlDelayAudit.meta)).not.toMatch(/days or weeks/);
  });

  // A missing robots.txt is not a defect for this audit: Crawl-delay is not
  // part of RFC 9309, so there is no value to judge.
  it("is not applicable when robots.txt is missing", () => {
    const ctx = mockCheckContext([], {});
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No robots.txt found");
  });

  it("is not applicable on a scan that read nothing", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    // A Crawl-delay gives the reached audit something to judge.
    rootFiles["/robots.txt"] = mockFetchResult(
      "User-agent: *\nCrawl-delay: 5\nAllow: /\n",
      200,
      "text/plain",
    );
    const instance = new CrawlDelayAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      CrawlDelayAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === CrawlDelayAudit.meta.id)?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
});

// Edge cases added in the evidence and test pass.
describe("CrawlDelayAudit edge cases", () => {
  const audit = new CrawlDelayAudit();
  const ctxFor = (body: string, status = 200) =>
    mockCheckContext([], { "/robots.txt": mockFetchResult(body, status) });

  it("passes at exactly the 10-second line", () => {
    const result = audit.audit(ctxFor("User-agent: *\nCrawl-delay: 10\n"));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("Crawl-delays: *: 10s");
  });

  it("fails just above the 10-second line", () => {
    const result = audit.audit(ctxFor("User-agent: *\nCrawl-delay: 10.5\n"));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("Excessive delays: *: 10.5s");
  });

  it("names every excessive group in the fail", () => {
    const result = audit.audit(
      ctxFor(
        "User-agent: bingbot\nCrawl-delay: 60\n\nUser-agent: *\nCrawl-delay: 20\n",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("bingbot: 60s");
    expect(result.found).toContain("*: 20s");
  });

  it("passes when the only excessive delay is for an ignoring crawler", () => {
    const result = audit.audit(
      ctxFor(
        "User-agent: Googlebot\nCrawl-delay: 60\n\nUser-agent: *\nCrawl-delay: 2\n",
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("Crawl-delays: *: 2s");
  });

  it("is not applicable on a non-numeric Crawl-delay", () => {
    const result = audit.audit(ctxFor("User-agent: *\nCrawl-delay: soon\n"));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("is not applicable on an empty 200 or a 5xx robots.txt", () => {
    expect(audit.audit(ctxFor("")).status).toBe(CheckStatus.NotApplicable);
    expect(
      audit.audit(ctxFor("User-agent: *\nCrawl-delay: 60", 503)).status,
    ).toBe(CheckStatus.NotApplicable);
  });

  it("does not throw on a huge or binary robots.txt", () => {
    expect(() =>
      audit.audit(ctxFor("Crawl-delay: 1\n".repeat(60_000))),
    ).not.toThrow();
    expect(() =>
      audit.audit(ctxFor("\u0000\uFFFD:::\nCrawl-delay: \u0001")),
    ).not.toThrow();
  });

  it("returns results that satisfy the result schema", () => {
    for (const body of [
      "User-agent: *\nCrawl-delay: 5",
      "User-agent: *\nCrawl-delay: 50",
    ]) {
      expect(() =>
        AuditResultSchema.parse(audit.audit(ctxFor(body))),
      ).not.toThrow();
    }
  });
});
