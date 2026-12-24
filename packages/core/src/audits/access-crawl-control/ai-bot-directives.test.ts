import { describe, it, expect } from "vitest";
import { AiBotDirectivesAudit } from "./ai-bot-directives";
import { weightForGrade } from "#core/scorer";
import { AuditResultSchema } from "#core/schemas";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import {
  AuditTier,
  CheckPriority,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
} from "#core/types";

const robots = (body: string) =>
  mockCheckContext([], { "/robots.txt": mockFetchResult(body, 200) });

describe("AiBotDirectivesAudit — meta", () => {
  it("is scored at the grade the merged dossier supports", () => {
    const { meta } = AiBotDirectivesAudit;
    expect(meta.id).toBe("access-crawl-control/ai-bot-directives");
    expect(meta.category).toBe("access-crawl-control");
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.weight).toBe(weightForGrade(EvidenceGrade.B, AuditTier.Scored));
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Ternary);
    expect(meta.dossier).toBe(
      "docs/evidence/audits/access-crawl-control/ai-bot-directives.md",
    );
  });
});

describe("AiBotDirectivesAudit — scoring (documented-active bots only)", () => {
  const audit = new AiBotDirectivesAudit();

  it("passes when every documented-active bot is explicitly allowed", () => {
    const result = audit.audit(
      robots("User-agent: YouBot\nAllow: /\n\nUser-agent: AI2Bot\nAllow: /"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.score).toBe(1);
  });

  // RFC 9309 §2.2.1: a bot with no group of its own obeys the catch-all, so
  // an open catch-all grants the same access a named group would.
  it("passes when documented-active bots are allowed through the catch-all group", () => {
    const result = audit.audit(robots("User-agent: *\nAllow: /"));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.score).toBe(1);
    expect(result.message).toContain("catch-all group applies");
  });

  it("is not applicable when robots.txt is missing", () => {
    const result = audit.audit(mockCheckContext([], {}));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain(
      "The scan recorded no response for robots.txt",
    );
  });

  it("is not applicable when robots.txt returns non-200", () => {
    const result = audit.audit(
      mockCheckContext([], { "/robots.txt": mockFetchResult("", 404) }),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("robots.txt returned HTTP 404");
  });

  it("is not applicable when /robots.txt serves an HTML error page", () => {
    const result = audit.audit(robots("<html><body>Not found</body></html>"));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("passes when one documented-active bot is named and the other inherits the catch-all", () => {
    const result = audit.audit(
      robots("User-agent: YouBot\nAllow: /\n\nUser-agent: *\nAllow: /"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("AI2Bot is named by no group");
  });

  it("still fails when its own group blocks YouBot under an open catch-all", () => {
    const result = audit.audit(
      robots("User-agent: YouBot\nDisallow: /\n\nUser-agent: *\nAllow: /"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("YouBot");
  });

  it("fails when a documented-active bot is blocked", () => {
    const result = audit.audit(
      robots("User-agent: YouBot\nDisallow: /\n\nUser-agent: AI2Bot\nAllow: /"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("YouBot");
  });

  it("fails when a blanket wildcard block sweeps up the documented-active bots", () => {
    const result = audit.audit(robots("User-agent: *\nDisallow: /"));
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("does not score on the informational bots — blocking them still passes", () => {
    const result = audit.audit(
      robots(
        [
          "User-agent: YouBot",
          "Allow: /",
          "",
          "User-agent: AI2Bot",
          "Allow: /",
          "",
          "User-agent: Bytespider",
          "Disallow: /",
          "",
          "User-agent: cohere-ai",
          "Disallow: /",
          "",
          "User-agent: Diffbot",
          "Disallow: /",
        ].join("\n"),
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.score).toBe(1);
  });

  it("does not score on the informational bots — allowing them cannot rescue a fail", () => {
    const result = audit.audit(
      robots(
        [
          "User-agent: Bytespider",
          "Allow: /",
          "",
          "User-agent: cohere-ai",
          "Allow: /",
          "",
          "User-agent: Diffbot",
          "Allow: /",
          "",
          "User-agent: AI2Bot",
          "Disallow: /",
        ].join("\n"),
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });
});

describe("AiBotDirectivesAudit — informational per-bot table", () => {
  const audit = new AiBotDirectivesAudit();

  it("reports every one of the five bots with its robots.txt stance", () => {
    const result = audit.audit(
      robots(
        [
          "User-agent: YouBot",
          "Allow: /",
          "",
          "User-agent: Bytespider",
          "Disallow: /",
          "",
          "User-agent: *",
          "Allow: /",
        ].join("\n"),
      ),
    );
    const found = result.found ?? "";
    for (const bot of [
      "YouBot",
      "AI2Bot",
      "Bytespider",
      "cohere-ai",
      "Diffbot",
    ]) {
      expect(found).toContain(bot);
    }
    expect(found).toContain("explicitly allowed");
    expect(found).toContain("blocked");
    expect(found).toContain("allowed by default");
  });

  it("marks the informational rows as not scored", () => {
    const result = audit.audit(robots("User-agent: *\nAllow: /"));
    const found = result.found ?? "";
    expect(found).toContain("informational");
    expect(found).toContain("scored");
  });

  it("matches user-agent tokens case-insensitively", () => {
    const result = audit.audit(
      robots("User-agent: youbot\nAllow: /\n\nUser-agent: ai2bot\nAllow: /"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });
});

describe("AiBotDirectivesAudit — message accuracy", () => {
  const audit = new AiBotDirectivesAudit();

  it("does not claim catch-all access when robots.txt has no catch-all group", () => {
    const result = audit.audit(robots("User-agent: Googlebot\nAllow: /\n"));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).not.toContain("catch-all group applies");
    expect(result.message).toContain("no catch-all group");
  });

  it("names the catch-all group when it is the rule that applies", () => {
    const result = audit.audit(robots("User-agent: *\nAllow: /\n"));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("RFC 9309");
  });

  it("does not headline an allowed site as needing attention", () => {
    const check = audit.toCheckResult(
      audit.audit(robots("User-agent: *\nAllow: /\n")),
    );
    expect(check.title).toBe(AiBotDirectivesAudit.meta.title);
    expect(check.title).not.toContain("explicit");
  });

  it("keeps the blocked-bot headline informative on the fail path", () => {
    const result = audit.audit(robots("User-agent: YouBot\nDisallow: /\n"));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.priority).toBe(CheckPriority.Medium);
    expect(result.message).toContain("blocked by robots.txt");
    expect(audit.toCheckResult(result).title).toBe(
      "A documented AI bot is blocked in robots.txt",
    );
  });
});

// Edge cases added in the evidence and test pass.
describe("AiBotDirectivesAudit edge cases", () => {
  const audit = new AiBotDirectivesAudit();
  const ctxFor = (body: string, status = 200) =>
    mockCheckContext([], { "/robots.txt": mockFetchResult(body, status) });

  it("fails naming both bots when both are blocked", () => {
    const result = audit.audit(
      ctxFor(
        "User-agent: YouBot\nDisallow: /\n\nUser-agent: AI2Bot\nDisallow: /",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("YouBot, AI2Bot are blocked");
  });

  it("fails when only AI2Bot is blocked", () => {
    const result = audit.audit(ctxFor("User-agent: AI2Bot\nDisallow: /"));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("AI2Bot is blocked");
    expect(result.message).not.toContain("YouBot");
  });

  it("passes on own groups for both bots without naming inheritance", () => {
    const result = audit.audit(
      ctxFor("User-agent: YouBot\nAllow: /\n\nUser-agent: AI2Bot\nAllow: /"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("allowed by their own robots.txt groups");
  });

  it("passes when only a sub-path is disallowed", () => {
    const result = audit.audit(ctxFor("User-agent: *\nDisallow: /private/"));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("is not applicable on an empty 200 or a 5xx robots.txt", () => {
    expect(audit.audit(ctxFor("")).status).toBe(CheckStatus.NotApplicable);
    const result = audit.audit(ctxFor("User-agent: *\nDisallow: /", 503));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("HTTP 503");
  });

  it("passes on a Sitemap-only robots.txt", () => {
    const result = audit.audit(ctxFor("Sitemap: https://example.com/s.xml"));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("no catch-all group");
  });

  it("does not throw on a huge or binary robots.txt", () => {
    expect(() =>
      audit.audit(ctxFor("Disallow: /x\n".repeat(60_000))),
    ).not.toThrow();
    expect(() => audit.audit(ctxFor("\u0000\uFFFD:::\n"))).not.toThrow();
  });

  it("returns results that satisfy the result schema", () => {
    for (const body of [
      "User-agent: *\nAllow: /",
      "User-agent: *\nDisallow: /",
    ]) {
      expect(() =>
        AuditResultSchema.parse(audit.audit(ctxFor(body))),
      ).not.toThrow();
    }
  });
});
