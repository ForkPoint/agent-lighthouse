import { describe, it, expect } from "vitest";
import { ApplebotExtendedAudit } from "./applebot-extended";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { AuditResultSchema } from "#core/schemas";
import { CheckStatus } from "#core/types";

const robots = (body: string) =>
  mockCheckContext([], { "/robots.txt": mockFetchResult(body, 200) });

describe("ApplebotExtendedAudit", () => {
  const audit = new ApplebotExtendedAudit();

  it("passes when Applebot-Extended has its own group that permits /", () => {
    const result = audit.audit(
      robots("User-agent: Applebot-Extended\nAllow: /"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("its own robots.txt group");
  });

  // RFC 9309 §2.2.1: a bot with no group of its own obeys the catch-all, so
  // an open catch-all grants the same access a named group would.
  it("passes when Applebot-Extended is allowed through the catch-all group", () => {
    const result = audit.audit(robots("User-agent: *\nAllow: /"));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.score).toBe(1);
    expect(result.message).toContain("catch-all group applies");
  });

  it("passes when no group applies to Applebot-Extended", () => {
    const result = audit.audit(robots("User-agent: SomeOtherBot\nDisallow: /"));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("No group in robots.txt applies");
  });

  it("follows its own group over a blocking catch-all", () => {
    const result = audit.audit(
      robots(
        "User-agent: Applebot-Extended\nAllow: /\n\nUser-agent: *\nDisallow: /",
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails when Applebot-Extended is blocked by its own group", () => {
    const result = audit.audit(
      robots("User-agent: Applebot-Extended\nDisallow: /"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("blocked by robots.txt");
    expect(result.found).toContain("Its own group");
  });

  it("fails when its own group blocks Applebot-Extended under an open catch-all", () => {
    const result = audit.audit(
      robots(
        "User-agent: Applebot-Extended\nDisallow: /\n\nUser-agent: *\nAllow: /",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("fails when a catch-all block reaches Applebot-Extended", () => {
    const result = audit.audit(robots("User-agent: *\nDisallow: /"));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("catch-all group disallows /");
  });

  it("warns in the fail remedy that a named group drops catch-all rules", () => {
    const result = audit.audit(robots("User-agent: *\nDisallow: /"));
    expect(result.remediation).toContain("replaces the catch-all");
    expect(ApplebotExtendedAudit.meta.guidance?.fix).toContain(
      "replaces the catch-all",
    );
    expect(ApplebotExtendedAudit.meta.description).toContain(
      "A named group is not required",
    );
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

  it("does not describe Applebot-Extended as a crawler", () => {
    const result = audit.audit(robots("User-agent: *\nAllow: /"));
    expect(result.message).toContain("not a crawler");
    expect(ApplebotExtendedAudit.meta.description).not.toContain(
      "crawl your site",
    );
  });
});

// Edge cases added in the evidence and test pass.
describe("ApplebotExtendedAudit edge cases", () => {
  const audit = new ApplebotExtendedAudit();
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
      ctxFor("User-agent: applebot-extended\nDisallow: /"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("Its own group");
  });

  it("finds the token in a group that names several agents", () => {
    const result = audit.audit(
      ctxFor(
        "User-agent: SomeOtherBot\nUser-agent: Applebot-Extended\nDisallow: /",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("passes when only a sub-path is disallowed", () => {
    const result = audit.audit(
      ctxFor("User-agent: Applebot-Extended\nDisallow: /private/"),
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
      ctxFor("User-agent: Applebot-Extended\nDisallow: /\nAllow: /"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("treats an empty Disallow as allowing everything", () => {
    const result = audit.audit(
      ctxFor("User-agent: Applebot-Extended\nDisallow:"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("parses a file with a BOM and CRLF line endings", () => {
    const result = audit.audit(
      ctxFor("\uFEFFUser-agent: Applebot-Extended\r\nDisallow: /\r\n"),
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

  it("says a usage-control token makes no requests", () => {
    const result = audit.audit(
      ctxFor("User-agent: Applebot-Extended\nDisallow: /"),
    );
    expect(result.message).toContain("usage-control token, not a crawler");
  });

  it("returns a result that satisfies the result schema", () => {
    for (const body of [
      "User-agent: *\nAllow: /",
      "User-agent: Applebot-Extended\nDisallow: /",
    ]) {
      const result = audit.audit(ctxFor(body));
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
    }
  });
});
