import { describe, it, expect } from "vitest";
import {
  REFERENCE_WIDTHS,
  atRulesHold,
  compareSpecificity,
  ReferenceViewport,
  specificity,
  splitTopLevel,
} from "./css-cascade";

const { Mobile, Desktop } = ReferenceViewport;

describe("atRulesHold", () => {
  it.each([
    [[], Desktop, true],
    [["media print"], Desktop, false],
    [["media screen"], Mobile, true],
    [["media (min-width: 768px)"], Desktop, true],
    [["media (min-width: 768px)"], Mobile, false],
    [["media (max-width: 767.98px)"], Mobile, true],
    [["media only screen and (max-width: 48em)"], Desktop, false],
    [["media only screen and (max-width: 48em)"], Mobile, true],
    [["media (width >= 1024px)"], Desktop, true],
    [["media (400px <= width < 900px)"], Mobile, false],
    [["media (400px <= width < 1300px)"], Desktop, true],
    [["media print, (min-width: 1000px)"], Desktop, true],
    [["media not print"], Desktop, true],
    [["supports (display: grid)", "media (max-width: 600px)"], Mobile, true],
    [["media print", "supports (display: grid)"], Desktop, false],
    [["media (hover: hover)"], Desktop, undefined],
    [["media (min-width: 50vw)"], Desktop, undefined],
    [["container (min-width: 400px)"], Desktop, undefined],
    [["supports not (display: grid)"], Desktop, undefined],
    [["layer utilities"], Mobile, true],
  ] as const)("%j at %d is %s", (atRules, width, expected) => {
    expect(atRulesHold(atRules, width)).toBe(expected);
  });
});

describe("REFERENCE_WIDTHS", () => {
  it("straddles the Bootstrap and Tailwind breakpoints, narrowest first", () => {
    expect([...REFERENCE_WIDTHS]).toEqual(
      [...REFERENCE_WIDTHS].sort((a, b) => a - b),
    );
    // Each framework breakpoint has a width below it and one at or above it.
    for (const breakpoint of [
      576, 640, 768, 992, 1024, 1200, 1280, 1400, 1536,
    ]) {
      expect(REFERENCE_WIDTHS.some((w) => w < breakpoint)).toBe(true);
      expect(REFERENCE_WIDTHS.some((w) => w >= breakpoint)).toBe(true);
    }
  });
});

describe("specificity", () => {
  it.each([
    ["*", [0, 0, 0]],
    ["div", [0, 0, 1]],
    [".a", [0, 1, 0]],
    ["#x .a > p", [1, 1, 1]],
    ["a[href^='x.y']:hover", [0, 2, 1]],
    ["p::before", [0, 0, 2]],
    ["p:after", [0, 0, 2]],
    [".tab-content>.tab-pane", [0, 2, 0]],
    [".collapse:not(.show)", [0, 2, 0]],
    [":is(#a, .b) span", [1, 0, 1]],
    [":where(#a) span", [0, 0, 1]],
    ["li:nth-child(2n+1)", [0, 1, 1]],
    ["li:nth-child(2n of .x)", [0, 2, 1]],
    ['[data-x="a]b.c#d"]', [0, 1, 0]],
    ['a[title="(x"]:not(.y)', [0, 2, 1]],
    ["ns|div", [0, 0, 1]],
    ["*|*", [0, 0, 0]],
    ["::slotted(.a)", [0, 1, 1]],
    [".\\31 23", [0, 1, 0]],
    [".sm\\:block p", [0, 1, 1]],
  ] as const)("%s is %j", (selector, expected) => {
    expect(specificity(selector)).toEqual(expected);
  });

  it("ranks ids over classes over types", () => {
    expect(compareSpecificity([1, 0, 0], [0, 9, 9])).toBeGreaterThan(0);
    expect(compareSpecificity([0, 1, 0], [0, 0, 9])).toBeGreaterThan(0);
    expect(compareSpecificity([0, 1, 1], [0, 1, 1])).toBe(0);
  });
});

describe("splitTopLevel", () => {
  it("keeps commas inside parentheses and brackets", () => {
    expect(splitTopLevel(":is(.a, .b), [data-x='1,2'], p")).toEqual([
      ":is(.a, .b)",
      "[data-x='1,2']",
      "p",
    ]);
  });
});
