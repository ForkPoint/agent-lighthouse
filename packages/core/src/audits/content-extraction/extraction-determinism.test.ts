import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { ExtractionDeterminismAudit } from "./extraction-determinism";
import {
  attributableFixture,
  mockCheckContext,
  mockPageContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { AuditResultSchema } from "#core/schemas";
import type { CheckContext } from "#core/check-context";
import {
  AuditTier,
  CheckPriority,
  CheckStatus,
  EvidenceGrade,
} from "#core/types";

const prose = (seed: string, n = 25) =>
  Array.from(
    { length: n },
    (_v, i) =>
      `The ${seed} kettle boils in ${i} minutes and keeps its heat for another hour.`,
  ).join(" ");

const page = (body: string): CheckContext =>
  mockCheckContext([
    mockPageContext(
      "https://example.com/kettles",
      `<html><head><title>Kettles</title></head><body>${body}</body></html>`,
      1,
    ),
  ]);

describe("ExtractionDeterminismAudit", () => {
  const audit = new ExtractionDeterminismAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable on a page with no prose at all", async () => {
    expect(audit.audit(page('<div><img src="/a.png"></div>')).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("passes when all three extractors agree", async () => {
    const result = audit.audit(
      page(
        `<main><article><h1>Kettles</h1><p>${prose("copper")}</p></article></main>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(
      Number(result.details?.["worstPairSimilarity"]),
    ).toBeGreaterThanOrEqual(0.8);
  });

  it("keeps script-heavy body fallback comparable to the other extractors", () => {
    const result = audit.audit(
      page(
        `<p>${prose("copper")}</p><script>window.config = "${prose("ceramic", 200)}";</script>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["worstPairSimilarity"]).toBe(1);
    expect(result.details?.["worstPair"]).toBe("readability vs semantic");
    expect(result.found).toContain("readability vs semantic");
  });

  it("explains when a semantic container has no comparable words", () => {
    const result = audit.audit(
      page(
        `<main><p>${"! ".repeat(20)}</p></main><article><p>${prose("copper")}</p></article>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["worstPair"]).toBe("readability vs density");
    expect(result.found).toContain("No comparable words from semantic");
    expect(result.displayValue).toContain("2/3 extractors");
  });

  it("does not award agreement when no extractor returns comparable words", () => {
    const result = audit.audit(page(`<main><p>${"! ".repeat(600)}</p></main>`));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("reports low agreement when one extractor returns a different article", async () => {
    const result = audit.audit(
      page(
        `<main><p>${prose("copper", 2)}</p></main><div class="feature"><p>${prose("ceramic", 40)}</p></div>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(Number(result.details?.["worstPairSimilarity"])).toBeLessThan(0.6);
    expect(result.found).toContain("ceramic");
  });

  it("still measures the other extractors when Readability declines a selection page", async () => {
    const options = Array.from(
      { length: 40 },
      (_v, i) =>
        `<option>Kettle option number ${i} in this long list of choices</option>`,
    ).join("");
    const result = audit.audit(page(`<select>${options}</select>`));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("No comparable words from readability");
    expect(result.details?.["worstPair"]).toBe("semantic vs density");
  });

  it("compares short text that Readability actually returned", async () => {
    const nav = Array.from(
      { length: 30 },
      (_v, i) => `<a href="/c/${i}">Category number ${i}</a>`,
    ).join("");
    const result = audit.audit(
      page(`<nav>${nav}</nav><main><p>A short line about kettles.</p></main>`),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["readabilityChars"]).toBeGreaterThan(0);
    expect(result.details?.["readabilityChars"]).toBeLessThan(500);
  });

  it("reports the symmetric difference of the worst-disagreeing pair", async () => {
    const result = audit.audit(
      page(
        `<main><p>${prose("copper", 2)}</p></main><div class="feature"><p>${prose("ceramic", 40)}</p></div>`,
      ),
    );
    expect(result.details?.["worstPair"]).toBeTypeOf("string");
    expect(Array.isArray(result.details?.["symmetricDifference"])).toBe(true);
  });

  it("registers the grade-B measurement as informative with zero weight", () => {
    const { meta } = ExtractionDeterminismAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Informative);
    expect(meta.weight).toBe(0);
    expect(meta.defaultPriority).toBe(CheckPriority.High);
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new ExtractionDeterminismAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      ExtractionDeterminismAudit.meta.id,
    );
    expect(
      plan.skipped.find(
        (stub) => stub.id === ExtractionDeterminismAudit.meta.id,
      )?.status,
    ).toBe(CheckStatus.NotApplicable);
  });

  // A promo strip marked up as the first <article> is not the page's article.
  it("does not read a leading promo article as the semantic extraction", async () => {
    const result = audit.audit(
      page(
        `<article class="ticker"><p>New hoodies have just arrived. Shop now.</p></article><article><h1>Kettles</h1><p>${prose("copper")}</p></article>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).not.toContain("hoodies");
  });

  it("falls back to the body when no article holds the page's text", async () => {
    const result = audit.audit(
      page(
        `<article class="ticker"><p>New hoodies have just arrived. Shop now.</p></article><div class="copy"><h1>Kettles</h1><p>${prose("copper")}</p></div>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // True positive: an article that is a real share of the page and disagrees
  // with the density block is still reported.
  it("names the pair when the page's article disagrees with the largest prose block", async () => {
    const result = audit.audit(
      page(
        `<article><h1>Kettles</h1><p>${prose("copper", 10)}</p></article><div class="feature"><p>${prose("ceramic", 30)}</p></div>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["worstPair"]).toBe("semantic vs density");
  });

  it("carries details that parse through the result schema", () => {
    const result = audit.audit(
      page(
        `<main><p>${prose("copper")}</p></main><aside><p>${prose("steel", 10)}</p></aside>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    const parsed = AuditResultSchema.parse(result);
    expect(typeof parsed.details?.["worstPair"]).toBe("string");
    expect(typeof parsed.details?.["worstPairSimilarity"]).toBe("number");
    expect(Array.isArray(parsed.details?.["symmetricDifference"])).toBe(true);
  });

  it("caps the symmetric difference at twelve shingles a side", () => {
    const result = audit.audit(
      page(
        `<main><p>${prose("copper", 40)}</p></main><div><p>${prose("brass", 40)}</p></div>`,
      ),
    );
    const diff = result.details?.["symmetricDifference"] as
      string[] | undefined;
    expect(diff).toBeDefined();
    expect(diff!.length).toBeLessThanOrEqual(24);
    for (const shingle of diff!)
      expect(shingle.length).toBeLessThanOrEqual(1000);
  });

  it("compares only the entry page", () => {
    const first = mockPageContext(
      "https://example.test/a",
      `<html><body><main><p>${prose("copper")}</p></main></body></html>`,
      1,
    );
    const second = mockPageContext(
      "https://example.test/b",
      "<html><body></body></html>",
      2,
    );
    const result = audit.audit(mockCheckContext([first, second]));
    expect(result.pageUrl).toBe("https://example.test/a");
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not throw on empty, malformed or huge markup", () => {
    expect(() => audit.audit(page(""))).not.toThrow();
    expect(audit.audit(page("")).status).toBe(CheckStatus.NotApplicable);
    expect(() => audit.audit(page("<main><p>unclosed <div <<<"))).not.toThrow();
    expect(() =>
      audit.audit(
        page(`<main>${`<p>${prose("tin", 2)}</p>`.repeat(800)}</main>`),
      ),
    ).not.toThrow();
  });
});
