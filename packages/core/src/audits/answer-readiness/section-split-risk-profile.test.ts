import { describe, it, expect } from "vitest";
import { SectionSplitRiskProfileAudit } from "./section-split-risk-profile";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { AuditResultSchema } from "#core/schemas";
import { countTokens } from "#core/gatherers/tokens";
import type { CheckContext } from "#core/check-context";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";

/** Roughly `n` tokens of ordinary prose. */
const prose = (n: number) =>
  Array.from(
    { length: Math.ceil(n / 12) },
    (_v, i) =>
      `Sentence ${i} explains how the copper kettle behaves on a gas hob for readers.`,
  ).join(" ");

const page = (body: string): CheckContext =>
  mockCheckContext([
    mockPageContext(
      "https://example.com/kettles",
      `<html><head><title>Kettles</title></head><body><main><h1>Kettles</h1>${body}</main></body></html>`,
      1,
    ),
  ]);

const section = (heading: string, tokens: number) =>
  `<h2>${heading}</h2><p>${prose(tokens)}</p>`;

describe("SectionSplitRiskProfileAudit", () => {
  const audit = new SectionSplitRiskProfileAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable on a page under one retrieval window", async () => {
    expect(audit.audit(page(section("Boiling", 100))).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("passes a long page cut into sections that each fit the window", async () => {
    const body = ["Boiling", "Descaling", "Warranty", "Storage"]
      .map((heading) => section(heading, 300))
      .join("");
    const result = audit.audit(page(body));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("flags a section over 512 tokens as SPLIT with its headless tail count", async () => {
    const body = section("Boiling", 1600) + section("Descaling", 200);
    const result = audit.audit(page(body));
    expect(result.found).toContain("SPLIT");
    // ceil(tokens / 512) - 1 headless tails.
    expect(Number(result.details?.["worstSeverity"])).toBeGreaterThanOrEqual(2);
  });

  it("flags a long page with fewer than two h2 elements as BLOB", async () => {
    const result = audit.audit(page(`<p>${prose(900)}</p>`));
    expect(result.found).toContain("BLOB");
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("flags a section under 25 tokens as THIN", async () => {
    const body = section("Boiling", 700) + "<h2>Note</h2><p>Short.</p>";
    const result = audit.audit(page(body));
    expect(result.found).toContain("THIN");
  });

  // THIN is reported, but no source ties a short section to a lost answer:
  // a section inside the window cannot be cut, so it cannot chunk badly.
  it("passes a page whose only findings are THIN cards, reporting them", async () => {
    const body =
      ["Boiling", "Descaling", "Warranty"]
        .map((h) => section(h, 300))
        .join("") +
      "<h3>Fast</h3><p>Boils in three minutes.</p><h2>Newsletter</h2><p>Sign up below.</p>";
    const result = audit.audit(page(body));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("THIN");
  });

  it("flags a table whose markdown exceeds the window as ATOMIC-SPLIT", async () => {
    const rows = Array.from(
      { length: 90 },
      (_v, i) =>
        `<tr><td>Row ${i} model name</td><td>Capacity ${i} litres</td><td>Copper body</td></tr>`,
    ).join("");
    const body =
      section("Boiling", 200) +
      `<h2>Specifications</h2><table><tr><th>Model</th><th>Capacity</th><th>Body</th></tr>${rows}</table>`;
    const result = audit.audit(page(body));
    expect(result.found).toContain("ATOMIC-SPLIT");
  });

  it("reports headingDistance as the one actionable number", async () => {
    const result = audit.audit(
      page(section("Boiling", 700) + section("Descaling", 200)),
    );
    expect(Number(result.details?.["headingDistance"])).toBeGreaterThan(0);
  });

  it("scores the share of body tokens living inside the window", async () => {
    const result = audit.audit(
      page(section("Boiling", 1600) + section("Descaling", 200)),
    );
    const score = Number(result.details?.["score"]);
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThan(0.5);
  });

  // Real BPE counts, never chars / 4.
  it("counts tokens with the o200k tokenizer", async () => {
    const text = prose(600);
    const result = audit.audit(
      page(`<h2>Boiling</h2><p>${text}</p><h2>Care</h2><p>${prose(200)}</p>`),
    );
    const reported = Number((result.details!["sectionTokens"] as string[])[0]);
    expect(reported).toBeCloseTo(countTokens(`Boiling ${text}`), -1);
  });

  it("registers as a scored grade-B audit", () => {
    const { meta } = SectionSplitRiskProfileAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.weight).toBeCloseTo(0.6);
  });
  /** Body text of exactly `n` tokens, found by growing a word run. */
  const exactTokens = (n: number) => {
    let words = n;
    let text = "kettle ".repeat(words).trim();
    while (countTokens(text) > n) text = "kettle ".repeat(--words).trim();
    while (countTokens(text) < n) text = `${text} a`;
    return text;
  };
  const bare = (text: string): CheckContext =>
    mockCheckContext([
      mockPageContext(
        "https://example.com/kettles",
        `<html><body><main><p>${text}</p></main></body></html>`,
        1,
      ),
    ]);

  it("is notApplicable at 511 body tokens and judges the page at 512", () => {
    const below = exactTokens(511);
    expect(countTokens(below)).toBe(511);
    expect(audit.audit(bare(below)).status).toBe(CheckStatus.NotApplicable);
    const at = exactTokens(512);
    expect(countTokens(at)).toBe(512);
    const result = audit.audit(bare(at));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["blob"]).toBe(true);
  });

  it("warns when the in-window share sits between 0.7 and 0.9", () => {
    const body = [
      section("One", 300),
      section("Two", 300),
      section("Three", 300),
      section("Four", 300),
      section("Five", 300),
      section("Six", 300),
      section("Long", 500),
    ].join("");
    const result = audit.audit(page(body));
    const score = Number(result.details?.["score"]);
    expect(score).toBeGreaterThanOrEqual(0.7);
    expect(score).toBeLessThan(0.9);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("section-level finding(s)");
  });

  it("fails when less than 70% of the text sits inside the window", () => {
    const body = [section("One", 300), section("Long", 1400)].join("");
    const result = audit.audit(page(body));
    expect(Number(result.details?.["score"])).toBeLessThan(0.7);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("will arrive as chunks with no heading");
    expect(() => AuditResultSchema.parse(result)).not.toThrow();
  });

  it("does not throw on unclosed markup", () => {
    const result = audit.audit(page(`<h2>One<p>${prose(800)}<h2>Two<p>text`));
    expect(Object.values(CheckStatus)).toContain(result.status);
  });
});
