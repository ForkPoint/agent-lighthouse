import { describe, it, expect } from "vitest";
import { HoverOnlyContentAndNavigationAudit } from "./hover-only-content-and-navigation";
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

/** A homepage carrying `body`, with an optional inline stylesheet. */
function page(body: string, css = ""): CheckContext {
  const style = css ? `<style>${css}</style>` : "";
  return mockCheckContext([
    mockPageContext(
      "https://example.com/",
      `<html><head>${style}</head><body>${body}</body></html>`,
    ),
  ]);
}

/** A menu whose submenu holds two destinations found nowhere else. */
const MENU = (triggerAttrs = "") => `
  <nav class="nav"><ul><li>
    <a href="/products" ${triggerAttrs}>Products</a>
    <ul class="submenu" id="sub">
      <li><a href="/products/mugs">Mugs</a></li>
      <li><a href="/products/plates">Plates</a></li>
    </ul>
  </li></ul></nav>`;

const HOVER_CSS =
  ".submenu { display: none } .nav li:hover .submenu { display: block }";

describe("HoverOnlyContentAndNavigationAudit", () => {
  const audit = new HoverOnlyContentAndNavigationAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("fails a submenu revealed only by :hover and names every lost destination", async () => {
    const result = await audit.audit(page(MENU(), HOVER_CSS));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("/products/mugs");
    expect(result.found).toContain("/products/plates");
  });

  it("passes once a :focus-within rule reveals the same submenu", async () => {
    const result = await audit.audit(
      page(
        MENU(),
        `${HOVER_CSS} .nav li:focus-within .submenu { display: block }`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // aria-expanded plus aria-controls means a JS toggle exists; CSS is not the
  // only path to the submenu, so the audit must not guess that it is.
  it("passes when the trigger carries aria-expanded and aria-controls", async () => {
    const result = await audit.audit(
      page(MENU('aria-expanded="false" aria-controls="sub"'), HOVER_CSS),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("reports title-only information apart from the navigation findings", async () => {
    const result = await audit.audit(
      page('<span title="Ships in 3 business days">Delivery</span>'),
    );
    expect(result.details?.["titleOnly"]).toBe(1);
    expect(result.details?.["hoverMenus"]).toBe(0);
    expect(result.found).toContain("title");
  });

  // Issue #125: both titles repeat what the link already says, one through
  // its accessible name and one in another letter case.
  it.each([
    ['<a href="/app" title="App" aria-label="App">ACME APP</a>', "aria-label"],
    ['<a href="/stores" title="Stores">STORES</a>', "letter case"],
    ['<a href="/a" title="Veste  Ski">Veste de Ski</a>', "content words"],
    [
      '<a href="/b" title="Sale">\n  <img src="/s.png" alt="Sale"></a>',
      "image alt",
    ],
    [
      '<span id="l">Free returns</span><a href="/r" title="free returns" aria-labelledby="l">?</a>',
      "aria-labelledby",
    ],
  ])("does not count a title that repeats the %s name (%s)", async (html) => {
    const result = await audit.audit(page(html));
    expect(result.details?.["titleOnly"]).toBe(0);
    expect(result.status).not.toBe(CheckStatus.Warn);
  });

  it.each([
    ['<a href="/h" title="Sale Men">Men</a>', "a word the text lacks"],
    ['<a href="/i" title="Info">i</a>', "a different short label"],
    ['<a href="/x" title="OK"></a>', "the only name, with no content word"],
    ['<a href="/g" title="OK">Go</a>', "short words the name lacks"],
    ['<span title="Ships in 3 days">Delivery</span>', "information"],
  ])("counts a title that adds %s (%s)", async (html) => {
    const result = await audit.audit(page(html));
    expect(result.details?.["titleOnly"]).toBe(1);
  });

  it("reports a tooltip container no aria-describedby points at", async () => {
    const result = await audit.audit(
      page(
        '<button>Help</button><div class="tooltip">Use the 12-digit code.</div>',
      ),
    );
    expect(result.details?.["hoverCards"]).toBe(1);
  });

  it("says the CSS was partial when a stylesheet is cross-origin", async () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        `<html><head><style>${HOVER_CSS}</style><link rel="stylesheet" href="https://cdn.example.net/a.css"></head><body>${MENU()}</body></html>`,
      ),
    ]);
    const result = await audit.audit(ctx);
    expect(result.found).toContain("cross-origin");
  });

  it("is notApplicable when the page has no hover rule and no hover-only content", async () => {
    const result = await audit.audit(
      page('<nav><a href="/products">Products</a></nav>'),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  // The snapshot-diff tier needs a live browser. The audit must not claim it.
  it("does not promise the headless snapshot-diff tier", () => {
    const { meta } = HoverOnlyContentAndNavigationAudit;
    expect(meta.description).not.toContain("snapshot");
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Binary);
  });
});

describe("HoverOnlyContentAndNavigationAudit — evidence pass 2026-12-24", () => {
  const audit = new HoverOnlyContentAndNavigationAudit();

  it.each([
    ['onclick="toggle()"', "inline click handler"],
    ['aria-haspopup="true"', "aria-haspopup"],
    ['onkeydown="k()"', "inline keydown handler"],
  ])("does not fail when the trigger carries %s (%s)", async (attrs) => {
    const result = await audit.audit(page(MENU(attrs), HOVER_CSS));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not fail when another element names the submenu in aria-controls", async () => {
    const result = await audit.audit(
      page(
        `${MENU()}<button aria-controls="sub" aria-expanded="false">Menu</button>`,
        HOVER_CSS,
      ),
    );
    expect(result.status).not.toBe(CheckStatus.Fail);
  });

  it("passes, not notApplicable, when a hover rule reveals nothing hidden at rest", async () => {
    const result = await audit.audit(
      page(MENU(), ".nav li:hover .submenu { opacity: 1 }"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("0 hover-only submenu(s)");
  });

  it.each([
    ".submenu { visibility: hidden } .nav li:hover .submenu { visibility: visible }",
    ".submenu { opacity: 0 } .nav li:hover .submenu { opacity: 1 }",
    ".submenu { max-height: 0 } .nav li:hover .submenu { max-height: 400px }",
  ])("fails each hide/reveal pair: %s", async (css) => {
    const result = await audit.audit(page(MENU(), css));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["lostDestinations"]).toBe(2);
  });

  it("lists five destinations and counts the rest", async () => {
    const links = Array.from(
      { length: 7 },
      (_v, i) => `<li><a href="/d/${i}">D${i}</a></li>`,
    ).join("");
    const html = `<nav class="nav"><ul><li><a href="/top">Top</a><ul class="submenu">${links}</ul></li></ul></nav>`;
    const result = await audit.audit(page(html, HOVER_CSS));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("7 destination(s)");
    expect(result.found).toContain("+2 more");
    expect(result.found).not.toContain("/d/5");
  });

  it("does not fail a hover-revealed panel that holds no link", async () => {
    const html =
      '<nav class="nav"><ul><li><a href="/x">X</a><ul class="submenu"><li>Just text</li></ul></li></ul></nav>';
    const result = await audit.audit(page(html, HOVER_CSS));
    expect(result.status).not.toBe(CheckStatus.Fail);
  });

  it.each(["input", "button", "abbr", "iframe"])(
    "exempts a title on <%s>",
    async (tag) => {
      const el =
        tag === "input"
          ? '<input title="Search the catalogue">'
          : `<${tag} title="Search the catalogue"></${tag}>`;
      const result = await audit.audit(page(el));
      expect(result.details?.["titleOnly"]).toBe(0);
    },
  );

  it("does not count a title that repeats the image alt inside the element", async () => {
    const result = await audit.audit(
      page(
        '<a href="/m" title="Blue mug"><img src="m.png" alt="Blue mug"></a>',
      ),
    );
    expect(result.details?.["titleOnly"]).toBe(0);
  });

  it("warns on a title-only string and quotes it", async () => {
    const result = await audit.audit(
      page('<span title="Ships within 48 hours">Info</span>'),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Ships within 48 hours");
  });

  it("does not count a hover card an aria-labelledby points at", async () => {
    const result = await audit.audit(
      page(
        '<button aria-labelledby="tip">?</button><div id="tip" class="tooltip">Help</div>',
      ),
    );
    expect(result.details?.["hoverCards"]).toBe(0);
  });

  it("parses through AuditResultSchema on every verdict", async () => {
    for (const ctx of [
      page(MENU(), HOVER_CSS),
      page('<span title="Ships within 48 hours">Info</span>'),
      page(
        MENU(),
        `${HOVER_CSS} .nav li:focus-within .submenu { display: block }`,
      ),
      page("<p>plain</p>"),
    ]) {
      const result = await audit.audit(ctx);
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
    }
  });

  it("does not throw on malformed CSS, a bad selector or an empty body", async () => {
    for (const ctx of [
      page(MENU(), ".submenu { display: none .nav li:hover"),
      page(MENU(), ":::hover[[ { display: block } .submenu { display: none }"),
      page("", ""),
      page('<div title="">x</div><div class="">y</div>'),
    ]) {
      await expect(audit.audit(ctx)).resolves.toBeDefined();
    }
  });
});
