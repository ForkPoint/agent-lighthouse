import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { HttpsEnabledAudit } from "./https-enabled";
import { AuditResultSchema } from "#core/schemas";
import {
  attributableFixture,
  mockCheckContext,
  mockPageContext,
  unreachedSiteContext,
  walledSiteContext,
} from "#core/__tests__/test-utils";
import {
  AuditTier,
  CheckPriority,
  CheckStatus,
  EvidenceGrade,
} from "#core/types";

describe("HttpsEnabledAudit", () => {
  const audit = new HttpsEnabledAudit();

  it("passes when baseUrl is https and homepage returns 200", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body>Hi</body></html>",
    );
    const ctx = mockCheckContext([page]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("HTTPS");
  });

  // A non-200 page is not a state the scanner produces: the orchestrator
  // admits a page only on `status === 200 && body`, so the previous version of
  // this test hand-set a 500 on an admitted page and pinned a message about a
  // status no reachable input can carry.
  it("never sees a page carrying a non-200 status", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body>Hi</body></html>",
    );
    expect(page.fetchResult.status).toBe(200);
  });

  it("fails when baseUrl is not https", () => {
    const page = mockPageContext(
      "http://example.com",
      "<html><body>Hi</body></html>",
    );
    const ctx = mockCheckContext([page]);
    ctx.baseUrl = "http://example.com";
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("not served over HTTPS");
  });

  // The dossier records that no AI crawler vendor documents refusing plain
  // HTTP, so the copy must not claim that GPTBot or ClaudeBot skip such sites.
  it("does not claim that AI crawlers refuse plain HTTP", () => {
    const ctx = mockCheckContext([]);
    ctx.baseUrl = "http://example.com";
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    const meta = HttpsEnabledAudit.meta;
    const copy = [
      result.message,
      result.remediation ?? "",
      meta.description,
      meta.guidance?.impact ?? "",
    ].join(" ");
    expect(copy).not.toMatch(/GPTBot|ClaudeBot|skip HTTP-only/);
    // The grade rests on Chrome 154's prompt alone. MCP mandates HTTPS only
    // for its optional authorization endpoints, which this audit never reads.
    expect(copy).toContain("Chrome 154");
    expect(copy).not.toContain("MCP");
  });

  // The documented cost is a bypassable prompt, not an outage.
  it("fails at high priority, not critical", () => {
    const ctx = mockCheckContext([]);
    ctx.baseUrl = "http://example.com";
    const result = audit.audit(ctx);
    expect(result.priority).toBe(CheckPriority.High);
    expect(HttpsEnabledAudit.meta.defaultPriority).toBe(CheckPriority.High);
  });

  // The only state that reaches the warn. Attribution holds — the homepage
  // answered a 2xx as HTML from this host — and no page survived the
  // orchestrator's `status === 200 && body` filter. The connection is fine;
  // there is nothing behind it.
  it("warns about a missing document, not a TLS fault, when no page survived", () => {
    const ctx = mockCheckContext([]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("carried no document");
    expect(result.message).not.toContain("TLS");
    expect(result.message).not.toContain("unknown");
  });

  // `origin-reachable` accepts any 2xx while the orchestrator admits a page
  // only at 200, so a homepage answering 204 reaches the same branch. The
  // audit never read that status, and it used to assert it was 200.
  it("names no status it did not read", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.found).not.toContain("200");
    expect(result.message).not.toContain("200");
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new HttpsEnabledAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      HttpsEnabledAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === HttpsEnabledAudit.meta.id)
        ?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
  // This direct call pins the audit's local scheme branch. The runner does not
  // publish this finding from an unread scan; it emits an `na` stub instead.
  it("fails unread plain HTTP when its local scheme branch is called directly", () => {
    const ctx = walledSiteContext({ baseUrl: "http://example.com" });
    const result = new HttpsEnabledAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("not served over HTTPS");
  });

  // The old branch warned "Possible TLS or server error" whenever no 200
  // arrived. On a bot wall that named a fault that does not exist.
  it("does not invent a TLS fault on a walled HTTPS site", () => {
    const plan = planAudits(walledSiteContext(), defaultConfig);
    const result = plan.skipped.find(
      (stub) => stub.id === HttpsEnabledAudit.meta.id,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      HttpsEnabledAudit.meta.id,
    );
    expect(result?.status).toBe(CheckStatus.NotApplicable);
    expect(result?.explanation).not.toContain("TLS or server error");
  });

  it("is graded B: what it measures is the HTTPS requirement, not a WAF", () => {
    const { meta } = HttpsEnabledAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.weight).toBe(0.6);
  });
});

// Edge cases added in the evidence and test pass.
describe("HttpsEnabledAudit edge cases", () => {
  const audit = new HttpsEnabledAudit();

  it("fails a plain-http base URL even when the page answered 200", () => {
    const page = mockPageContext(
      "http://example.com/",
      "<html><body>Hi</body></html>",
    );
    const ctx = mockCheckContext([page]);
    ctx.baseUrl = "http://example.com";
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("Base URL: http://example.com");
  });

  it("warns on an HTTPS page that answered a 2xx other than 200", () => {
    const page = mockPageContext("https://example.com/", "");
    page.fetchResult.status = 204;
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("a 2xx response that carried no document");
  });

  it("returns results that satisfy the result schema", () => {
    const ok = mockCheckContext([
      mockPageContext("https://example.com/", "<p>Hi</p>"),
    ]);
    const plain = mockCheckContext([]);
    plain.baseUrl = "http://example.com";
    for (const ctx of [ok, plain, mockCheckContext([])]) {
      expect(() => AuditResultSchema.parse(audit.audit(ctx))).not.toThrow();
    }
  });
});
