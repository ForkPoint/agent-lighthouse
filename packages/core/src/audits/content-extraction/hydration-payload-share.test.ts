import { describe, it, expect } from "vitest";
import { HydrationPayloadShareAudit } from "./hydration-payload-share";
import { mockPageContext, mockCheckContext } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { AuditResultSchema } from "#core/schemas";
import { CheckStatus } from "#core/types";

/** Enough visible prose that a small payload stays a small share of the page. */
const PROSE =
  "<p>Our winter boots are waterproof, insulated and resoleable.</p>".repeat(
    300,
  );
/** Distinct main-content text used for the duplication comparison. */
const ARTICLE =
  "Alpine resoling restores a welted boot by replacing the outsole and midsole while keeping the upper, which is why a resoleable boot outlasts a cemented one by several seasons in wet conditions. ";

function run(body: string) {
  const audit = new HydrationPayloadShareAudit();
  const html = `<html><head></head><body>${body}</body></html>`;
  return audit.audit(
    mockCheckContext([mockPageContext("https://example.test/", html)]),
  );
}

describe("HydrationPayloadShareAudit", () => {
  const audit = new HydrationPayloadShareAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when the page inlines no hydration state", () => {
    expect(run(`<main>${PROSE}</main>`).status).toBe(CheckStatus.NotApplicable);
  });

  // Next.js itself flags a single payload over 128 kB as a defect.
  it("fails a __NEXT_DATA__ payload over 128,000 bytes and names it", () => {
    const blob = JSON.stringify({
      props: { pageProps: { filler: "x".repeat(130_000) } },
    });
    const result = run(
      `<main>${PROSE}</main><script id="__NEXT_DATA__" type="application/json">${blob}</script>`,
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("__NEXT_DATA__");
    expect(result.message).toContain("128");
  });

  // The flight stream arrives as many pushes; the cost is their sum.
  it("sums concatenated self.__next_f.push flight frames into one payload", () => {
    const frame = (i: number) =>
      `<script>self.__next_f.push([1,"${String(i)}${"y".repeat(45_000)}"])</script>`;
    const result = run(
      `<main>${PROSE}</main>${frame(1)}${frame(2)}${frame(3)}`,
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("self.__next_f");
    expect(result.found).toContain("1 state payload");
  });

  // Keep aggregate share below its threshold to isolate the single-payload limit.
  const paddedPage = (url: string, script: string) =>
    mockPageContext(
      url,
      `<html><body><main>${PROSE}</main>${script}<!--${" ".repeat(500_000)}--></body></html>`,
    );

  it.each(["next-data", "flight"])(
    "does not merge %s payloads from different pages",
    (kind) => {
      const script =
        kind === "next-data"
          ? `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ filler: "x".repeat(70_000) })}</script>`
          : `<script>self.__next_f.push([1,"${"y".repeat(70_000)}"])</script>`;
      const a = paddedPage("https://example.test/a", script);
      const b = paddedPage("https://example.test/b", script);
      expect(audit.audit(mockCheckContext([a])).status).toBe(CheckStatus.Pass);
      expect(audit.audit(mockCheckContext([b])).status).toBe(CheckStatus.Pass);
      const result = audit.audit(mockCheckContext([a, b]));
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("2 state payload(s)");
      expect(result.pageUrl).toBe(a.url);
      expect(audit.audit(mockCheckContext([b, a]))).toEqual(result);
      expect(AuditResultSchema.safeParse(result).success).toBe(true);
    },
  );

  it("attributes the single-payload failure to its own page", () => {
    const script = (size: number) =>
      `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ filler: "x".repeat(size) })}</script>`;
    const small = paddedPage("https://example.test/a-small", script(2_000));
    const large = paddedPage("https://example.test/z-large", script(140_000));
    const result = audit.audit(mockCheckContext([small, large]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("single-payload ceiling");
    expect(result.found).toContain("2 state payload(s)");
    expect(result.pageUrl).toBe(large.url);
    expect(audit.audit(mockCheckContext([large, small]))).toEqual(result);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("detects window.__NUXT__ and window.__APOLLO_STATE__ separately", () => {
    const result = run(`<main>${PROSE}</main>
      <script>window.__NUXT__={"data":{"page":"home"}}</script>
      <script>window.__APOLLO_STATE__={"Product:1":{"sku":"AB-1"}}</script>`);
    expect(result.found).toContain("window.__NUXT__");
    expect(result.found).toContain("window.__APOLLO_STATE__");
  });

  it("detects __remixContext and window.__INITIAL_STATE__", () => {
    const result = run(`<main>${PROSE}</main>
      <script>window.__remixContext={"state":{"loaderData":{}}}</script>
      <script>window.__INITIAL_STATE__={"cart":{"items":[]}}</script>`);
    expect(result.found).toContain("__remixContext");
    expect(result.found).toContain("window.__INITIAL_STATE__");
  });

  // Shipping the article body twice in one response is the expensive case.
  it("reports duplication with the shingle fraction when state repeats the main content", () => {
    const body = ARTICLE.repeat(6);
    const blob = JSON.stringify({
      props: { pageProps: { article: { body } } },
    });
    const result = run(
      `<main><article>${body}</article></main><script id="__NEXT_DATA__" type="application/json">${blob}</script>`,
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("duplicat");
    expect(result.message).toMatch(/\d+(\.\d+)?% of the main-content/);
  });

  // The scan cuts a payload at 512 KiB. A cut inside a string literal made the
  // old regex restart at every later quote: 41 s on one real flight payload.
  it("reads a literal the 512 KiB cut leaves open, in linear time", () => {
    const body = ARTICLE.repeat(6);
    const entry = `\\"k\\":\\"${ARTICLE}\\",`;
    const literal = entry.repeat(Math.ceil(700_000 / entry.length));
    const started = performance.now();
    const result = run(
      `<main><article>${body}</article></main><script>self.__next_f.push([1,"${literal}"])</script>`,
    );
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("duplicat");
  });

  // Payload strings carry code and markup. A tag match that may run past the
  // next `<` rescanned the rest of the text once per unclosed `<`: seconds on
  // a 160 KiB literal, with the event loop blocked for every parallel scan.
  it("strips tags in linear time when a payload has many unclosed '<'", () => {
    const body = ARTICLE.repeat(6);
    const literal = `${ARTICLE}${" x<y".repeat(40_000)}`;
    const started = performance.now();
    const result = run(
      `<main><article>${body}</article></main><script>self.__next_f.push([1,"${literal}"])</script>`,
    );
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("duplicat");
  });

  it("passes a small payload that duplicates nothing", () => {
    const blob = JSON.stringify({
      props: { pageProps: { sku: "AB-1", variants: "q".repeat(2_000) } },
    });
    const result = run(
      `<main>${PROSE}</main><script id="__NEXT_DATA__" type="application/json">${blob}</script>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("warns when total state sits between 15% and 30% of the document", () => {
    const blob = JSON.stringify({
      props: { pageProps: { filler: "z".repeat(4_500) } },
    });
    const result = run(
      `<main><p>Short page.</p></main><script id="__NEXT_DATA__" type="application/json">${blob}</script>${"<p>Copy.</p>".repeat(1_500)}`,
    );
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("reports the estimated token cost of the payloads", () => {
    const blob = JSON.stringify({
      props: { pageProps: { variants: "q".repeat(2_000) } },
    });
    const result = run(
      `<main>${PROSE}</main><script id="__NEXT_DATA__" type="application/json">${blob}</script>`,
    );
    expect(result.found).toMatch(/\d+ est\. tokens/);
  });

  /** A one-page document of exactly `docChars` characters carrying `stateChars` of JSON state. */
  function sized(stateChars: number, docChars: number) {
    const head = `<html><head></head><body><main><p>${ARTICLE}</p></main><script type="application/json">${"x".repeat(stateChars)}</script><p>`;
    const tail = "</p></body></html>";
    const html = `${head}${"a".repeat(docChars - head.length - tail.length)}${tail}`;
    expect(html.length).toBe(docChars);
    return audit.audit(
      mockCheckContext([mockPageContext("https://example.test/", html)]),
    );
  }

  it.each([
    [1500, CheckStatus.Pass],
    [1501, CheckStatus.Warn],
    [3000, CheckStatus.Warn],
    [3001, CheckStatus.Fail],
  ])(
    "judges %i state characters in a 10,000-character document as %s",
    (state, status) => {
      expect(sized(state, 10_000).status).toBe(status);
    },
  );

  it("names the share and the 30% ceiling when the share fails", () => {
    const result = sized(3001, 10_000);
    expect(result.message).toContain("30.0% of the document");
    expect(result.message).toContain("over the 30% ceiling");
  });

  // The ceiling is the vendor's 128 kB; the large document keeps the share low.
  it("fails one character over the 128,000 single-payload ceiling, not at it", () => {
    expect(sized(128_000, 1_000_000).status).toBe(CheckStatus.Pass);
    const over = sized(128_001, 1_000_000);
    expect(over.status).toBe(CheckStatus.Fail);
    expect(over.message).toContain("128.0 kB of serialized state");
  });

  // Ten main-content shingles; the state repeats five, then six of them.
  it("fails duplication above half the main-content shingles, not at half", () => {
    const words = Array.from({ length: 14 }, (_, i) => `token${i}word`);
    const page = (repeatedWords: number) =>
      run(
        `<main><p>${words.join(" ")}</p></main><script type="application/json">${JSON.stringify(
          { body: words.slice(0, repeatedWords).join(" ") },
        )}</script>${"<p>Copy.</p>".repeat(2_000)}`,
      );
    expect(page(9).status).toBe(CheckStatus.Pass);
    const over = page(10);
    expect(over.status).toBe(CheckStatus.Fail);
    expect(over.message).toContain("60.0% of the main-content 5-gram shingles");
  });

  it("joins every failing condition into one message", () => {
    const body = ARTICLE.repeat(6);
    const blob = JSON.stringify({ body, filler: "x".repeat(130_000) });
    const result = run(
      `<main><article>${body}</article></main><script id="__NEXT_DATA__" type="application/json">${blob}</script>`,
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("single-payload ceiling");
    expect(result.message).toContain("over the 30% ceiling");
    expect(result.message).toContain("duplicate the visible body");
  });

  it("sizes Astro island props, SvelteKit data and named JSON islands", () => {
    const result = run(`<main>${PROSE}</main>
      <astro-island props='{"title":[0,"Boots"]}'></astro-island>
      <script>__sveltekit_abc123 = {"data":[]}</script>
      <script type="application/json" id="cart-state">{"items":[]}</script>`);
    expect(result.found).toContain("<astro-island props>");
    expect(result.found).toContain("window.__SVELTEKIT_DATA__");
    expect(result.found).toContain(
      '<script type="application/json" id="cart-state">',
    );
    expect(result.found).toContain("3 state payload(s)");
  });

  // JSON-LD is structured data, not hydration state; an empty script is nothing.
  it("does not count JSON-LD, empty scripts or a bare mention of a global", () => {
    const result = run(`<main>${PROSE}</main>
      <script type="application/ld+json">{"@type":"Product","name":"Boot"}</script>
      <script type="application/json">   </script>
      <script>console.log(typeof window.__NUXT__)</script>`);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("keeps payloads of different pages apart and points at the largest", () => {
    const blob = (n: number) =>
      `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ f: "q".repeat(n) })}</script>`;
    const html = (n: number) =>
      `<html><body><main>${PROSE}</main>${blob(n)}</body></html>`;
    const result = audit.audit(
      mockCheckContext([
        mockPageContext("https://example.test/", html(1_000)),
        mockPageContext("https://example.test/big", html(3_000)),
      ]),
    );
    expect(result.found).toContain("2 state payload(s)");
    expect(result.pageUrl).toBe("https://example.test/big");
  });

  it("does not throw on malformed JSON or an unterminated string", () => {
    const result = run(
      `<main>${PROSE}</main><script id="__NEXT_DATA__" type="application/json">{"a": "unterminated \\" , {{{ ]</script><script>self.__next_f.push([1,"open</script>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(() => AuditResultSchema.parse(result)).not.toThrow();
  });

  it("reports the page the payload is on", () => {
    const blob = JSON.stringify({
      props: { pageProps: { variants: "q".repeat(2_000) } },
    });
    const result = run(
      `<main>${PROSE}</main><script id="__NEXT_DATA__" type="application/json">${blob}</script>`,
    );
    expect(result.pageUrl).toBe("https://example.test/");
  });
});
