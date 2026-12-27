import { describe, it, expect } from "vitest";
import { NativeControlSubstitutionAudit } from "./native-control-substitution";
import { mockPageContext, mockCheckContext } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

const page = (body: string) => `<html><body>${body}</body></html>`;

function run(html: string, url = "https://example.test/page") {
  const audit = new NativeControlSubstitutionAudit();
  return audit.audit(mockCheckContext([mockPageContext(url, page(html))]));
}

/** A styled country picker with the full APG combobox contract. */
const COMPLETE_COMBOBOX = `
  <form>
    <div role="combobox" class="dropdown" tabindex="0"
         aria-expanded="false" aria-controls="opts" aria-activedescendant="opt-1">Country</div>
    <ul id="opts" role="listbox">
      <li id="opt-1" role="option">Netherlands</li>
    </ul>
    <input type="hidden" name="country">
  </form>`;

describe("NativeControlSubstitutionAudit", () => {
  const audit = new NativeControlSubstitutionAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable on a page with no form and no substituted control", () => {
    expect(run("<main><p>Just prose.</p></main>").status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("classifies a native select as native and reports no substitution", () => {
    const result = run(
      `<form><select name="c"><option>NL</option></select></form>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("0 substituted");
  });

  it("treats native date and file inputs as native", () => {
    const result = run(`
      <form>
        <input type="date" name="when">
        <input type="file" name="doc">
      </form>`);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // A clickable div carrying the value in a hidden input is the classic
  // substituted select: Playwright's selectOption cannot touch it.
  it("classifies a clickable dropdown div paired with a hidden input as substituted", () => {
    const result = run(`
      <form>
        <div class="dropdown" tabindex="0">Country</div>
        <input type="hidden" name="country">
      </form>`);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("1 substituted");
  });

  it("warns rather than fails when a substituted control satisfies the APG contract", () => {
    const result = run(COMPLETE_COMBOBOX);
    expect(result.status).toBe(CheckStatus.Warn);
  });

  // A dangling aria-controls is worse than no contract: the markup claims a
  // popup an agent then cannot find.
  it("fails and names the dangling id when aria-controls resolves to nothing", () => {
    const result = run(
      COMPLETE_COMBOBOX.replace('aria-controls="opts"', 'aria-controls="gone"'),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("gone");
  });

  it("fails when aria-controls points at an element that is not a popup role", () => {
    const result = run(
      COMPLETE_COMBOBOX.replace('role="listbox"', 'role="presentation"'),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("fails when the popup carries no option roles", () => {
    const result = run(
      COMPLETE_COMBOBOX.replace('role="option"', 'class="option"'),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("fails when aria-activedescendant does not resolve", () => {
    const result = run(
      COMPLETE_COMBOBOX.replace(
        'aria-activedescendant="opt-1"',
        'aria-activedescendant="opt-9"',
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("fails when the substituted control declares no aria-expanded", () => {
    const result = run(COMPLETE_COMBOBOX.replace(' aria-expanded="false"', ""));
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("fails a drop zone with no sibling file input", () => {
    const result = run(
      `<form><div class="file-drop">Drop a file here</div></form>`,
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("file");
  });

  it("does not flag a drop zone that wraps a real file input", () => {
    const result = run(`
      <form>
        <div class="file-drop">Drop a file here<input type="file" name="doc"></div>
      </form>`);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // The same defect costs more on a path a conversion depends on, so the
  // reported index is weighted by where the control lives.
  it("weights a substituted control on a conversion path above one elsewhere", () => {
    const markup = `
      <form>
        <div class="dropdown" tabindex="0">Country</div>
        <input type="hidden" name="country">
      </form>`;
    const checkout = run(markup, "https://example.test/checkout");
    const elsewhere = run(markup, "https://example.test/about");
    expect(checkout.displayValue).toContain("weighted index 2");
    expect(elsewhere.displayValue).toContain("weighted index 1");
  });

  it("reads the conversion path off the form action as well as the URL", () => {
    const result = run(
      `<form action="/cart/add">
         <div class="dropdown" tabindex="0">Size</div>
         <input type="hidden" name="size">
       </form>`,
      "https://example.test/p/shirt",
    );
    expect(result.displayValue).toContain("weighted index 2");
  });

  it("does not count the popup listbox as a second substituted control", () => {
    const result = run(COMPLETE_COMBOBOX);
    expect(result.found).toContain("1 substituted");
  });

  it("does not flag a dropdown div in a region that also holds a native select", () => {
    const result = run(`
      <form>
        <div class="dropdown" tabindex="0">Country</div>
        <select name="country"><option>NL</option></select>
      </form>`);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("reports the page the first substituted control is on", () => {
    const result = run(`<form><div class="file-drop">Drop here</div></form>`);
    expect(result.pageUrl).toBe("https://example.test/page");
  });

  // A framework id is any non-whitespace string: React's `useId` emits `:r0:`,
  // and `#:r0:` parses as a pseudo-class, so an interpolated id selector throws
  // and the whole audit reports nothing.
  // `warn`, not `fail`: the contract is complete, so the id resolved. Before
  // the fix the audit threw on the selector and reported nothing at all.
  it("resolves an aria-controls id the CSS grammar rejects", () => {
    const result = run(COMPLETE_COMBOBOX.replace(/"opts"/g, '":r0:-tab-0"'));
    expect(result.status).toBe(CheckStatus.Warn);
  });
});

describe("NativeControlSubstitutionAudit — evidence pass 2026-12-24", () => {
  it("fails a combobox with no aria-controls and says so", () => {
    const result = run(
      '<form><div role="combobox" aria-expanded="false">Country</div></form>',
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("declares no aria-controls");
  });

  it("fails a styled picker that declares no role at all", () => {
    const result = run(
      '<form><div class="datepicker">12 May</div><input type="hidden" name="d"></form>',
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain(
      "declares no combobox, listbox or menu role",
    );
  });

  it("accepts aria-owns in place of aria-controls", () => {
    const result = run(`
      <form>
        <div role="combobox" aria-expanded="false" aria-owns="o">Size</div>
        <ul id="o" role="listbox"><li role="option">S</li></ul>
      </form>`);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("full APG contract");
  });

  // Navigation built as role="menu" was the most common failure on real
  // storefronts. It replaces no <select>, <input type=date> or file input.
  it.each([
    '<ul role="menu"><li role="none"><a role="menuitem" href="/a">Boots</a></li></ul>',
    '<ul role="menu"><li><a href="/a">Boots</a></li></ul>',
  ])("does not count a navigation menu: %s", (html) => {
    expect(run(html).status).toBe(CheckStatus.NotApplicable);
  });

  it("does not ask a menu of choices or a standalone listbox for aria-expanded", () => {
    for (const html of [
      '<ul role="menu"><li role="menuitemradio" aria-checked="true">EUR</li></ul>',
      '<div role="listbox"><div role="option">Small</div></div>',
    ]) {
      const result = run(html);
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.found).toContain("1 substituted");
    }
  });

  // Each of these was reported as a broken select on a live storefront.
  it.each([
    [
      "a navigation menu with a search field",
      '<div class="main-menu multilevel-dropdown"><nav><ul><li><a href="/m">Men</a></li><li><a href="/w">Women</a></li></ul></nav><input type="hidden" name="t"></div>',
    ],
    [
      "a carousel that carries role=listbox",
      '<div class="carousel-inner" role="listbox"><div class="carousel-item"><img src="/1.jpg" alt=""></div></div>',
    ],
    [
      "an empty listbox panel a script fills",
      '<ul role="listbox"><div>Sorry, no results</div></ul>',
    ],
    [
      "a search panel of loading placeholders",
      '<ul role="listbox"><li role="presentation"><img src="/i.svg" alt=""></li><li role="presentation"></li></ul>',
    ],
    [
      "a state class that only contains the word",
      '<div class="selected-variant"><input type="hidden" value="1"><ul><li>a</li><li>b</li></ul></div>',
    ],
    [
      "a quantity stepper",
      '<div class="qty select-custom"><button>-</button><input type="hidden" value="1"><button>+</button></div>',
    ],
    [
      "a language list of links",
      '<div class="country-selector"><input type="hidden" name="l"><ul><li><a href="/es">ES</a></li><li><a href="/pt">PT</a></li></ul></div>',
    ],
    [
      "color swatches that wrap native radios",
      '<div class="swatch-picker"><input type="hidden" name="c"><ul><li><input type="radio" name="s"></li><li><input type="radio" name="s"></li></ul></div>',
    ],
    [
      "an add-to-cart button that asks for a size",
      '<div><input type="hidden" name="pid"><button class="add-to-cart select-size">Select size</button></div>',
    ],
  ])("does not count %s", (_name, html) => {
    expect(run(html).status).toBe(CheckStatus.NotApplicable);
  });

  it.each([
    [
      "a product card with a hidden id and a benefits list",
      '<div class="product-selector"><input type="hidden" name="product_id" value="1"><ul><li>Free shipping</li><li>30-day returns</li></ul><button>Add to cart</button></div>',
    ],
    [
      "an events calendar with a token field",
      '<div class="calendar"><input type="hidden" name="csrf"><ul><li>Fair, 3 May</li><li>Talk, 9 May</li></ul></div>',
    ],
    [
      "one item that a link inside repeats",
      '<div class="select"><input type="hidden" name="s"><ul><li data-value="S"><a data-value="S">S</a></li></ul></div>',
    ],
    [
      "a toggle that opens a list of links",
      '<div><input type="hidden" name="t"><button class="dropdown-toggle">Account</button><ul><li><a href="/orders">Orders</a></li></ul></div>',
    ],
  ])("does not count %s", (_name, html) => {
    expect(run(html).status).toBe(CheckStatus.NotApplicable);
  });

  it.each([
    [
      "a toggle button beside its hidden value",
      '<div><input type="hidden" name="size"><button class="dropdown-toggle">Size</button></div>',
    ],
    [
      "a dropdown whose options are buttons",
      '<div class="dropdown"><input type="hidden" name="size"><button class="dropdown-toggle">Size</button><div><button>S</button><button>M</button></div></div>',
    ],
    [
      "a focusable box with unmarked options",
      '<div class="custom-select"><input type="hidden" name="size"><div tabindex="0">Size</div><div class="opt">S</div><div class="opt">M</div></div>',
    ],
    [
      "a select whose popup matches the class rule itself",
      '<div class="custom-select"><input type="hidden" name="size"><button aria-expanded="false" aria-controls="opts">Size</button><div id="opts" class="select-dropdown" tabindex="-1"><div data-value="S">S</div><div data-value="M">M</div></div></div>',
    ],
  ])("fails %s, counted once", (_name, html) => {
    const result = run(html);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("1 substituted");
  });

  it("counts a listbox of swatches named by a label or an image", () => {
    for (const html of [
      '<ul role="listbox"><li role="option" aria-label="Red"></li><li role="option" aria-label="Blue"></li></ul>',
      '<ul role="listbox"><li role="option"><img src="/r.png" alt="Red"></li></ul>',
    ])
      expect(run(html).status).toBe(CheckStatus.Warn);
  });

  it("counts a dropdown that holds its value and its items once", () => {
    const result = run(`
      <div class="size-dropdown">
        <input type="hidden" name="size">
        <button aria-expanded="false">Size</button>
        <div class="dropdown-menu"><ul><li>S</li><li>M</li></ul></div>
      </div>`);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("1 substituted");
  });

  it("fails a standalone listbox whose items are not options", () => {
    const result = run('<ul role="listbox"><li>Small</li></ul>');
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("nothing to select");
  });

  it("accepts a tree popup holding treeitems", () => {
    const result = run(`
      <div role="combobox" aria-expanded="false" aria-controls="t">Category</div>
      <ul id="t" role="tree"><li role="treeitem">Mugs</li></ul>`);
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("passes and counts every native control type", () => {
    const result = run(`
      <select name="a"><option>1</option></select>
      <input type="month"><input type="week"><input type="time">
      <input type="datetime-local"><input type="color"><input type="range">`);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain(
      "0 substituted control(s), weighted index 0; 7 native",
    );
  });

  it("does not count a native <select> or <input> that carries a widget role", () => {
    const result = run(
      '<select role="listbox" name="s"><option>1</option></select><input role="combobox" list="l">',
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not count a styled picker with no hidden or readonly value carrier", () => {
    const result = run('<div class="dropdown">Menu</div>');
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("parses through AuditResultSchema on every verdict", () => {
    for (const html of [
      COMPLETE_COMBOBOX,
      '<form><div role="combobox">x</div></form>',
      '<select name="s"><option>1</option></select>',
      "<p>none</p>",
    ]) {
      expect(() => AuditResultSchema.parse(run(html))).not.toThrow();
    }
  });

  it("does not throw on malformed ids and markup", () => {
    for (const html of [
      '<div role="combobox" aria-expanded aria-controls="  ">x</div>',
      '<div role="listbox" aria-controls="a b c" aria-activedescendant="#!@">x</div>',
      "<form><div class=",
      `<form>${'<div class="select"></div><input type="hidden">'.repeat(500)}</form>`,
    ]) {
      expect(() => run(html)).not.toThrow();
    }
  });
});
