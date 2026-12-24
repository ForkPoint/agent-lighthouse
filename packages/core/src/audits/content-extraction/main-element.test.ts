import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { MainElementAudit } from "./main-element";
import {
  attributableFixture,
  mockCheckContext,
  mockPageContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { CheckPriority, CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

describe("MainElementAudit", () => {
  const audit = new MainElementAudit();

  it("passes when all pages have a <main> element", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><main><p>Content</p></main></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("1/1");
  });

  it("warns when the homepage has <main> but not all pages do", () => {
    const home = mockPageContext(
      "https://example.com",
      "<html><body><main>Home</main></body></html>",
    );
    const other = mockPageContext(
      "https://example.com/x",
      "<html><body><div>No main</div></body></html>",
    );
    const result = audit.audit(mockCheckContext([home, other]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("1/2");
  });

  it("fails when the homepage lacks a <main> element", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><div>No main</div></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("0/1");
  });

  it("declines an empty page sample", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("No pages scanned");
  });

  it("warns on partial coverage regardless of page order and names every missing page", () => {
    const good = mockPageContext(
      "https://example.com/good",
      "<main>Content</main>",
    );
    const missingA = mockPageContext("https://example.com/a", "<p>No main</p>");
    const missingB = mockPageContext("https://example.com/b", "<p>No main</p>");
    const orders = [
      [good, missingB, missingA],
      [missingA, good, missingB],
      [missingB, missingA, good],
    ];
    const results = orders.map((pages) => {
      const before = [...pages];
      const result = audit.audit(mockCheckContext(pages));
      expect(pages).toEqual(before);
      return result;
    });
    expect(results.map((result) => result.status)).toEqual([
      CheckStatus.Warn,
      CheckStatus.Warn,
      CheckStatus.Warn,
    ]);
    for (const result of results) {
      expect(result.found).toContain("1/3");
      expect(result.found).toContain(missingA.url);
      expect(result.found).toContain(missingB.url);
      expect(result.pageUrl).toBe(missingA.url);
    }
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
  });

  it("fails with high priority and a schema-valid result when no page has <main>", () => {
    const pages = [
      mockPageContext("https://example.com/b", "<div>No main</div>"),
      mockPageContext("https://example.com/a", "<div>No main</div>"),
    ];
    const result = audit.audit(mockCheckContext(pages));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toBe("0/2 scanned page(s) have a <main> element.");
    expect(result.found).toBe(
      "0/2 pages with <main>. Missing <main>: https://example.com/a, https://example.com/b",
    );
    expect(result.pageUrl).toBe("https://example.com/a");
    expect(result.priority).toBe(CheckPriority.High);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  // Recorded under Deferred: the predicate is the literal element.
  it('does not read role="main" as a <main> element', () => {
    const page = mockPageContext(
      "https://example.com/role",
      '<div role="main"><p>Content</p></div>',
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Fail);
  });

  it("passes a page with several <main> elements", () => {
    const page = mockPageContext(
      "https://example.com/two",
      "<main>One</main><main>Two</main>",
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Pass);
  });

  it("caps a long list of missing pages so the result stays valid", () => {
    const pages = Array.from({ length: 150 }, (_, i) =>
      mockPageContext(
        `https://example.com/${"segment-".repeat(6)}${i}`,
        "<p>No main</p>",
      ),
    );
    pages.push(mockPageContext("https://example.com/ok", "<main>x</main>"));
    const result = audit.audit(mockCheckContext(pages));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found?.length).toBeLessThanOrEqual(5000);
    expect(result.found).toContain("(truncated)");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("fails empty and malformed pages without throwing", () => {
    const pages = [
      mockPageContext("https://example.com/a", ""),
      mockPageContext("https://example.com/b", "<main"),
    ];
    expect(audit.audit(mockCheckContext(pages)).status).toBe(CheckStatus.Fail);
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new MainElementAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      MainElementAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === MainElementAudit.meta.id)?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
});
