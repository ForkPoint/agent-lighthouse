import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { FakeHeadingsAudit } from "./fake-headings";
import {
  attributableFixture,
  mockCheckContext,
  shellSiteContext,
  mockPageContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

describe("FakeHeadingsAudit", () => {
  const audit = new FakeHeadingsAudit();

  it("passes with a proper h1-h3 heading structure", () => {
    const html = `<html><body>
      <h1>Page Title</h1>
      <h2>Section One</h2>
      <p>Some body content that is clearly not a heading because it goes on and on.</p>
      <h3>Subsection</h3>
      <p>More content here.</p>
    </body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("No fake headings detected");
  });

  it.each([
    ["text-center text-xl-left", CheckStatus.Pass],
    ["text-xl-center", CheckStatus.Pass],
    ["text-xl", CheckStatus.Warn],
    ["text-2xl text-xl-left", CheckStatus.Warn],
    ["text-xl/7", CheckStatus.Warn],
  ])("reads the class %s as size, not alignment", (className, status) => {
    const html = `<html><body><h1>Shop</h1><div class="${className}">Showing 1-24 of 56 items</div></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    expect(audit.audit(ctx).status).toBe(status);
  });

  it("fails when 5 or more divs use heading-like classes", () => {
    const fake = (text: string) =>
      `<div class="text-2xl font-bold">${text}</div>`;
    const html = `<html><body>
      <h1>Real Title</h1>
      ${fake("Fake One")}${fake("Fake Two")}${fake("Fake Three")}${fake("Fake Four")}${fake("Fake Five")}
    </body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Found 5 fake heading(s)");
  });

  it("warns when 1-4 fake headings are found", () => {
    const html = `<html><body>
      <h1>Real Title</h1>
      <div class="text-2xl font-bold">Fake One</div>
      <div class="text-3xl font-semibold">Fake Two</div>
    </body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Found 2 fake heading(s)");
  });

  it("does not flag elements inside <nav>", () => {
    const html = `<html><body>
      <nav><div class="text-2xl font-bold">Menu Brand</div></nav>
      <h1>Real Title</h1>
      <h2>Real Section</h2>
    </body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // A bold statistic or score is an emphasised value, not a section title.
  it("does not flag numeric values such as statistics and ratings", () => {
    const html = `<html><body><h1>Title</h1>
      <div class="text-3xl font-bold">25,000+</div>
      <span class="font-bold">87%</span>
      <p class="text-2xl font-bold">4.9 / 5</p>
    </body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it.each([
    ["a bullet", '<span style="font-size: 20px">•</span>'],
    ["a multiplier", '<div class="font-bold">10x</div>'],
    ["a reading time", '<div class="font-bold">7 min read</div>'],
    ["an eyebrow", '<span class="heading-wrapper__eyebrow">New in</span>'],
    [
      "a subheading under its title",
      '<h2>Coats</h2><p class="b-subheading">Made for the cold</p>',
    ],
    ["a multiplied price", '<div class="font-bold">3 x $20.00</div>'],
    [
      "a translated reading time",
      '<b class="font-bold">5 minutos de lectura</b>',
    ],
    [
      "prefixed bold words in a sentence",
      '<p>We offer <span class="md:tw-font-bold">free delivery</span> daily.</p>',
    ],
    [
      "a bold label before an inline value",
      '<p><b class="font-bold">Material:</b> <span>wool</span></p>',
    ],
    ["a counter", '<span class="results__headline-count">12 items</span>'],
    [
      "bold words in a sentence",
      '<p>We offer <span style="font-weight: 600">free delivery</span> daily.</p>',
    ],
    [
      "a bold label before its value",
      '<p><b class="font-bold">Material:</b> wool</p>',
    ],
  ])("does not flag %s", (_name, markup) => {
    const html = `<html><body><h1>Title</h1>${markup}</body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it.each([
    '<p><span style="font-weight: bold">Before you order</span></p>',
    '<div class="font-bold">Product details</div>',
    '<p>Intro <span style="font-size: 36px">What are they?</span></p>',
    '<div class="section-heading">3 ways to wear it</div>',
    '<p>Intro</p><div class="range-info-subheading">Benefits</div><ul><li>Soft</li></ul>',
    '<div class="b-message__heading">A note from us</div>',
    '<div class="font-bold">30 Minute Meals</div>',
    '<div><span class="block font-bold">Shipping</span>Free over fifty.</div>',
  ])("still flags %s", (markup) => {
    const html = `<html><body><h1>Title</h1>${markup}</body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
  });

  // Hidden subtrees are not in the outline an agent reads, fake or real.
  it("does not flag text inside a hidden dialog", () => {
    const html = `<html><body><h1>Title</h1>
      <div hidden role="dialog"><span class="font-semibold">Keyboard shortcuts</span></div>
      <dialog><div class="text-xl font-bold">Settings panel</div></dialog>
    </body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // The dossier flags a heading only where one is structurally missing.
  it("does not flag bold text inside a section that already has a heading", () => {
    const html = `<html><body><h1>Title</h1>
      <section><h2>Community</h2><p class="text-2xl font-bold">Rated by thousands</p><p>Body copy.</p></section>
    </body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not flag labels inside header, label or figcaption", () => {
    const html = `<html><body>
      <header><div class="font-bold">Acme</div></header>
      <h1>Title</h1>
      <label><span class="font-bold">Email</span><input></label>
      <figure><img src="a.png" alt=""><figcaption class="font-bold">Chart one</figcaption></figure>
    </body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("still flags a styled title introducing a section with no heading", () => {
    const html = `<html><body><h1>Title</h1>
      <section><div class="text-2xl font-bold">Pricing Plans</div><p>Three plans for every team.</p></section>
    </body></html>`;
    const result = audit.audit(
      mockCheckContext([mockPageContext("https://example.com/", html, 0)]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Found 1 fake heading(s)");
  });

  it("flags inline styles with large font-size or heavy font-weight", () => {
    const html = `<html><body>
      <h1>Real Title</h1>
      <p style="font-size: 24px">Looks Like Heading</p>
      <span style="font-weight: 700">Also Headingish</span>
    </body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Found 2 fake heading(s)");
  });

  it("does not flag containers wrapping a real heading", () => {
    const html = `<html><body>
      <div class="heading"><h2>Real Heading Inside</h2></div>
      <h1>Title</h1>
    </body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not flag long bold paragraphs (emphasis, not headings)", () => {
    const longText =
      "This is a fairly long paragraph of body text that happens to be bold for emphasis. ".repeat(
        3,
      );
    const html = `<html><body>
      <h1>Title</h1>
      <p class="font-bold">${longText}</p>
    </body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html, 0),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("counts fake headings across multiple pages", () => {
    const page = (n: number) =>
      `<html><body><h1>Title ${n}</h1><div class="text-xl font-bold">Fake ${n}</div></body></html>`;
    const ctx = mockCheckContext(
      [0, 1, 2, 3, 4].map((n) =>
        mockPageContext(`https://example.com/p${n}`, page(n), n),
      ),
    );
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Found 5 fake heading(s)");
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new FakeHeadingsAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      FakeHeadingsAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === FakeHeadingsAudit.meta.id)
        ?.status,
    ).toBe(CheckStatus.NotApplicable);
  });

  // Heading-like text is body text. A shell serves none, so it has neither fake
  // headings nor real ones to have got right.
  it("declines a page that served no readable text", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new FakeHeadingsAudit();
    const rendered = instance.audit(mockCheckContext(pages, rootFiles));
    expect(rendered.status, "the same input rendered is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const shell = instance.audit(shellSiteContext());
    expect(shell.status).toBe(CheckStatus.NotApplicable);
  });

  const one = (body: string) =>
    audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.test/",
          `<html><body><h1>Title</h1>${body}</body></html>`,
          0,
        ),
      ]),
    );
  const fakes = (n: number) =>
    Array.from(
      { length: n },
      (_, i) => `<div class="headline">Fake heading ${i}</div>`,
    ).join("");

  it("warns at exactly four findings and fails at exactly five", () => {
    const four = one(fakes(4));
    expect(four.status).toBe(CheckStatus.Warn);
    expect(four.message).toContain("Found 4 fake heading(s)");
    const five = one(fakes(5));
    expect(five.status).toBe(CheckStatus.Fail);
    expect(five.message).toContain("Found 5 fake heading(s)");
    expect(AuditResultSchema.safeParse(five).success).toBe(true);
    expect(AuditResultSchema.safeParse(four).success).toBe(true);
  });

  it("lists at most five findings in found", () => {
    const result = one(fakes(7));
    expect(result.message).toContain("Found 7");
    expect(result.found).toContain("Fake heading 4");
    expect(result.found).not.toContain("Fake heading 5");
  });

  it("flags inline font-size from 20px up, not 19px", () => {
    expect(
      one('<div style="font-size: 19px">Almost a heading</div>').status,
    ).toBe(CheckStatus.Pass);
    const hit = one('<div style="font-size: 20px">A heading</div>');
    expect(hit.status).toBe(CheckStatus.Warn);
    expect(hit.found).toContain('style="font-size: 20px"');
  });

  it("flags inline font-weight from 600 up and the bold keywords", () => {
    expect(one('<span style="font-weight: 599">Light</span>').status).toBe(
      CheckStatus.Pass,
    );
    expect(one('<span style="font-weight: 600">Heavy</span>').status).toBe(
      CheckStatus.Warn,
    );
    expect(one('<span style="font-weight: bold">Bold</span>').status).toBe(
      CheckStatus.Warn,
    );
    expect(one('<span style="font-weight: bolder">Bolder</span>').status).toBe(
      CheckStatus.Warn,
    );
  });

  it("ignores relative font sizes, which only px values reach", () => {
    expect(
      one('<div style="font-size: 2rem">Big but relative</div>').status,
    ).toBe(CheckStatus.Pass);
  });

  it("accepts text of 120 characters and skips 121", () => {
    expect(one(`<p class="font-bold">${"a".repeat(120)}</p>`).status).toBe(
      CheckStatus.Warn,
    );
    expect(one(`<p class="font-bold">${"a".repeat(121)}</p>`).status).toBe(
      CheckStatus.Pass,
    );
  });

  it("truncates long finding text to 60 characters in found", () => {
    const result = one(`<p class="headline">${"b".repeat(100)}</p>`);
    expect(result.found).toContain(`${"b".repeat(57)}...`);
    expect(result.found).not.toContain("b".repeat(58));
  });

  it("does not flag a styled element that holds a block-level child", () => {
    expect(
      one('<div class="text-2xl"><p>Card body text</p></div>').status,
    ).toBe(CheckStatus.Pass);
  });

  it("counts a styled wrapper once, not its bold child as well", () => {
    const result = one(
      '<div class="text-3xl"><strong class="font-bold">Pricing</strong></div>',
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Found 1 fake heading(s)");
  });

  it("does not flag unstyled b or strong", () => {
    expect(
      one("<p>Body with <b>bold</b> and <strong>strong</strong>.</p>").status,
    ).toBe(CheckStatus.Pass);
  });

  it("does not throw on empty, malformed or huge markup", () => {
    const pages = [
      mockPageContext("https://example.test/a", "", 0),
      mockPageContext(
        "https://example.test/b",
        '<div class="headline"<<<span style="font-size:',
        1,
      ),
      mockPageContext(
        "https://example.test/c",
        `<html><body>${'<span class="font-bold">Label</span>'.repeat(3000)}</body></html>`,
        2,
      ),
    ];
    expect(() => audit.audit(mockCheckContext(pages))).not.toThrow();
    expect(audit.audit(mockCheckContext(pages)).status).toBe(CheckStatus.Fail);
  });
});
