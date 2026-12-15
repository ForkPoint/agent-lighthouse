import { enumName, declaredTypes } from "#core/schema-fields";
import { firstObject } from "#core/json-utils";
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import { weightForGrade } from "#core/scorer";
import type { CheckContext, PageContext } from "#core/check-context";
import { resolveProducts } from "#core/product-schema";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  PageType,
  ScoreDisplayMode,
} from "#core/types";

/**
 * Recommended title and description lengths in the OpenAI feed format.
 */
const CAPS = {
  title: 150,
  description: 5_000,
} as const;

/** The spec takes absolute HTTP or HTTPS URLs and prefers HTTPS. */
const ABSOLUTE_HTTP_URL = /^https?:\/\//i;

/** schema.org availability values that map onto a feed enum value. */
const AVAILABILITY_MAP: Record<string, string> = {
  InStock: "in_stock",
  OutOfStock: "out_of_stock",
  PreOrder: "pre_order",
  BackOrder: "backorder",
};

const GTIN_KEYS = ["gtin", "gtin8", "gtin12", "gtin13", "gtin14"] as const;
const GTIN_LENGTHS = new Set([8, 12, 13, 14]);

function text(value: unknown): string | undefined {
  // `image: ["https://...", ...]` is a valid list; the first entry is the image.
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = text(item);
      if (found) return found;
    }
    return undefined;
  }
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number") return String(value);
  const node = firstObject(value);
  if (node && typeof node["name"] === "string" && node["name"].trim())
    return node["name"].trim();
  return undefined;
}

/**
 * The GTIN check digit, computed the same way for every length: weights of 3
 * and 1 alternating from the right, over the digits before the check digit.
 */
export function gtinCheckDigit(digits: string): number {
  let sum = 0;
  const body = digits.slice(0, -1);
  for (let i = 0; i < body.length; i += 1) {
    const digit = Number(body[body.length - 1 - i]);
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

interface Row {
  item_id?: string;
  title?: string;
  price?: number;
  currency?: string;
  availability?: string;
  gtin?: string;
  brand?: string;
  url?: string;
  image_url?: string;
}

interface Assessment {
  problems: string[];
  ambiguous: string[];
  row: Row;
}

function assess(
  product: Record<string, unknown>,
  page: PageContext,
): Assessment {
  const problems: string[] = [];
  const ambiguous: string[] = [];
  const row: Row = {};

  // ── identity and copy ───────────────────────────────────────
  const itemId =
    text(product["sku"]) ?? text(product["mpn"]) ?? text(product["productID"]);
  if (!itemId) {
    problems.push(
      "no item_id source: the Product carries no sku, mpn or productID",
    );
  } else {
    row.item_id = itemId;
  }

  const title = text(product["name"]);
  if (!title) problems.push("no name to map to the feed title");
  else if (title.length > CAPS.title) {
    ambiguous.push(
      `title is ${title.length} characters, over the recommended ${CAPS.title}`,
    );
  } else row.title = title;

  const description = text(product["description"]);
  if (!description) problems.push("no description");
  else if (description.length > CAPS.description) {
    ambiguous.push(
      `description is ${description.length} characters, over the recommended ${CAPS.description}`,
    );
  }

  const brand = text(product["brand"]);
  if (!brand) problems.push("no brand name");
  else row.brand = brand;

  // ── url and image ───────────────────────────────────────────
  // The spec asks for the product page "with the variant selected when
  // possible" and states no canonical rule, so a variant URL whose canonical
  // names the parent product is a valid row. Only the absolute-URL rule applies.
  const url = text(product["url"]) ?? page.url;
  if (!ABSOLUTE_HTTP_URL.test(url))
    problems.push("url is not an absolute HTTP or HTTPS URL");
  else row.url = url;

  const image = text(product["image"]);
  if (!image) problems.push("no image");
  else if (!ABSOLUTE_HTTP_URL.test(image))
    problems.push("image_url is not an absolute HTTP or HTTPS URL");
  else row.image_url = image;

  // ── price ───────────────────────────────────────────────────
  const offer = firstObject(product["offers"] ?? product["offer"]);
  if (!offer) {
    problems.push("no Offer on the Product");
  } else if (declaredTypes(offer).includes("AggregateOffer")) {
    problems.push(
      "the Product carries an AggregateOffer, so its price is not a single resolvable number",
    );
  } else {
    const rawPrice = offer["price"];
    const price =
      typeof rawPrice === "number"
        ? rawPrice
        : typeof rawPrice === "string" && /^\d+(\.\d+)?$/.test(rawPrice.trim())
          ? Number(rawPrice)
          : undefined;
    if (price === undefined || !Number.isFinite(price) || price < 0) {
      problems.push(
        `price ${JSON.stringify(rawPrice)} is not a single decimal in Product markup. Set the currency in priceCurrency when publishing markup. The OpenAI feed price combines the amount and currency, for example 79.99 USD`,
      );
    } else row.price = price;

    const currency =
      typeof offer["priceCurrency"] === "string"
        ? offer["priceCurrency"].trim()
        : "";
    if (!/^[A-Z]{3}$/.test(currency)) {
      problems.push(
        `priceCurrency "${currency}" does not have the 3-letter uppercase ISO 4217 format`,
      );
    } else row.currency = currency;

    // Compare the page's price and its declared list price, when available.
    const spec = firstObject(offer["priceSpecification"]);
    const listFromSpec =
      spec &&
      typeof spec["priceType"] === "string" &&
      /ListPrice/i.test(spec["priceType"])
        ? Number(spec["price"])
        : undefined;
    const listPrice =
      listFromSpec ??
      (typeof offer["highPrice"] === "number" ? offer["highPrice"] : undefined);
    if (
      price !== undefined &&
      listPrice !== undefined &&
      Number.isFinite(listPrice) &&
      price > listPrice
    ) {
      problems.push(
        `the sale price ${price} is higher than the list price ${listPrice}, so review the price mapping before using it`,
      );
    }

    // ── availability ──────────────────────────────────────────
    const availability = enumName(offer["availability"]);
    if (!availability) {
      problems.push("the Offer carries no availability");
    } else {
      const mapped = AVAILABILITY_MAP[availability];
      if (!mapped) {
        ambiguous.push(
          `availability ${availability} maps to no feed enum value, so the row's stock state is ambiguous`,
        );
      } else {
        row.availability = mapped;
      }
    }
  }

  // ── identifiers ─────────────────────────────────────────────
  // gtin and mpn are optional in the OpenAI format; gtin-or-mpn applies only
  // to the Google-compatible profile. A GTIN that is supplied must be valid.
  const gtinKey = GTIN_KEYS.find((key) => text(product[key]));
  const gtin = gtinKey
    ? text(product[gtinKey])!.replace(/\s|-/g, "")
    : undefined;
  if (gtin) {
    if (!/^\d+$/.test(gtin) || !GTIN_LENGTHS.has(gtin.length)) {
      problems.push(`${gtinKey} "${gtin}" is not 8, 12, 13 or 14 digits`);
    } else {
      const expected = gtinCheckDigit(gtin);
      if (Number(gtin[gtin.length - 1]) !== expected) {
        problems.push(
          `${gtinKey} "${gtin}" has the wrong check digit — it should end in ${expected}`,
        );
      } else row.gtin = gtin;
    }
  }

  return { problems, ambiguous, row };
}

function findProduct(
  ctx: CheckContext,
): { product: Record<string, unknown>; page: PageContext } | undefined {
  for (const page of ctx.pages) {
    // A ProductGroup's variants carry its shared properties, such as brand.
    const [product] = resolveProducts(page.structuredData ?? page.jsonLd);
    if (product) return { product, page };
  }
  return undefined;
}

function feedRow(row: Row): string {
  return Object.entries(row)
    .map(([key, value]) => `${key}=${value}`)
    .join(" ");
}

const EXPECTED =
  "Observed Product markup fields that map to the OpenAI product feed format.";
const UNVERIFIED =
  "Submitted feed rows, targeting and eligibility were not checked. Seller name and market configuration are unknown.";

const SAMPLE = `{
  "@type": "Product",
  "name": "Alpine Resole Kit",
  "sku": "ARK-001",
  "gtin13": "1234567890128",
  "brand": { "@type": "Brand", "name": "Alpine" },
  "image": "https://example.com/img/ark-001.jpg",
  "url": "https://example.com/products/alpine-resole-kit",
  "offers": {
    "@type": "Offer",
    "price": 29.99,
    "priceCurrency": "USD",
    "availability": "https://schema.org/InStock"
  }
}`;

export class CheckoutOfferFieldMappingAudit extends Audit {
  static override meta: AuditMeta = {
    id: "agentic-commerce/checkout-offer-field-mapping",
    category: "agentic-commerce",
    title: "Product page offer field mapping",
    failureTitle: "Product page offer field mapping",
    description:
      "Reports how fields in the first sampled Product markup map to the OpenAI product feed format.",
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: weightForGrade(EvidenceGrade.A, AuditTier.Informative),
    evidenceGrade: EvidenceGrade.A,
    tier: AuditTier.Informative,
    dossier:
      "docs/evidence/audits/agentic-commerce/checkout-offer-field-mapping.md",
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
        "Product markup can supply some catalog inputs. Feed acceptance depends on the submitted fields and merchant configuration.",
      fix: "Review the observed Product fields before copying them into a feed. Confirm seller and market fields in the submitted data.",
      code: SAMPLE,
      effort: FixEffort.Moderate,
      docsUrl:
        "https://forkpoint.github.io/agent-lighthouse/audits/agentic-commerce/checkout-offer-field-mapping/",
      tags: ["acp", "feed", "product-schema", "commerce"],
    },
  };

  private recommendation() {
    return {
      priority: CheckPriority.High,
      description: CheckoutOfferFieldMappingAudit.meta.description,
      code: SAMPLE,
    };
  }

  audit(ctx: CheckContext): AuditResult {
    const found = findProduct(ctx);
    if (!found) {
      return this.notApplicable(
        "No Product markup was scanned to map to feed fields.",
        EXPECTED,
        "No Product markup on a product page",
      );
    }

    const assessment = assess(found.product, found.page);
    const row = feedRow(assessment.row);
    const foundText = `Page fields: ${row || "none mapped"}. ${UNVERIFIED}`;

    if (assessment.problems.length > 0) {
      return this.fail(
        `Missing or invalid Product page fields: ${[...assessment.problems, ...assessment.ambiguous].join("; ")}. ${UNVERIFIED}`,
        EXPECTED,
        foundText,
        this.recommendation(),
        found.page.url,
      );
    }

    if (assessment.ambiguous.length > 0) {
      return this.warn(
        `Review these Product page mappings: ${assessment.ambiguous.join("; ")}. ${UNVERIFIED}`,
        EXPECTED,
        foundText,
        this.recommendation(),
        found.page.url,
      );
    }

    return this.pass(
      `Sampled Product page fields map to the feed format. ${UNVERIFIED}`,
      EXPECTED,
      foundText,
      found.page.url,
    );
  }
}
