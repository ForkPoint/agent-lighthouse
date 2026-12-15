import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import { weightForGrade } from "#core/scorer";
import type { CheckContext, PageContext } from "#core/check-context";
import { flattenJsonLd } from "#core/parser";
import { hiddenFromReaders, readerText } from "#core/dom-visibility";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

/** Parse a schema.org count that may be serialized as a number or a string. */
function numericCount(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (
    typeof value === "string" &&
    value.trim() !== "" &&
    !Number.isNaN(Number(value))
  ) {
    return Number(value);
  }
  return null;
}

/**
 * True when a node states, in a count field, that it has no reviews. A product
 * with `"reviewCount": "0"` is not social proof — v1 counted it as one, because
 * the string "0" is truthy.
 */
function statesZeroReviews(record: Record<string, unknown>): boolean {
  for (const key of ["reviewCount", "ratingCount"]) {
    const n = numericCount(record[key]);
    if (n !== null && n <= 0) return true;
  }
  return false;
}

function showsReviewCount(page: PageContext): boolean {
  // Match a readable count label. A number mentioned in surrounding prose
  // or delivered only in inline JSON is not evidence of a review interface.
  return page
    .$("p, a, button, span, [role=status]")
    .toArray()
    .some((el) => {
      const text = readerText(page.$, el).replace(/\s+/g, " ").trim();
      const match = /^(\d[\d,]*)\s+reviews?(?: from .+)?$/i.exec(text);
      return match !== null && Number(match[1]!.replaceAll(",", "")) > 0;
    });
}

/**
 * True when a rating node carries an actual rating rather than the vocabulary
 * for one. Google prohibits markup that is not "sourced directly from users",
 * so the presence of the property is not itself evidence of social proof.
 */
function hasRatingSubstance(record: Record<string, unknown>): boolean {
  const counts = ["reviewCount", "ratingCount"]
    .map((key) => numericCount(record[key]))
    .filter((n): n is number => n !== null);
  if (counts.some((n) => n > 0)) return true;
  const rating = numericCount(record["ratingValue"]);
  // A ratingValue of 0 with no positive count states the same nothing that
  // `statesZeroReviews` already rejects on the count fields.
  return rating !== null && rating > 0;
}

/** True when a `Review` node carries a review rather than the shape of one. */
function hasReviewSubstance(value: unknown): boolean {
  if (typeof value === "string") return value.trim() !== "";
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;

  const body = record["reviewBody"];
  if (typeof body === "string" && body.trim() !== "") return true;

  const author = record["author"];
  if (typeof author === "string" && author.trim() !== "") return true;
  if (typeof author === "object" && author !== null) {
    const named = author as Record<string, unknown>;
    for (const key of ["name", "@id"]) {
      const field = named[key];
      if (typeof field === "string" && field.trim() !== "") return true;
    }
  }

  const rating = record["reviewRating"];
  if (typeof rating === "object" && rating !== null) {
    return (
      numericCount((rating as Record<string, unknown>)["ratingValue"]) !== null
    );
  }
  return false;
}

/**
 * Scan deeply-flattened JSON-LD nodes for review evidence. Real Shopify themes
 * nest `aggregateRating`/`review` inside Product nodes (not just inside
 * @graph), so we rely on the shared `flattenJsonLd` deep recursion and then
 * match on both the @type and the property keys that carry review data.
 *
 * Exported so `answer-readiness/trust-signals` can defer its social-proof
 * factor to this audit on pages that already carry machine-readable review
 * data — the two audits must not score the same page fact twice.
 */
export function findReviewNodes(jsonLd: object[]): string[] {
  const found: string[] = [];
  const nodes = flattenJsonLd(jsonLd) as Record<string, unknown>[];

  for (const record of nodes) {
    const zero = statesZeroReviews(record);
    const objType = record["@type"];
    if (objType) {
      const typeArr = Array.isArray(objType) ? objType : [objType];
      for (const t of typeArr) {
        if (typeof t !== "string" || zero) continue;
        if (/^aggregaterating$/i.test(t) && hasRatingSubstance(record))
          found.push(t);
        if (/^review$/i.test(t) && hasReviewSubstance(record)) found.push(t);
      }
    }

    // Nested review properties carried on a parent node (e.g. a Product with
    // `aggregateRating`/`review`/`reviewCount` but no dedicated Review node).
    // `"aggregateRating": true` and `"aggregateRating": {}` are the shape of a
    // rating without a rating. Only an object carrying a value counts.
    const aggregate = record["aggregateRating"];
    if (typeof aggregate === "object" && aggregate !== null) {
      const nested = aggregate as Record<string, unknown>;
      if (!statesZeroReviews(nested) && hasRatingSubstance(nested))
        found.push("aggregateRating");
    }
    // `"review": []` is the shape of social proof without the proof. A
    // storefront that ships the property empty has published nothing, and one
    // that ships `[{"@type":"Review"}]` has published no more.
    const review = record["review"];
    const reviews = Array.isArray(review)
      ? review
      : review === undefined
        ? []
        : [review];
    if (reviews.some(hasReviewSubstance)) found.push("review");
    for (const key of ["reviewCount", "ratingCount"]) {
      const n = numericCount(record[key]);
      // Label by the key that was actually present: a ratingCount-only node
      // used to be reported as carrying a reviewCount it does not have.
      if (n !== null && n > 0) found.push(key);
    }
  }

  return [...new Set(found)];
}

export class ReviewSignalsAudit extends Audit {
  static override meta: AuditMeta = {
    id: "answer-readiness/review-signals",
    category: "answer-readiness",
    title: "Review/testimonial signals",
    failureTitle: "Review/testimonial signals",
    description:
      "Checks sampled pages for substantive Review or AggregateRating JSON-LD and warns when a readable review widget or review count lacks structured review data. Google uses eligible review markup for review rich results.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    weight: weightForGrade(EvidenceGrade.B, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.B,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/answer-readiness/review-signals.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.Medium,
    guidance: {
      impact:
        "Machine-readable review data can support eligible review rich results.",
      fix: "For eligible pages, add Review or AggregateRating JSON-LD that describes the reviews or ratings shown on the page.",
      code: '<script type="application/ld+json">\n{"@context":"https://schema.org","@type":"Product","name":"Example product","aggregateRating":{"@type":"AggregateRating","ratingValue":"4.5","reviewCount":"120"}}\n</script>',
      effort: FixEffort.Moderate,
      docsUrl: "https://schema.org/Review",
      tags: ["trust", "social-proof", "schema", "generative-engine"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const expected =
      "Review or rating structured data with values when review signals exist on the sampled pages";

    if (ctx.pages.length === 0) {
      return this.notApplicable(
        "No pages were scanned.",
        expected,
        "No pages scanned",
      );
    }

    // Machine-readable social proof: what an agent consumer can actually read.
    const strong: string[] = [];
    let strongUrl: string | undefined;
    // Review UI with nothing machine-readable behind it.
    const weak: string[] = [];
    let weakUrl: string | undefined;

    const noteStrong = (label: string, url: string) => {
      strong.push(label);
      strongUrl ??= url;
    };
    const noteWeak = (label: string, url: string) => {
      weak.push(label);
      weakUrl ??= url;
    };

    for (const p of ctx.pages) {
      const reviewNodes = findReviewNodes(p.jsonLd);
      if (reviewNodes.length > 0)
        noteStrong(`JSON-LD ${reviewNodes.join(", ")}`, p.url);

      // Many stores render reviews through third-party widgets (Yotpo, Okendo,
      // Judge.me, Loox, Stamped...) whose schema is injected client-side. The
      // reviews are real, but nothing on the fetched page is machine-readable.
      // An empty placeholder is not review UI, so the element must carry
      // something.
      const widget = p
        .$(
          '[class*="yotpo"],[class*="okendo"],[class*="jdgm"],[class*="judgeme"],[class*="loox"],[class*="stamped"],[class*="star-rating"]',
        )
        .toArray()
        .some(
          (el) =>
            !hiddenFromReaders(p.$, el) &&
            (readerText(p.$, el).trim() !== "" ||
              (p.$(el).attr("aria-label") ?? "").trim() !== ""),
        );
      if (widget) {
        noteWeak("review widget markup", p.url);
      } else if (showsReviewCount(p)) {
        noteWeak('"N reviews" text', p.url);
      }
    }

    if (strong.length > 0) {
      return this.pass(
        `Machine-readable review or rating signals found: ${strong.join("; ")}.`,
        expected,
        strong.join("; "),
        strongUrl,
      );
    }

    if (weak.length > 0) {
      return this.warn(
        `Review UI found without review structured data: ${weak.join("; ")}.`,
        expected,
        weak.join("; "),
        {
          priority: CheckPriority.Medium,
          description:
            "The sampled page shows review UI. If this page qualifies for review-rich results, add structured data that matches the real reviews shown on the page.",
          code: '<script type="application/ld+json">\n{"@context":"https://schema.org","@type":"Product","aggregateRating":{"@type":"AggregateRating","ratingValue":"4.5","reviewCount":"120"}}\n</script>',
        },
        weakUrl,
      );
    }

    return this.notApplicable(
      "No review or rating signals were found on the sampled pages.",
      expected,
      "Not found",
    );
  }
}
