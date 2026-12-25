import { describe, it, expect } from "vitest";
import { BrandNameAudit } from "./brand-name";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

describe("BrandNameAudit", () => {
  const audit = new BrandNameAudit();

  it("passes when the brand (legal-suffix stripped) appears in the footer", () => {
    const page = mockPageContext(
      "https://example.com/",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Organization","name":"Lumora Inc."}
        </script>
        <main><p>Welcome to our site.</p></main>
        <footer>© 2026 Lumora. All rights reserved.</footer>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Lumora");
    expect(result.message).toContain("appears in body text");
  });

  it("passes when og:site_name brand appears in body text", () => {
    const page = mockPageContext(
      "https://example.com/",
      `<html><head><meta property="og:site_name" content="Acme Tools"></head>
        <body><p>At Acme Tools we build great things.</p></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Acme Tools");
  });

  it("fails when the brand name is absent from body text", () => {
    const page = mockPageContext(
      "https://example.com/",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Organization","name":"Lumora"}
        </script>
        <p>This page never mentions the company name.</p>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("not found in body text");
  });

  it("warns when there is no org name in schema or og:site_name", () => {
    const page = mockPageContext(
      "https://example.com/",
      `<html><body><p>Some generic content.</p></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("No organization name found");
  });

  it("fails when no pages scanned", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No pages scanned");
  });

  it("passes when brand name found via WebSite JSON-LD with publisher name in body", () => {
    const page = mockPageContext(
      "https://example.com/",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"WebSite","name":"Acme","publisher":{"@type":"Organization","name":"Acme Corp"}}
        </script>
        <p>Welcome to Acme. We build great tools.</p>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Acme");
  });

  it("passes when brand name found via Article JSON-LD publisher", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","name":"Some Article","publisher":{"@type":"Organization","name":"TechCo"}}
        </script>
        <main><p>This is published by TechCo, a leading technology company.</p></main>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("TechCo");
  });

  it("handles Article JSON-LD without publisher gracefully", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Article","name":"Some Article"}
        </script>
        <main><p>Some Article content here about Some Article.</p></main>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("appears in body text");
  });

  it("handles nodes without @type from flattenJsonLd (covers line 16 !objType return false)", () => {
    const page = mockPageContext(
      "https://example.com/",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Organization","name":"Acme","contact":{"email":"info@acme.com"}}
        </script>
        <p>Welcome to Acme. We build great tools.</p>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Acme");
  });

  it("handles @type as array in findJsonLdByType filter (covers line 17 Array.isArray true branch)", () => {
    const page = mockPageContext(
      "https://example.com/",
      `<html><body>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":["Organization","LocalBusiness"],"name":"WidgetCo"}
        </script>
        <p>Welcome to WidgetCo. We make great widgets.</p>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("WidgetCo");
  });
  const orgPage = (name: string, body: string, url = "https://example.com/") =>
    mockPageContext(
      url,
      `<html><head><script type="application/ld+json">${JSON.stringify({
        "@type": "Organization",
        name,
      })}</script></head><body>${body}</body></html>`,
    );

  it("strips a comma-separated legal suffix before matching", () => {
    const result = audit.audit(
      mockCheckContext([
        orgPage("Widgetry, LLC", "<p>Welcome to widgetry.</p>"),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("Widgetry");
  });

  it("requires a word boundary around the brand", () => {
    const result = audit.audit(
      mockCheckContext([orgPage("Acme", "<p>Acmeville hardware.</p>")]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe('"Acme" not in body text');
  });

  it("does not count a brand that appears only inside script or noscript", () => {
    const result = audit.audit(
      mockCheckContext([
        orgPage(
          "Acme",
          "<script>var brand='Acme';</script><noscript>Acme</noscript><p>Hello</p>",
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("matches the brand on a later scanned page", () => {
    const first = orgPage("Acme", "<p>Hello</p>");
    const second = mockPageContext(
      "https://example.com/about",
      "<p>About Acme</p>",
      1,
    );
    const result = audit.audit(mockCheckContext([first, second]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("Acme");
  });

  it("escapes regex metacharacters in the brand name", () => {
    const result = audit.audit(
      mockCheckContext([orgPage("Ac(me)*", "<p>Nothing here</p>")]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("ignores a non-string or blank organization name", () => {
    const page = mockPageContext(
      "https://example.com/",
      '<script type="application/ld+json">{"@type":"Organization","name":["Acme"]}</script><p>Acme</p>',
    );
    const blank = orgPage("   ", "<p>Acme</p>");
    const result = audit.audit(mockCheckContext([page, blank]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("No org name in schema");
  });

  it("does not throw on an empty document", () => {
    const page = mockPageContext("https://example.com/", "");
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Warn);
  });
});
