import { describe, it, expect } from "vitest";
import { SvgBloatAudit } from "./svg-bloat";
import { mockPageContext, mockCheckContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";
import { countTokens } from "#core/gatherers/tokens";
import { parseHtml } from "#core/parser";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";

/** An unhidden SVG whose serialized markup is exactly `bytes` long. */
function svgOfBytes(bytes: number): string {
  const markup = (n: number) =>
    `<svg viewBox="0 0 1 1"><path d="${"M".repeat(n)}"></path></svg>`;
  const $ = parseHtml(`<html><body>${markup(0)}</body></html>`);
  const base = Buffer.byteLength($.html($("svg").get(0)));
  return markup(bytes - base);
}

/** A base64 data URI that counts exactly `tokens` o200k tokens. */
function dataUriOfTokens(tokens: number): string {
  const uri = (n: number) =>
    `data:image/png;base64,${"QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo".repeat(Math.ceil(n / 35)).slice(0, n)}`;
  // Base64 averages about 2.5 characters a token; search around that.
  for (let n = Math.floor(tokens * 1.5); n < tokens * 6; n += 1) {
    if (countTokens(uri(n)) === tokens) return uri(n);
  }
  throw new Error(`No data URI counts ${tokens} tokens`);
}

const pathData = (bytes: number) =>
  `<path d="${"M0 0L1 1".repeat(Math.ceil(bytes / 8))}"/>`;
const bigSvg = (bytes: number, attrs = "") =>
  `<svg ${attrs} viewBox="0 0 100 100">${pathData(bytes)}</svg>`;

describe("SvgBloatAudit", () => {
  const audit = new SvgBloatAudit();

  it("is not applicable when no SVGs exist", () => {
    const html = "<html><head></head><body><h1>Hello</h1></body></html>";
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No inline SVG");
  });

  it("passes when SVGs are small", () => {
    const html = `<html><body>${bigSvg(200)}</body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("unhidden");
  });

  it("passes when large SVGs are aria-hidden", () => {
    const html = `<html><body>${bigSvg(30000, 'aria-hidden="true"')}</body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("0 unhidden");
  });

  it('passes when large SVGs have role="presentation"', () => {
    const html = `<html><body>${bigSvg(30000, 'role="presentation"')}</body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("warns when an unhidden SVG exceeds 2KB", () => {
    const html = `<html><body>${bigSvg(4000)}</body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("exceed 2KB");
    expect(result.found).toContain("Top offenders");
  });

  it("fails when a single unhidden SVG exceeds 10KB", () => {
    const html = `<html><body>${bigSvg(12000)}</body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Severe SVG context bloat");
  });

  it("fails when total unhidden SVG bytes exceed 20KB across pages", () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        `<html><body>${bigSvg(9000)}</body></html>`,
        0,
      ),
      mockPageContext(
        "https://example.com/about",
        `<html><body>${bigSvg(9000)}${bigSvg(6000)}</body></html>`,
        1,
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("https://example.com/about");
  });

  it("warns when many small unhidden SVGs total over 8KB", () => {
    const svgs = Array.from({ length: 6 }, () => bigSvg(1500)).join("");
    const html = `<html><body>${svgs}</body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("bloating agent context");
  });

  it("warns when total unhidden SVG bytes exceed 8KB", () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        `<html><body>${bigSvg(5000)}</body></html>`,
        0,
      ),
      mockPageContext(
        "https://example.com/about",
        `<html><body>${bigSvg(5000)}</body></html>`,
        1,
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
  });
  // The data-URI fold: base64 is priced in tokens, wherever it sits.
  const base64 = (chars: number) =>
    "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo=".repeat(Math.ceil(chars / 36));

  it("counts a base64 data URI and reports its token cost", () => {
    const html = `<html><body><img src="data:image/png;base64,${base64(4000)}"><svg><path d="M0 0"/></svg></body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(result.details?.["dataUriCount"]).toBe(1);
    expect(Number(result.details?.["dataUriTokens"])).toBeGreaterThan(500);
    expect(result.found).toContain("base64");
  });

  it("counts data URIs inside a style attribute and inside a style block", () => {
    const html = `<html><head><style>.a{background:url(data:image/png;base64,${base64(600)})}</style></head><body><div style="background:url(data:image/gif;base64,${base64(600)})"></div><svg><path d="M0 0"/></svg></body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(result.details?.["dataUriCount"]).toBe(2);
  });

  // A 1x1 tracking pixel is not a token problem.
  it("ignores a data URI under the 200-character floor", () => {
    const html = `<html><body><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"><svg><path d="M0 0"/></svg></body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(result.details?.["dataUriCount"]).toBe(0);
  });

  // A data URI may carry parameters before ;base64 (RFC 2397). The payload
  // costs the same tokens either way.
  it("counts a base64 data URI that carries a charset parameter", () => {
    const html = `<html><body><img src="data:image/svg+xml;charset=utf-8;base64,${base64(2000)}"></body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(result.status).not.toBe(CheckStatus.NotApplicable);
    expect(result.details?.["dataUriCount"]).toBe(1);
    expect(result.found ?? "").toContain("image/svg+xml");
  });

  // The outer <svg>'s markup already contains the nested one, so counting
  // both would bill the same path data twice.
  it("counts a nested SVG once, inside its outermost <svg>", () => {
    const flat = audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.com/",
          `<html><body><svg>${pathData(6400)}</svg></body></html>`,
          0,
        ),
      ]),
    );
    const nested = audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.com/",
          `<html><body><svg><svg>${pathData(6400)}</svg></svg></body></html>`,
          0,
        ),
      ]),
    );
    expect(nested.details?.["svgCount"]).toBe(1);
    expect(Number(nested.details?.["svgPathTokens"])).toBe(
      Number(flat.details?.["svgPathTokens"]),
    );
    expect(Number(nested.details?.["unhiddenSvgBytes"])).toBeLessThan(
      Number(flat.details?.["unhiddenSvgBytes"]) + 20,
    );
  });

  it("does not fail three nested 7KB levels as 21KB", () => {
    const result = audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.com/",
          `<html><body><svg><svg><svg>${pathData(7000)}</svg></svg></svg></body></html>`,
          0,
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("treats an SVG nested in an aria-hidden SVG as hidden", () => {
    const result = audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.com/",
          `<html><body><svg aria-hidden="true"><svg>${pathData(12000)}</svg></svg></body></html>`,
          0,
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["unhiddenSvgCount"]).toBe(0);
  });

  it("fails on inlined base64 alone once it costs 5000 tokens", () => {
    const html = `<html><body><img src="data:image/png;base64,${base64(40000)}"></body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("alt text");
  });

  it("still counts svg path tokens and still ignores aria-hidden svgs", () => {
    const html = `<html><body>${bigSvg(3000)}${bigSvg(3000, 'aria-hidden="true"')}</body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(Number(result.details?.["svgPathTokens"])).toBeGreaterThan(0);
    expect(result.details?.["svgCount"]).toBe(2);
    expect(result.details?.["unhiddenSvgCount"]).toBe(1);
  });

  const judge = (body: string) =>
    audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.com/",
          `<html><body>${body}</body></html>`,
        ),
      ]),
    );

  it("is notApplicable on a scan that read nothing", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it.each([
    [2048, CheckStatus.Pass],
    [2049, CheckStatus.Warn],
    [10_240, CheckStatus.Warn],
    [10_241, CheckStatus.Fail],
  ])("judges one unhidden %i-byte SVG as %s", (bytes, status) => {
    const result = judge(svgOfBytes(bytes));
    expect(result.details?.["unhiddenSvgBytes"]).toBe(bytes);
    expect(result.status).toBe(status);
  });

  // Four SVGs at or under 2KB each, so only the total can move the verdict.
  it("passes at exactly 8KB of small SVGs and warns one byte over", () => {
    const at = judge(svgOfBytes(2048).repeat(4));
    expect(at.details?.["unhiddenSvgBytes"]).toBe(8192);
    expect(at.status).toBe(CheckStatus.Pass);
    const over = judge(
      svgOfBytes(2048).repeat(3) + svgOfBytes(2000) + svgOfBytes(49),
    );
    expect(over.details?.["unhiddenSvgBytes"]).toBe(8193);
    expect(over.status).toBe(CheckStatus.Warn);
    expect(over.message).toContain("unhidden SVGs total 8.0KB");
  });

  it("warns at exactly 20KB of small SVGs and fails one byte over", () => {
    const at = judge(svgOfBytes(2048).repeat(10));
    expect(at.details?.["unhiddenSvgBytes"]).toBe(20_480);
    expect(at.status).toBe(CheckStatus.Warn);
    const over = judge(
      svgOfBytes(2048).repeat(9) + svgOfBytes(2000) + svgOfBytes(49),
    );
    expect(over.details?.["unhiddenSvgBytes"]).toBe(20_481);
    expect(over.status).toBe(CheckStatus.Fail);
    expect(over.message).toContain("Severe SVG context bloat");
  });

  it.each([
    [999, CheckStatus.Pass],
    [1000, CheckStatus.Warn],
    [4999, CheckStatus.Warn],
    [5000, CheckStatus.Fail],
  ])("judges a %i-token data URI as %s", (tokens, status) => {
    const result = judge(`<img src="${dataUriOfTokens(tokens)}" alt="">`);
    expect(result.details?.["dataUriTokens"]).toBe(tokens);
    expect(result.status).toBe(status);
  });

  it("names the data-URI cost as the warn reason when no SVG is flagged", () => {
    const result = judge(`<img src="${dataUriOfTokens(1000)}" alt="">`);
    expect(result.message).toContain("inlined base64 assets cost 1000 tokens");
    expect(result.found).toContain("largest: image/png");
  });

  it("names the oversized SVG count as the warn reason", () => {
    const result = judge(svgOfBytes(3000) + svgOfBytes(3000));
    expect(result.message).toContain("2 unhidden SVG(s) exceed 2KB");
    expect(result.found).toContain("Top offenders:");
  });

  it("lists at most five offenders, largest first", () => {
    const sizes = [2100, 2560, 3500, 2700, 3200, 3000];
    const result = judge(sizes.map(svgOfBytes).join(""));
    const lines = (result.found ?? "").split("\n").slice(1);
    expect(lines).toHaveLength(5);
    expect(lines[0]).toMatch(/^3\.4KB at /);
    expect(result.found).not.toContain("2.1KB at");
  });

  // Hiding is attribute-exact: only the literal "true" removes an SVG.
  it("counts an SVG whose aria-hidden is not exactly true", () => {
    const result = judge(bigSvg(3000, 'aria-hidden="false"'));
    expect(result.details?.["unhiddenSvgCount"]).toBe(1);
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("counts path geometry in points as well as d", () => {
    const result = judge(
      `<svg><polygon points="${"0,0 1,1 ".repeat(50)}"/></svg>`,
    );
    expect(Number(result.details?.["svgPathTokens"])).toBeGreaterThan(0);
  });

  it("emits details that survive the result schema", () => {
    const result = judge(
      `${svgOfBytes(3000)}<img src="${dataUriOfTokens(1000)}" alt="">`,
    );
    const parsed = AuditResultSchema.parse(result);
    expect(parsed.details?.["dataUriCount"]).toBe(1);
    expect(parsed.details?.["unhiddenSvgCount"]).toBe(1);
  });

  it("does not throw on an empty body or an unterminated SVG", () => {
    expect(() => judge("")).not.toThrow();
    expect(judge("").status).toBe(CheckStatus.NotApplicable);
    expect(() => judge(`<svg><path d="${"M0 0".repeat(1000)}`)).not.toThrow();
  });

  it("is notApplicable only when neither bucket has anything in it", () => {
    const html = "<html><body><p>Prose only.</p></body></html>";
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });
});
