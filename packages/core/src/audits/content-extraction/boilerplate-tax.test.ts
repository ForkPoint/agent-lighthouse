import { describe, it, expect } from "vitest";
import { BoilerplateTaxAudit } from "./boilerplate-tax";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { AuditResultSchema } from "#core/schemas";
import type { CheckContext } from "#core/check-context";
import {
  AuditTier,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
} from "#core/types";

/** Distinct prose, seeded so two pages never share a five-word window. */
const body = (seed: string, n = 60) =>
  Array.from(
    { length: n },
    (_v, i) =>
      `${seed}${i}alpha ${seed}${i}bravo ${seed}${i}charlie ${seed}${i}delta ${seed}${i}echo ${seed}${i}foxtrot.`,
  ).join(" ");

const CHROME = `<header>${"Shop mugs kettles and cafetieres in our seasonal sale today. ".repeat(12)}</header>`;
const FOOTER = `<footer>${"Contact us about delivery returns warranty and trade accounts here. ".repeat(12)}</footer>`;

function site(
  pages: Array<{ url: string; content: string; chrome?: boolean }>,
): CheckContext {
  return mockCheckContext(
    pages.map((page, index) =>
      mockPageContext(
        page.url,
        `<html><body>${page.chrome === false ? "" : CHROME}<main><p>${page.content}</p></main>${
          page.chrome === false ? "" : FOOTER
        }</body></html>`,
        index,
      ),
    ),
  );
}

describe("BoilerplateTaxAudit", () => {
  const audit = new BoilerplateTaxAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  // Document frequency over two pages is not a measurement.
  it("is notApplicable with fewer than three pages", async () => {
    const ctx = site([
      { url: "https://example.com/a", content: body("alpha") },
      { url: "https://example.com/b", content: body("bravo") },
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.NotApplicable);
  });

  it("reports a low distinct-token share without a failure", async () => {
    const ctx = site([
      { url: "https://example.com/a", content: body("alpha", 2) },
      { url: "https://example.com/b", content: body("bravo", 2) },
      { url: "https://example.com/c", content: body("charlie", 2) },
      { url: "https://example.com/d", content: body("delta", 2) },
      { url: "https://example.com/e", content: body("echo", 2) },
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["uniqueShare"]).toBeLessThan(0.35);
    expect(result.found).toContain("distinct");
  });

  it("passes when each page carries its own content", async () => {
    const ctx = site([
      { url: "https://example.com/a", content: body("alpha"), chrome: false },
      { url: "https://example.com/b", content: body("bravo"), chrome: false },
      { url: "https://example.com/c", content: body("charlie"), chrome: false },
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("passes concise pages whose distinct text dominates their payload", () => {
    const result = audit.audit(
      site([
        {
          url: "https://example.com/a",
          content: body("alpha", 8),
          chrome: false,
        },
        {
          url: "https://example.com/b",
          content: body("bravo", 8),
          chrome: false,
        },
        {
          url: "https://example.com/c",
          content: body("charlie", 8),
          chrome: false,
        },
      ]),
    );
    expect(result.details?.["boilerplateShingles"]).toBe(0);
    expect(result.details?.["medianUniqueTokens"]).toBeLessThan(300);
    expect(result.details?.["uniqueShare"]).toBeGreaterThan(0.35);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // 4 of 5 pages is exactly 0.80, the boilerplate floor.
  it("marks a shingle boilerplate at document frequency 0.8 but not at 0.6", async () => {
    const shared = "the same nine word sentence appears on several pages here.";
    const withShared = (seed: string) => `${shared} ${body(seed)}`;
    const at80 = site([
      {
        url: "https://example.com/a",
        content: withShared("alpha"),
        chrome: false,
      },
      {
        url: "https://example.com/b",
        content: withShared("bravo"),
        chrome: false,
      },
      {
        url: "https://example.com/c",
        content: withShared("charlie"),
        chrome: false,
      },
      {
        url: "https://example.com/d",
        content: withShared("delta"),
        chrome: false,
      },
      { url: "https://example.com/e", content: body("echo"), chrome: false },
    ]);
    const at60 = site([
      {
        url: "https://example.com/a",
        content: withShared("alpha"),
        chrome: false,
      },
      {
        url: "https://example.com/b",
        content: withShared("bravo"),
        chrome: false,
      },
      {
        url: "https://example.com/c",
        content: withShared("charlie"),
        chrome: false,
      },
      { url: "https://example.com/d", content: body("delta"), chrome: false },
      { url: "https://example.com/e", content: body("echo"), chrome: false },
    ]);
    expect(
      Number(audit.audit(at80).details?.["boilerplateShingles"]),
    ).toBeGreaterThan(0);
    expect(Number(audit.audit(at60).details?.["boilerplateShingles"])).toBe(0);
  });

  it("reports measured HTML tokens and estimated distinct extracted tokens", async () => {
    const ctx = site([
      { url: "https://example.com/a", content: body("alpha") },
      { url: "https://example.com/b", content: body("bravo") },
      { url: "https://example.com/c", content: body("charlie") },
    ]);
    const result = audit.audit(ctx);
    expect(result.found).toMatch(
      /3 sampled pages delivered \d+ HTML tokens and an estimated \d+ distinct extracted tokens/,
    );
  });

  // 20 blog posts must not outvote 2 product pages.
  it("stratifies the sample by URL path depth", async () => {
    const blog = Array.from({ length: 20 }, (_v, i) => ({
      url: `https://example.com/blog/2026/post-${i}`,
      content: body(`post${i}`),
      chrome: false,
    }));
    const products = [
      { url: "https://example.com/mug", content: body("mug"), chrome: false },
      {
        url: "https://example.com/kettle",
        content: body("kettle"),
        chrome: false,
      },
    ];
    const result = audit.audit(site([...blog, ...products]));
    const analyzed = result.details?.["analyzedPages"] as string[];
    expect(analyzed.length).toBeLessThan(22);
    expect(analyzed).toContain("https://example.com/mug");
    expect(analyzed).toContain("https://example.com/kettle");
  });

  it("counts only pages with extractable text toward the three-page floor", () => {
    const ctx = site([
      { url: "https://example.com/a", content: body("alpha"), chrome: false },
      { url: "https://example.com/b", content: body("bravo"), chrome: false },
      { url: "https://example.com/c", content: "", chrome: false },
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("2 usable page(s)");
  });

  // The extractor drops header chrome before shingling, so it only shows up
  // in the raw HTML token count.
  it("counts header chrome in the delivered tokens, not as repeated windows", () => {
    const pages = (chrome: boolean) =>
      site(
        ["alpha", "bravo", "charlie", "delta", "echo"].map((seed) => ({
          url: `https://example.com/${seed}`,
          content: body(seed),
          chrome,
        })),
      );
    const bare = audit.audit(pages(false));
    const dressed = audit.audit(pages(true));
    expect(dressed.details?.["boilerplateShingles"]).toBe(0);
    expect(Number(dressed.details?.["deliveredTokens"])).toBeGreaterThan(
      Number(bare.details?.["deliveredTokens"]),
    );
    expect(Number(dressed.details?.["uniqueShare"])).toBeLessThan(
      Number(bare.details?.["uniqueShare"]),
    );
  });

  it("caps each path depth at five pages", () => {
    const pages = (n: number) =>
      Array.from({ length: n }, (_v, i) => ({
        url: `https://example.com/p${i}`,
        content: body(`depth${i}`, 10),
        chrome: false,
      }));
    const five = audit.audit(site(pages(5)));
    const six = audit.audit(site(pages(6)));
    expect((five.details?.["analyzedPages"] as string[]).length).toBe(5);
    expect((six.details?.["analyzedPages"] as string[]).length).toBe(5);
    expect(six.details?.["analyzedPages"]).not.toContain(
      "https://example.com/p5",
    );
  });

  it("emits details that survive the result schema", () => {
    const result = audit.audit(
      site([
        { url: "https://example.com/a", content: body("alpha") },
        { url: "https://example.com/b", content: body("bravo") },
        { url: "https://example.com/c", content: body("charlie") },
      ]),
    );
    const parsed = AuditResultSchema.parse(result);
    expect(parsed.details?.["analyzedPages"]).toHaveLength(3);
    expect(typeof parsed.details?.["uniqueShare"]).toBe("number");
    expect(result.displayValue).toMatch(/^\d+\.\d% distinct$/);
  });

  it("reports the middle page as the median on an odd sample", () => {
    const sample = (largest: number) =>
      audit.audit(
        site([
          {
            url: "https://example.com/a",
            content: body("alpha", 2),
            chrome: false,
          },
          {
            url: "https://example.com/b",
            content: body("bravo", 20),
            chrome: false,
          },
          {
            url: "https://example.com/c",
            content: body("charlie", largest),
            chrome: false,
          },
        ]),
      );
    const small = sample(80);
    const large = sample(400);
    // Growing the largest page moves the total, not the median.
    expect(Number(large.details?.["uniqueTokens"])).toBeGreaterThan(
      Number(small.details?.["uniqueTokens"]),
    );
    expect(large.details?.["medianUniqueTokens"]).toBe(
      small.details?.["medianUniqueTokens"],
    );
  });

  it("reports a zero share instead of NaN when the raw bodies are empty", () => {
    const ctx = site([
      { url: "https://example.com/a", content: body("alpha"), chrome: false },
      { url: "https://example.com/b", content: body("bravo"), chrome: false },
      { url: "https://example.com/c", content: body("charlie"), chrome: false },
    ]);
    for (const page of ctx.pages) page.fetchResult.body = "";
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["deliveredTokens"]).toBe(0);
    expect(result.details?.["uniqueShare"]).toBe(0);
  });

  it("does not throw on a URL that cannot be parsed for depth", () => {
    const ctx = site([
      { url: "https://example.com/a", content: body("alpha"), chrome: false },
      { url: "https://example.com/b", content: body("bravo"), chrome: false },
      { url: "https://example.com/c", content: body("charlie"), chrome: false },
    ]);
    ctx.pages[2]!.url = "not a url";
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["analyzedPages"]).toContain("not a url");
  });

  it("does not throw on large or markup-only pages", () => {
    const ctx = site([
      {
        url: "https://example.com/a",
        content: body("alpha", 3000),
        chrome: false,
      },
      {
        url: "https://example.com/b",
        content: "<<<>>>&&&\u0000",
        chrome: false,
      },
      { url: "https://example.com/c", content: body("charlie"), chrome: false },
      { url: "https://example.com/d", content: body("delta"), chrome: false },
    ]);
    expect(() => audit.audit(ctx)).not.toThrow();
  });

  it("registers as an informative grade-C audit with zero weight", () => {
    const { meta } = BoilerplateTaxAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.C);
    expect(meta.tier).toBe(AuditTier.Informative);
    expect(meta.weight).toBe(0);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
  });
});
