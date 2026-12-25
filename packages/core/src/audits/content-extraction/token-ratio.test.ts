import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { TokenRatioAudit } from "./token-ratio";
import { AuditResultSchema } from "#core/schemas";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import {
  attributableFixture,
  mockCheckContext,
  mockPageContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { AuditTier, CheckStatus } from "#core/types";

describe("TokenRatioAudit", () => {
  const audit = new TokenRatioAudit();

  it("passes when the page is mostly content text", () => {
    const text = "meaningful content words ".repeat(200);
    const html = `<html><head><title>T</title></head><body><main><h1>Hi</h1><p>${text}</p></main></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.displayValue).toContain("%");
  });

  it("reports a content share between the former 5% and 15% thresholds", () => {
    const text = "some real content here. ".repeat(10); // ~240 chars of text
    const padding = `<div class="${"a".repeat(40)}"></div>`.repeat(50); // ~2.5k chars of markup, no text
    const html = `<html><body><main><p>${text}</p>${padding}</main></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(parseFloat(result.displayValue!)).toBeGreaterThan(5);
    expect(parseFloat(result.displayValue!)).toBeLessThan(15);
    expect(TokenRatioAudit.meta.tier).toBe(AuditTier.Informative);
    expect(TokenRatioAudit.meta.weight).toBe(0);
  });

  it("reports less than 5% content without penalizing the page", () => {
    const padding =
      `<div class="${"a".repeat(200)}" data-x="${"b".repeat(200)}"><span></span></div>`.repeat(
        100,
      );
    const html = `<html><body><main>${padding}<p>Buy now</p></main></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(parseFloat(result.displayValue!)).toBeLessThan(5);
  });

  it("ignores inline script and style weight in the content measure", () => {
    const text = "visible words only ".repeat(100);
    const script = `<script>${"var x = 1;".repeat(20000)}</script>`;
    const style = `<style>${".product{display:block}".repeat(50)}</style>`;
    const measure = (assets: string) =>
      audit.audit(
        mockCheckContext([
          mockPageContext(
            "https://example.com/",
            `<html><body><main><p>${text}</p>${assets}</main></body></html>`,
            0,
          ),
        ]),
      );
    const lean = measure("");
    const result = measure(script + style);
    expect(lean.status).toBe(CheckStatus.Pass);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["contentTokens"]).toBe(
      lean.details?.["contentTokens"],
    );
    expect(Number(result.details?.["deliveredTokens"])).toBeGreaterThan(
      Number(lean.details?.["deliveredTokens"]),
    );
  });

  it("returns na when the body is empty", () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", "", 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("counts a commented-out script only in the comment bucket", () => {
    const body = `<html><body><main><p>${"words here ".repeat(80)}</p></main><!--<script>${"var x=1;".repeat(50)}</script>--></body></html>`;
    const details = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", body)]),
    ).details;
    expect(details?.["script"]).toBe(0);
    expect(Number(details?.["comment"])).toBeGreaterThan(0);
  });
  // The signal-density fold: BPE tokens, not characters. Base64 tokenizes far
  // worse than prose of the same length, and the ratio must show that.
  it("measures tokens, so base64 padding costs more than prose padding", () => {
    const body = (padding: string) =>
      `<html><body><main><p>${"meaningful content words ".repeat(40)}</p><!--${padding}--></main></body></html>`;
    const base64 = "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo=".repeat(150);
    const prose = "the quick brown fox jumps over the lazy dog again ".repeat(
      105,
    );
    const ratioOf = (html: string) => {
      const result = audit.audit(
        mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
      );
      return (
        Number(result.details?.["contentTokens"]) /
        Number(result.details?.["deliveredTokens"])
      );
    };
    expect(Math.abs(base64.length - prose.length) / prose.length).toBeLessThan(
      0.05,
    );
    expect(ratioOf(body(base64))).toBeLessThan(ratioOf(body(prose)));
  });

  it("names the extractor it used for the numerator", () => {
    const text = "The mug holds three hundred millilitres of coffee. ".repeat(
      30,
    );
    const html = `<html><head><title>Mug</title></head><body><article><h1>Mug</h1><p>${text}</p></article></body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(result.details?.["extractor"]).toBe("readability");
    expect(result.displayValue).toContain("readability");
  });

  it("falls back to the semantic extractor when readability declines", () => {
    const html = "<html><body></body></html>";
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(result.details?.["extractor"]).toBe("semantic");
  });

  it.each(["</style >", "</style/>", "</script >"])(
    "keeps content after the end tag %j out of the script and style buckets",
    (endTag) => {
      const tag = endTag.startsWith("</style") ? "style" : "script";
      const body = (end: string) =>
        `<html><head><${tag}>${"a{b:c}".repeat(20)}${end}</head><body><main><p>${"words here ".repeat(80)}</p></main><${tag}>x</${tag}></body></html>`;
      const details = (html: string) =>
        audit.audit(
          mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
        ).details as Record<string, number>;
      // The same page with a plain end tag counts the same bucket tokens.
      const plain = details(body(`</${tag}>`));
      expect(details(body(endTag))[tag]).toBeLessThanOrEqual(plain[tag]! + 2);
    },
  );

  it("is notApplicable on a scan that read nothing", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when the body is only whitespace", () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", "<html></html>", 0),
    ]);
    ctx.pages[0]!.fetchResult.body = "  \n\t ";
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("Empty body");
  });

  it("is notApplicable with its measurement when no main content is extracted", () => {
    const html = `<html><head><script>${"var x=1;".repeat(50)}</script></head><body></body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("no readable main content");
    expect(result.details?.["contentTokens"]).toBe(0);
    expect(Number(result.details?.["script"])).toBeGreaterThan(0);
    expect(() => AuditResultSchema.parse(result)).not.toThrow();
  });

  it("emits details that survive the result schema", () => {
    const html = `<html><body><main><p>${"words here ".repeat(80)}</p></main></body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    const parsed = AuditResultSchema.parse(result);
    expect(parsed.details?.["extractor"]).toBe("readability");
    expect(result.displayValue).toMatch(
      /^\d+\.\d% content \(\d+ of \d+ o200k tokens, extracted by readability\)$/,
    );
  });

  it("measures only the entry page", () => {
    const lean = `<html><body><main><p>${"words here ".repeat(80)}</p></main></body></html>`;
    const heavy = `<html><body><main><p>Buy</p></main><script>${"var x=1;".repeat(5000)}</script></body></html>`;
    const result = audit.audit(
      mockCheckContext([
        mockPageContext("https://example.com/", lean, 0),
        mockPageContext("https://example.com/heavy", heavy, 1),
      ]),
    );
    expect(result.pageUrl).toBe("https://example.com/");
    expect(result.details?.["script"]).toBe(0);
  });

  it("does not throw on an unclosed script or a very large body", () => {
    const unclosed = `<html><body><main><p>${"words here ".repeat(80)}</p></main><script>var x = 1;`;
    expect(() =>
      audit.audit(
        mockCheckContext([
          mockPageContext("https://example.com/", unclosed, 0),
        ]),
      ),
    ).not.toThrow();
    const huge = `<html><body><main><p>${"words here ".repeat(80)}</p></main><!--${"x".repeat(2_100_000)}--></body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", huge, 0)]),
    );
    const d = result.details as Record<string, number>;
    expect(result.status).toBe(CheckStatus.Pass);
    expect(
      d["script"]! + d["style"]! + d["comment"]! + d["text"]! + d["structure"]!,
    ).toBe(d["deliveredTokens"]);
  });

  it("splits the denominator into buckets that sum to the delivered tokens", () => {
    const html = `<html><head><style>${".a{color:red}".repeat(50)}</style></head><body><!-- note --><main><p>${"words here ".repeat(80)}</p></main><script>${"var x=1;".repeat(50)}</script></body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    const d = result.details as Record<string, number>;
    expect(d["script"]).toBeGreaterThan(0);
    expect(d["style"]).toBeGreaterThan(0);
    expect(d["comment"]).toBeGreaterThan(0);
    expect(
      d["script"]! + d["style"]! + d["comment"]! + d["text"]! + d["structure"]!,
    ).toBe(d["deliveredTokens"]);
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new TokenRatioAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      TokenRatioAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === TokenRatioAudit.meta.id)?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
});
