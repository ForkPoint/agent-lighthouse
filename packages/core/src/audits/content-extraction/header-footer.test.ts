import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { HeaderFooterAudit } from "./header-footer";
import {
  attributableFixture,
  mockCheckContext,
  mockPageContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

describe("HeaderFooterAudit", () => {
  const audit = new HeaderFooterAudit();

  it("passes when all pages have both <header> and <footer>", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><header>Nav</header><main>x</main><footer>Legal</footer></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("1/1");
  });

  it("warns when one page has both but another page is missing one", () => {
    const home = mockPageContext(
      "https://example.com",
      "<html><body><header>H</header><footer>F</footer></body></html>",
    );
    const other = mockPageContext(
      "https://example.com/x",
      "<html><body><header>H only</header></body></html>",
    );
    const result = audit.audit(mockCheckContext([home, other]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("footer on 1/2");
  });

  it("fails when no page has both landmarks", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><div>Nothing</div></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Header found on 0/1");
  });

  it("declines an empty sample", () => {
    expect(audit.audit(mockCheckContext([])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("reports each missing landmark with stable evidence in every page order", () => {
    const complete = mockPageContext(
      "https://example.com/z-good",
      "<header>Header</header><footer>Footer</footer>",
    );
    const noFooter = mockPageContext(
      "https://example.com/a-no-footer",
      "<header>Header</header>",
    );
    const noHeader = mockPageContext(
      "https://example.com/b-no-header",
      "<footer>Footer</footer>",
    );
    const neither = mockPageContext(
      "https://example.com/c-neither",
      "<p>Body</p>",
    );
    const orders = [
      [complete, noFooter, noHeader, neither],
      [neither, noHeader, noFooter, complete],
      [noFooter, complete, neither, noHeader],
    ];
    const results = orders.map((pages) => {
      const original = [...pages];
      const result = audit.audit(mockCheckContext(pages));
      expect(pages).toEqual(original);
      return result;
    });
    expect(results.map((result) => result.status)).toEqual([
      CheckStatus.Warn,
      CheckStatus.Warn,
      CheckStatus.Warn,
    ]);
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
    expect(results[0]!.pageUrl).toBe(noFooter.url);
    expect(results[0]!.found).toContain("1/4 pages with both landmarks");
    expect(results[0]!.found).toContain(`${noFooter.url}: missing <footer>`);
    expect(results[0]!.found).toContain(`${noHeader.url}: missing <header>`);
    expect(results[0]!.found).toContain(
      `${neither.url}: missing <header> and <footer>`,
    );
    expect(results[0]!.found).not.toContain(complete.url);
  });

  it("does not combine a header on one page with a footer on another", () => {
    const header = mockPageContext(
      "https://example.com/a",
      "<header>H</header>",
    );
    const footer = mockPageContext(
      "https://example.com/b",
      "<footer>F</footer>",
    );
    const forward = audit.audit(mockCheckContext([header, footer]));
    const reverse = audit.audit(mockCheckContext([footer, header]));
    expect(forward.status).toBe(CheckStatus.Fail);
    expect(forward.found).toContain("0/2 pages with both landmarks");
    expect(forward.found).toContain(header.url);
    expect(forward.found).toContain(footer.url);
    expect(reverse).toEqual(forward);
  });

  it("fails a page with only a <header>, naming the missing footer", () => {
    const page = mockPageContext(
      "https://example.com/only-header",
      "<html><body><header>Nav</header><main>x</main></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toBe(
      "Header found on 1/1 pages, footer on 0/1 pages.",
    );
    expect(result.found).toContain(`${page.url}: missing <footer>`);
    expect(result.pageUrl).toBe(page.url);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  // Recorded under Deferred: the selectors are the literal elements, so a
  // section-scoped pair counts and ARIA roles do not.
  it("counts a header and footer scoped to an <article>", () => {
    const page = mockPageContext(
      "https://example.com/post",
      "<html><body><article><header>Title</header><p>x</p><footer>Sources</footer></article></body></html>",
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Pass);
  });

  it("does not read banner and contentinfo roles as the elements", () => {
    const page = mockPageContext(
      "https://example.com/roles",
      '<html><body><div role="banner">Nav</div><main>x</main><div role="contentinfo">Legal</div></body></html>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("missing <header> and <footer>");
  });

  it("caps a long list of affected pages so the result stays valid", () => {
    const pages = Array.from({ length: 120 }, (_, i) =>
      mockPageContext(
        `https://example.com/${"long-path-segment-".repeat(4)}${i}`,
        "<p>No landmarks</p>",
      ),
    );
    pages.push(
      mockPageContext(
        "https://example.com/complete",
        "<header>H</header><footer>F</footer>",
      ),
    );
    const result = audit.audit(mockCheckContext(pages));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found?.length).toBeLessThanOrEqual(5000);
    expect(result.found).toMatch(/^1\/121 pages with both landmarks/);
    expect(result.found).toContain("(truncated)");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("fails empty and malformed pages without throwing", () => {
    const pages = [
      mockPageContext("https://example.com/a", ""),
      mockPageContext("https://example.com/b", "<header"),
    ];
    const result = audit.audit(mockCheckContext(pages));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("0/2 pages with both landmarks");
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new HeaderFooterAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      HeaderFooterAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === HeaderFooterAudit.meta.id)
        ?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
});
