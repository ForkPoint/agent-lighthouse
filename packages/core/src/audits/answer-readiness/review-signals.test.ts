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
    expect(result.message).toContain("No review or testimonial signals");
  });

  it("reports na when no pages were scanned", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No pages were scanned");
  });

  it("passes via attributed blockquote with a <cite> child element", () => {
    const page = mockPageContext(
      "https://example.com/",
      `<html><body>
        <blockquote>
          <p>"Excellent product!"</p>
          <footer>- <cite>Jane Smith, CEO at Acme Corp</cite></footer>
        </blockquote>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("attributed quotation");
  });

  it("passes via attributed blockquote with a cite attribute", () => {
    const page = mockPageContext(
      "https://example.com/",
      `<html><body>
        <blockquote cite="https://example.com/review">
          <p>"Outstanding results — highly recommended."</p>
        </blockquote>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("attributed quotation");
  });

  it("passes via a <figure> quotation attributed with <figcaption>", () => {
    const page = mockPageContext(
      "https://example.com/",
      `<html><body>
        <figure>
          <blockquote><p>"It halved our onboarding time."</p></blockquote>
          <figcaption>Jane Smith, CTO at Acme</figcaption>
        </figure>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("attributed quotation");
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

  // --- absorbed from blockquote-usage (v1 10.14) ---------------------------

  it("does not treat an unattributed pull-quote as a review signal", () => {
    // v1 10.8 passed here ("blockquote(s) (no attribution)") and v1 10.14
    // passed on the bare presence of the element. The 2026-08-22 fold demoted
    // it to a scored warn; the dossier's own counter-evidence says "nothing in
    // any source supports counting an unattributed blockquote as a review
    // signal", so it now sets no status at all and is reported only.
    const page = mockPageContext(
      "https://example.com/",
      `<html><body>
        <blockquote><p>"A great quote with no attribution."</p></blockquote>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("1 unattributed pull-quote(s)");
  });

  it("ignores an empty blockquote entirely", () => {
    // A spacer or a lazy-loading placeholder passed v1 10.14 outright.
    const page = mockPageContext(
      "https://example.com/",
      `<html><body><blockquote></blockquote><p>Just a plain product description.</p></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("does not mistake an attribution-only placeholder for a readable quotation", () => {
    const page = mockPageContext(
      "https://example.com/",
      "<blockquote><footer><cite>Jane Smith</cite></footer></blockquote>",
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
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

  it("reports the page the quotation was found on", () => {
    const plain = mockPageContext(
      "https://example.com/",
      `<html><body><p>Just a plain product description.</p></body></html>`,
    );
    const quoted = mockPageContext(
      "https://example.com/products/widget",
      `<html><body><blockquote cite="https://example.com/r"><p>"Superb."</p></blockquote></body></html>`,
      1,
    );
    const result = audit.audit(mockCheckContext([plain, quoted]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.pageUrl).toBe("https://example.com/products/widget");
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

  it("accepts an attributed quotation on a standalone article", () => {
    const page = mockPageContext(
      "https://example.com/blog/field-notes",
      '<article><blockquote cite="/references/field-notes">An attributed quotation.</blockquote></article>',
      1,
    );
    page.pageType = PageType.Article;
    expect(ReviewSignalsAudit.meta.applicablePageTypes).toBeUndefined();
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Pass);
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

  it("accepts a relative cite attribute as attribution", () => {
    const page = mockPageContext(
      "https://example.com/",
      `<html><body><blockquote cite="/press/review"><p>"Excellent."</p></blockquote></body></html>`,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Pass);
  });

  it("rejects a cite attribute that names no document", () => {
    const page = mockPageContext(
      "https://example.com/",
      `<html><body><blockquote cite="see our press page"><p>"Excellent."</p></blockquote></body></html>`,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("rejects an empty cite element as attribution", () => {
    const page = mockPageContext(
      "https://example.com/",
      `<html><body><blockquote><p>"Excellent."</p><cite></cite></blockquote></body></html>`,
    );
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
});
