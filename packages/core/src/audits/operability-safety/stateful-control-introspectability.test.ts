import { describe, it, expect } from "vitest";
import { StatefulControlIntrospectabilityAudit } from "./stateful-control-introspectability";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { CheckContext } from "#core/check-context";
import { AuditResultSchema } from "#core/schemas";
import {
  AuditTier,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
} from "#core/types";

/** A homepage carrying `body`. */
function page(body: string): CheckContext {
  return mockCheckContext([
    mockPageContext(
      "https://example.com/",
      `<html><head></head><body>${body}</body></html>`,
    ),
  ]);
}

describe("StatefulControlIntrospectabilityAudit", () => {
  const audit = new StatefulControlIntrospectabilityAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("accepts a switch that publishes aria-checked", async () => {
    const result = await audit.audit(
      page('<div role="switch" aria-checked="false">Share data</div>'),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["opaqueCount"]).toBe(0);
  });

  it("flags a switch with no aria-checked and names the missing attribute", async () => {
    const result = await audit.audit(
      page('<div role="switch">Share data</div>'),
    );
    expect(result.details?.["opaqueCount"]).toBe(1);
    expect(result.message).toContain("aria-checked");
  });

  // The class is the remediation target, so it must survive into the report.
  it("flags a state class with no ARIA state and quotes the class", async () => {
    const result = await audit.audit(
      page('<button class="tab is-active">Overview</button>'),
    );
    expect(result.details?.["opaqueCount"]).toBe(1);
    expect(result.found).toContain("is-active");
  });

  it("accepts the same button once aria-pressed is present", async () => {
    const result = await audit.audit(
      page(
        '<button class="tab is-active" aria-pressed="true">Overview</button>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["opaqueCount"]).toBe(0);
  });

  it("flags a disclosure trigger that has aria-controls but no aria-expanded", async () => {
    const result = await audit.audit(
      page(
        '<button id="t" aria-controls="p">More</button><div id="p">Panel</div>',
      ),
    );
    expect(result.details?.["opaqueCount"]).toBe(1);
    expect(result.message).toContain("aria-expanded");
  });

  it("treats details/summary as introspectable and raises no finding", async () => {
    const result = await audit.audit(
      page("<details><summary>More</summary><p>Panel</p></details>"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["opaqueCount"]).toBe(0);
    expect(result.details?.["introspectableCount"]).toBe(1);
  });

  it("flags a sortable table header with no aria-sort", async () => {
    const result = await audit.audit(
      page(
        '<table><thead><tr><th class="sortable"><button>Price</button></th></tr></thead></table>',
      ),
    );
    expect(result.details?.["opaqueCount"]).toBe(1);
    expect(result.message).toContain("aria-sort");
  });

  it("scores 1 - opaque/(opaque+introspectable) on a mixed page", async () => {
    // 3 introspectable, 1 opaque -> ratio 0.75.
    const result = await audit.audit(
      page(
        [
          '<div role="switch" aria-checked="true">A</div>',
          '<div role="tab" aria-selected="false">B</div>',
          '<button class="chip is-selected" aria-pressed="true">C</button>',
          '<button class="chip is-selected">D</button>',
        ].join(""),
      ),
    );
    expect(result.details?.["opaqueCount"]).toBe(1);
    expect(result.details?.["introspectableCount"]).toBe(3);
    expect(result.details?.["ratio"]).toBe(0.75);
    expect(result.found).toContain("0.75");
  });

  it("is notApplicable when the page carries no state-bearing control", async () => {
    const result = await audit.audit(
      page('<p>Just prose.</p><a href="/x">Link</a>'),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  // Regression for #15: `details.opaque` held Finding objects, which
  // AuditResultSchema rejects, so the audit threw on every page that had a
  // state-bearing control and the runner reported an error instead of a result.
  it("returns details the result schema accepts", async () => {
    const result = await audit.audit(
      page('<div role="switch">Share data</div>'),
    );
    expect(() => AuditResultSchema.parse(result)).not.toThrow();
    expect(result.details?.["opaque"]).toEqual([
      'https://example.com/ — aria-checked: <div role="switch">',
    ]);
  });

  it("registers as an informative grade-C audit", () => {
    const { meta } = StatefulControlIntrospectabilityAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.C);
    expect(meta.tier).toBe(AuditTier.Informative);
    expect(meta.weight).toBe(0);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
  });
});

describe("StatefulControlIntrospectabilityAudit — evidence pass 2026-12-24", () => {
  const audit = new StatefulControlIntrospectabilityAudit();
  const natives = (n: number) =>
    Array.from(
      { length: n },
      (_v, i) => `<input type="checkbox" name="c${i}">`,
    ).join("");

  it("warns at exactly 0.9 and fails at 0.89", async () => {
    const opaque = '<div role="switch">x</div>';
    const at = await audit.audit(page(`${natives(9)}${opaque}`));
    expect(at.status).toBe(CheckStatus.Warn);
    expect(at.found).toContain("ratio 0.90");
    const below = await audit.audit(page(`${natives(8)}${opaque}`));
    expect(below.status).toBe(CheckStatus.Fail);
    expect(below.found).toContain("ratio 0.89");
  });

  it("names three state classes and counts the rest", async () => {
    const body = ["is-on", "is-active", "is-open", "is-selected", "is-current"]
      .map((c, i) => `<button class="${c}">b${i}</button>`)
      .join("");
    const result = await audit.audit(page(body));
    expect(result.found).toMatch(
      /state in class "[^"]+", "[^"]+", "[^"]+" and \d+ more only/,
    );
  });

  it("treats a trigger followed by a collapse panel as a disclosure", async () => {
    const result = await audit.audit(
      page(
        '<button>Shipping</button><div class="collapse">Ships in 2 days</div>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("aria-expanded");
  });

  it.each([
    [
      '<table><tr><th data-sort-key="price">Price</th></tr></table>',
      "data-sort attribute",
    ],
    [
      "<table><tr><th><button>Price</button></th></tr></table>",
      "button inside",
    ],
  ])("flags a sortable header found by %s (%s)", async (html) => {
    const result = await audit.audit(page(html));
    expect(result.message).toContain("aria-sort");
  });

  it("accepts a sortable header that carries aria-sort", async () => {
    const result = await audit.audit(
      page(
        '<table><tr><th class="sortable" aria-sort="ascending">Price</th></tr></table>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("flags an option with no aria-selected", async () => {
    const result = await audit.audit(
      page(
        '<ul role="listbox"><li role="option" class="is-selected">A</li></ul>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain('"is-selected"');
  });

  it("counts a native radio, select and details as introspectable", async () => {
    const result = await audit.audit(
      page(
        '<input type="radio" name="r"><select><option>1</option></select><details><summary>More</summary>x</details>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["introspectableCount"]).toBe(3);
  });

  it("parses through AuditResultSchema on warn, fail and notApplicable", async () => {
    for (const body of [
      `${natives(9)}<div role="switch">x</div>`,
      '<div role="switch">x</div>',
      "<p>prose</p>",
    ]) {
      const result = await audit.audit(page(body));
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
    }
  });

  it("does not throw on malformed markup or a page of many controls", async () => {
    for (const body of [
      '<div role="SWITCH " class=" is-on  ">',
      "<th><th><table",
      '<button aria-controls="">x</button>',
      '<div role="switch" aria-checked="true">x</div>'.repeat(3000),
    ]) {
      await expect(audit.audit(page(body))).resolves.toBeDefined();
    }
  });
});
