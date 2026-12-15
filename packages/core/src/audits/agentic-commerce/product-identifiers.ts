import { isObject } from "#core/json-utils";
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { resolveProducts } from "#core/product-schema";
import { weightForGrade } from "#core/scorer";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  PageType,
  ScoreDisplayMode,
} from "#core/types";

export class ProductIdentifiersAudit extends Audit {
  static override meta: AuditMeta = {
    id: "agentic-commerce/product-identifiers",
    category: "agentic-commerce",
    title: "Product identifiers (GTIN/UPC/MPN)",
    failureTitle: "Product identifiers (GTIN/UPC/MPN)",
    description:
      "Checks values for identifiers declared in Product structured data, including GTIN, SKU and MPN.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    weight: weightForGrade(EvidenceGrade.A, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.A,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/agentic-commerce/product-identifiers.md",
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
        "Google reads identifiers declared in Product markup to identify catalog items.",
      fix: "Supply only identifiers that apply to the product. Use SKU for internal IDs, GTIN for assigned barcodes, or MPN for manufacturer part numbers.",
      code: `{
  "@context": "https://schema.org",
  "@type": "Product",
  "name": "Product Name",
  "sku": "SKU-123456",
  "gtin13": "1234567890123",
  "mpn": "MPN-7890"
}`,
      effort: FixEffort.Easy,
      docsUrl: "https://schema.org/Product",
      tags: ["json-ld", "schema", "product", "ecommerce", "identifiers"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    // A ProductGroup's variants carry its shared properties, such as brand.
    const products = ctx.pages.flatMap((p) =>
      resolveProducts(p.structuredData ?? p.jsonLd),
    );

    if (products.length === 0) {
      return this.notApplicable(
        "No Product schema found to check for identifiers.",
        "A declared product identifier has a value.",
        "No Product markup",
      );
    }

    const first = products[0] as Record<string, unknown>;
    // schema.org product identifiers, including productID (valid unique
    // identifier, common in Microdata markup) alongside GTIN/MPN/SKU.
    const identifiers = [
      "gtin",
      "gtin8",
      "gtin12",
      "gtin13",
      "gtin14",
      "mpn",
      "sku",
      "productID",
    ];
    const offerValues = first["offers"] ?? first["offer"];
    const offers = Array.isArray(offerValues) ? offerValues : [offerValues];
    const sources = [first, ...offers.filter(isObject)];
    const declared = identifiers.filter((id) =>
      sources.some((source) => Object.hasOwn(source, id)),
    );
    if (declared.length === 0) {
      return this.notApplicable(
        "No unique product identifiers are declared in Product schema.",
        "A declared product identifier has a value.",
        "No identifier declarations",
      );
    }

    const found: string[] = [];
    const broken: string[] = [];
    for (const id of declared) {
      const values = sources
        .filter((source) => Object.hasOwn(source, id))
        .map((source) => source[id]);
      const usable = values.filter((value) =>
        typeof value === "string"
          ? value.trim() !== ""
          : typeof value === "number" && Number.isFinite(value),
      );
      if (usable.length > 0) found.push(id);
      if (usable.length < values.length) broken.push(id);
    }

    if (found.length > 0 && broken.length > 0) {
      return this.warn(
        `Some declared product identifiers have no usable value: ${broken.join(", ")}.`,
        "Every declared identifier has a usable value.",
        `Usable: ${found.join(", ")}. Invalid or empty: ${broken.join(", ")}.`,
        {
          priority: CheckPriority.High,
          description: ProductIdentifiersAudit.meta.guidance?.fix,
        },
      );
    }

    if (found.length > 0) {
      return this.pass(
        `Found product identifiers: ${found.join(", ")}.`,
        "Product schema with GTIN/UPC/MPN or SKU.",
        found.join(", "),
      );
    }

    return this.fail(
      "Declared product identifiers in Product schema have no usable values.",
      "Product schema with GTIN/UPC/MPN or SKU.",
      `Invalid or empty: ${broken.join(", ")}.`,
      {
        priority: CheckPriority.High,
        description:
          "Use the actual identifier value or remove the empty declaration when it does not apply.",
        code: `{
  "@type": "Product",
  "sku": "REQUIRED-ID",
  "gtin13": "13-DIGIT-GTIN"
}`,
      },
    );
  }
}
