import v8 from "node:v8";
import { runInNewContext } from "node:vm";
import { Element } from "domhandler";
import { describe, expect, it } from "vitest";
import { parseHtml } from "./parser";
import { parsePageContext } from "./page-context";
import { assertDomWork, DomWorkLimitError, parseBoundedHtml } from "./dom-work";
import { DOM_WORK_LIMITS } from "./contracts";

const nest = (open: string, close: string, n: number, inner = "Details") =>
  `<html><body>${open.repeat(n)}${inner}${close.repeat(n)}</body></html>`;

describe("shared DOM analysis work limits", () => {
  it.each([
    DOM_WORK_LIMITS.httpAncestorSteps,
    DOM_WORK_LIMITS.snapshotAncestorSteps,
  ])("counts template content toward the %i ancestor budget", (limit) => {
    const content = nest("<div>", "</div>", 100, "<i></i>".repeat(40_000));
    expect(() => parseBoundedHtml(content, limit)).toThrow(
      "structural work limit",
    );
    expect(() =>
      parseBoundedHtml(`<template>${content}</template>`, limit),
    ).toThrow("structural work limit");
  });

  it("does not count a template fragment as an extra element level", () => {
    expect(() =>
      parseBoundedHtml(
        `<body><template>${"<div>".repeat(509)}${"</div>".repeat(509)}</template>`,
      ),
    ).not.toThrow();
  });

  it("rejects template content one level past the depth limit", () => {
    expect(() =>
      parseBoundedHtml(
        `<body><template>${"<div>".repeat(510)}${"</div>".repeat(510)}</template>`,
      ),
    ).toThrow(`deeper than ${DOM_WORK_LIMITS.maxDepth}`);
  });

  it("accepts ordinary pages", () => {
    expect(() =>
      parseBoundedHtml("<main><h1>Details</h1><p>Useful content</p></main>"),
    ).not.toThrow();
  });
  it("rejects excessive depth before structured-data extraction and classification", () => {
    const html = nest(
      "<div itemscope>",
      "</div>",
      DOM_WORK_LIMITS.maxDepth + 10,
    );
    expect(() => parsePageContext("https://example.com/product", html)).toThrow(
      DomWorkLimitError,
    );
  });
  it("bounds ancestor work even when depth stays below the limit", () => {
    const branch = "<div>".repeat(100) + "Details" + "</div>".repeat(100);
    const html = `<html><body>${branch.repeat(210)}</body></html>`;
    expect(() =>
      assertDomWork(parseHtml(html), DOM_WORK_LIMITS.snapshotAncestorSteps),
    ).toThrow("structural work limit");
  });
  it("gives served pages more ancestor room than one uploaded capture", () => {
    const branch = "<div>".repeat(100) + "Details" + "</div>".repeat(100);
    const $ = parseHtml(`<html><body>${branch.repeat(210)}</body></html>`);
    expect(() => assertDomWork($)).not.toThrow();
  });
});

describe("depth checked while parse5 builds the tree", () => {
  const over = DOM_WORK_LIMITS.maxDepth + 10;
  const timed = (html: string) => {
    const started = performance.now();
    let error: unknown;
    try {
      parseBoundedHtml(html);
    } catch (caught) {
      error = caught;
    }
    return { error, ms: performance.now() - started };
  };
  it("stops deep nesting before the quadratic parse runs on", () => {
    // A 5 MB body can nest about a million levels; parsing 20,000 took 1.7 s.
    const { error, ms } = timed(nest("<div>", "</div>", 1_000_000));
    expect(error).toBeInstanceOf(DomWorkLimitError);
    expect(ms).toBeLessThan(500);
  });
  it("stays linear on unterminated tags", () => {
    const { error, ms } = timed("<div ".repeat(20_000));
    expect(error).toBeUndefined();
    expect(ms).toBeLessThan(500);
  });
  it("nests HTML elements inside SVG <style>, as the parser does", () => {
    const { error, ms } = timed(`<svg><style>${"<div>".repeat(20_000)}`);
    expect(error).toBeInstanceOf(DomWorkLimitError);
    expect(ms).toBeLessThan(500);
  });
  it("treats <div/> as an open div, as HTML does", () => {
    expect(() => parseBoundedHtml(nest("<div/>", "", over))).toThrow(
      DomWorkLimitError,
    );
  });
  it.each([
    ["unclosed paragraphs", nest("<p>", "", 20_000)],
    ["paragraphs that close open inline children", "<p><span>x".repeat(3000)],
    [
      "tags inside a quoted attribute",
      `<div title="${"<div>".repeat(3000)}"></div>`,
    ],
    ["unclosed list items", `<ul>${"<li>item".repeat(20_000)}</ul>`],
    ["unclosed table cells", `<table>${"<tr><td>x".repeat(20_000)}</table>`],
    ["repeated anchors", "<a href=x>link".repeat(20_000)],
    ["void elements", "<br><img src=x><input>".repeat(20_000)],
    [
      "self-closed SVG children",
      `<svg>${'<path d="M0"/>'.repeat(20_000)}</svg>`,
    ],
    [
      "children closed by a parent end tag",
      "<div><span><b>x</div>".repeat(20_000),
    ],
    ["tags inside script text", `<script>${"<div>".repeat(20_000)}</script>`],
    ["tags inside comments", `<!--${"<div>".repeat(20_000)}-->`],
  ])("does not over-count %s", (_, html) => {
    expect(() => parseBoundedHtml(html)).not.toThrow();
  });
  it("carries template depth into its content", () => {
    expect(() => parseBoundedHtml("<template>".repeat(over))).toThrow(
      DomWorkLimitError,
    );
  });
  it("builds the same tree as the unbounded parser", () => {
    const html =
      "<p>a<span>b<p>c</p><template><div>t</div></template><svg><style>s</style></svg>";
    expect(parseBoundedHtml(html).html()).toBe(parseHtml(html).html());
  });

  it("uses the same element class for bounded and ordinary Cheerio trees", () => {
    for (const parse of [parseBoundedHtml, parseHtml]) {
      const $ = parse(
        "<main><label for='q'>Search</label><input id='q'></main>",
      );
      expect($("label")[0]).toBeInstanceOf(Element);
      expect($("#q")[0]).toBeInstanceOf(Element);
    }
  });
});

describe("parsed strings", () => {
  v8.setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as () => void;
  const heapMiB = () => {
    gc();
    gc();
    return v8.getHeapStatistics().used_heap_size / 2 ** 20;
  };
  const html = `<html><body><script>${"x".repeat(2_000_000)}</script><p data-x="${"y".repeat(500_000)}">hi</p></body></html>`;

  // parse5 appends one character at a time; unflattened, this page holds
  // about 80 MB of string pieces for as long as the tree lives.
  it.each([
    ["parseHtml", parseHtml],
    ["parseBoundedHtml", (body: string) => parseBoundedHtml(body)],
  ])("%s holds a page's text flat", (_, parse) => {
    const before = heapMiB();
    const $ = parse(html);
    expect(heapMiB() - before).toBeLessThan(20);
    expect($("script").text().length).toBe(2_000_000);
    expect($("p").attr("data-x")?.length).toBe(500_000);
  });
});
