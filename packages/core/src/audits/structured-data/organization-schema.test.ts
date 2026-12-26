import { describe, it, expect } from "vitest";
import { OrganizationSchemaAudit } from "./organization-schema";
import { AuditResultSchema } from "#core/schemas";
import { parsePageContext } from "#core/page-context";
import { mockPageContext, mockCheckContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

const ld = (obj: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;
const page = (head: string) =>
  mockPageContext(
    "https://example.com/",
    `<html><head>${head}</head><body></body></html>`,
    0,
  );

describe("OrganizationSchemaAudit", () => {
  const audit = new OrganizationSchemaAudit();

  it("fails when no Organization schema is present", () => {
    const ctx = mockCheckContext([
      page(
        ld({
          "@context": "https://schema.org",
          "@type": "WebSite",
          url: "https://example.com",
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No Organization schema found");
  });

  it("passes when Organization has name, url, and logo", () => {
    const ctx = mockCheckContext([
      page(
        ld({
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "Acme",
          url: "https://example.com",
          logo: "https://example.com/logo.png",
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("found with name, url, and logo");
  });

  it("detects Organization nested inside @graph", () => {
    const ctx = mockCheckContext([
      page(
        ld({
          "@context": "https://schema.org",
          "@graph": [
            { "@type": "WebSite", url: "https://example.com" },
            {
              "@type": "Organization",
              name: "Acme",
              url: "https://example.com",
              logo: "https://example.com/logo.png",
            },
          ],
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("detects Organization in a top-level `[{...}]` array (Shopify-style)", () => {
    const ctx = mockCheckContext([
      page(
        ld([
          {
            "@context": "https://schema.org",
            "@type": "Organization",
            name: "Acme",
            url: "https://example.com",
            logo: "https://example.com/logo.png",
          },
        ]),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("warns when Organization is missing logo", () => {
    const ctx = mockCheckContext([
      page(
        ld({
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "Acme",
          url: "https://example.com",
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("missing: logo");
  });

  it("detects Organization with array @type (Array.isArray branch in matchesType)", () => {
    const ctx = mockCheckContext([
      page(
        ld({
          "@context": "https://schema.org",
          "@type": ["Organization", "LocalBusiness"],
          name: "Acme",
          url: "https://example.com",
          logo: "https://example.com/logo.png",
        }),
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });
});

describe("OrganizationSchemaAudit — branch coverage", () => {
  const audit = new OrganizationSchemaAudit();
  const jsonLd = (obj: unknown) =>
    `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;
  const full = {
    "@context": "https://schema.org",
    name: "Example",
    url: "https://example.test/",
    logo: "https://example.test/logo.png",
  };

  it("names every missing property in the warning", () => {
    const result = audit.audit(
      mockCheckContext([
        page(jsonLd({ "@type": "Organization", name: "Example" })),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("missing: url, logo");
    expect(AuditResultSchema.parse(result).status).toBe(CheckStatus.Warn);
  });

  it.each([
    "Corporation",
    "OnlineStore",
    "NewsMediaOrganization",
    "HomeAndConstructionBusiness",
    "https://schema.org/Organization",
  ])("accepts the organization type %s", (type) => {
    const result = audit.audit(
      mockCheckContext([page(jsonLd({ ...full, "@type": type }))]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not take a Person or WebSite as an organization", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          jsonLd([
            { ...full, "@type": "Person" },
            { ...full, "@type": "WebSite" },
          ]),
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("None");
  });

  it("reads typed Microdata", () => {
    const url = "https://example.test/";
    const html =
      '<html><body><div itemscope itemtype="https://schema.org/Organization">' +
      '<span itemprop="name">Example</span><a itemprop="url" href="https://example.test/">Home</a>' +
      '<img itemprop="logo" src="https://example.test/logo.png"></div></body></html>';
    const p = {
      ...mockPageContext(url, html, 0),
      ...parsePageContext(url, html),
    };
    expect(audit.audit(mockCheckContext([p])).status).toBe(CheckStatus.Pass);
  });

  it("does not throw on malformed JSON-LD or an empty body", () => {
    const bad =
      '<script type="application/ld+json">{"@type":"Organization",</script>';
    const ctx = mockCheckContext([
      page(bad),
      mockPageContext("https://example.test/", "", 0),
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.Fail);
  });
});

describe("OrganizationSchemaAudit — node selection", () => {
  const audit = new OrganizationSchemaAudit();
  const ld = (obj: unknown) =>
    `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;

  it("judges the complete Organization, not a nested publisher stub that comes first", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          ld([
            {
              "@context": "https://schema.org",
              "@type": "WebSite",
              url: "https://example.com/",
              publisher: { "@type": "Organization", name: "Example" },
            },
            {
              "@context": "https://schema.org",
              "@type": "Organization",
              name: "Example",
              url: "https://example.com/",
              logo: "https://example.com/logo.png",
            },
          ]),
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("names what the best-covered node lacks when none is complete", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          ld([
            { "@context": "https://schema.org", "@type": "Organization" },
            {
              "@context": "https://schema.org",
              "@type": "Organization",
              name: "Example",
              url: "https://example.com/",
            },
          ]),
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message ?? "").toContain("missing: logo.");
  });
});
