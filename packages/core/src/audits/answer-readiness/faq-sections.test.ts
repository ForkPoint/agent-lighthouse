import { describe, it, expect } from "vitest";
import { FaqSectionsAudit } from "./faq-sections";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

const page = (html: string, url = "https://example.com/") =>
  mockPageContext(url, `<html><body><main>${html}</main></body></html>`);

describe("FaqSectionsAudit", () => {
  const audit = new FaqSectionsAudit();

  it("finds an FAQ heading on a sampled help page", () => {
    const help = page(
      "<h2>Frequently Asked Questions</h2><h3>What is your return policy?</h3><p>We offer a 30-day guarantee.</p>",
      "https://example.com/help",
    );
    const result = audit.audit(mockCheckContext([page("<h1>Home</h1>"), help]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("Frequently Asked Questions");
    expect(result.pageUrl).toBe(help.url);
  });

  it("reports a readable FAQ accordion label", () => {
    const faq = page(
      "<details><summary>Frequently Asked Questions</summary><p>Here are the most common questions.</p></details>",
    );
    const result = audit.audit(mockCheckContext([faq]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("Frequently Asked Questions");
  });

  it("reports a question accordion whose answer can be read after expanding it", () => {
    const faq = page(
      "<details><summary>What is your return policy?</summary><p>We offer a 30-day guarantee.</p></details>",
    );
    const result = audit.audit(mockCheckContext([faq]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("answered question accordion");
  });

  it.each([
    ["an ordinary homepage", "<h1>Welcome</h1><p>We make great products.</p>"],
    [
      "a navigation link with an FAQ class",
      '<a href="/help" class="faq-link">FAQ</a>',
    ],
    [
      "a hidden FAQ heading",
      "<section hidden><h2>Frequently Asked Questions</h2></section>",
    ],
    [
      "an accordion with no answer",
      "<details><summary>Where do I start?</summary></details>",
    ],
    [
      "an accordion whose answer is hidden",
      '<details><summary>Where do I start?</summary><p aria-hidden="true">See these steps.</p></details>',
    ],
    [
      "FAQPage markup alone",
      '<script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":"What is your return policy?","acceptedAnswer":{"@type":"Answer","text":"30 days"}}]}</script>',
    ],
  ])("returns not applicable for %s", (_label, markup) => {
    const result = audit.audit(mockCheckContext([page(markup)]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("returns not applicable when no pages were scanned", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("No pages scanned");
  });
});
