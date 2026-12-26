import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { PreambleTaxTokensBeforeTheFirstContentTokenAudit } from "./preamble-tax";
import {
  attributableFixture,
  mockCheckContext,
  mockPageContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { AuditResultSchema } from "#core/schemas";
import { countTokens } from "#core/gatherers/tokens";
import type { CheckContext } from "#core/check-context";
import {
  AuditTier,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
} from "#core/types";

const prose = (n: number) =>
  Array.from(
    { length: n },
    (_v, i) =>
      `Sentence number ${i} explains how the mug keeps coffee hot for hours.`,
  ).join(" ");

const page = (head: string, body: string): CheckContext =>
  mockCheckContext([
    mockPageContext(
      "https://example.com/",
      `<html><head>${head}</head><body>${body}</body></html>`,
      0,
    ),
  ]);

/**
 * A page whose preamble is exactly `target` tokens long.
 *
 * The preamble is everything ahead of the first content character, so the
 * search pads a leading comment until the prefix counts `target` tokens.
 */
function pageWithPreamble(target: number): CheckContext {
  const before = (pad: number) =>
    `<html><head><!--${" a".repeat(pad)}--></head><body><main><p>`;
  for (let pad = Math.max(0, target - 40); pad < target + 40; pad += 1) {
    if (countTokens(before(pad)) === target) {
      return mockCheckContext([
        mockPageContext(
          "https://example.com/",
          `${before(pad)}${prose(30)}</p></main></body></html>`,
          0,
        ),
      ]);
    }
  }
  throw new Error(`No padding yields a ${target}-token preamble`);
}

describe("PreambleTaxTokensBeforeTheFirstContentTokenAudit", () => {
  const audit = new PreambleTaxTokensBeforeTheFirstContentTokenAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("passes when the main content starts immediately", async () => {
    const result = audit.audit(
      page(
        "<title>Mugs</title>",
        `<main><h1>Mugs</h1><p>${prose(30)}</p></main>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails when the content sits behind a huge inline style block", async () => {
    const css =
      ".selector-name{color:#ffffff;background:#000000;padding:12px}".repeat(
        1200,
      );
    const result = audit.audit(
      page(
        `<style>${css}</style>`,
        `<main><h1>Mugs</h1><p>${prose(30)}</p></main>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("style");
  });

  it("names the largest pre-content node with its token cost and line", async () => {
    const css = ".selector-name{color:#ffffff}".repeat(1200);
    const result = audit.audit(
      page(
        `\n<style>${css}</style>`,
        `<main><h1>Mugs</h1><p>${prose(30)}</p></main>`,
      ),
    );
    expect(result.found).toMatch(/<style> at line \d+/);
    expect(Number(result.details?.["largestNodeTokens"])).toBeGreaterThan(1000);
  });

  it("warns between 2000 and 10000 preamble tokens", async () => {
    const css = ".selector-name{color:#ffffff}".repeat(400);
    const result = audit.audit(
      page(
        `<style>${css}</style>`,
        `<main><h1>Mugs</h1><p>${prose(30)}</p></main>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(Number(result.details?.["preambleTokens"])).toBeGreaterThan(2000);
    expect(Number(result.details?.["preambleTokens"])).toBeLessThan(10000);
  });

  it("reports the offset as a share of the whole document", async () => {
    const result = audit.audit(page("", `<main><p>${prose(30)}</p></main>`));
    const share = Number(result.details?.["preambleShare"]);
    expect(share).toBeGreaterThanOrEqual(0);
    expect(share).toBeLessThanOrEqual(1);
  });

  // Guessing an offset would invent the finding. Saying so is the honest result.
  it("is notApplicable when the extracted content cannot be located in the body", async () => {
    const ctx = page("", `<main><p>${prose(30)}</p></main>`);
    // A body the parsed page does not correspond to: nothing to locate.
    ctx.pages[0]!.fetchResult.body =
      "<html><body><p>Different document entirely.</p></body></html>";
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("is notApplicable when no main content can be extracted", async () => {
    const result = audit.audit(page("", '<nav><a href="/">Home</a></nav>'));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("locates prose with encoded punctuation and nonbreaking spaces", () => {
    const result = audit.audit(
      page(
        "",
        `<main><p>${"Coffee &amp; tea &lt; hot &gt; cold &quot;cup&quot; &#39;mug&#39; &apos;warm&apos; &nbsp; ".repeat(
          30,
        )}</p></main>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["largestNodeTokens"]).toBe(0);
  });

  // WordPress writes curly quotes and dashes as numeric and named entities.
  // Any entity the projection cannot decode breaks the match and hides the
  // page from the measurement.
  it("locates prose that opens with numeric and named entities", () => {
    const result = audit.audit(
      page(
        "",
        `<main><p>It&#8217;s hot &mdash; &#x201C;really&#x201D; &hellip; &#128512; ${prose(30)}</p></main>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("still measures a preamble ahead of entity-laden prose", () => {
    const result = audit.audit(
      page(
        `<style>${"p{color:red}".repeat(4000)}</style>`,
        `<main><p>Caf&eacute; &copy; It&#8217;s hot ${prose(30)}</p></main>`,
      ),
    );
    expect(result.status).not.toBe(CheckStatus.NotApplicable);
    expect(Number(result.details?.["preambleTokens"])).toBeGreaterThan(2000);
  });

  it("states the pass bound as at most 2000 tokens, matching the rule", () => {
    const result = audit.audit(page("", `<main><p>${prose(30)}</p></main>`));
    expect(result.expected ?? "").toBe(
      "At most 2000 tokens before the first content token",
    );
  });

  // A "<" not followed by a tag name is text, as the HTML tokenizer reads it.
  it("locates prose that contains a bare < character", () => {
    const result = audit.audit(
      page("", `<main><p>Prices &lt; 5 and 3 < 4 > 2. ${prose(30)}</p></main>`),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("counts a leading comment and keeps it as the largest preamble node", () => {
    const result = audit.audit(
      page(
        `\n<!--${"build metadata ".repeat(400)}-->\n<style>p{color:red}</style>`,
        `<main><p>${prose(30)}</p></main>`,
      ),
    );
    expect(result.details?.["largestNode"]).toBe("comment");
    expect(result.details?.["largestNodeLine"]).toBe(2);
    expect(Number(result.details?.["largestNodeTokens"])).toBeGreaterThan(400);
  });

  it.each(["<!--unclosed", "<style>unclosed", "<unfinished"])(
    "declines an offset when the raw document ends with %s",
    (body) => {
      const ctx = page("", `<main><p>${prose(30)}</p></main>`);
      ctx.pages[0]!.fetchResult.body = body;
      expect(audit.audit(ctx).status).toBe(CheckStatus.NotApplicable);
    },
  );

  it.each([
    [2000, CheckStatus.Pass],
    [2001, CheckStatus.Warn],
    [10_000, CheckStatus.Warn],
    [10_001, CheckStatus.Fail],
  ])("judges a %i-token preamble as %s", (tokens, status) => {
    const result = audit.audit(pageWithPreamble(tokens));
    expect(result.details?.["preambleTokens"]).toBe(tokens);
    expect(result.status).toBe(status);
  });

  it("names the token count in the fail and warn messages", () => {
    const fail = audit.audit(pageWithPreamble(10_001));
    expect(fail.message).toContain("10001 tokens before reaching your content");
    expect(fail.displayValue).toBe("10001 tokens of preamble");
    expect(fail.remediation).toContain("external files");
    const warn = audit.audit(pageWithPreamble(2001));
    expect(warn.message).toContain("2001 tokens before reaching your content");
    expect(warn.remediation).toContain("heaviest inline block");
  });

  // 199 characters is below the floor, 200 is on it.
  it("needs 200 characters of extracted content", () => {
    const short = audit.audit(
      page("", `<main><p>${"x".repeat(199)}</p></main>`),
    );
    expect(short.status).toBe(CheckStatus.NotApplicable);
    expect(short.found).toContain("199 characters extracted");
    const enough = audit.audit(
      page("", `<main><p>${"x".repeat(200)}</p></main>`),
    );
    expect(enough.status).toBe(CheckStatus.Pass);
  });

  it("measures only the entry page", () => {
    const css = ".selector-name{color:#ffffff}".repeat(1200);
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        `<html><body><main><p>${prose(30)}</p></main></body></html>`,
        0,
      ),
      mockPageContext(
        "https://example.com/heavy",
        `<html><head><style>${css}</style></head><body><main><p>${prose(30)}</p></main></body></html>`,
        1,
      ),
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
  });

  // The blob is invisible, so the visible copy below it is where content starts.
  it("does not mistake a state blob that repeats the content for the content", () => {
    const blob = `<script>window.__STATE__ = {"text": "${prose(200)}"}</script>`;
    const result = audit.audit(
      page("", `${blob}<main><p>${prose(200)}</p></main>`),
    );
    expect(result.status).not.toBe(CheckStatus.NotApplicable);
    expect(result.details?.["largestNode"]).toBe("<script>");
    expect(Number(result.details?.["preambleTokens"])).toBeGreaterThan(
      Number(result.details?.["largestNodeTokens"]),
    );
  });

  it("reads upper-case script tags and names an inline svg", () => {
    const upper = audit.audit(
      page(
        "",
        `<SCRIPT>var x = "${"a".repeat(30_000)}";</SCRIPT><main><p>${prose(30)}</p></main>`,
      ),
    );
    expect(upper.status).not.toBe(CheckStatus.NotApplicable);
    expect(upper.details?.["largestNode"]).toBe("<script>");
    const svg = audit.audit(
      page(
        "",
        `<svg>${"<path d='M0 0L10 10'/>".repeat(500)}</svg><main><p>${prose(30)}</p></main>`,
      ),
    );
    expect(svg.details?.["largestNode"]).toBe("<svg>");
  });

  it("emits details that survive the result schema", () => {
    const result = audit.audit(pageWithPreamble(2001));
    const parsed = AuditResultSchema.parse(result);
    expect(parsed.details?.["extractor"]).toBe("readability");
    expect(parsed.details?.["largestNode"]).toBe("comment");
  });

  it("declines an empty body without throwing", () => {
    const ctx = page("", `<main><p>${prose(30)}</p></main>`);
    ctx.pages[0]!.fetchResult.body = "";
    expect(audit.audit(ctx).status).toBe(CheckStatus.NotApplicable);
  });

  it("registers as an informative grade-C audit", () => {
    const { meta } = PreambleTaxTokensBeforeTheFirstContentTokenAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.C);
    expect(meta.tier).toBe(AuditTier.Informative);
    expect(meta.weight).toBe(0);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new PreambleTaxTokensBeforeTheFirstContentTokenAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      PreambleTaxTokensBeforeTheFirstContentTokenAudit.meta.id,
    );
    expect(
      plan.skipped.find(
        (stub) =>
          stub.id === PreambleTaxTokensBeforeTheFirstContentTokenAudit.meta.id,
      )?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
});

describe("PreambleTaxTokensBeforeTheFirstContentTokenAudit entity decoding across scans", () => {
  const audit = new PreambleTaxTokensBeforeTheFirstContentTokenAudit();

  // The decoded-name cache is shared by the process. A page full of invented
  // names must not stop a later scan from decoding real ones.
  it("still decodes real names after a page of invented ones", () => {
    const invented = Array.from({ length: 5000 }, (_, i) => `&zz${i};`).join(
      " ",
    );
    audit.audit(page("", `<main><p>${invented} ${prose(30)}</p></main>`));
    const result = audit.audit(
      page(
        "",
        `<main><p>Caf&eacute; &lsaquo;x&rsaquo; &hellip; ${prose(30)}</p></main>`,
      ),
    );
    expect(result.status).not.toBe(CheckStatus.NotApplicable);
  });
});
