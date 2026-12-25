import { describe, it, expect } from "vitest";
import { MetaExternalAgentAudit } from "./meta-external-agent";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { AuditResultSchema } from "#core/schemas";
import {
  AuditTier,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
} from "#core/types";

const robotsCtx = (body: string, status = 200) =>
  mockCheckContext([], { "/robots.txt": mockFetchResult(body, status) });

describe("MetaExternalAgentAudit", () => {
  const audit = new MetaExternalAgentAudit();

  it("passes when Meta-ExternalAgent has its own allowing group", () => {
    const result = audit.audit(
      robotsCtx("User-agent: Meta-ExternalAgent\nAllow: /"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["namedGroup"]).toBe(true);
  });

  // The narrowing. RFC 9309 §2.2.1 makes an open catch-all grant a named
  // crawler the same access a named group would, so the old warn scored a
  // configuration the standard the audit cites treats as fully permissive.
  it("passes when only the catch-all group allows, with no group naming the token", () => {
    const result = audit.audit(robotsCtx("User-agent: *\nAllow: /"));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("RFC 9309");
    expect(result.details?.["namedGroup"]).toBe(false);
    expect(result.details?.["hasCatchAll"]).toBe(true);
  });

  it("passes when no group in robots.txt applies to the token at all", () => {
    const result = audit.audit(
      robotsCtx("User-agent: Googlebot\nDisallow: /private"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("No group applies");
  });

  it("passes a Sitemap-only robots.txt: no rule restricts the crawl", () => {
    const result = audit.audit(
      robotsCtx("Sitemap: https://example.com/sitemap.xml"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["hasCatchAll"]).toBe(false);
  });

  it("matches the product token regardless of a version suffix", () => {
    const result = audit.audit(
      robotsCtx("User-agent: Meta-ExternalAgent/1.0\nDisallow: /"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["namedGroup"]).toBe(true);
  });

  it("fails when the token has its own disallowing group", () => {
    const result = audit.audit(
      robotsCtx("User-agent: Meta-ExternalAgent\nDisallow: /"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("Its own group disallows");
  });

  it("fails when a blanket catch-all block carries onto the token", () => {
    const result = audit.audit(robotsCtx("User-agent: *\nDisallow: /"));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["namedGroup"]).toBe(false);
  });

  it("passes a named allow that overrides a blanket catch-all block", () => {
    const result = audit.audit(
      robotsCtx(
        "User-agent: *\nDisallow: /\n\nUser-agent: Meta-ExternalAgent\nAllow: /",
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // Meta documents meta-externalfetcher as a separate token that "may bypass
  // robots.txt rules", and the dossier's counter-evidence says audits must not
  // conflate the two. A shorthand or sibling group is therefore no match here.
  // Revisit only if evidence appears that Meta honours prefix groups.
  it("does not attribute a Meta-External shorthand group to this token", () => {
    const result = audit.audit(
      robotsCtx("User-agent: Meta-External\nDisallow: /"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["namedGroup"]).toBe(false);
  });

  it("does not attribute a Meta-ExternalFetcher group to this token", () => {
    const result = audit.audit(
      robotsCtx("User-agent: Meta-ExternalFetcher\nDisallow: /"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("reports na when robots.txt is missing", () => {
    const result = audit.audit(mockCheckContext([], {}));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain(
      "The scan recorded no response for robots.txt",
    );
  });

  it("reports na when robots.txt returns non-200", () => {
    expect(audit.audit(robotsCtx("", 404)).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("reports na for an HTML soft 404 served at /robots.txt", () => {
    const result = audit.audit(
      robotsCtx("<!doctype html><html><body>Not found</body></html>"),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("No user-agent groups");
  });

  it("keeps the grade-A scored registration", () => {
    const { meta } = MetaExternalAgentAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.A);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.weight).toBeCloseTo(1);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Ternary);
  });
});

// Edge cases added in the evidence and test pass.
describe("MetaExternalAgentAudit edge cases", () => {
  const audit = new MetaExternalAgentAudit();
  const ctxFor = (body: string, status = 200) =>
    mockCheckContext([], { "/robots.txt": mockFetchResult(body, status) });

  it("is not applicable when robots.txt answers HTTP 503", () => {
    const result = audit.audit(ctxFor("User-agent: *\nDisallow: /", 503));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("HTTP 503");
  });

  it("is not applicable when robots.txt is an empty 200", () => {
    const result = audit.audit(ctxFor(""));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("is not applicable when robots.txt holds only comments", () => {
    const result = audit.audit(ctxFor("# nothing here\n# still nothing"));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("No user-agent groups");
  });

  it("passes when robots.txt carries only a Sitemap line", () => {
    const result = audit.audit(
      ctxFor("Sitemap: https://example.com/sitemap.xml"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("No group applies");
  });

  it("matches the product token case-insensitively", () => {
    const result = audit.audit(
      ctxFor("User-agent: meta-externalagent\nDisallow: /"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("Its own group");
  });

  it("finds the token in a group that names several agents", () => {
    const result = audit.audit(
      ctxFor(
        "User-agent: SomeOtherBot\nUser-agent: Meta-ExternalAgent\nDisallow: /",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("passes when only a sub-path is disallowed", () => {
    const result = audit.audit(
      ctxFor("User-agent: Meta-ExternalAgent\nDisallow: /private/"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails on a wildcard blanket block", () => {
    const result = audit.audit(ctxFor("User-agent: *\nDisallow: /*"));
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("lets an equal-length Allow win over Disallow at the root", () => {
    // RFC 9309 §2.2.2: on equivalent rules the least restrictive one applies.
    const result = audit.audit(
      ctxFor("User-agent: Meta-ExternalAgent\nDisallow: /\nAllow: /"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("treats an empty Disallow as allowing everything", () => {
    const result = audit.audit(
      ctxFor("User-agent: Meta-ExternalAgent\nDisallow:"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("parses a file with a BOM and CRLF line endings", () => {
    const result = audit.audit(
      ctxFor("\uFEFFUser-agent: Meta-ExternalAgent\r\nDisallow: /\r\n"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("does not throw on a huge or binary robots.txt", () => {
    const huge = "Disallow: /x\n".repeat(60_000);
    expect(() => audit.audit(ctxFor(huge))).not.toThrow();
    expect(() =>
      audit.audit(ctxFor("\u0000\uFFFD\u0001:::\n\n")),
    ).not.toThrow();
  });

  it("returns a result that satisfies the result schema", () => {
    for (const body of [
      "User-agent: *\nAllow: /",
      "User-agent: Meta-ExternalAgent\nDisallow: /",
    ]) {
      const result = audit.audit(ctxFor(body));
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
      expect(result.details).toBeDefined();
    }
  });
});
