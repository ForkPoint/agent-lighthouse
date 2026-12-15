import { enumName, graphNodesByType } from "#core/schema-fields";
import { firstObject, isObject } from "#core/json-utils";
// Graduated from proposal 2026-08-22 (Plan 5, Task 17).
// Evidence dossier: docs/evidence/audits/agentic-commerce/landed-cost-and-returns.md
//
// Agents rank competing offers on landed cost and delivery date. Both are
// numbers, so both have to exist as numbers rather than as prose on a
// /shipping page.
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import { weightForGrade } from "#core/scorer";
import type { CheckContext, PageContext } from "#core/check-context";
import { flattenJsonLd } from "#core/parser";
import { resolveProducts, typesOf } from "#core/product-schema";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  PageType,
  ScoreDisplayMode,
} from "#core/types";

/** The three values schema.org allows for returnPolicyCategory. */
const RETURN_CATEGORIES = new Set([
  "MerchantReturnFiniteReturnWindow",
  "MerchantReturnNotPermitted",
  "MerchantReturnUnlimitedWindow",
]);

const MERCHANT_TYPES = new Set(["Organization", "OnlineStore"]);

function numberOf(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (
    typeof value === "string" &&
    value.trim() &&
    Number.isFinite(Number(value))
  ) {
    return Number(value);
  }
  return undefined;
}

/** A QuantitativeValue in days, as the feed's positional string needs it. */
function dayRange(value: unknown): { min: number; max: number } | undefined {
  const node = firstObject(value);
  if (!node) return undefined;
  const unit =
    typeof node["unitCode"] === "string"
      ? node["unitCode"].toUpperCase()
      : undefined;
  if (unit && unit !== "DAY" && unit !== "D") return undefined;
  const min = numberOf(node["minValue"]);
  const max = numberOf(node["maxValue"]);
  if (min === undefined || max === undefined) return undefined;
  return { min, max };
}

interface ShippingLeg {
  ok: boolean;
  problems: string[];
  /** The positional feed value, when the leg is complete enough to build one. */
  feed?: string;
  doesNotShip?: boolean;
}

function assessShipping(value: unknown): ShippingLeg {
  const details = firstObject(value);
  if (!details) {
    return {
      ok: false,
      problems: ["shippingDetails does not describe any shipping option"],
    };
  }

  if (details["doesNotShip"] === true || details["doesNotShip"] === "true") {
    return { ok: true, problems: [], doesNotShip: true };
  }

  const problems: string[] = [];
  const rate = firstObject(details["shippingRate"]);
  const price = rate ? numberOf(rate["value"]) : undefined;
  const currency =
    rate && typeof rate["currency"] === "string" ? rate["currency"] : undefined;
  if (price === undefined || !currency) {
    problems.push(
      "shippingRate is not a MonetaryAmount with a numeric value and a currency, so the shipping cost is not a number an agent can add up",
    );
  }

  const destination = firstObject(details["shippingDestination"]);
  const country =
    destination && typeof destination["addressCountry"] === "string"
      ? destination["addressCountry"]
      : typeof details["shippingDestination"] === "string"
        ? details["shippingDestination"]
        : undefined;
  if (!country) problems.push("shippingDestination carries no addressCountry");

  const delivery = firstObject(details["deliveryTime"]);
  const handling = dayRange(delivery?.["handlingTime"]);
  const transit = dayRange(delivery?.["transitTime"]);
  if (!handling || !transit) {
    const misplaced =
      details["handlingTime"] !== undefined ||
      details["transitTime"] !== undefined;
    problems.push(
      misplaced
        ? "handlingTime and transitTime must be nested under deliveryTime (ShippingDeliveryTime), not set directly on OfferShippingDetails"
        : "deliveryTime does not carry both handlingTime and transitTime as QuantitativeValue with numeric minValue/maxValue in unitCode DAY",
    );
  }

  const region =
    destination && typeof destination["addressRegion"] === "string"
      ? destination["addressRegion"]
      : "";
  const service =
    typeof details["name"] === "string" && details["name"].trim()
      ? details["name"].trim()
      : "standard";
  const feed =
    price !== undefined && country && handling && transit
      ? `${country}:${region}:${service}:${price.toFixed(2)}:${handling.max}:${transit.max}`
      : undefined;

  return { ok: problems.length === 0, problems, ...(feed ? { feed } : {}) };
}

interface ReturnsLeg {
  ok: boolean;
  /** Satisfies Google only through a URL, which is not a comparable number. */
  linkOnly: boolean;
  problems: string[];
  feed?: string;
}

function assessReturns(value: unknown): ReturnsLeg {
  const policy = firstObject(value);
  if (!policy) {
    return {
      ok: false,
      linkOnly: false,
      problems: ["hasMerchantReturnPolicy does not describe a return policy"],
    };
  }

  const category = enumName(policy["returnPolicyCategory"]);
  const country = policy["applicableCountry"];
  const countries = Array.isArray(country) ? country : [country];
  const hasLink =
    typeof policy["merchantReturnLink"] === "string" &&
    policy["merchantReturnLink"].trim();

  if (!category && hasLink) {
    return {
      ok: false,
      linkOnly: true,
      problems: [
        "the return policy satisfies Google only through merchantReturnLink — a URL is not a number an agent can compare, so the return window stays unreadable",
      ],
    };
  }

  const problems: string[] = [];
  if (!category || !RETURN_CATEGORIES.has(category)) {
    problems.push(
      "returnPolicyCategory is missing or outside the three-value enum",
    );
  }
  if (
    countries.length === 0 ||
    countries.length > 50 ||
    countries.some(
      (code) => typeof code !== "string" || !/^[A-Za-z]{2}$/.test(code),
    )
  ) {
    problems.push(
      "applicableCountry must give between 1 and 50 ISO 3166-1 alpha-2 codes",
    );
  }

  let days: number | undefined;
  if (category === "MerchantReturnFiniteReturnWindow") {
    days = numberOf(policy["merchantReturnDays"]);
    if (days === undefined || !Number.isInteger(days) || days <= 0) {
      problems.push(
        "returnPolicyCategory is MerchantReturnFiniteReturnWindow, so merchantReturnDays must be a positive integer",
      );
    }
  }

  return {
    ok: problems.length === 0,
    linkOnly: false,
    problems,
    ...(days !== undefined && days > 0
      ? { feed: `return_deadline_in_days=${days}` }
      : {}),
  };
}

interface PublishedPolicies {
  shippingDetails: unknown;
  returnPolicy: unknown;
  page: PageContext;
}

/** Skip sampled offers that declare neither artifact. */
function findPublishedPolicies(
  ctx: CheckContext,
): PublishedPolicies | undefined {
  const standardPolicy = findMerchantReturnPolicy(ctx);
  for (const page of ctx.pages) {
    // Product resolution prefers the page's own product to related products.
    const blocks = page.structuredData ?? page.jsonLd;
    const offers = resolveProducts(blocks).flatMap((product) => {
      const value = product["offers"];
      return (Array.isArray(value) ? value : [value]).filter(isObject);
    });
    const candidates =
      offers.length > 0
        ? offers
        : graphNodesByType(blocks, [
            "Offer",
            "https://schema.org/Offer",
            "http://schema.org/Offer",
          ]);

    for (const offer of candidates) {
      const shippingDetails = offer["shippingDetails"];
      const override = offer["hasMerchantReturnPolicy"];
      const returnPolicy = override === undefined ? standardPolicy : override;
      if (shippingDetails !== undefined || returnPolicy !== undefined)
        return { shippingDetails, returnPolicy, page };
    }
  }
  return undefined;
}

/** Merchant policy declared on a sampled product page. */
function findMerchantReturnPolicy(ctx: CheckContext): unknown {
  for (const page of ctx.pages) {
    for (const node of flattenJsonLd(page.structuredData ?? page.jsonLd)) {
      if (
        !isObject(node) ||
        !typesOf(node).some((type) => MERCHANT_TYPES.has(type))
      )
        continue;
      if (node["hasMerchantReturnPolicy"] !== undefined)
        return node["hasMerchantReturnPolicy"];
    }
  }
  return undefined;
}

const EXPECTED =
  "Published shipping details and return policies have readable values for their applicable fields.";

const SAMPLE = `{
  "@type": "Offer",
  "shippingDetails": {
    "@type": "OfferShippingDetails",
    "shippingRate": { "@type": "MonetaryAmount", "value": 5.99, "currency": "USD" },
    "shippingDestination": { "@type": "DefinedRegion", "addressCountry": "US" },
    "deliveryTime": {
      "@type": "ShippingDeliveryTime",
      "handlingTime": { "@type": "QuantitativeValue", "minValue": 0, "maxValue": 1, "unitCode": "DAY" },
      "transitTime": { "@type": "QuantitativeValue", "minValue": 1, "maxValue": 3, "unitCode": "DAY" }
    }
  },
  "hasMerchantReturnPolicy": {
    "@type": "MerchantReturnPolicy",
    "applicableCountry": "US",
    "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow",
    "merchantReturnDays": 30
  }
}`;

export class LandedCostAndReturnsAudit extends Audit {
  static override meta: AuditMeta = {
    id: "agentic-commerce/landed-cost-and-returns",
    category: "agentic-commerce",
    title: "Landed-cost and returns machine readability",
    failureTitle: "Landed-cost and returns machine readability",
    description:
      "Checks the readability of optional shipping details and return policies published for a sampled product offer.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    weight: weightForGrade(EvidenceGrade.A, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.A,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/agentic-commerce/landed-cost-and-returns.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    applicablePageTypes: [PageType.Product],
    defaultPriority: CheckPriority.High,
    guidance: {
      impact:
        "Shipping and return policy markup can give Google Search information about delivery and returns on eligible merchant listings.",
      fix: "For shipping details, give the cost, destination and delivery times, or state doesNotShip when shipping is unavailable. Publish the standard return policy on the Organization and offer-specific exceptions on the Offer. Include the applicable countries and policy category, plus merchantReturnDays for a finite window.",
      code: SAMPLE,
      effort: FixEffort.Moderate,
      docsUrl:
        "https://forkpoint.github.io/agent-lighthouse/audits/agentic-commerce/landed-cost-and-returns/",
      tags: ["acp", "shipping", "returns", "feed", "commerce"],
    },
  };

  private recommendation() {
    return {
      priority: CheckPriority.High,
      description: LandedCostAndReturnsAudit.meta.description,
      code: SAMPLE,
    };
  }

  audit(ctx: CheckContext): AuditResult {
    const found = findPublishedPolicies(ctx);
    if (!found) {
      return this.notApplicable(
        "No sampled product offer has published shipping details or return policy markup.",
        EXPECTED,
        "Neither artifact found",
      );
    }

    const { shippingDetails, returnPolicy } = found;
    const shipping =
      shippingDetails === undefined
        ? undefined
        : assessShipping(shippingDetails);
    const returns =
      returnPolicy === undefined ? undefined : assessReturns(returnPolicy);

    const feedParts = [
      shipping?.feed ? `shipping=${shipping.feed}` : undefined,
      shipping?.doesNotShip ? "shipping=doesNotShip" : undefined,
      returns?.feed,
    ].filter(Boolean);
    const shippingStatus = shipping
      ? shipping.ok
        ? "complete"
        : "incomplete"
      : "absent";
    const returnStatus = returns
      ? returns.ok
        ? "complete"
        : returns.linkOnly
          ? "link only"
          : "incomplete"
      : "absent";
    const foundText = `shipping leg ${shippingStatus}; returns leg ${
      returnStatus
    }${feedParts.length ? `; feed: ${feedParts.join(" ")}` : ""}`;

    const problems = [
      ...(shipping?.problems ?? []),
      ...(returns?.linkOnly ? [] : (returns?.problems ?? [])),
    ];
    if (problems.length > 0) {
      return this.fail(
        `The published shipping or return policy markup has incomplete values: ${problems.join("; ")}.`,
        EXPECTED,
        foundText,
        this.recommendation(),
        found.page.url,
      );
    }

    if (returns?.linkOnly) {
      return this.warn(
        `The return policy is link-only: ${returns.problems.join("; ")}.`,
        EXPECTED,
        foundText,
        this.recommendation(),
        found.page.url,
      );
    }

    return this.pass(
      "The published shipping or return policy markup has machine-readable values.",
      EXPECTED,
      foundText,
      found.page.url,
    );
  }
}
