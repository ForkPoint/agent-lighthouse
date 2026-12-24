import { describe, it, expect } from "vitest";
import { ReviewSignalsAudit } from "./review-signals";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import {
  AuditTier,
  CheckStatus,
  EvidenceGrade,
  PageType,
  ScoreDisplayMode,
} from "#core/types";

describe("ReviewSignalsAudit", () => {
  const audit = new ReviewSignalsAudit();

  it("passes via nested aggregateRating in JSON-LD", () => {
    const page = mockPageContext(
      "https://example.com/products/widget",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Product","name":"Widget","aggregateRating":{"@type":"AggregateRating","ratingValue":"4.5","reviewCount":"120"}}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("JSON-LD");
  });

  it("passes via a top-level JSON-LD array of Product nodes", () => {
    const page = mockPageContext(
      "https://example.com/products/widget",
      `<html><body>
        <script type="application/ld+json">
        [{"@context":"https://schema.org","@type":"Product","name":"Widget","aggregateRating":{"@type":"AggregateRating","ratingValue":"4.0"}}]
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("JSON-LD");
  });

  it("warns rather than passes on a review widget class fallback", () => {
    const page = mockPageContext(
      "https://example.com/products/widget",
      `<html><body><div class="yotpo-reviews-stars">4.8 out of 5</div></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("review widget markup");
    expect(result.message).toContain("without review structured data");
  });

  // Presence of the class is not evidence of a rating, on the same reasoning
  // that rejects `"aggregateRating": {}`. An empty div may never populate.
  it("does not treat an empty widget placeholder as review UI", () => {
    const page = mockPageContext(
      "https://example.com/products/widget",
      `<html><body><div class="star-rating"></div></body></html>`,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it('warns rather than passes on visible "N reviews" text', () => {
    const page = mockPageContext(
      "https://example.com/products/widget",
      `<html><body><p>1,234 reviews from happy customers</p></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("reviews");
  });

  it("does not penalize a product or homepage without review signals", () => {
    const page = mockPageContext(
      "https://example.com/products/widget",
      `<html><body><p>Just a plain product description.</p></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No review or rating signals");
  });

  it("reports na when no pages were scanned", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No pages were scanned");
  });

  it.each([
    "<blockquote><p>Excellent planter.</p><footer><cite>Jane Smith</cite></footer></blockquote>",
    '<blockquote cite="/references/planter">Excellent planter.</blockquote>',
    "<figure><blockquote>Excellent planter.</blockquote><figcaption>Jane Smith</figcaption></figure>",
    "<blockquote>Excellent planter.</blockquote>",
  ])("ignores an HTML quotation without review data: %s", (quotation) => {
    const page = mockPageContext(
      "https://example.com/products/planter",
      quotation,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("covers @type array, nested review property and a typeless nested object", () => {
    const page = mockPageContext(
      "https://example.com/products/widget",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Product","name":"Widget",
         "metadata":{"source":"internal"},
         "review":{"@type":["Review"],"reviewBody":"Excellent product!"}}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("JSON-LD");
  });

  it("ignores a review widget whose only content is an inline payload", () => {
    const page = mockPageContext(
      "https://example.com/",
      '<div class="yotpo"><script>window.count = 12;</script></div>',
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("rejects a zero reviewCount as social proof", () => {
    const page = mockPageContext(
      "https://example.com/products/widget",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Product","name":"Widget","aggregateRating":{"@type":"AggregateRating","ratingValue":"0","reviewCount":"0"}}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("counts a non-zero reviewCount carried directly on the node", () => {
    const page = mockPageContext(
      "https://example.com/products/widget",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Product","name":"Widget","ratingCount":42}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // A storefront that ships the review property with nothing in it has
  // published the shape of social proof, not the proof.
  it("rejects an empty review array as social proof", () => {
    const page = mockPageContext(
      "https://example.com/products/widget",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Product","name":"Widget","review":[]}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  // A ratingCount-only node was reported as `reviewCount`, naming a field the
  // page does not carry.
  it("names the count field that is actually present", () => {
    const page = mockPageContext(
      "https://example.com/products/widget",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Product","name":"Widget","ratingCount":42}
        </script>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("ratingCount");
    expect(result.found).not.toContain("reviewCount");
  });

  it("prefers machine-readable review data over a weaker signal on an earlier page", () => {
    const widgetOnly = mockPageContext(
      "https://example.com/",
      `<html><body><div class="yotpo-reviews-stars"></div></body></html>`,
    );
    const structured = mockPageContext(
      "https://example.com/products/widget",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Product","aggregateRating":{"@type":"AggregateRating","ratingValue":"4.5","reviewCount":"120"}}
        </script>
      </body></html>`,
      1,
    );
    const result = audit.audit(mockCheckContext([widgetOnly, structured]));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // Google prohibits markup not "sourced directly from users", so the presence
  // of the vocabulary is not itself evidence of social proof.
  it("does not count hollow review vocabulary", () => {
    for (const payload of [
      '{"@context":"https://schema.org","@type":"Product","aggregateRating":{}}',
      '{"@context":"https://schema.org","@type":"Product","aggregateRating":true}',
      '{"@context":"https://schema.org","@type":"Review"}',
      '{"@context":"https://schema.org","@type":"Product","review":[{"@type":"Review"}]}',
      '{"@context":"https://schema.org","@type":"AggregateRating"}',
    ]) {
      const page = mockPageContext(
        "https://example.com/products/thing",
        `<html><body><script type="application/ld+json">${payload}</script></body></html>`,
      );
      expect(audit.audit(mockCheckContext([page])).status, payload).toBe(
        CheckStatus.NotApplicable,
      );
    }
  });

  it("counts a Review node that carries an author or a body", () => {
    const page = mockPageContext(
      "https://example.com/products/thing",
      `<html><body><script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","review":[{"@type":"Review","author":{"@type":"Person","name":"Jane Smith"}}]}</script></body></html>`,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Pass);
  });

  it("counts an AggregateRating that carries a rating value", () => {
    const page = mockPageContext(
      "https://example.com/products/thing",
      `<html><body><script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","aggregateRating":{"@type":"AggregateRating","ratingValue":"4.5"}}</script></body></html>`,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Pass);
  });

  // The regex used to run against raw body text, so an inline JSON payload
  // carrying "1234 reviews" read as visible review UI.
  it('ignores an "N reviews" string that only appears inside a script', () => {
    const page = mockPageContext(
      "https://example.com/products/thing",
      `<html><body><script>window.__DATA__ = {"label":"1234 reviews"};</script></body></html>`,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("ignores an attributed editorial quotation on a standalone article", () => {
    const page = mockPageContext(
      "https://example.com/blog/field-notes",
      '<article><blockquote cite="/references/field-notes">Mulch helps retain soil moisture.</blockquote></article>',
      1,
    );
    page.pageType = PageType.Article;
    expect(ReviewSignalsAudit.meta.applicablePageTypes).toBeUndefined();
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("still warns about a review widget alongside an attributed editorial quotation", () => {
    const page = mockPageContext(
      "https://example.com/products/planter",
      `<main>
        <blockquote cite="/references/field-notes">Mulch helps retain soil moisture.</blockquote>
        <div class="jdgm-widget">4.8 out of 5 from 12 reviews</div>
      </main>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("review widget markup");
    expect(result.pageUrl).toBe(page.url);
  });

  it("does not read an article's general discussion of review counts as review UI", () => {
    const page = mockPageContext(
      "https://example.com/blog/field-notes",
      "<article>Existing research covered 123 reviews.</article>",
      1,
    );
    page.pageType = PageType.Article;
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("does not treat zero or hidden review counts as review evidence", () => {
    const page = mockPageContext(
      "https://example.com/products/widget",
      "<main><p>0 reviews</p><p hidden>120 reviews</p></main>",
    );
    page.pageType = PageType.Product;
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("keeps the grade-B scored registration", () => {
    const { meta } = ReviewSignalsAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.weight).toBeCloseTo(0.6);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Ternary);
  });
  const shop = (body: string, url = "https://example.com/products/widget") =>
    mockPageContext(url, `<html><body>${body}</body></html>`);

  it("counts an empty widget that carries an aria-label", () => {
    const result = audit.audit(
      mockCheckContext([
        shop('<div class="star-rating" aria-label="Rated 4.5 out of 5"></div>'),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("review widget markup");
  });

  it("does not count a hidden review widget", () => {
    const result = audit.audit(
      mockCheckContext([
        shop('<div class="yotpo-main" hidden>4.5 stars</div>'),
      ]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("Not found");
  });

  it("lists weak signals from every page and points at the first", () => {
    const result = audit.audit(
      mockCheckContext([
        shop(
          '<div class="jdgm-widget">4.8 stars</div>',
          "https://example.com/a",
        ),
        shop('<div class="loox-rating">5 stars</div>', "https://example.com/b"),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("review widget markup; review widget markup");
    expect(result.pageUrl).toBe("https://example.com/a");
  });

  it("still warns on a widget when the JSON-LD beside it is malformed", () => {
    const result = audit.audit(
      mockCheckContext([
        shop(
          '<script type="application/ld+json">{"@type":"Product","aggregateRating":</script><div class="okendo-widget">4.2 stars</div>',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
  });
});
