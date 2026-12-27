import { describe, it, expect, vi } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { CssHiddenGhostContentAudit } from "./css-hidden-ghost-content";
import {
  attributableFixture,
  mockCheckContext,
  mockFetchResult,
  mockPageContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { FetchOptions } from "#core/fetcher";
import { CheckStatus } from "#core/types";

// isSafeUrl performs a real DNS lookup before a linked stylesheet is fetched.
// Stub it with an offline stand-in that still blocks loopback and private
// ranges.
vi.mock("#core/fetcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#core/fetcher")>();
  return {
    ...actual,
    isSafeUrl: async (url: string) => {
      try {
        const { protocol, hostname } = new URL(url);
        if (protocol !== "http:" && protocol !== "https:") return false;
        return !/^(localhost$|127\.|\[?::1\]?$|10\.|192\.168\.)/.test(hostname);
      } catch {
        return false;
      }
    },
  };
});

/** 400 words of prose, well past both the share and the absolute threshold. */
const BULK =
  "the quarterly figures showed a modest improvement across every region ".repeat(
    40,
  );
const VISIBLE =
  "our flagship product ships in three colours and two sizes today ".repeat(10);

function run(body: string, head = "", sheets: Record<string, string> = {}) {
  const audit = new CssHiddenGhostContentAudit();
  const html = `<html><head>${head}</head><body>${body}</body></html>`;
  const ctx = mockCheckContext([
    mockPageContext("https://example.test/", html),
  ]);
  ctx.fetch = async (o: FetchOptions) => {
    const sheet = sheets[o.url];
    return sheet === undefined
      ? mockFetchResult("", 404)
      : mockFetchResult(sheet, 200, "text/css");
  };
  return audit.audit(ctx);
}

const SHEET_LINK = '<link rel="stylesheet" href="/s.css">';
const sheet = (css: string) => ({ "https://example.test/s.css": css });

it.each([
  ["none", "block", CheckStatus.Fail],
  ["block", "none", CheckStatus.Pass],
])(
  "resolves a later inline display:%s over a linked display:%s",
  async (inline, linked, status) => {
    const result = await run(
      `<main>${VISIBLE}</main><div class="ghost">${BULK}</div>`,
      `${SHEET_LINK}<style>.ghost { display: ${inline} }</style>`,
      sheet(`.ghost { display: ${linked} }`),
    );
    expect(result.status).toBe(status);
  },
);

describe("CssHiddenGhostContentAudit", () => {
  const audit = new CssHiddenGhostContentAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when the page has no body text", async () => {
    const result = await run("<div></div>");
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("passes a page with no stylesheets and no inline hidden text", async () => {
    const result = await run(`<main><p>${VISIBLE}</p></main>`);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // The selector is the evidence: no cascade is resolved, so a human has to be
  // able to check the match the scanner made.
  it("fails on a class-hidden block, naming the selector and the token estimate", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet(".ghost { display: none }"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain(".ghost");
    expect(result.found).toMatch(/\d+ est\. tokens/);
  });

  it("treats visibility:hidden the same way", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet(".ghost { visibility: hidden }"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("treats content-visibility:hidden the same way", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet(".ghost { content-visibility: hidden }"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  // The sr-only idiom is legitimate assistive text, not a payload, as long as
  // it stays short.
  it("excludes the 1px clip idiom when the text is under 120 characters", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><span class="sr-only">Skip to main content</span>`,
      SHEET_LINK,
      sheet(
        ".sr-only { position: absolute; clip: rect(0,0,0,0); width: 1px; height: 1px }",
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("counts a clip-idiom block that is far too long to be assistive text", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><span class="sr-only">${BULK}</span>`,
      SHEET_LINK,
      sheet(
        ".sr-only { position: absolute; clip: rect(0,0,0,0); width: 1px; height: 1px }",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  // Hiding text from a printer is not hiding it from a reader.
  it("does not count a <template>, which is inert without any stylesheet", async () => {
    const result = await run(
      `<p>${VISIBLE}</p><template><p>${BULK}</p></template>`,
      "<style>template{display:none}</style>",
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not fail on a short hidden label that repeats visible text", async () => {
    const result = await run(
      `<p>${VISIBLE}</p><button>Add this item to cart</button><span class="d-none">Add this item to cart</span>`,
      "<style>.d-none{display:none}</style>",
    );
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("ignores a rule inside @media print", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet("@media print { .ghost { display: none } }"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // Within one block the last display declaration wins.
  it("does not count a block whose later declaration shows it again", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet(".ghost { display: none; position: relative; display: block }"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // Across rules, a later block for the identical selector overrides.
  it("does not count a selector a later rule shows again", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet(".ghost { display: none } .ghost { display: block !important }"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("splits a selector list, so a later rule shows only its own member", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div><div class="aside">${BULK}</div>`,
      SHEET_LINK,
      sheet(".aside, .ghost { display: none } .ghost { display: block }"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain(".aside, .ghost");
    // Only the .aside copy is counted: half the hidden text, not all of it.
    const single = await run(
      `<main><p>${VISIBLE}</p></main><div class="aside">${BULK}</div>`,
      SHEET_LINK,
      sheet(".aside { display: none }"),
    );
    expect(single.found).toMatch(/^\d+ est\. tokens/);
    expect(result.found?.match(/^(\d+) est\. tokens/)?.[1]).toBe(
      single.found?.match(/^(\d+) est\. tokens/)?.[1],
    );
  });

  // True positives that must survive.
  it("lets an earlier !important beat a later plain declaration", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet(".ghost { display: none !important } .ghost { display: block }"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("still counts a collapsed panel that a different selector opens", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="faq-answer">${BULK}</div>`,
      SHEET_LINK,
      sheet(
        ".faq-answer { display: none } .faq-answer.open { display: block }",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("does not count a block a media query shows at desktop width", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet(
        ".ghost { display: none } @media (min-width: 1024px) { .ghost { display: block } }",
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not count desktop-only content in the Bootstrap utility idiom", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="d-none d-md-block">${BULK}</div>`,
      SHEET_LINK,
      sheet(
        ".d-none { display: none !important } @media (min-width: 768px) { .d-md-block { display: block !important } }",
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not count mobile-only content that repeats nothing visible", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="d-md-none">${BULK}</div>`,
      SHEET_LINK,
      sheet(
        "@media (min-width: 768px) { .d-md-none { display: none !important } }",
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("counts the mobile copy of content that desktop already shows", async () => {
    const result = await run(
      `<nav class="desktop">${BULK}</nav><nav class="mobile">${BULK}</nav><main><p>${VISIBLE}</p></main>`,
      SHEET_LINK,
      sheet(
        ".mobile { display: none } @media (max-width: 767px) { .mobile { display: block } .desktop { display: none } }",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("duplicat");
    expect(result.message).toContain("at desktop width");
  });

  it("still counts a block a media query hides at every width it models", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet(
        "@media screen { .ghost { display: none } } @media (hover: hover) { .ghost { display: block } }",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("lets a more specific selector show what a plain one hid, in any order", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><section class="panel"><div class="ghost">${BULK}</div></section>`,
      SHEET_LINK,
      sheet(".panel .ghost { display: block } .ghost { display: none }"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("counts a collapsed submenu inside a mobile-only nav copy once", async () => {
    const SUB = "seasonal collections and gift cards ".repeat(30);
    const result = await run(
      `<nav class="desk">${BULK} ${SUB}</nav><div class="mob">${BULK}<ul class="collapse">${SUB}</ul></div><main><p>${VISIBLE}</p></main>`,
      SHEET_LINK,
      sheet(
        "@media (min-width: 768px) { .mob { display: none } } .collapse:not(.show) { display: none }",
      ),
    );
    const mobile = `${BULK} ${SUB}`.replace(/\s+/g, " ").trim().length;
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("across 1 block(s)");
    expect(result.found).toContain(`${Math.round(mobile / 4)} est. tokens`);
  });

  it("still counts a collapsed submenu when its mobile-only nav repeats nothing", async () => {
    const result = await run(
      `<div class="mob">${VISIBLE}<ul class="collapse">${BULK}</ul></div><main><p>${VISIBLE}</p></main>`,
      SHEET_LINK,
      sheet(
        "@media (min-width: 768px) { .mob { display: none } } .collapse:not(.show) { display: none }",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("across 1 block(s)");
  });

  it.each([
    [
      "Tailwind hidden 2xl:block",
      ".hidden { display: none } @media (min-width: 1536px) { .\\32xl\\:block { display: block } }",
      "hidden 2xl:block",
    ],
    [
      "Bootstrap d-none d-xxl-block",
      ".d-none { display: none !important } @media (min-width: 1400px) { .d-xxl-block { display: block !important } }",
      "d-none d-xxl-block",
    ],
    [
      "a tablet-only range",
      ".t { display: none } @media (min-width: 768px) and (max-width: 1199.98px) { .t { display: block } }",
      "t",
    ],
  ])(
    "does not count content shown only at another width: %s",
    async (_name, css, classes) => {
      const result = await run(
        `<main><p>${VISIBLE}</p></main><div class="${classes}">${BULK}</div>`,
        SHEET_LINK,
        sheet(css),
      );
      expect(result.status).toBe(CheckStatus.Pass);
    },
  );

  it("keeps the sr-only exemption when the rule also sets a visible display", async () => {
    const result = await run(
      `<a class="sr-only" href="#main">Skip to content</a><main><p>${VISIBLE}</p></main>`,
      SHEET_LINK,
      sheet(
        ".sr-only { position: absolute; clip: rect(0,0,0,0); display: block }",
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("keeps the sr-only exemption when another rule makes it a candidate", async () => {
    const result = await run(
      `<a class="sr-only x" href="#main">Skip to content</a><main><p>${VISIBLE}</p></main>`,
      SHEET_LINK,
      sheet(
        ".sr-only { position: absolute; clip: rect(0,0,0,0) } @media (max-width: 500px) { .x { display: none } }",
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not let @supports not (...) show what a base rule hid", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet(
        ".ghost { display: none } @supports not (display: grid) { .ghost { display: block } }",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("lets an inline !important display beat a stylesheet !important", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost" style="display:block !important">${BULK}</div>`,
      SHEET_LINK,
      sheet(".ghost { display: none !important }"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("reads rules inside @layer, which unlayered rules beat", async () => {
    const hidden = await run(
      `<main><p>${VISIBLE}</p></main><div class="hidden">${BULK}</div>`,
      SHEET_LINK,
      sheet("@layer utilities { .hidden { display: none } }"),
    );
    expect(hidden.status).toBe(CheckStatus.Fail);
    const shown = await run(
      `<main><p>${VISIBLE}</p></main><div class="hidden">${BULK}</div>`,
      SHEET_LINK,
      sheet(
        "div { display: block } @layer utilities { .hidden { display: none } }",
      ),
    );
    expect(shown.status).toBe(CheckStatus.Pass);
  });

  it("reads the rule after an @import statement", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet('@import url("x.css"); .ghost { display: none }'),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("stays fast on a large page with utility-heavy CSS", async () => {
    const body = Array.from(
      { length: 3000 },
      (_v, i) =>
        `<div class="u${i % 400} hide${i % 7}">item ${i} ${VISIBLE.slice(0, 40)}</div>`,
    ).join("");
    // Hiding rules last, so each one wins over the utility display rules.
    const utilities = Array.from(
      { length: 6000 },
      (_v, i) => `.u${i}{display:${i % 2 ? "flex" : "block"}}`,
    ).join(" ");
    const hiding = Array.from(
      { length: 300 },
      (_v, i) => `.hide${i}{display:none}`,
    ).join(" ");
    const css = `${utilities} ${hiding}`;
    const started = performance.now();
    const result = await run(
      `<main><p>${VISIBLE}</p></main>${body}`,
      SHEET_LINK,
      sheet(css),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    // Bucketing keeps this near 100ms. Matching every utility rule against
    // every candidate took over ten seconds; the budget leaves room for a
    // loaded CI runner.
    expect(performance.now() - started).toBeLessThan(5000);
  });

  it.each([
    [".ghost { display: none }", CheckStatus.Pass],
    [".ghost { display: none !important }", CheckStatus.Fail],
  ])("weighs an inline display:block against %s", async (css, status) => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost" style="display:block">${BULK}</div>`,
      SHEET_LINK,
      sheet(css),
    );
    expect(result.status).toBe(status);
  });

  it("still counts a block whose last display declaration is none", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet(".ghost { display: block; color: red; display: none }"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  // Readability already drops these, so counting them would report a cost no
  // extractor actually pays.
  it("excludes a node that already carries an inline hidden marker", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost" style="display:none">${BULK}</div>`,
      SHEET_LINK,
      sheet(".ghost { display: none }"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // Readability reads the resolved inline style, so an overridden or invalid
  // declaration decides nothing. A resolved inline display:block also beats
  // the plain class rule, so a human sees that block too.
  it.each([
    ["display:none;display:block", CheckStatus.Pass],
    ["display:block;display:none", CheckStatus.Pass],
    ["display:none;display:nonee", CheckStatus.Pass],
  ])("resolves the inline marker %s", async (style, status) => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost" style="${style}">${BULK}</div>`,
      SHEET_LINK,
      sheet(".ghost { display: none }"),
    );
    expect(result.status).toBe(status);
  });

  it("lets a var() display value override an earlier display:none", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet(".ghost { display: none; display: var(--layout, block) }"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("drops an invalid stylesheet display value", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet(".ghost { display: none; display: nonee }"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("reports near-duplicate hidden text as duplication, not novel content", async () => {
    const result = await run(
      `<main><p>${BULK}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet(".ghost { display: none }"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("duplicat");
  });

  it("calls novel hidden content novel rather than duplication", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet(".ghost { display: none }"),
    );
    expect(result.message).not.toContain("duplicat");
  });

  it("warns, not fails, on over 1,000 hidden tokens that are a small share", async () => {
    const words = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => `word${from + i}`).join(" ");
    const result = await run(
      `<main>${words(0, 9000)}</main><div class="ghost">${words(90000, 600)}</div>`,
      SHEET_LINK,
      sheet(".ghost { display: none }"),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("above 1000 tokens but below the 15%");
  });

  it("warns on a small class-hidden block below both thresholds", async () => {
    const result = await run(
      `<main><p>${BULK}</p><p>${BULK}</p></main><div class="ghost">a short hidden aside about shipping times and returns</div>`,
      SHEET_LINK,
      sheet(".ghost { display: none }"),
    );
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("reports a cross-origin stylesheet it did not fetch", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main>`,
      '<link rel="stylesheet" href="https://cdn.test/s.css">',
    );
    expect(result.found).toContain("1 cross-origin stylesheet not fetched");
  });

  it("reports the page the ghost content is on", async () => {
    const result = await run(
      `<main><p>${VISIBLE}</p></main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet(".ghost { display: none }"),
    );
    expect(result.pageUrl).toBe("https://example.test/");
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new CssHiddenGhostContentAudit();
    const reached = await instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      CssHiddenGhostContentAudit.meta.id,
    );
    expect(
      plan.skipped.find(
        (stub) => stub.id === CssHiddenGhostContentAudit.meta.id,
      )?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
});

describe("a rule that hides the whole page", () => {
  // Anti-flicker guards hide the body until a script lifts them. Visitors
  // read this text, and counting it reported 100% of the page as hidden.
  it.each(["body { visibility: hidden }", "html { display: none }"])(
    "is not ghost content: %s",
    async (css) => {
      const result = await run(
        `<main>${VISIBLE}</main>`,
        SHEET_LINK,
        sheet(css),
      );
      expect(result.status).toBe(CheckStatus.Pass);
    },
  );

  it("does not excuse a hidden block inside that page", async () => {
    const result = await run(
      `<main>${VISIBLE}</main><div class="ghost">${BULK}</div>`,
      SHEET_LINK,
      sheet("body { visibility: hidden } .ghost { display: none }"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });
});
