import { describe, it, expect } from "vitest";
import { TextFragmentAddressabilityAudit } from "./text-fragment-addressability";
import { mockPageContext, mockCheckContext } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { CheckStatus } from "#core/types";

const ANSWER =
  "Resoling replaces the outsole and midsole of a welted boot while keeping the upper.";

function run(body: string, head = "", headers: Record<string, string> = {}) {
  const audit = new TextFragmentAddressabilityAudit();
  const html = `<html><head>${head}</head><body>${body}</body></html>`;
  const page = mockPageContext("https://example.test/faq", html);
  Object.assign(page.fetchResult.headers, headers);
  return audit.audit(mockCheckContext([page]));
}

function faqJsonLd(answer: string) {
  return `<script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      {
        "@type": "Question",
        name: "Do prices change?",
        acceptedAnswer: { "@type": "Answer", text: answer },
      },
    ],
  })}</script>`;
}

const SIMPLE = `<main><h2>What is resoling?</h2><p>${ANSWER}</p></main>`;

it("addresses a FAQ answer restored by the last inline declaration", () => {
  const result = run(
    `<h2>Resoling</h2><p style="display:none;display:block">${ANSWER}</p>`,
    faqJsonLd(ANSWER),
  );
  expect(result.status).toBe(CheckStatus.Pass);
});

it.each([
  `<div style="visibility:hidden"><section style="visibility:visible"><h2>Resoling</h2><p>${ANSWER}</p></section></div>`,
  `<h2>Resoling</h2><div style="visibility:hidden"><p style="visibility:visible">${ANSWER}</p></div>`,
])(
  "addresses a visible answer inside a visibility:hidden block: %s",
  (body) => {
    const result = run(body, faqJsonLd(ANSWER));
    expect(result.status).toBe(CheckStatus.Pass);
  },
);

describe("TextFragmentAddressabilityAudit", () => {
  const audit = new TextFragmentAddressabilityAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when the page carries no h2/h3, no dd and no FAQ answers", () => {
    expect(run("<main><h1>Boots</h1><p>Copy.</p></main>").status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  // Document Policy is a header-only mechanism. The site sets it on purpose,
  // and no source documents a cost, so it warns rather than fails.
  it("warns on a Document-Policy: force-load-at-top response header", () => {
    const result = run(SIMPLE, "", { "document-policy": "force-load-at-top" });
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("http-equiv");
  });

  it('does not fail on a <meta http-equiv="Document-Policy"> with no such header', () => {
    const result = run(
      SIMPLE,
      '<meta http-equiv="Document-Policy" content="force-load-at-top">',
    );
    expect(result.status).not.toBe(CheckStatus.Fail);
  });

  it("emits a working fragment URL for an answer span inside one block", () => {
    const result = run(SIMPLE);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("#:~:text=");
  });

  // Each term must match inside one block, but a start,end range may cross
  // blocks. Headless Chromium lands on this range (checked 2026-12-26).
  it("addresses a span that crosses a block boundary as a start,end range", () => {
    const result = run(
      `<main><h2>What is resoling?</h2><div><p>Resoling replaces the outsole</p><p>and midsole of a welted boot.</p></div></main>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain(
      "#:~:text=Resoling%20replaces%20the%20outsole,midsole%20of%20a%20welted%20boot.",
    );
  });

  it("fails an answer that is only in a hidden subtree", () => {
    const result = run(
      `<main><h2>What is resoling?</h2><div hidden><p>${ANSWER}</p></div></main>`,
      faqJsonLd(ANSWER),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("does not render");
  });

  // Chromium's matcher ignores soft hyphens and zero-width characters and
  // matches straight quotes against curly ones (checked 2026-12-26), so
  // none of these is a finding.
  it.each([
    "Resoling replaces the out\u00adsole and midsole.",
    "Resoling replaces the out\u200bsole and midsole.",
    "Resoling replaces the boot\u2019s outsole and midsole.",
  ])("passes an answer span holding %j", (answer) => {
    const result = run(
      `<main><h2>What is resoling?</h2><p>${answer}</p></main>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // CSS-in-JS libraries emit a <style> beside the element they style. Its
  // text is never rendered, so it is neither the answer nor a finding.
  it("ignores inline <style> text when building the answer span", () => {
    const result = run(
      `<main><h2><style>.css-a{display:inline}</style>What is resoling?</h2><p><style>.css-b{text-align:center;font-size:1rem}</style>${ANSWER}</p></main>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).not.toContain("css");
  });

  // The browser scrolls to the first match, which carries the same text.
  it("addresses a duplicated span with no same-block prefix or suffix", () => {
    const result = run(
      `<main><dl><dt>Shipping</dt><dd>Prices vary by region.</dd></dl><p>Prices vary by region.</p></main>`,
      faqJsonLd("Prices vary by region."),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("#:~:text=Prices%20vary%20by%20region.");
  });

  it("addresses a duplicated span through a same-block prefix and emits it", () => {
    const result = run(
      `<main><dl><dt>Shipping</dt><dd>Domestic orders ship free. Prices vary by region.</dd></dl><p>Prices vary by region.</p></main>`,
      faqJsonLd("Prices vary by region."),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("-,");
    expect(result.found).toContain("free");
  });

  it("reports the page the spans are on", () => {
    expect(run(SIMPLE).pageUrl).toBe("https://example.test/faq");
  });

  // A heading over a tile grid introduces labels, not an answer. The grid's
  // text crosses block boundaries by construction, not by an author's split.
  it("does not treat a tile grid after a heading as an answer span", () => {
    const tiles = ["Shirts", "Hoodies", "Trousers", "Shorts"]
      .map(
        (t) =>
          `<div class="tile"><h3>${t}</h3><div class="cta">Shop now</div></div>`,
      )
      .join("");
    const result = run(
      `<main><h2>Shop the range</h2><div class="grid">${tiles}</div></main>`,
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("does not treat a heading that follows a heading as an answer span", () => {
    const result = run("<main><h2>Men</h2><h2>Women</h2><h2>Kids</h2></main>");
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  // A repeated call to action is a button, not an ambiguous answer.
  it("does not treat a short repeated call to action as an answer span", () => {
    const result = run(
      `<main><h2>What is resoling?</h2><p>${ANSWER}</p><h3>Boots</h3><div class="cta">Shop now</div><h3>Shoes</h3><div class="cta">Shop now</div></main>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("1/1");
  });

  // The spec groups text by its nearest block ancestor. Inline text beside a
  // heading inside one list item is one block, not a boundary crossing.
  it("addresses inline answer text that shares a block with its heading", () => {
    const result = run(
      `<main><ul><li><h3>Persistent sessions</h3><span class="block">${ANSWER}</span></li></ul></main>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("1/1");
  });

  // A hidden subtree is not rendered, so the matcher never searches it.
  it("takes no answer span from a hidden dialog", () => {
    const result = run(
      `<main><div hidden role="dialog"><h2>Keyboard shortcuts</h2><div><p>Open the command palette</p><p>and search every page.</p></div></div></main>`,
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("does not let a hidden copy make a visible span ambiguous", () => {
    const result = run(`${SIMPLE}<div hidden><p>${ANSWER}</p></div>`);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // A declared FAQ answer behind a display:none accordion is on the page but
  // not rendered, so a fragment cannot land on it. Say so, not "block".
  it("reports a FAQ answer in an unrendered accordion with the hidden reason", () => {
    const result = run(
      `<main><h2>FAQ</h2><h3><button>Do prices change?</button></h3><section style="display: none;"><p>${ANSWER}</p></section></main>`,
      faqJsonLd(ANSWER),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("does not render");
    expect(result.message).not.toContain("block boundary");
  });

  // until-found content is revealed by find-in-page and by text fragments.
  it("addresses an answer inside a hidden=until-found accordion", () => {
    const result = run(
      `<main><h2>FAQ</h2><div hidden="until-found"><p>${ANSWER}</p></div></main>`,
      faqJsonLd(ANSWER),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // aria-hidden removes text from the accessibility tree, not from the screen.
  it("still searches aria-hidden text, which is rendered", () => {
    const result = run(
      `<main><h2>What is resoling?</h2><p aria-hidden="true">${ANSWER}</p></main>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // A card title and its description are two blocks, and the description is
  // the sentence. Joining them builds text no single block holds.
  it("does not join a card title onto its description", () => {
    const cards = [
      ["Session support", "Stay signed in across every sandbox you open."],
      ["Fast search", "Find any record from a single shortcut."],
    ]
      .map(
        ([t, d]) =>
          `<div class="card"><p class="title">${t}</p><p>${d}</p></div>`,
      )
      .join("");
    const result = run(
      `<main><h2>Features</h2><div class="grid">${cards}</div></main>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // True positive: a sentence split across sibling blocks inside a wrapper is
  // still an answer, and still unaddressable.
  it("addresses a sentence split across three sibling blocks as a range", () => {
    const result = run(
      `<main><h2>What is resoling?</h2><div class="answer"><p>Resoling replaces the outsole</p><p>and midsole</p><p>of a welted boot.</p></div></main>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain(
      "#:~:text=Resoling%20replaces%20the%20outsole,of%20a%20welted%20boot.",
    );
  });
});

describe("TextFragmentAddressabilityAudit — added cases", () => {
  it("warns on force-load-at-top among other Document-Policy directives, in any case", () => {
    const result = run(SIMPLE, "", {
      "document-policy": "oversized-images=2.0, Force-Load-At-Top",
    });
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("force-load-at-top");
  });

  it("uses the start,end form for a span over 300 characters", () => {
    const words = Array.from({ length: 70 }, (_, i) => `word${i}`).join(" ");
    const long = `Resoling ${words} ends here.`;
    expect(long.length).toBeGreaterThan(300);
    const result = run(`<main><h2>Resoling</h2><p>${long}</p></main>`);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toMatch(
      /#:~:text=Resoling%20word0%20word1%20word2%20word3,/,
    );
  });

  it("percent-encodes hyphens and commas in the emitted fragment", () => {
    const result = run(
      "<main><h2>Resoling</h2><p>A well-made boot, resoled twice, lasts a decade.</p></main>",
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("well%2Dmade");
    expect(result.found).toContain("%2C");
  });

  it("takes an answer span from a definition list", () => {
    const result = run(
      `<main><dl><dt>Resoling</dt><dd>${ANSWER}</dd></dl></main>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("1/1 answer span(s) addressable");
  });

  it("skips an answer span under three words", () => {
    const result = run("<main><h2>Price</h2><p>Free shipping.</p></main>");
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("does not throw on malformed FAQ JSON-LD", () => {
    const result = run(
      SIMPLE,
      '<script type="application/ld+json">{"@type":"FAQPage","mainEntity":[{</script>',
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });
});
