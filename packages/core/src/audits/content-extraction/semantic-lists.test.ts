import { describe, it, expect } from "vitest";
import { SemanticListsAudit } from "./semantic-lists";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

const page = (body: string, url = "https://example.com/guide") =>
  mockPageContext(url, `<html><body>${body}</body></html>`, 1);

const run = (...bodies: string[]) =>
  new SemanticListsAudit().audit(
    mockCheckContext(
      bodies.map((b, i) => page(b, `https://example.com/p${i}`)),
    ),
  );

describe("SemanticListsAudit", () => {
  describe("applicability", () => {
    it("is not applicable when nothing on the page is list-shaped", () => {
      expect(run("<main><p>Just a paragraph of prose.</p></main>").status).toBe(
        CheckStatus.NotApplicable,
      );
    });

    it("is not applicable when no pages were scanned", () => {
      const result = new SemanticListsAudit().audit(mockCheckContext([]));
      expect(result.status).toBe(CheckStatus.NotApplicable);
    });

    it("ignores a breadcrumb <ol> — the canonical false pass", () => {
      const result = run(
        '<nav><ol class="breadcrumb"><li>Home</li><li>Docs</li><li>Guide</li></ol></nav><main><p>Prose.</p></main>',
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
    });

    it("ignores a BreadcrumbList-marked <ol> outside nav", () => {
      const result = run(
        '<main><ol itemscope itemtype="https://schema.org/BreadcrumbList"><li>Home</li><li>Docs</li><li>Guide</li></ol><p>Prose.</p></main>',
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
    });

    it("ignores a pagination <ol>", () => {
      const result = run(
        '<main><ol class="pagination"><li>1</li><li>2</li><li>3</li></ol><p>Prose.</p></main>',
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
    });
  });

  describe("semantic lists versus pseudo-lists", () => {
    it("does not count a navigation <ul> as a content list", () => {
      const result = run(
        `<nav><ul><li>Home</li><li>Docs</li></ul></nav>
         <main><div class="feature">Fast</div><div class="feature">Safe</div><div class="feature">Cheap</div></main>`,
      );
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toContain("1 pseudo-list");
    });

    it("passes when the content lists are all semantic", () => {
      const result = run(
        "<main><ul><li>One</li><li>Two</li><li>Three</li></ul></main>",
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("fails on div-based pseudo-lists with no semantic list at all", () => {
      const result = run(
        `<main><div class="item">Item one</div><div class="item">Item two</div><div class="item">Item three</div></main>`,
      );
      expect(result.status).toBe(CheckStatus.Fail);
    });

    // HTML-AAM and the accessibility tree treat role="list" / "listitem" like
    // <ul>/<li>. The dossier's counter-evidence says a role-correct div list
    // is not div soup, so it counts as a semantic list.
    it("credits a role=list div list as semantic, not as a pseudo-list", () => {
      const result = run(
        `<main><div role="list"><div role="listitem" class="i">Item one</div><div role="listitem" class="i">Item two</div><div role="listitem" class="i">Item three</div></div></main>`,
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found ?? "").toContain(
        "1 semantic list(s) vs 0 pseudo-list(s)",
      );
    });

    // A structural role carries structure only through the child roles it
    // must own. role="list" around plain divs is still a div stack.
    it("counts a role=list container of plain divs as a pseudo-list", () => {
      const result = run(
        `<main><div role="list"><div class="i">Item one</div><div class="i">Item two</div><div class="i">Item three</div></div></main>`,
      );
      expect(result.found ?? "").toContain("vs 1 pseudo-list(s)");
    });

    it("does not count ARIA table rows as a pseudo-list", () => {
      const result = run(
        `<main><ul><li>One</li><li>Two</li></ul><div role="table"><div role="row" class="r">A 1</div><div role="row" class="r">B 2</div><div role="row" class="r">C 3</div></div></main>`,
      );
      expect(result.found ?? "").toContain("vs 0 pseudo-list(s)");
    });

    // Hidden subtrees are not in the markdown or accessibility tree the
    // mechanism is about, so they neither fail nor dilute the ratio.
    it("ignores a hidden region of same-class items", () => {
      const result = run(
        `<main><ul><li>One</li><li>Two</li><li>Three</li></ul>
         <div hidden role="dialog"><div class="hint">Open</div><div class="hint">Search</div><div class="hint">Close</div></div>
         <div aria-hidden="true"><span class="chip">A</span><span class="chip">B</span><span class="chip">C</span></div></main>`,
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });

    // Keys of one shortcut are one item, not a list of items.
    it("does not count keycap siblings as a pseudo-list", () => {
      const result = run(
        `<main><ul><li>One</li><li>Two</li><li>Three</li></ul><p>Press <kbd class="key">Ctrl</kbd><kbd class="key">Shift</kbd><kbd class="key">K</kbd> to search.</p></main>`,
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("warns when semantic and pseudo lists are mixed", () => {
      const result = run(
        `<main>
           <ul><li>One</li><li>Two</li></ul>
           <div class="wrap"><div class="row">A</div><div class="row">B</div><div class="row">C</div></div>
         </main>`,
      );
      expect(result.status).toBe(CheckStatus.Warn);
    });

    it("counts a nested card grid once, not once per card", () => {
      // Each card is itself a container of three same-class children, so a
      // per-container count reports the grid plus every card.
      const card = (n: number) =>
        `<div class="card">
           <div class="line">Title ${n}</div>
           <div class="line">Body ${n}</div>
           <div class="line">Foot ${n}</div>
         </div>`;
      const result = run(
        `<main><div class="grid">${card(1)}${card(2)}${card(3)}</div></main>`,
      );
      expect(result.found).toContain("1 pseudo-list");
    });

    it("never reads a data table as a pseudo-list", () => {
      const result = run(
        `<main>
           <ul><li>One</li><li>Two</li></ul>
           <table>
             <thead><tr class="row"><th class="cell">Plan</th><th class="cell">Price</th><th class="cell">Seats</th></tr></thead>
             <tbody>
               <tr class="row"><td class="cell">Free</td><td class="cell">0</td><td class="cell">1</td></tr>
               <tr class="row"><td class="cell">Team</td><td class="cell">20</td><td class="cell">10</td></tr>
               <tr class="row"><td class="cell">Corp</td><td class="cell">99</td><td class="cell">50</td></tr>
             </tbody>
           </table>
         </main>`,
      );
      expect(result.found).toContain("0 pseudo-list");
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("never reads a <select> option list as a pseudo-list", () => {
      const result = run(
        `<main>
           <ul><li>One</li><li>Two</li></ul>
           <select name="plan">
             <option class="opt">Free</option>
             <option class="opt">Team</option>
             <option class="opt">Corp</option>
           </select>
         </main>`,
      );
      expect(result.found).toContain("0 pseudo-list");
    });

    it("counts manually numbered prose steps as a pseudo-list", () => {
      const result = run(
        `<main><p>1. Create an account</p><p>2. Add your API key</p><p>3. Ship it</p></main>`,
      );
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toContain("pseudo-list");
    });
  });

  // Absorbed from 6.13 (definition-elements): <dl>/<dfn> becomes one dimension
  // of this audit instead of a standalone warn-if-absent verdict.
  describe("definition elements (absorbs 6.13)", () => {
    it("counts a paired <dl> as a semantic list and reports it", () => {
      const result = run(
        "<main><dl><dt>Widget</dt><dd>A thing that does work.</dd></dl></main>",
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("definition");
    });

    it("treats a <dl> with no <dt>/<dd> pair as broken grouping markup", () => {
      const result = run(
        "<main><dl><div>Widget</div><div>A thing.</div></dl></main>",
      );
      expect(result.status).toBe(CheckStatus.Fail);
    });

    it("never warns merely because a site has no glossary", () => {
      const result = run("<main><ul><li>One</li><li>Two</li></ul></main>");
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("0 definition");
    });

    it("reports an inline <dfn> without requiring a list", () => {
      const result = run(
        "<main><ul><li>One</li><li>Two</li></ul><p>A <dfn>widget</dfn> is a thing.</p></main>",
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("1 definition");
    });
  });

  // Absorbed from 9.6 (numbered-steps): an <ol> counts as procedural only when
  // it is a real step list, and its absence is never a failure of its own.
  describe("ordered step lists (absorbs 9.6)", () => {
    it("reports a 3-item content <ol> as a step list", () => {
      const result = run(
        "<main><h2>How to get started</h2><ol><li>Create an account</li><li>Add a key</li><li>Call the API</li></ol></main>",
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("1 step list");
    });

    it("does not fail a page that simply has no procedural content", () => {
      const result = run("<main><ul><li>One</li><li>Two</li></ul></main>");
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("0 step list");
    });
  });

  describe("multi-page aggregation", () => {
    it("aggregates the ratio across every scanned page", () => {
      const result = run(
        "<main><ul><li>One</li><li>Two</li></ul></main>",
        '<main><div class="i">a</div><div class="i">b</div><div class="i">c</div></main>',
        '<main><div class="j">a</div><div class="j">b</div><div class="j">c</div></main>',
      );
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toContain("1 semantic list");
    });
  });

  describe("boundaries and hostile input", () => {
    const UL = "<ul><li>One</li><li>Two</li></ul>";
    const pseudo = (n: number, text = "Item") =>
      `<div>${Array.from({ length: n }, (_, i) => `<div class="card">${text} ${i}</div>`).join("")}</div>`;

    it("warns at exactly half semantic and fails just below half", () => {
      const half = run(UL + pseudo(3));
      expect(half.status).toBe(CheckStatus.Warn);
      expect(half.message).toContain("1 of 2 content list(s)");
      const below = run(
        UL + pseudo(3) + `<section>${pseudo(3, "Other")}</section>`,
      );
      expect(below.status).toBe(CheckStatus.Fail);
      expect(below.message).toContain("2 of 3 content list(s)");
      expect(AuditResultSchema.safeParse(half).success).toBe(true);
      expect(AuditResultSchema.safeParse(below).success).toBe(true);
    });

    it("needs three same-class siblings, not two", () => {
      expect(run(pseudo(2)).status).toBe(CheckStatus.NotApplicable);
      expect(run(pseudo(3)).status).toBe(CheckStatus.Fail);
    });

    it("ignores same-class items longer than 200 characters", () => {
      const at = (len: number) =>
        `<div>${'<div class="c">'.concat("a".repeat(len), "</div>").repeat(3)}</div>`;
      expect(run(at(200)).status).toBe(CheckStatus.Fail);
      expect(run(at(201)).status).toBe(CheckStatus.NotApplicable);
    });

    it("does not count a <ul> with a single item", () => {
      expect(run("<ul><li>Only</li></ul>").status).toBe(
        CheckStatus.NotApplicable,
      );
    });

    it("reports a step list only from three <ol> items", () => {
      const two = run("<ol><li>A</li><li>B</li></ol>");
      expect(two.status).toBe(CheckStatus.Pass);
      expect(two.found).toContain("0 step list(s)");
      const three = run("<ol><li>A</li><li>B</li><li>C</li></ol>");
      expect(three.found).toContain("1 step list(s)");
    });

    it("needs three marker-led siblings, not two", () => {
      const two = run("<div><p>1. First</p><p>2. Second</p></div>");
      expect(two.status).toBe(CheckStatus.NotApplicable);
      const bullets = run(
        "<div><p>• Alpha</p><p>• Beta</p><p>• Gamma</p></div>",
      );
      expect(bullets.status).toBe(CheckStatus.Fail);
      expect(bullets.pageUrl).toBe("https://example.com/p0");
    });

    it("does not throw on empty, malformed or huge markup", () => {
      expect(() => run("")).not.toThrow();
      expect(() => run("<ul><li<div class=")).not.toThrow();
      expect(() =>
        run(`<main>${"<ul><li>a</li><li>b</li></ul>".repeat(2000)}</main>`),
      ).not.toThrow();
      expect(run("").status).toBe(CheckStatus.NotApplicable);
    });
  });
});

describe("SemanticListsAudit repeated blocks that are not lists", () => {
  const LIST = "<ul><li>One</li><li>Two</li></ul>";
  const three = (tag: string, inner = "Text") =>
    `<${tag} class="x">${inner}</${tag}>`.repeat(3);

  it.each([
    ["bold words in a paragraph", `<p>${three("b")}</p>`],
    ["words in a heading", `<h2>${three("span")}</h2>`],
    ["headings", `<div>${three("h3")}</div>`],
    ["buttons", `<div>${three("button")}</div>`],
    ["form rows", `<form>${three("div", "Name <input>")}</form>`],
    ["slides", `<div class="swiper-wrapper">${three("div")}</div>`],
    [
      "blocks inside a carousel",
      `<div class="product-carousel"><div>${three("div")}</div></div>`,
    ],
    ["a countdown", `<div class="sale-countdown">${three("span")}</div>`],
    ["footer columns", `<div class="footer__cols">${three("div")}</div>`],
    ["a country picker", `<div class="country-list">${three("a")}</div>`],
    [
      "page sections",
      `<div>${three("div")}<div class="x">${"long ".repeat(60)}</div></div>`,
    ],
  ])("does not count %s", (_name, body) => {
    expect(run(`<main>${LIST}${body}</main>`).status).toBe(CheckStatus.Pass);
  });

  it.each([
    ["benefit tiles", `<div class="benefits">${three("div")}</div>`],
    ["link tiles", `<div class="tiles">${three("a")}</div>`],
    [
      "an article header block",
      `<div class="card-header">${three("div")}</div>`,
    ],
  ])("still counts %s", (_name, body) => {
    expect(run(`<main>${LIST}${body}</main>`).status).toBe(CheckStatus.Warn);
  });
});
