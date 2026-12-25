import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { ArticleElementAudit } from "./article-element";
import {
  attributableFixture,
  mockCheckContext,
  mockPageContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

describe("ArticleElementAudit", () => {
  const audit = new ArticleElementAudit();

  it("passes when all pages use <article>", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><article><h2>Post</h2><p>Body</p></article></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("1/1");
  });

  it("warns when the homepage uses <article> but a secondary page does not", () => {
    const home = mockPageContext(
      "https://example.com",
      "<html><body><article>Post</article></body></html>",
    );
    const other = mockPageContext(
      "https://example.com/x",
      "<html><body><div>No article</div></body></html>",
    );
    const result = audit.audit(mockCheckContext([home, other]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("1/2");
  });

  it("fails when no page uses <article>", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><div>No article</div></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("0/1");
  });

  describe("coverage thresholds", () => {
    const withArticle = (path: string) =>
      mockPageContext(
        `https://example.com/${path}`,
        "<html><body><article><h2>Post</h2><p>Body</p></article></body></html>",
      );
    const without = (path: string) =>
      mockPageContext(
        `https://example.com/${path}`,
        "<html><body><div><h2>Post</h2><p>Body</p></div></body></html>",
      );

    it("warns when a strict majority uses <article> though the first page does not", () => {
      const result = audit.audit(
        mockCheckContext([without("a"), withArticle("b"), withArticle("c")]),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.found).toBe("2/3 pages with <article>");
    });

    it("fails at exactly half when the first page has no <article>", () => {
      const result = audit.audit(
        mockCheckContext([without("a"), withArticle("b")]),
      );
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toBe("1/2 pages with <article>");
    });

    it("warns when only the first page uses <article>", () => {
      const result = audit.audit(
        mockCheckContext([withArticle("a"), without("b"), without("c")]),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.found).toBe("1/3 pages with <article>");
    });

    it("splits five pages at floor(5/2): three warn, two fail", () => {
      const three = audit.audit(
        mockCheckContext([
          without("a"),
          without("b"),
          withArticle("c"),
          withArticle("d"),
          withArticle("e"),
        ]),
      );
      const two = audit.audit(
        mockCheckContext([
          without("a"),
          without("b"),
          without("c"),
          withArticle("d"),
          withArticle("e"),
        ]),
      );
      expect(three.status).toBe(CheckStatus.Warn);
      expect(three.found).toContain("3/5");
      expect(two.status).toBe(CheckStatus.Fail);
      expect(two.found).toContain("2/5");
    });
  });

  it("counts a nested <article> page once", () => {
    const page = mockPageContext(
      "https://example.com/post",
      "<html><body><article><article><p>Comment</p></article></article></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("1/1 pages with <article>");
  });

  it("does not read an article role or class as the element", () => {
    const page = mockPageContext(
      "https://example.com/post",
      '<html><body><div role="article" class="article"><p>Body</p></div></body></html>',
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Fail);
  });

  it("fails an empty or malformed body without throwing", () => {
    const pages = [
      mockPageContext("https://example.com/a", ""),
      mockPageContext("https://example.com/b", "<html><body><article"),
      mockPageContext("https://example.com/c", "<<<>>>\u0000\uFFFD"),
    ];
    const result = audit.audit(mockCheckContext(pages));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("0/3 pages with <article>");
  });

  it("returns a fail that parses through the result schema", () => {
    const page = mockPageContext(
      "https://example.com/post",
      "<html><body><p>No article</p></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
    expect(result.details?.code).toContain("<article>");
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new ArticleElementAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      ArticleElementAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === ArticleElementAudit.meta.id)
        ?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
});
