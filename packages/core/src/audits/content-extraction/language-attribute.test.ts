import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { LanguageAttributeAudit } from "./language-attribute";
import {
  attributableFixture,
  mockCheckContext,
  mockPageContext,
  shellSiteContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

describe("LanguageAttributeAudit", () => {
  const audit = new LanguageAttributeAudit();

  it("passes when <html lang> is set", () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        '<html lang="en"><head></head><body></body></html>',
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain('lang="en"');
  });

  it("fails when <html> has no lang attribute", () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        "<html><head></head><body></body></html>",
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No lang attribute");
  });

  it("declines when there are no pages", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("passes pages with different declared languages", () => {
    const pages = [
      mockPageContext(
        "https://example.com/en",
        '<html lang="en"><body>English</body></html>',
      ),
      mockPageContext(
        "https://example.com/bg",
        '<html lang="bg"><body>Български</body></html>',
      ),
    ];
    const forward = audit.audit(mockCheckContext(pages));
    expect(forward.status).toBe(CheckStatus.Pass);
    expect(forward.found).toContain("2/2");
    expect(audit.audit(mockCheckContext([...pages].reverse()))).toEqual(
      forward,
    );
  });

  it("reports all missing or blank declarations in any page order", () => {
    const good = mockPageContext(
      "https://example.com/z",
      '<html lang="en"><body>Good</body></html>',
    );
    const missing = mockPageContext(
      "https://example.com/a",
      "<html><body>No declaration</body></html>",
    );
    const blank = mockPageContext(
      "https://example.com/b",
      '<html lang="  "><body>Blank declaration</body></html>',
    );
    const orders = [
      [good, missing, blank],
      [blank, good, missing],
      [missing, blank, good],
    ];
    const results = orders.map((pages) => {
      const original = [...pages];
      const result = audit.audit(mockCheckContext(pages));
      expect(pages).toEqual(original);
      return result;
    });
    expect(results.map((result) => result.status)).toEqual([
      CheckStatus.Fail,
      CheckStatus.Fail,
      CheckStatus.Fail,
    ]);
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
    expect(results[0]!.found).toContain("1/3");
    expect(results[0]!.found).toContain(missing.url);
    expect(results[0]!.found).toContain(blank.url);
    expect(results[0]!.found).not.toContain(good.url);
    expect(results[0]!.pageUrl).toBe(missing.url);
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new LanguageAttributeAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      LanguageAttributeAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === LanguageAttributeAudit.meta.id)
        ?.status,
    ).toBe(CheckStatus.NotApplicable);
  });

  // `requires` deliberately omits `rendered-body`: `<html lang>` is served
  // before any body renders.
  it("still judges a page that served no readable text", async () => {
    const result = new LanguageAttributeAudit().audit(shellSiteContext());
    expect(result.status).not.toBe(CheckStatus.NotApplicable);
  });

  it("fails a single page whose lang is whitespace only", () => {
    const result = audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.test/",
          '<html lang="   "><body>Text</body></html>',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No lang attribute");
    expect(result.pageUrl).toBe("https://example.test/");
  });

  it("does not accept a lang attribute placed on <body> instead of <html>", () => {
    const result = audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.test/",
          '<html><body lang="en"><p lang="en">Text</p></body></html>',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("does not treat meta Content-Language as a fallback", () => {
    const result = audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.test/",
          '<html><head><meta http-equiv="Content-Language" content="en"></head><body>Text</body></html>',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("passes any non-empty value without validating it as BCP 47", () => {
    const result = audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.test/",
          '<html lang="not-a-real-tag!"><body>Text</body></html>',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("uses the multi-page messages when more than one page is judged", () => {
    const good = mockPageContext(
      "https://example.test/a",
      '<html lang="en"><body>A</body></html>',
    );
    const bad = mockPageContext(
      "https://example.test/b",
      "<html><body>B</body></html>",
    );
    const pass = audit.audit(
      mockCheckContext([
        good,
        mockPageContext(
          "https://example.test/c",
          '<html lang="de"><body>C</body></html>',
        ),
      ]),
    );
    expect(pass.status).toBe(CheckStatus.Pass);
    expect(pass.message).toBe(
      "Every scanned page declares a non-empty lang attribute.",
    );
    expect(pass.pageUrl).toBeUndefined();

    const fail = audit.audit(mockCheckContext([good, bad]));
    expect(fail.status).toBe(CheckStatus.Fail);
    expect(fail.message).toBe(
      "1/2 scanned pages lack a non-empty lang attribute.",
    );
    expect(fail.found).toContain("1/2 pages with a non-empty lang attribute");
    expect(AuditResultSchema.safeParse(fail).success).toBe(true);
    expect(AuditResultSchema.safeParse(pass).success).toBe(true);
  });

  it("does not throw on empty or malformed markup", () => {
    const pages = [
      mockPageContext("https://example.test/empty", ""),
      mockPageContext("https://example.test/broken", "<html lang=<<<<body"),
      mockPageContext(
        "https://example.test/huge",
        `<html lang="en"><body>${"<div>x</div>".repeat(20000)}</body></html>`,
      ),
    ];
    expect(() => audit.audit(mockCheckContext(pages))).not.toThrow();
    const result = audit.audit(mockCheckContext(pages));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("https://example.test/empty");
  });
});
