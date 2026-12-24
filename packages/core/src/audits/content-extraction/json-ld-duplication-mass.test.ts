import { describe, it, expect } from "vitest";
import { JsonLdDuplicationMassAudit } from "./json-ld-duplication-mass";
import { AuditResultSchema } from "#core/schemas";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { CheckContext } from "#core/check-context";
import {
  AuditTier,
  CheckPriority,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
} from "#core/types";

const ARTICLE_BODY =
  "The copper kettle reaches a rolling boil in about three minutes on a gas hob, and holds its heat for a further hour once the lid is closed. Descaling it takes equal parts water and white vinegar left overnight, then two rinses. ";

const block = (value: object) =>
  `<script type="application/ld+json">${JSON.stringify(value)}</script>`;

const page = (
  head: string,
  body = "<main><p>Kettles.</p></main>",
): CheckContext =>
  mockCheckContext([
    mockPageContext(
      "https://example.com/kettles",
      `<html><head>${head}</head><body>${body}</body></html>`,
      1,
    ),
  ]);

describe("JsonLdDuplicationMassAudit", () => {
  const audit = new JsonLdDuplicationMassAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable on a page with no JSON-LD", async () => {
    expect(audit.audit(page("")).status).toBe(CheckStatus.NotApplicable);
  });

  // The wave's only non-scored audit: it reports a cost, it does not accuse.
  it("registers as informative at weight 0", () => {
    const { meta } = JsonLdDuplicationMassAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.C);
    expect(meta.tier).toBe(AuditTier.Informative);
    expect(meta.weight).toBe(0);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
    expect(meta.defaultPriority).toBe(CheckPriority.Low);
  });

  it("reports a small Organization block without a finding", async () => {
    const result = audit.audit(
      page(
        block({
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "Kettle Co",
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(Number(result.details?.["jsonLdTokens"])).toBeGreaterThan(0);
  });

  it("reports two blocks declaring the same node as duplicates", async () => {
    const node = {
      "@context": "https://schema.org",
      "@type": "Product",
      "@id": "https://example.com/kettles#product",
      name: "Copper kettle",
    };
    const result = audit.audit(page(`${block(node)}${block(node)}`));
    expect(Number(result.details?.["duplicateNodes"])).toBe(1);
    expect(result.found).toContain("Product");
  });

  // A bare {"@id"} is a reference to one entity, the linked-data way to avoid
  // declaring it twice. Two references are not two declarations.
  it("does not count reference-only nodes as duplicates", async () => {
    const result = audit.audit(
      page(
        block({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Organization",
              "@id": "https://example.com/#org",
              name: "Kettle Co",
            },
            {
              "@type": "WebSite",
              publisher: { "@id": "https://example.com/#org" },
            },
            {
              "@type": "SoftwareApplication",
              name: "Kettle timer",
              author: { "@id": "https://example.com/#org" },
            },
          ],
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(Number(result.details?.["duplicateNodes"])).toBe(0);
  });

  it("names the duplicated node when no body text repeats", async () => {
    const node = {
      "@context": "https://schema.org",
      "@type": "Organization",
      "@id": "https://example.com/#org",
      name: "Kettle Co",
    };
    const result = audit.audit(page(`${block(node)}${block(node)}`));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("declared twice");
    expect(result.message).not.toMatch(/^0 tokens/);
  });

  it("names a duplicated node with a malformed object @type as a node", () => {
    const node = {
      "@context": "https://schema.org",
      "@type": { "@id": "https://schema.org/Organization" },
      name: "Kettle Co",
    };
    const result = audit.audit(page(`${block(node)}${block(node)}`));
    expect(result.found).toContain("1 node(s) declared twice (node)");
    expect(result.found).not.toContain("[object Object]");
  });

  it("reports an articleBody that repeats text already in the DOM", async () => {
    const body = ARTICLE_BODY.repeat(3);
    const result = audit.audit(
      page(
        block({
          "@context": "https://schema.org",
          "@type": "Article",
          headline: "Kettles",
          articleBody: body,
        }),
        `<main><h1>Kettles</h1><p>${body}</p></main>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(Number(result.details?.["duplicatedBodyOverlap"])).toBeGreaterThan(
      0.8,
    );
    expect(result.found).toContain("articleBody");
  });

  it("ignores a long string that does not appear in the DOM", async () => {
    const result = audit.audit(
      page(
        block({
          "@context": "https://schema.org",
          "@type": "Article",
          headline: "Kettles",
          articleBody: ARTICLE_BODY.repeat(3),
        }),
        "<main><p>An unrelated page about mugs and their handles entirely.</p></main>",
      ),
    );
    expect(Number(result.details?.["duplicatedBodyOverlap"])).toBeLessThan(0.2);
  });

  it("states the cost in the dossier terms", async () => {
    const result = audit.audit(
      page(
        block({
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "Kettle Co",
        }),
      ),
    );
    expect(result.found).toMatch(
      /\d+ tokens of this \d+-token page are structured data/,
    );
  });

  const words = (n: number, seed = "kettle") =>
    Array.from({ length: n }, (_, i) => `${seed}${i}x`).join(" ");

  // 104 distinct words make 100 five-word windows; the DOM carries a prefix.
  it("counts a prose property at half overlap and not just under it", () => {
    const text = words(104);
    const judge = (domWords: number) =>
      audit.audit(
        page(
          block({ "@type": "Article", articleBody: text }),
          `<main><p>${words(domWords)}</p></main>`,
        ),
      );
    const at = judge(54);
    expect(at.details?.["duplicatedBodyOverlap"]).toBe(0.5);
    expect(Number(at.details?.["duplicatedBodyTokens"])).toBeGreaterThan(0);
    expect(at.status).toBe(CheckStatus.Warn);
    const under = judge(53);
    expect(under.details?.["duplicatedBodyOverlap"]).toBe(0.49);
    expect(under.details?.["duplicatedBodyTokens"]).toBe(0);
    expect(under.details?.["duplicatedProperty"]).toBe("articleBody");
    expect(under.status).toBe(CheckStatus.Pass);
  });

  it("compares only prose strings of 500 characters or more", () => {
    const judge = (chars: number) => {
      const text = `${ARTICLE_BODY.repeat(5)}`.slice(0, chars);
      return audit.audit(
        page(
          block({ "@type": "Product", description: text }),
          `<main><p>${ARTICLE_BODY.repeat(5)}</p></main>`,
        ),
      );
    };
    expect(judge(499).details?.["duplicatedProperty"]).toBe("");
    expect(judge(499).status).toBe(CheckStatus.Pass);
    expect(judge(500).details?.["duplicatedProperty"]).toBe("description");
    expect(judge(500).status).toBe(CheckStatus.Warn);
  });

  it("ignores a long string under a property that is not prose", () => {
    const text = ARTICLE_BODY.repeat(4);
    const result = audit.audit(
      page(
        block({ "@type": "Product", name: text }),
        `<main><p>${text}</p></main>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["duplicatedBodyTokens"]).toBe(0);
  });

  it("matches prose properties by name at any depth, ignoring case", () => {
    const text = ARTICLE_BODY.repeat(4);
    const result = audit.audit(
      page(
        block({
          "@type": "FAQPage",
          mainEntity: [
            {
              "@type": "Question",
              name: "How do I descale it?",
              acceptedAnswer: { "@type": "Answer", Text: text },
            },
          ],
        }),
        `<main><p>${text}</p></main>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.details?.["duplicatedProperty"]).toBe("Text");
  });

  it("names the token cost when prose repeats and the node count when only nodes repeat", () => {
    const text = ARTICLE_BODY.repeat(4);
    const prose = audit.audit(
      page(
        block({ "@type": "Article", articleBody: text }),
        `<main><p>${text}</p></main>`,
      ),
    );
    expect(prose.message).toMatch(/^\d+ tokens of structured data repeat text/);
    const node = { "@type": "Organization", name: "Kettle Co" };
    const twice = audit.audit(page(`${block(node)}${block(node)}`));
    expect(twice.message).toContain(
      "1 structured-data node(s) are declared twice",
    );
  });

  it("emits details that survive the result schema", () => {
    const text = ARTICLE_BODY.repeat(4);
    const result = audit.audit(
      page(
        block({ "@type": "Article", articleBody: text }),
        `<main><p>${text}</p></main>`,
      ),
    );
    const parsed = AuditResultSchema.parse(result);
    expect(parsed.details?.["blocks"]).toBe(1);
    expect(parsed.displayValue).toMatch(/^\d+ JSON-LD tokens$/);
  });

  it("measures only the entry page", () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        "<html><body><p>Home.</p></body></html>",
        0,
      ),
      mockPageContext(
        "https://example.com/kettles",
        `<html><head>${block({ "@type": "Organization", name: "Kettle Co" })}</head><body></body></html>`,
        1,
      ),
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.NotApplicable);
  });

  it("is notApplicable when every JSON-LD block is empty", () => {
    const result = audit.audit(
      page('<script type="application/ld+json">  </script>'),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("measures a malformed block without throwing", () => {
    const result = audit.audit(
      page(
        '<script type="application/ld+json">{"@type": "Product", name: oops</script>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["blocks"]).toBe(1);
    expect(Number(result.details?.["jsonLdTokens"])).toBeGreaterThan(0);
  });

  it("reports a zero share when the raw body is empty", () => {
    const ctx = page(block({ "@type": "Organization", name: "Kettle Co" }));
    ctx.pages[0]!.fetchResult.body = "";
    const result = audit.audit(ctx);
    expect(result.details?.["documentTokens"]).toBe(0);
    expect(result.details?.["jsonLdShare"]).toBe(0);
  });

  it("never fails", async () => {
    const body = ARTICLE_BODY.repeat(10);
    const result = audit.audit(
      page(
        block({
          "@context": "https://schema.org",
          "@type": "Article",
          articleBody: body,
        }),
        `<main><p>${body}</p></main>`,
      ),
    );
    expect(result.status).not.toBe(CheckStatus.Fail);
  });
});
