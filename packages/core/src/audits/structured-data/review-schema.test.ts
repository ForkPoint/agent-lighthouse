import { describe, it, expect } from "vitest";
import { ReviewSchemaAudit } from "./review-schema";
import { AuditResultSchema } from "#core/schemas";
import { mockPageContext, mockCheckContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

const ld = (obj: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;

/** A general page (never detected as `product`) carrying arbitrary body/head markup. */
const contentPage = (body: string, head = "") =>
  mockPageContext(
    "https://example.com/about",
    `<html><head>${head}</head><body>${body}</body></html>`,
    1,
  );

/** A product page: `/products/…` is detected as `product` on its own. */
const productPage = (body: string, head = "") =>
  mockPageContext(
    "https://example.com/products/widget",
    `<html><head>${head}</head><body>${body}</body></html>`,
    1,
  );

const homepage = (body: string, head = "") =>
  mockPageContext(
    "https://example.com/",
    `<html><head>${head}</head><body>${body}</body></html>`,
    0,
  );

/** A repeated review component — the structural applicability signal. */
const testimonials = (n = 3, text = "Great service") =>
  Array.from(
    { length: n },
    (_, i) => `<div class="testimonial-card">${text} ${i}</div>`,
  ).join("");

const validRating = {
  "@type": "AggregateRating",
  ratingValue: "4.8",
  reviewCount: "150",
};

describe("ReviewSchemaAudit", () => {
  const audit = new ReviewSchemaAudit();

  describe("applicability (structural, not word-matching)", () => {
    it('is not applicable when the word "review" appears only as page chrome', () => {
      const ctx = mockCheckContext([
        contentPage(
          '<a href="/write-review">Write a review</a><p>Please review your preferences.</p><footer>Reviews</footer>',
        ),
      ]);
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.NotApplicable);
    });

    it("is not applicable on a page with no review content at all", () => {
      const ctx = mockCheckContext([
        contentPage("<h1>Welcome to our shop</h1>"),
      ]);
      expect(audit.audit(ctx).status).toBe(CheckStatus.NotApplicable);
    });

    it("fires on a non-English page with repeated review components", () => {
      const ctx = mockCheckContext([
        contentPage(
          `<h2>Bewertungen</h2>${testimonials(3, "Sehr gut")}`,
          ld({
            "@context": "https://schema.org",
            "@type": "LocalBusiness",
            name: "Acme",
            aggregateRating: validRating,
          }),
        ),
      ]);
      expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
    });

    it("fires on a rendered star-rating widget with no schema at all", () => {
      const ctx = mockCheckContext([
        contentPage('<div class="star-rating" aria-label="4.5 von 5"></div>'),
      ]);
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Fail);
    });
  });

  describe("detection requires substance, not presence", () => {
    it('fails on an empty "review": [] array (Shopify/Judge.me zero-review shape)', () => {
      const ctx = mockCheckContext([
        contentPage(
          testimonials(),
          ld({
            "@context": "https://schema.org",
            "@type": "Product",
            name: "Widget",
            review: [],
          }),
        ),
      ]);
      const result = audit.audit(ctx);
      expect(result.status).not.toBe(CheckStatus.Pass);
      expect(result.status).toBe(CheckStatus.Fail);
    });

    it('fails on an empty "aggregateRating": {}', () => {
      const ctx = mockCheckContext([
        contentPage(
          testimonials(),
          ld({
            "@context": "https://schema.org",
            "@type": "Product",
            name: "Widget",
            aggregateRating: {},
          }),
        ),
      ]);
      expect(audit.audit(ctx).status).toBe(CheckStatus.Fail);
    });

    it("fails when reviewCount is 0", () => {
      const ctx = mockCheckContext([
        contentPage(
          testimonials(),
          ld({
            "@context": "https://schema.org",
            "@type": "Product",
            name: "Widget",
            aggregateRating: {
              "@type": "AggregateRating",
              ratingValue: "0",
              reviewCount: 0,
            },
          }),
        ),
      ]);
      expect(audit.audit(ctx).status).toBe(CheckStatus.Fail);
    });

    it("passes on ratingValue plus a non-zero reviewCount", () => {
      const ctx = mockCheckContext([
        contentPage(
          testimonials(),
          ld({
            "@context": "https://schema.org",
            "@type": "Organization",
            name: "Acme",
            aggregateRating: validRating,
          }),
        ),
      ]);
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.message).toContain("Review");
    });

    it("passes on a non-empty review array with review bodies", () => {
      const ctx = mockCheckContext([
        contentPage(
          testimonials(),
          ld({
            "@context": "https://schema.org",
            "@type": "Organization",
            name: "Acme",
            review: [
              {
                "@type": "Review",
                author: { "@type": "Person", name: "Alice" },
                reviewRating: { "@type": "Rating", ratingValue: "5" },
                reviewBody: "Excellent.",
              },
            ],
          }),
        ),
      ]);
      expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
    });

    it("detects a standalone AggregateRating nested inside @graph", () => {
      const ctx = mockCheckContext([
        contentPage(
          testimonials(),
          ld({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "AggregateRating",
                ratingValue: "5",
                reviewCount: "3",
              },
            ],
          }),
        ),
      ]);
      expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
    });

    it("detects a standalone Review with an array @type", () => {
      const ctx = mockCheckContext([
        contentPage(
          testimonials(),
          ld({
            "@context": "https://schema.org",
            "@type": ["Review", "UserReview"],
            author: { "@type": "Person", name: "Alice" },
            reviewBody: "Great product!",
          }),
        ),
      ]);
      expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
    });

    it("fails when review content exists but no review schema does", () => {
      const ctx = mockCheckContext([
        contentPage(
          testimonials(),
          ld({
            "@context": "https://schema.org",
            "@type": "Organization",
            name: "Acme",
          }),
        ),
      ]);
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain("no Review or AggregateRating");
    });
  });

  // Absorbed from 3.23 (product-reviews): the product case is scoped to product
  // pages and to Product-attached ratings, instead of accepting any rating
  // object anywhere on the site.
  describe("product scoping (absorbs 3.23)", () => {
    it("warns when the only rating is an Organization badge and product pages carry none", () => {
      const ctx = mockCheckContext([
        homepage(
          testimonials(),
          ld({
            "@context": "https://schema.org",
            "@type": "Organization",
            name: "Acme",
            aggregateRating: validRating,
          }),
        ),
        productPage(
          "",
          ld({
            "@context": "https://schema.org",
            "@type": "Product",
            name: "Widget",
          }),
        ),
      ]);
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("product");
    });

    it("passes when the Product itself carries the rating", () => {
      const ctx = mockCheckContext([
        productPage(
          testimonials(),
          ld({
            "@context": "https://schema.org",
            "@type": "Product",
            name: "Widget",
            aggregateRating: validRating,
          }),
        ),
      ]);
      expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
    });

    it("detects a Product rating in a top-level [{…}] array (Shopify-style)", () => {
      const ctx = mockCheckContext([
        productPage(
          testimonials(),
          ld([
            {
              "@context": "https://schema.org",
              "@type": "Product",
              name: "Widget",
              aggregateRating: {
                "@type": "AggregateRating",
                ratingValue: "4.8",
                reviewCount: "125",
              },
            },
          ]),
        ),
      ]);
      expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
    });

    it("fails a product page whose Product rating is empty", () => {
      const ctx = mockCheckContext([
        productPage(
          testimonials(),
          ld({
            "@context": "https://schema.org",
            "@type": "Product",
            name: "Widget",
            aggregateRating: { "@type": "AggregateRating" },
          }),
        ),
      ]);
      expect(audit.audit(ctx).status).toBe(CheckStatus.Fail);
    });
  });
});

describe("ReviewSchemaAudit — branch coverage", () => {
  const audit = new ReviewSchemaAudit();
  const jsonLd = (obj: unknown) =>
    `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;
  const product = (rating: unknown) =>
    jsonLd({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "W",
      aggregateRating: rating,
    });
  const run = (...pages: ReturnType<typeof productPage>[]) =>
    audit.audit(mockCheckContext(pages));

  it("passes at reviewCount 1 and fails at 0 (boundary)", () => {
    const one = run(
      productPage("", product({ ratingValue: 4, reviewCount: 1 })),
    );
    expect(one.status).toBe(CheckStatus.Pass);
    expect(AuditResultSchema.parse(one).status).toBe(CheckStatus.Pass);
    const zero = run(
      productPage("", product({ ratingValue: 4, reviewCount: "0" })),
    );
    expect(zero.status).toBe(CheckStatus.Fail);
  });

  it("accepts a positive ratingCount when reviewCount is 0", () => {
    // Google needs one of the two counts; a zero reviewCount (no written
    // reviews) does not erase a valid ratingCount.
    const result = run(
      productPage(
        "",
        product({ ratingValue: 4.5, reviewCount: 0, ratingCount: 12 }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("accepts a positive reviewCount when ratingCount is 0", () => {
    const result = run(
      productPage(
        "",
        product({ ratingValue: 4.5, reviewCount: "3", ratingCount: "0" }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("accepts ratingCount when reviewCount is absent", () => {
    const result = run(
      productPage("", product({ ratingValue: "4.2", ratingCount: "9" })),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain(
      "1 product page(s) with a Product-attached rating",
    );
  });

  it.each([
    ["a non-numeric ratingValue", { ratingValue: "great", reviewCount: 5 }],
    ["a blank ratingValue", { ratingValue: "", reviewCount: 5 }],
    ["a negative count", { ratingValue: 4, reviewCount: -3 }],
    ["an array rating", [{ ratingValue: 4, reviewCount: 5 }]],
  ])("does not count %s", (_label, rating) => {
    expect(run(productPage("", product(rating))).status).toBe(CheckStatus.Fail);
  });

  it("reads the plural reviews key", () => {
    const html = jsonLd({
      "@type": "Product",
      name: "W",
      reviews: [{ "@type": "Review", reviewBody: "Solid." }],
    });
    expect(run(productPage("", html)).status).toBe(CheckStatus.Pass);
  });

  it("fails a standalone Review with no rating, body or author", () => {
    const html = jsonLd({ "@type": "Review", name: "Title only" });
    const result = audit.audit(mockCheckContext([contentPage("", html)]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain(
      "no Review or AggregateRating schema carries a usable rating",
    );
  });

  it("passes an Organization rating on a non-product page", () => {
    const html = jsonLd({
      "@type": "Organization",
      name: "Example",
      aggregateRating: validRating,
    });
    expect(audit.audit(mockCheckContext([homepage("", html)])).status).toBe(
      CheckStatus.Pass,
    );
  });

  it("treats a /dp/ URL as a product page", () => {
    const html = jsonLd({
      "@type": "Organization",
      name: "Example",
      aggregateRating: validRating,
    });
    const page = mockPageContext(
      "https://example.test/dp/B000",
      `<html><head>${html}</head><body></body></html>`,
      1,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("none of the 1 product page(s)");
  });

  it("applies on a microdata ratingValue widget alone", () => {
    const body = '<span itemprop="ratingValue">4</span>';
    const result = audit.audit(mockCheckContext([contentPage(body)]));
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("is not applicable on two review components, applicable on three", () => {
    const card = '<div class="review-card">Nice</div>';
    expect(
      audit.audit(mockCheckContext([contentPage(card.repeat(2))])).status,
    ).toBe(CheckStatus.NotApplicable);
    expect(
      audit.audit(mockCheckContext([contentPage(card.repeat(3))])).status,
    ).toBe(CheckStatus.Fail);
  });

  it("does not throw on malformed JSON-LD or an empty body", () => {
    const bad =
      '<script type="application/ld+json">{"@type":"Review",</script>';
    const ctx = mockCheckContext([
      contentPage("", bad),
      mockPageContext("https://example.test/", "", 0),
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.NotApplicable);
  });
});
