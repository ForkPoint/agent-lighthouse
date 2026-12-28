import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { ExtractorSurvivalRecallAudit } from "./extractor-survival-recall";
import {
  attributableFixture,
  mockCheckContext,
  mockPageContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { AuditResultSchema } from "#core/schemas";
import type { CheckContext } from "#core/check-context";
import {
  AuditTier,
  CheckPriority,
  CheckStatus,
  EvidenceGrade,
} from "#core/types";

const PROSE =
  "The copper kettle reaches a rolling boil in about three minutes on a gas hob. " +
  "It holds that heat for a further hour once the lid is closed properly. ";

const page = (body: string, head = ""): CheckContext =>
  mockCheckContext([
    mockPageContext(
      "https://example.com/kettles",
      `<html><head><title>Kettles</title>${head}</head><body>${body}</body></html>`,
      1,
    ),
  ]);

const article = (extra = "") => `<main><article>
  <h1>Copper kettle</h1>
  <h2>Boiling</h2><p>${PROSE.repeat(3)}</p>
  <h2>Descaling</h2><p>${PROSE.repeat(3)}</p>
  ${extra}
</article></main>`;

describe("ExtractorSurvivalRecallAudit", () => {
  const audit = new ExtractorSurvivalRecallAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when the page carries no key spans", async () => {
    expect(
      audit.audit(page("<div>Nothing structured here at all.</div>")).status,
    ).toBe(CheckStatus.NotApplicable);
  });

  it("passes when every key span survives both extractors", async () => {
    const result = audit.audit(page(article()));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(Number(result.details?.["recall"])).toBeGreaterThanOrEqual(0.9);
  });

  // Readability lifts an h1 that repeats the title out of the body and into
  // the article title. The title is still delivered, so the h1 survived.
  it("counts an h1 kept as Readability's article title as surviving", async () => {
    const result = audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.com/kettles",
          `<html><head><title>Riveted pot | Kettle Co</title></head><body>${article().replace("<h1>Copper kettle</h1>", "<h1>Riveted pot</h1>")}</body></html>`,
          1,
        ),
      ]),
    );
    expect(Number(result.details?.["readabilityRecall"])).toBe(1);
  });

  // A hidden panel is not on the page a reader sees, so its spans are not
  // facts an extractor lost.
  it("takes no key spans from a hidden dialog", async () => {
    const result = audit.audit(
      page(
        article(
          `<div hidden role="dialog"><h2>Keyboard shortcuts</h2><p>Press the slash key to search every page. Press escape to close the panel.</p></div>`,
        ),
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found ?? "").not.toContain("Keyboard shortcuts");
  });

  it("takes its key spans from h1, section openers, captions, dt, th and JSON-LD", async () => {
    const head = `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Copper kettle",
      description: "A two litre copper kettle with a riveted handle.",
    })}</script>`;
    const body = article(
      "<table><caption>Specifications table</caption><tr><th>Capacity</th><td>2 litres</td></tr></table>" +
        "<dl><dt>Warranty term</dt><dd>Two years</dd></dl>" +
        "<p>A two litre copper kettle with a riveted handle.</p>",
    );
    const result = audit.audit(page(body, head));
    const kinds = result.details?.["spanKinds"] as string[];
    expect(kinds).toContain("h1");
    expect(kinds).toContain("caption");
    expect(kinds).toContain("dt");
    expect(kinds).toContain("th");
    expect(kinds).toContain("json-ld");
  });

  // Regression: the JSON-LD span's host element was looked up with the string
  // interpolated into a `:contains()` selector. A government service page
  // published "Register your vehicle as off the road (SORN)"; cut to 40
  // characters the closing bracket
  // is gone, css-what threw "Parenthesis not matched", and the runner replaced
  // the whole verdict with `scan-error`. Brackets, quotes and backslashes are
  // ordinary things for a site to publish.
  it("measures a page whose structured data carries selector punctuation", async () => {
    const name =
      'Register your vehicle as off the road (SORN) — the "statutory" \\ form';
    const head = `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "WebPage",
      name,
    })}</script>`;
    const result = audit.audit(page(`${article()}<p>${name}</p>`, head));
    expect(result.status).not.toBe(CheckStatus.NotApplicable);
    expect(result.details?.["spanKinds"]).toContain("json-ld");
  });

  it("fails when a spec table lives in an aside, and names the ancestor chain", async () => {
    const body = `${article()}<aside class="related-specs"><table><caption>Specifications table</caption><tr><th>Capacity</th><td>2 litres</td></tr><tr><th>Material</th><td>Copper</td></tr></table></aside>`;
    const result = audit.audit(page(body));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("aside.related-specs");
  });

  it("reports both extractors separately", async () => {
    const result = audit.audit(page(article()));
    expect(result.details?.["readabilityRecall"]).toBeTypeOf("number");
    expect(result.details?.["aggressiveRecall"]).toBeTypeOf("number");
  });

  it("reports over-strip risk and boilerplate leakage without deciding the status", async () => {
    const result = audit.audit(page(article()));
    expect(Number(result.details?.["textRatio"])).toBeGreaterThan(0);
    expect(Number(result.details?.["textRatio"])).toBeLessThanOrEqual(1);
  });

  it("registers as a scored grade-B audit with high priority", () => {
    const { meta } = ExtractorSurvivalRecallAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.defaultPriority).toBe(CheckPriority.High);
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new ExtractorSurvivalRecallAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      ExtractorSurvivalRecallAudit.meta.id,
    );
    expect(
      plan.skipped.find(
        (stub) => stub.id === ExtractorSurvivalRecallAudit.meta.id,
      )?.status,
    ).toBe(CheckStatus.NotApplicable);
  });

  // A modifier class that mentions a blocklisted word is not that widget.
  // Firecrawl's selectors (`.banner`-style) name whole class tokens.
  it("does not drop a page wrapper whose class only contains a blocklisted word", async () => {
    const result = audit.audit(
      page(
        `<div class="page-content page-content--banner-enabled">${article()}</div>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["aggressiveRecall"]).toBe(1);
  });

  // A drop rule that would delete most of the page matched the page, not a widget.
  it("never drops an element that holds most of the page's text", async () => {
    const result = audit.audit(page(`<div class="banner">${article()}</div>`));
    expect(result.details?.["aggressiveRecall"]).toBe(1);
  });

  // Script text is not prose: a JSON-LD URL is not a fact the page states.
  it("does not take key spans from script contents", async () => {
    const jsonLd = `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "WebSite",
      url: "https://example.com/kettles",
      potentialAction: { target: "https://example.com/search?q={query}" },
    })}</script>`;
    const result = audit.audit(page(`${article()}${jsonLd}`));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["spanKinds"]).not.toContain("json-ld");
  });

  const SPECS =
    "<h2>Specifications</h2><p>The kettle holds two litres and weighs one kilogram empty.</p>" +
    "<h2>Warranty</h2><p>Every kettle carries a two year warranty against leaks and rust.</p>";

  it("keeps a block whose class merely contains a blocklisted word", async () => {
    const result = audit.audit(
      page(article(`<div class="hero hero--promotional">${SPECS}</div>`)),
    );
    expect(result.details?.["aggressiveRecall"]).toBe(1);
  });

  // True positive: a genuinely lossy page still fails, and names the culprit.
  it("still fails when facts sit in a block whose class token is a blocklisted word", async () => {
    const result = audit.audit(
      page(article(`<div class="promo">${SPECS}</div>`)),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["aggressiveRecall"]).toBe(0.5);
    expect(result.found).toContain("div.promo");
  });

  it("still drops a block by id", async () => {
    const result = audit.audit(
      page(article(`<div id="sidebar">${SPECS}</div>`)),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["aggressiveRecall"]).toBe(0.5);
  });

  // Readability deletes every <button> from its article, so a tab header
  // that carries a sentence of copy loses it. The evidence names the button
  // as the cause and the fix says what to move, rather than listing selectors.
  it("names copy inside a button as lost to Readability and says how to fix it", async () => {
    const tabs = [1, 2, 3]
      .map(
        (n) =>
          `<button type="button"><h3>Step ${n} of the plan</h3><p>Step ${n} covers ${PROSE}</p></button>`,
      )
      .join("");
    const result = audit.audit(
      page(article(`<section id="how-we-work">${tabs}</section>`)),
    );
    // The aggressive extractor keeps the tabs, so only Readability-based
    // pipelines lose the copy: a warning, not a failure.
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.details?.["readabilityOnly"]).toBe(true);
    expect(result.found).toContain("This is a warning, not a failure");
    expect(result.found).toContain(
      "Readability loses 3 spans in #how-we-work: inside <button> elements",
    );
    expect(result.found).not.toContain(" > ");
    expect(result.remediation).toContain("<button>");
  });

  // `.text()` fuses adjacent blocks: "+180%" and "Social" became "+180%Social".
  // The quoted example keeps a space where the page has a block boundary.
  it("quotes a lost span with its block boundaries kept", async () => {
    const stats =
      '<aside class="related-specs"><h3>Results we measured</h3><ul><li>Organic search +180%</li><li>Social media +95%</li></ul></aside>';
    const result = audit.audit(page(article(stats)));
    expect(result.found).toContain("+180% Social media");
    expect(result.found).not.toContain("+180%Social");
  });

  it("groups lost spans by place and cause, one line each", async () => {
    const promo = [1, 2, 3, 4]
      .map(
        (n) =>
          `<h2>Promotion ${n} details</h2><p>Offer ${n} includes free delivery on every kettle this week.</p>`,
      )
      .join("");
    const result = audit.audit(
      page(article(`<div class="promo">${promo}</div>`)),
    );
    const lines = (result.found ?? "").split("\n");
    expect(lines.filter((line) => line.includes("div.promo"))).toHaveLength(1);
    expect(lines.some((line) => line.includes("4 spans"))).toBe(true);
  });

  // Readability keeps the article but its clean-up pass removes blocks with
  // little running prose. Those spans are not "outside the article": the
  // evidence names the clean-up, and the fix asks for prose, not a move.
  it("names Readability's clean-up for cards removed inside the kept article", async () => {
    const cards = [1, 2, 3]
      .map(
        (n) =>
          `<div class="card"><img src="/k${n}.jpg" alt=""><img src="/k${n}b.jpg" alt=""><h3>Kettle guide ${n}</h3><div>How to pick kettle number ${n} well.</div><a href="/guide-${n}">Read guide ${n} now</a></div>`,
      )
      .join("");
    const result = audit.audit(
      page(
        article(
          `<section id="guides"><div class="grid">${cards}</div></section>`,
        ),
      ),
    );
    const found = result.found ?? "";
    expect(found).toContain(
      "Readability loses 3 spans in #guides: in a block with little running prose, which Readability's clean-up removes",
    );
    expect(found).not.toContain("outside the one block");
    expect(result.remediation).toContain("as sentences in a paragraph");
    expect(result.status).toBe(CheckStatus.Warn);
  });

  // Copy that repeats a JSON-LD string is still on the page in the JSON-LD
  // when an extractor strips it, so it is reported but does not fail the page.
  it("reports but does not count structured-data strings lost with the footer", async () => {
    const jsonLd = `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Organization",
      address: "12 Copper Lane, Kettle Town, United Kingdom",
      slogan: "Copper kettles made by hand since 1952",
    })}</script>`;
    const footer =
      "<footer><p>12 Copper Lane, Kettle Town, United Kingdom</p><p>Copper kettles made by hand since 1952</p></footer>";
    const result = audit.audit(page(article() + footer, jsonLd));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["jsonLdSpansLost"]).toBe(2);
    expect(result.found).toContain("JSON-LD still carries");
  });
  // `n` sections in the article plus one section in `wrapper`. Each section
  // carries one key span (its opener), and the h1 one more.
  const withLost = (n: number, wrapper: string) => {
    const sections = Array.from(
      { length: n },
      (_, i) =>
        `<h2>Section number ${i} title</h2><p>Section ${i} opens here. ${PROSE.repeat(3)}</p>`,
    ).join("");
    const lost = `<h2>Lost heading</h2><p>Lost opener sentence text here. ${PROSE}</p>`;
    const [open, close] = wrapper.split("|");
    return mockCheckContext([
      mockPageContext(
        "https://example.com/kettles",
        `<html><head><title>Kettles</title></head><body><main><article><h1>Copper kettle</h1>${sections}${open}${lost}${close}</article></main></body></html>`,
        1,
      ),
    ]);
  };

  it("warns at exactly 90% recall in Readability alone, not as Readability-only", () => {
    // 9 of 10 key spans survive Readability; the aggressive extractor keeps all.
    const result = audit.audit(
      withLost(8, '<div class="sidebar-widget">|</div>'),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.details?.["recall"]).toBe(0.9);
    expect(result.details?.["readabilityOnly"]).toBe(false);
    expect(result.message).toContain("lost by one of the two extractors");
  });

  it("caps a Readability-only loss below 90% at a warning", () => {
    const result = audit.audit(
      withLost(5, '<div class="sidebar-widget">|</div>'),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.details?.["readabilityOnly"]).toBe(true);
    expect(result.message).toContain("the aggressive extractor keeps them");
    expect(result.found).toContain("This is a warning, not a failure");
  });

  it("passes at 97% recall and warns just below it", () => {
    // 1 lost of 34 -> 0.971; 1 lost of 32 -> 0.969.
    const above = audit.audit(
      withLost(32, '<div class="sidebar-widget">|</div>'),
    );
    expect(above.status).toBe(CheckStatus.Pass);
    expect(above.message).toContain("33 of 34 key spans survive");
    const below = audit.audit(
      withLost(30, '<div class="sidebar-widget">|</div>'),
    );
    expect(below.status).toBe(CheckStatus.Warn);
  });

  it("fails when the aggressive extractor keeps less than 90%", () => {
    const at = audit.audit(withLost(8, "<aside>|</aside>"));
    expect(at.details?.["aggressiveRecall"]).toBe(0.9);
    expect(at.status).toBe(CheckStatus.Warn);
    const below = audit.audit(withLost(7, "<aside>|</aside>"));
    expect(below.status).toBe(CheckStatus.Fail);
    expect(below.displayValue).toBe("89% of facts survive");
  });

  it("carries details that pass the result schema", () => {
    const result = audit.audit(withLost(5, "<aside>|</aside>"));
    expect(() => AuditResultSchema.parse(result)).not.toThrow();
  });

  it("does not throw on unclosed markup", () => {
    const result = audit.audit(
      page("<main><article><h1>Copper kettle<h2>Boiling<p>It boils"),
    );
    expect(Object.values(CheckStatus)).toContain(result.status);
  });

  describe("text that is not a fact of the page", () => {
    const kept = article();

    it("takes no key spans from the site menu and footer", () => {
      const result = audit.audit(
        page(
          `<nav><h2>Shop</h2><p>All our kettles by size.</p></nav>${kept}<footer><h3>Newsletter</h3><p>Get news about kettles every week.</p></footer>`,
        ),
      );
      expect(result.details?.["keySpans"]).toBe(2);
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("still counts a footer inside the article", () => {
      const result = audit.audit(
        page(
          article(
            "<footer><h3>Sources</h3><p>Measured by our own test lab.</p></footer>",
          ),
        ),
      );
      expect(result.status).toBe(CheckStatus.Fail);
    });

    it("still counts a page title in the site header", () => {
      const result = audit.audit(
        page(`<header><h1>Copper kettle guide</h1></header><p>${PROSE}</p>`),
      );
      expect(result.status).toBe(CheckStatus.Fail);
    });

    it("takes no key spans from an overlay", () => {
      const result = audit.audit(
        page(
          `${kept}<div class="modal"><h2>Your bag</h2><p>Remove this item from the bag?</p></div>`,
        ),
      );
      expect(result.details?.["keySpans"]).toBe(2);
    });

    it("does not read inline styles or scripts as the opening of a section", () => {
      const result = audit.audit(
        page(
          `<main><article><h1>Copper kettle<svg><style>.a{fill:red}</style></svg></h1><h2>Boiling</h2><style>.b{color:red}</style><div><script>var a = 1;</script><p>${PROSE.repeat(4)}</p></div></article></main>`,
        ),
      );
      expect(JSON.stringify(result.details)).not.toMatch(/fill:red|color:red/);
      expect(result.details?.["aggressiveRecall"]).toBe(1);
    });

    it("takes no key span from a section made only of links", () => {
      const result = audit.audit(
        page(
          `${kept}<aside><h2>Shop</h2><div><a href="/a">Shop adults</a> <a href="/b">Shop kids</a></div></aside>`,
        ),
      );
      expect(result.details?.["keySpans"]).toBe(2);
    });

    it.each(["a", "button"])("still counts a sentence inside <%s>", (tag) => {
      const result = audit.audit(
        page(
          `${kept}<aside><h2>Plans</h2><${tag}><p>The Pro plan costs twenty dollars a month and includes support.</p></${tag}></aside>`,
        ),
      );
      expect(result.status).toBe(CheckStatus.Fail);
    });

    it("does not read style code in a table header", () => {
      const result = audit.audit(
        page(
          article(
            "<table><tr><th>Capacity<style>.a{fill:red}</style></th><td>2</td></tr></table>",
          ),
        ),
      );
      expect(result.details?.["aggressiveRecall"]).toBe(1);
    });
  });
});
