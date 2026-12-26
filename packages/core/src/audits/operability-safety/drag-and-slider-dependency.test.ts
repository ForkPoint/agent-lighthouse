import { describe, it, expect } from "vitest";
import { DragAndSliderDependencyAudit } from "./drag-and-slider-dependency";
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

/** A page at `url` carrying `body`. */
function page(body: string, url = "https://example.com/"): CheckContext {
  return mockCheckContext([
    mockPageContext(url, `<html><head></head><body>${body}</body></html>`),
  ]);
}

/** A reorderable list, whose criticality depends only on the path it sits on. */
const DRAG_LIST = `
  <ul class="items">
    <li draggable="true"><span>Seat 12A</span></li>
    <li draggable="true"><span>Seat 12B</span></li>
  </ul>`;

describe("DragAndSliderDependencyAudit", () => {
  const audit = new DragAndSliderDependencyAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("accepts a range input paired with a numeric input in the same group", async () => {
    const result = audit.audit(
      page(
        '<fieldset><label for="p">Max price</label><input id="p" type="range" min="0" max="500"><input type="number" min="0" max="500"></fieldset>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["sliders"]).toBe(0);
  });

  it("flags a lone range input and names the missing numeric input", async () => {
    const result = audit.audit(
      page(
        '<fieldset><label for="p">Max price</label><input id="p" type="range"></fieldset>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["sliders"]).toBe(1);
    expect(result.message).toContain("numeric");
  });

  // Two different defects with two different fixes, so they are counted apart.
  it("reports a role=slider missing aria-valuenow on its own arm", async () => {
    const result = audit.audit(
      page(
        '<fieldset><div role="slider" aria-label="Max price"></div><input type="number"></fieldset>',
      ),
    );
    expect(result.details?.["sliderAria"]).toBe(1);
    expect(result.details?.["sliders"]).toBe(0);
    expect(result.message).toContain("aria-valuenow");
  });

  it("accepts a complete role=slider paired with a select", async () => {
    const result = audit.audit(
      page(
        '<fieldset><div role="slider" aria-label="Max price" aria-valuenow="100" aria-valuemin="0" aria-valuemax="500"></div><select><option>100</option></select></fieldset>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["sliderAria"]).toBe(0);
  });

  it("flags a drag-to-reorder list on a checkout path", async () => {
    const result = audit.audit(
      page(DRAG_LIST, "https://example.com/checkout/seats"),
    );
    expect(result.details?.["dragLists"]).toBe(1);
  });

  // The same markup off a task-critical path costs an agent nothing.
  it("does not flag the same list on a blog path", async () => {
    const result = audit.audit(
      page(DRAG_LIST, "https://example.com/blog/seat-tips"),
    );
    expect(result.details?.["dragLists"]).toBe(0);
  });

  it("accepts the same checkout list once move buttons are present", async () => {
    const result = audit.audit(
      page(
        '<ul class="items"><li draggable="true"><span>Seat 12A</span><button aria-label="Move up">↑</button><button aria-label="Move down">↓</button></li></ul>',
        "https://example.com/checkout/seats",
      ),
    );
    expect(result.details?.["dragLists"]).toBe(0);
  });

  it("flags a drop zone with no file input anywhere near it", async () => {
    const result = audit.audit(
      page('<div class="file-drop">Drop your CV here</div>'),
    );
    expect(result.details?.["dropZones"]).toBe(1);
    expect(result.message).toContain('input type="file"');
  });

  it("flags a carousel whose only next/prev affordance is a swipe handler", async () => {
    const result = audit.audit(
      page(
        '<div class="carousel" ontouchstart="swipe()"><div class="slide">One</div></div>',
      ),
    );
    expect(result.details?.["carousels"]).toBe(1);
  });

  it("reports a role=slider with every value but no accessible name", async () => {
    const result = audit.audit(
      page(
        '<fieldset><div role="slider" aria-valuenow="1" aria-valuemin="0" aria-valuemax="5"></div><input type="number"></fieldset>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["sliderAria"]).toBe(1);
    expect(result.message).toContain("an accessible name");
    expect(result.message).not.toContain("aria-valuenow");
  });

  it("accepts a checkout list that offers a position select", async () => {
    const result = audit.audit(
      page(
        '<ol class="items"><li draggable="true">Item A <select aria-label="Position"><option>1</option><option>2</option></select></li></ol>',
        "https://example.com/cart",
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["dragLists"]).toBe(0);
  });

  it("does not count a button that is not a reorder control", async () => {
    const result = audit.audit(
      page(
        '<ul class="items"><li draggable="true">Item A <button>Delete</button></li></ul>',
        "https://example.com/checkout",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["dragLists"]).toBe(1);
  });

  it("looks beside a slider in its parent when no field group encloses it", async () => {
    const paired = audit.audit(
      page(
        '<div class="filter"><input type="range"><input inputmode="numeric"></div>',
      ),
    );
    expect(paired.status).toBe(CheckStatus.Pass);
    const apart = audit.audit(
      page('<div><input type="range"></div><div><input type="number"></div>'),
    );
    // A typed input elsewhere on the page is not bound to this slider.
    expect(apart.status).toBe(CheckStatus.Fail);
  });

  it("flags a sortable element outside any list as its own scope", async () => {
    const result = audit.audit(
      page(
        '<div class="sortable-panel"><span>Step one</span></div>',
        "https://example.com/configure",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["dragLists"]).toBe(1);
    expect(result.message).toContain("<div.sortable-panel>");
  });

  it("flags a reorderable list once, not once per item", async () => {
    const result = audit.audit(
      page(
        '<ul id="queue" role="list"><li class="draggable">A</li><li class="draggable">B</li><li class="draggable">C</li></ul>',
        "https://example.com/order/review",
      ),
    );
    expect(result.details?.["dragLists"]).toBe(1);
    expect(result.message).toContain('<ul#queue role="list">');
  });

  it("accepts a drop zone with a file input inside or beside it", async () => {
    const inside = audit.audit(
      page(
        '<div class="dropzone">Drop here <input type="file" name="cv"></div>',
      ),
    );
    expect(inside.status).toBe(CheckStatus.Pass);
    const sibling = audit.audit(
      page(
        '<div><div class="upload-area">Drop here</div><input type="file"></div>',
      ),
    );
    expect(sibling.status).toBe(CheckStatus.Pass);
    const nested = audit.audit(
      page(
        '<div><div class="file-drop">Drop here</div><label>or <input type="file"></label></div>',
      ),
    );
    expect(nested.status).toBe(CheckStatus.Pass);
  });

  it("does not flag a carousel that carries no swipe-only handler", async () => {
    const result = audit.audit(
      page('<div class="swiper"><div>One</div><div>Two</div></div>'),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["carousels"]).toBe(0);
  });

  it("accepts a swipe carousel that also renders next and previous buttons", async () => {
    const result = audit.audit(
      page(
        '<div class="slick" data-swipe="true"><div>One</div><button aria-label="Previous">‹</button><button class="next-arrow"></button></div>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("still flags a swipe carousel whose only button is not a slide control", async () => {
    const result = audit.audit(
      page(
        '<div class="flickity" onpointerdown="drag()"><button>Buy</button></div>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["carousels"]).toBe(1);
    expect(result.message).toContain("next and previous buttons");
  });

  it("is notApplicable when the page carries none of the four constructs", async () => {
    const result = audit.audit(page('<p>Just prose.</p><a href="/x">Link</a>'));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("registers as a scored grade-B audit", () => {
    const { meta } = DragAndSliderDependencyAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Binary);
  });
});

describe("DragAndSliderDependencyAudit verdict shape and edge input", () => {
  const audit = new DragAndSliderDependencyAudit();

  it("lists every failing arm in found and parses through the result schema", () => {
    const result = audit.audit(
      page(
        `<input type="range"><div role="slider"></div>${DRAG_LIST}<div class="file-drop">Drop</div><div class="carousel" data-swipe="1"><button>Buy</button></div>`,
        "https://example.com/cart",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe(
      "1 slider(s) with no typed value; 1 slider(s) whose value cannot be read; 1 reorderable list(s) with no move buttons; 1 drop zone(s) with no file input; 1 carousel(s) with no next/previous button",
    );
    expect(result.displayValue).toBe(result.found);
    expect(result.pageUrl).toBe("https://example.com/cart");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it.each([
    '<input type="text">',
    '<input type="tel">',
    '<input inputmode="numeric">',
  ])("accepts a range paired with %s in its fieldset", (input) => {
    const result = audit.audit(
      page(`<fieldset><input type="range">${input}</fieldset>`),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not accept a checkbox as a discrete value for a range", () => {
    const result = audit.audit(
      page('<form><input type="range"><input type="checkbox"></form>'),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["sliders"]).toBe(1);
  });

  it.each(["configure", "builder", "order"])(
    "treats a /%s path as task-critical for reorder lists",
    (segment) => {
      const result = audit.audit(
        page(DRAG_LIST, `https://example.com/${segment}/step-2`),
      );
      expect(result.details?.["dragLists"]).toBe(1);
    },
  );

  it("passes a reorder list off the critical path rather than returning notApplicable", () => {
    const result = audit.audit(page(DRAG_LIST, "https://example.com/blog"));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("accepts a swipe carousel with a Back button", () => {
    const result = audit.audit(
      page(
        '<div class="swiper" ontouchstart="x()"><button aria-label="Back">&lt;</button></div>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("names the first finding's page when a later page fails", () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        '<fieldset><input type="range"><select></select></fieldset>',
      ),
      mockPageContext("https://example.com/filters", '<input type="range">', 1),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.pageUrl).toBe("https://example.com/filters");
  });

  it("does not throw on an empty body or a huge malformed page", () => {
    expect(audit.audit(page("")).status).toBe(CheckStatus.NotApplicable);
    const junk = `${'<div class="carousel" data-swipe><ul class="sortable">'.repeat(500)}<input type="range"`;
    expect(() =>
      audit.audit(page(junk, "https://example.com/checkout")),
    ).not.toThrow();
  });
});

describe("DragAndSliderDependencyAudit — verdict fixes 2026-12-26", () => {
  const audit = new DragAndSliderDependencyAudit();
  const checkout = (body: string) => page(body, "https://example.com/checkout");

  // `draggable` is an enumerated attribute; HTML matches its keywords ASCII
  // case-insensitively.
  it("flags a list whose items say draggable=TRUE", () => {
    const result = audit.audit(
      checkout(
        '<ol><li draggable="TRUE">a</li><li draggable="True">b</li></ol>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["dragLists"]).toBe(1);
  });

  it("does not flag draggable=false", () => {
    const result = audit.audit(
      checkout('<ol><li draggable="false">a</li></ol>'),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  // A button whose label merely contains "up" or "order" is not a move
  // control, so it must not hide the finding.
  it.each([
    "Sign up",
    "Add coupon",
    "Place order",
    "Update",
    "Download receipt",
    "Top sellers",
  ])("still flags the list beside a %j button", (label) => {
    const result = audit.audit(
      checkout(
        `<ul class="items"><li draggable="true">Seat 12A <button>${label}</button></li></ul>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["dragLists"]).toBe(1);
  });

  it.each([
    "<button>Move up</button>",
    "<button>Up</button>",
    "<button>↓</button>",
    '<button aria-label="Move item down"></button>',
    '<button class="btn move-up"></button>',
    '<button class="arrow-down"></button>',
    "<button>Move to top</button>",
    "<button>Reorder</button>",
  ])("accepts the list once it has the move control %s", (control) => {
    const result = audit.audit(
      checkout(
        `<ul class="items"><li draggable="true">Seat 12A ${control}</li></ul>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });
});
