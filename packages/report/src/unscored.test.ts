import { expect, it } from "vitest";
import { formatUnscoredReasons } from "./unscored";

it("accounts for skipped checks without counting obsolete checks twice", () => {
  expect(
    formatUnscoredReasons({
      totalCount: 22,
      informativeCount: 7,
      gatedCount: 2,
      reasons: {
        informative: 6,
        obsolete: 1,
        "skipped-no-evidence": 2,
        "skipped-page-type": 3,
        "skipped-scan-budget": 4,
        "not-applicable": 5,
        future: 1,
      },
    }),
  ).toBe(
    " (6 informative, 1 obsolete, 2 missing evidence, 3 outside page scope, 4 scan budget reached, 5 not applicable, 1 other)",
  );
});

it("omits a missing or inconsistent breakdown", () => {
  const counts = { totalCount: 1, informativeCount: 0, gatedCount: 0 };
  expect(formatUnscoredReasons({ ...counts, reasons: {} })).toBe("");
  expect(
    formatUnscoredReasons({ ...counts, reasons: { informative: 2 } }),
  ).toBe("");
});

it("omits a breakdown when future reasons exceed the remaining total", () => {
  const counts = { totalCount: 2, informativeCount: 1, gatedCount: 0 };
  expect(
    formatUnscoredReasons({
      ...counts,
      reasons: { informative: 1, future: 2 },
    }),
  ).toBe("");
  expect(
    formatUnscoredReasons({
      ...counts,
      reasons: { informative: 1, future: -1 },
    }),
  ).toBe("");
});

it("counts reasons this version cannot name as other", () => {
  expect(
    formatUnscoredReasons({
      totalCount: 3,
      informativeCount: 0,
      gatedCount: 0,
      reasons: { "skipped-new": 3 },
    }),
  ).toBe(" (3 other)");
});
