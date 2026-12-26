import { describe, it, expect } from "vitest";
import { FormActionabilityAudit } from "./form-actionability";
import { mockPageContext, mockCheckContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

const page = (html: string) =>
  mockCheckContext([mockPageContext("https://example.com/contact", html, 0)]);

describe("FormActionabilityAudit", () => {
  const audit = new FormActionabilityAudit();

  it("uses the first explicit label when labels disagree on field purpose", () => {
    const result = audit.audit(
      page(
        '<label for="field">Reference</label><form><input id="field" name="reference"></form><label for="field">Email</label>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("returns na when no forms are present", () => {
    const result = audit.audit(
      page("<html><body><h1>Hello</h1></body></html>"),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("returns na when forms have no fillable fields", () => {
    const html = `<html><body>
      <form action="/go" method="post">
        <input type="hidden" name="token" value="x" />
        <button type="submit">Go</button>
      </form>
    </body></html>`;
    const result = audit.audit(page(html));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("passes for a fully labeled form with standard autocomplete", () => {
    const html = `<html><body>
      <form action="/api/contact" method="post">
        <label for="full-name">Full name</label>
        <input id="full-name" name="name" type="text" autocomplete="name" />
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="email" />
        <label>Message
          <textarea name="message"></textarea>
        </label>
        <input type="submit" value="Send" />
      </form>
    </body></html>`;
    const result = audit.audit(page(html));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.score).toBe(1);
  });

  it("passes with aria-label association instead of <label>", () => {
    const html = `<html><body>
      <form action="/search" method="get">
        <input name="q" type="search" aria-label="Search query" />
      </form>
    </body></html>`;
    const result = audit.audit(page(html));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails for unlabeled inputs and a div role=textbox", () => {
    const html = `<html><body>
      <form action="/signup" method="post">
        <input name="email" type="email" />
        <input name="phone" type="tel" />
        <input name="fullName" type="text" />
        <div role="textbox" id="bio"></div>
      </form>
    </body></html>`;
    const result = audit.audit(page(html));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.score).toBe(0);
    expect(result.found).toContain("not a native form element");
    expect(result.found).toContain("missing autocomplete");
  });

  it("warns when between 50% and 90% of fields are actionable", () => {
    const html = `<html><body>
      <form action="/api/contact" method="post">
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="email" />
        <input name="company" type="text" />
      </form>
    </body></html>`;
    const result = audit.audit(page(html));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.score).toBe(0.5);
  });

  it("flags identity fields with non-standard autocomplete values", () => {
    const html = `<html><body>
      <form action="/signup" method="post">
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="on" />
        <input name="q" type="text" />
      </form>
    </body></html>`;
    const result = audit.audit(page(html));
    // Only the unlabelled `q` counts against the share; autocomplete is
    // reported, not scored.
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("non-standard autocomplete");
  });

  it("truncates the non-actionable field list to 10 entries", () => {
    const inputs = Array.from(
      { length: 12 },
      (_, i) => `<input name="f${i}" type="text" />`,
    ).join("\n");
    const html = `<html><body><form action="/x" method="post">${inputs}</form></body></html>`;
    const result = audit.audit(page(html));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("and 2 more");
  });

  // Absorbed from 5.22 (webmcp-input-quality): the name attribute becomes the
  // property name in a declarative WebMCP tool's input schema, so a nameless
  // control is not a callable parameter — and WebMCP forms are just forms, so
  // they are evaluated by the same rules as every other form.
  describe("field names and WebMCP forms (absorbs 5.22)", () => {
    it("flags a fillable field with no name attribute", () => {
      const html = `<html><body>
        <form action="/x" method="post">
          <label for="q">Query</label>
          <input id="q" type="text" />
        </form>
      </body></html>`;
      const result = audit.audit(page(html));
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toContain("no name attribute");
    });

    it("evaluates a WebMCP-declared form like any other form", () => {
      const html = `<html><body>
        <form toolname="searchProducts" tooldescription="Search products">
          <label for="query">Search query</label>
          <input id="query" name="query" type="text" />
          <label for="max">Maximum price</label>
          <input id="max" name="maxPrice" type="number" />
        </form>
      </body></html>`;
      const result = audit.audit(page(html));
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("2/2");
    });

    it("names the WebMCP consequence when a declared tool has a nameless field", () => {
      const html = `<html><body>
        <form toolname="searchProducts" tooldescription="Search products">
          <label for="query">Search query</label>
          <input id="query" type="text" />
        </form>
      </body></html>`;
      const result = audit.audit(page(html));
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toContain("WebMCP");
    });

    it("does not accept a placeholder as a label", () => {
      const html = `<html><body>
        <form toolname="searchProducts">
          <input name="query" type="text" placeholder="e.g. red running shoes" />
        </form>
      </body></html>`;
      const result = audit.audit(page(html));
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toContain("no explicit label");
    });
  });

  // The two source audits disagreed on label scope; the merged audit resolves
  // that. The framework-id case is a regression guard, not a bug fix: the
  // "selector over-escaping" both 2026-08-20 reviews named does not reproduce
  // against the selector engine this repo ships.
  describe("label association", () => {
    it("resolves a framework id containing a colon", () => {
      const html = `<html><body>
        <form action="/x" method="post">
          <label for="form:email">Email</label>
          <input id="form:email" name="email" type="email" autocomplete="email" />
        </form>
      </body></html>`;
      const result = audit.audit(page(html));
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("accepts a <label for> that lives outside the <form> element", () => {
      const html = `<html><body>
        <label for="email">Email</label>
        <form action="/x" method="post">
          <input id="email" name="email" type="email" autocomplete="email" />
        </form>
      </body></html>`;
      const result = audit.audit(page(html));
      expect(result.status).toBe(CheckStatus.Pass);
    });
  });
});

describe("FormActionabilityAudit thresholds and edge input", () => {
  const audit = new FormActionabilityAudit();
  const good = (i: number) =>
    `<label for="g${i}">Reference ${i}</label><input id="g${i}" name="ref${i}">`;
  const bad = (i: number) => `<input name="bad${i}">`;
  const form = (goods: number, bads: number) =>
    `<form>${Array.from({ length: goods }, (_, i) => good(i)).join("")}${Array.from({ length: bads }, (_, i) => bad(i)).join("")}</form>`;

  it("passes at exactly 90% actionable and warns just below", () => {
    const at = audit.audit(page(form(9, 1)));
    expect(at.status).toBe(CheckStatus.Pass);
    expect(at.found).toContain("9/10 fields actionable (90%)");
    expect(at.pageUrl).toBe("https://example.com/contact");
    const below = audit.audit(page(form(8, 1)));
    expect(below.status).toBe(CheckStatus.Warn);
    expect(below.found).toContain("8/9 fields actionable (89%)");
  });

  it("warns at exactly 50% actionable and fails just below", () => {
    const at = audit.audit(page(form(2, 2)));
    expect(at.status).toBe(CheckStatus.Warn);
    const below = audit.audit(page(form(4, 5)));
    expect(below.status).toBe(CheckStatus.Fail);
    expect(below.message).toContain("Only 4/9");
    expect(AuditResultSchema.safeParse(below).success).toBe(true);
  });

  it("accepts qualifiers and sections before the autocomplete purpose", () => {
    const html =
      '<form><label for="e">Email</label><input id="e" name="email" type="email" autocomplete="section-blue shipping email"></form>';
    expect(audit.audit(page(html)).status).toBe(CheckStatus.Pass);
  });

  it("reports autocomplete=off on an identity field without scoring it", () => {
    const html =
      '<form><label for="e">Email</label><input id="e" name="email" autocomplete="off"></form>';
    const result = audit.audit(page(html));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain('non-standard autocomplete="off"');
  });

  it("infers the expected token from type=tel and from the label text", () => {
    const tel = audit.audit(
      page(
        '<form><label for="t">Contact</label><input id="t" name="x" type="tel"></form>',
      ),
    );
    expect(tel.found).toContain('expected token like "tel"');
    const zip = audit.audit(
      page(
        '<form><label for="z">Postcode</label><input id="z" name="q1"></form>',
      ),
    );
    expect(zip.found).toContain('expected token like "postal-code"');
  });

  it("skips hidden, submit, button, reset and image inputs", () => {
    const html =
      '<form><input type="hidden" name="h"><input type="submit"><input type="button"><input type="reset"><input type="image"></form>';
    expect(audit.audit(page(html)).status).toBe(CheckStatus.NotApplicable);
  });

  it("counts a contenteditable div as a non-native field", () => {
    const html =
      '<form><label for="a">Ref</label><input id="a" name="a"><div contenteditable="true" id="note"></div></form>';
    const result = audit.audit(page(html));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain('div[name="note"]');
  });

  it("ignores fields outside any form", () => {
    const html = '<input name="search"><textarea></textarea>';
    expect(audit.audit(page(html)).status).toBe(CheckStatus.NotApplicable);
  });

  it("accepts aria-labelledby and a wrapping label", () => {
    const html =
      '<form><span id="l">Ref</span><input aria-labelledby="l" name="r"><label>Code <input name="c"></label></form>';
    expect(audit.audit(page(html)).status).toBe(CheckStatus.Pass);
  });

  it("does not throw on an empty body or huge malformed form markup", () => {
    expect(audit.audit(page("")).status).toBe(CheckStatus.NotApplicable);
    // Unclosed labels nest; stay under DOM_WORK_LIMITS.maxDepth (512), which
    // the page parser enforces before an audit runs.
    const junk = `<form>${"<input name=x><label for=>".repeat(400)}`;
    expect(() => audit.audit(page(junk))).not.toThrow();
  });
});

// The dossier grades the label half A and the autocomplete half C: no vendor
// documents an agent reading `autocomplete`. The verdict rests on the A half.
describe("FormActionabilityAudit — verdict fixes 2026-12-26", () => {
  const audit = new FormActionabilityAudit();

  it("passes a labelled identity field that has no autocomplete", () => {
    const result = audit.audit(
      page(
        '<form><label for="e">Email</label><input id="e" name="email" type="email"></form>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found ?? "").toContain("1/1 fields actionable");
    expect(result.found ?? "").toContain("not scored");
    expect(result.found ?? "").toContain("missing autocomplete");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("does not count a non-standard autocomplete against the share", () => {
    const result = audit.audit(
      page(
        '<form><label for="e">Email</label><input id="e" name="email" autocomplete="off"><label for="t">Phone</label><input id="t" name="phone" type="tel" autocomplete="nope"></form>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found ?? "").toContain("2/2 fields actionable");
  });

  it("still fails unlabelled identity fields on the label check alone", () => {
    const result = audit.audit(
      page(
        '<form><input name="email" type="email" autocomplete="email"><input name="phone" type="tel" autocomplete="tel"></form>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found ?? "").toContain("no explicit label");
  });
});
