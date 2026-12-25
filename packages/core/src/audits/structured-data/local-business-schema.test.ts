import { describe, it, expect } from "vitest";
import { LocalBusinessSchemaAudit } from "./local-business-schema";
import { AuditResultSchema } from "#core/schemas";
import { mockPageContext, mockCheckContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

const ld = (obj: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;
const page = (body: string, head = "") =>
  mockPageContext(
    "https://example.com/",
    `<html><head>${head}</head><body>${body}</body></html>`,
    0,
  );

const locatorLink = '<a href="/stores">Find a store</a>';
const localBusiness = {
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  name: "Acme Store",
  address: {
    "@type": "PostalAddress",
    streetAddress: "123 Main St",
    addressLocality: "City",
    postalCode: "12345",
  },
  telephone: "+1-555-555-5555",
};

describe("LocalBusinessSchemaAudit", () => {
  const audit = new LocalBusinessSchemaAudit();

  it("is not applicable when there are no physical location signals", () => {
    const ctx = mockCheckContext([
      page(
        "<h1>Online only</h1>",
        ld({
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "Acme",
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No physical store signals detected");
  });

  it("passes when physical signals co-occur with LocalBusiness schema", () => {
    // LocalBusiness carries a nested PostalAddress (flattened) and the page has
    // a store-locator link -> physical signals present + matching schema.
    const ctx = mockCheckContext([page(locatorLink, ld(localBusiness))]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("LocalBusiness or subtype schema found");
  });

  it.each(["Restaurant", "https://schema.org/DaySpa", "Store"])(
    "accepts the documented LocalBusiness subtype %s",
    (type) => {
      const result = audit.audit(
        mockCheckContext([
          page(
            locatorLink,
            ld({
              ...localBusiness,
              "@type": type,
              address: {
                ...localBusiness.address,
                "@type": "https://schema.org/PostalAddress",
              },
            }),
          ),
        ]),
      );
      expect(result.status).toBe(CheckStatus.Pass);
    },
  );

  it.each(["https://example.com/Restaurant", "UnverifiedStore"])(
    "rejects the unrelated type %s",
    (type) => {
      const result = audit.audit(
        mockCheckContext([
          page(locatorLink, ld({ ...localBusiness, "@type": type })),
        ]),
      );
      expect(result.status).toBe(CheckStatus.Fail);
    },
  );

  it("fails when physical signals exist but no LocalBusiness schema", () => {
    // A standalone PostalAddress block gives the address signal; the locator
    // link gives the second signal; but there is no LocalBusiness schema.
    const ctx = mockCheckContext([
      page(
        locatorLink,
        ld({
          "@context": "https://schema.org",
          "@type": "PostalAddress",
          streetAddress: "123 Main St",
          postalCode: "12345",
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("no LocalBusiness or subtype schema");
  });

  it("is not applicable when a PostalAddress exists but there is no locator link", () => {
    const ctx = mockCheckContext([page("<h1>Contact</h1>", ld(localBusiness))]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("detects LocalBusiness with array @type (covers Array.isArray branch)", () => {
    // @type as an array triggers the Array.isArray branch in matchesAnyType
    const ctx = mockCheckContext([
      page(
        locatorLink,
        ld({
          "@context": "https://schema.org",
          "@type": ["LocalBusiness", "Organization"],
          name: "Acme Store",
          address: {
            "@type": "PostalAddress",
            streetAddress: "123 Main St",
            postalCode: "12345",
          },
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("handles a schema without @type alongside LocalBusiness (return false branch)", () => {
    // A typeless schema makes matchesAnyType reach its final `return false`.
    // The valid LocalBusiness schema still drives the audit to pass.
    const ctx = mockCheckContext([
      page(
        locatorLink,
        ld([
          { name: "Untyped object" },
          {
            "@type": "LocalBusiness",
            name: "Acme Store",
            address: {
              "@type": "PostalAddress",
              streetAddress: "1 Main St",
              postalCode: "12345",
            },
          },
        ]),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("takes the early-exit path when multiple store-locator links are present", () => {
    // A second matching link triggers `if (found) return;` (the true branch) in
    // hasStoreLocatorLink's each() callback.
    const twoLocatorLinks = `
      <a href="/stores">Find a store</a>
      <a href="/locations">Our locations</a>
    `;
    const ctx = mockCheckContext([page(twoLocatorLinks, ld(localBusiness))]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("detects a store locator via link text when href does not match", () => {
    // href "/about" does not match the locator regex, but the link text
    // "Store Locator" matches the text pattern — covering the text-branch of ||.
    const textMatchLink = '<a href="/about">Store Locator</a>';
    const ctx = mockCheckContext([
      page(
        textMatchLink,
        ld({
          "@context": "https://schema.org",
          "@type": "PostalAddress",
          streetAddress: "123 Main St",
          postalCode: "12345",
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    // PostalAddress block + text-matched locator link = physical signals found,
    // but no LocalBusiness schema → fail
    expect(result.status).toBe(CheckStatus.Fail);
  });
});

describe("LocalBusinessSchemaAudit — branch coverage", () => {
  const audit = new LocalBusinessSchemaAudit();
  const microAddress =
    '<div itemscope itemtype="http://schema.org/PostalAddress"><span itemprop="streetAddress">1 Main St</span></div>';

  it("reads a Microdata PostalAddress from the DOM", () => {
    const result = audit.audit(
      mockCheckContext([page(microAddress + locatorLink)]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("None");
    expect(AuditResultSchema.parse(result).status).toBe(CheckStatus.Fail);
  });

  it.each([
    "/store-finder",
    "/find-a-location",
    "/where-to-buy",
    "/locations?city=x",
    "/store/",
  ])("recognises the locator path %s", (href) => {
    const result = audit.audit(
      mockCheckContext([page(`${microAddress}<a href="${href}">Go</a>`)]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("does not take a /storefront path as a locator", () => {
    const result = audit.audit(
      mockCheckContext([page(`${microAddress}<a href="/storefront">Shop</a>`)]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("is not applicable with a locator link but no structured address", () => {
    expect(audit.audit(mockCheckContext([page(locatorLink)])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("does not count a plain Organization as LocalBusiness", () => {
    const org = { ...localBusiness, "@type": "Organization" };
    const result = audit.audit(mockCheckContext([page(locatorLink, ld(org))]));
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("counts the instances in the pass message", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          locatorLink,
          ld([localBusiness, { ...localBusiness, "@type": "Bakery" }]),
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("(2 instance(s))");
  });

  it("does not throw on malformed JSON-LD or an empty body", () => {
    const bad =
      '<script type="application/ld+json">{"@type":"LocalBusiness",</script>';
    const ctx = mockCheckContext([
      page(microAddress + locatorLink, bad),
      page(""),
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.Fail);
  });
});
