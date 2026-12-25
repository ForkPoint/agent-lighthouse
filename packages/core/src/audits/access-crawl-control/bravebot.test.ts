import { describe, it, expect } from "vitest";
import { BravebotAudit } from "./bravebot";
import { weightForGrade } from "#core/scorer";
import { AuditMetaSchema, AuditResultSchema } from "#core/schemas";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import {
  AuditTier,
  CheckPriority,
  CheckStatus,
  EvidenceGrade,
  NoticeKind,
  ScoreDisplayMode,
} from "#core/types";

const robots = (body: string, status = 200) =>
  mockCheckContext([], { "/robots.txt": mockFetchResult(body, status) });

describe("BravebotAudit", () => {
  const audit = new BravebotAudit();

  it.each([
    ["an allowing group", "User-agent: Bravebot\nAllow: /"],
    ["a blocking group", "User-agent: Bravebot\nDisallow: /"],
    [
      "a group shared with other tokens",
      "User-agent: Googlebot\nUser-agent: Bravebot\nDisallow: /private",
    ],
    ["a lowercase token", "user-agent: bravebot\nDisallow: /"],
    ["a versioned token", "User-agent: Bravebot/1.0\nDisallow: /"],
  ])("warns that the group has no reliable reader for %s", (_label, body) => {
    const result = audit.audit(robots(body));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.priority).toBe(CheckPriority.Low);
    expect(result.message).toContain("User-agent: Bravebot");
    expect(result.message).toContain(
      "Brave documents following the Googlebot rules",
    );
    // Brave's page does not say the group is ignored; the message must not.
    expect(result.message).not.toContain("governs nothing");
  });

  // Access through the catch-all is the business of the other per-bot
  // audits. This one speaks only about a group the owner wrote.
  it.each([
    ["an open catch-all", "User-agent: *\nAllow: /"],
    ["a blocking catch-all", "User-agent: *\nDisallow: /"],
    ["a group for another crawler", "User-agent: SomeOtherBot\nDisallow: /"],
  ])("is not applicable for %s", (_label, body) => {
    expect(audit.audit(robots(body)).status).toBe(CheckStatus.NotApplicable);
  });

  it("is not applicable without a robots.txt", () => {
    expect(audit.audit(robots("Not found", 404)).status).toBe(
      CheckStatus.NotApplicable,
    );
    expect(audit.audit(mockCheckContext([], {})).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("is not applicable on a scan that read nothing", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is an obsolete-tier audit with an obsolete notice", () => {
    const { meta } = BravebotAudit;
    expect(meta.tier).toBe(AuditTier.Obsolete);
    expect(meta.evidenceGrade).toBe(EvidenceGrade.D);
    expect(meta.weight).toBe(
      weightForGrade(EvidenceGrade.D, AuditTier.Obsolete),
    );
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
    expect(meta.deprecated?.kind).toBe(NoticeKind.Obsolete);
    expect(meta.deprecated?.link).toBe(
      "https://search.brave.com/help/brave-search-crawler",
    );
    expect(AuditMetaSchema.safeParse(meta).success).toBe(true);
  });

  it("warns for the BraveBot spelling the dossier names", () => {
    const result = audit.audit(robots("User-agent: BraveBot\nDisallow: /"));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("User-agent: Bravebot group present");
  });

  it("reports a missing file, not a missing group, on HTTP 503", () => {
    const result = audit.audit(
      robots("User-agent: Bravebot\nDisallow: /", 503),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("No robots.txt found");
  });

  it("is not applicable on an empty 200 robots.txt", () => {
    const result = audit.audit(robots(""));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("No User-agent: Bravebot group");
  });

  it("does not throw on a huge or binary robots.txt", () => {
    expect(() =>
      audit.audit(robots("Disallow: /x\n".repeat(60_000))),
    ).not.toThrow();
    expect(() => audit.audit(robots("\u0000\uFFFD:::\n"))).not.toThrow();
  });

  it("returns results that satisfy the result schema", () => {
    for (const body of [
      "User-agent: Bravebot\nAllow: /",
      "User-agent: *\nAllow: /",
    ]) {
      expect(() =>
        AuditResultSchema.parse(audit.audit(robots(body))),
      ).not.toThrow();
    }
  });
});
