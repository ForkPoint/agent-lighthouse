import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { DescriptiveUrlsAudit } from "./descriptive-urls";
import {
  attributableFixture,
  mockCheckContext,
  mockPageContext,
  shellSiteContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

describe("DescriptiveUrlsAudit", () => {
  const audit = new DescriptiveUrlsAudit();

  it("passes when all URLs use descriptive slugs", () => {
    const page = mockPageContext(
      "https://example.com/how-to-optimize-for-ai/",
      `<html><body><p>Content</p></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("descriptive slugs");
  });

  it("warns when some URLs are non-descriptive", () => {
    const good = mockPageContext(
      "https://example.com/getting-started-guide/",
      `<html><body><p>Content</p></body></html>`,
    );
    const bad = mockPageContext(
      "https://example.com/post-123/",
      `<html><body><p>Content</p></body></html>`,
      1,
    );
    const result = audit.audit(mockCheckContext([good, bad]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("non-descriptive URL slugs");
  });

  it("fails when all URLs are non-descriptive", () => {
    const page = mockPageContext(
      "https://example.com/post-123/",
      `<html><body><p>Content</p></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain(
      "All scanned page URLs have non-descriptive slugs",
    );
  });

  it("fails when no pages scanned", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No pages scanned");
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new DescriptiveUrlsAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      DescriptiveUrlsAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === DescriptiveUrlsAudit.meta.id)
        ?.status,
    ).toBe(CheckStatus.NotApplicable);
  });

  // `requires` deliberately omits `rendered-body`: a URL is readable whether or
  // not the page behind it rendered text.
  it("still judges a page that served no readable text", async () => {
    const result = new DescriptiveUrlsAudit().audit(shellSiteContext());
    expect(result.status).not.toBe(CheckStatus.NotApplicable);
  });
  const at = (url: string) => mockPageContext(url, "<p>Content</p>");

  it.each([
    "https://example.com/items/3f2504e0-4f89-11d3-9a0c-0305e82c3301",
    "https://example.com/post-42/",
    "https://example.com/page-7",
    "https://example.com/p/123",
    "https://example.com/123456",
    "https://example.com/?page_id=12",
    "https://example.com/view?id=9",
    "https://example.com/article/789",
  ])("flags %s as non-descriptive", (url) => {
    const result = audit.audit(mockCheckContext([at(url)]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe(url);
  });

  it("passes a slug that carries numbers inside words", () => {
    const result = audit.audit(
      mockCheckContext([at("https://example.com/top-10-tips-for-2025")]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("passes a URL with a single percent-encoded character", () => {
    const result = audit.audit(
      mockCheckContext([at("https://example.com/caf%C3-guide")]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it.each([
    // Cyrillic and CJK words travel percent-encoded; Google asks for words
    // in the audience's language.
    `https://example.com/${encodeURIComponent("книги")}-${encodeURIComponent("за")}-${encodeURIComponent("деца")}`,
    `https://example.com/blog/${encodeURIComponent("東京の観光")}`,
    // A year archive and a pagination step are not opaque record IDs.
    "https://example.com/blog/2024",
    "https://example.com/news/2",
  ])("passes %s as descriptive", (url) => {
    const result = audit.audit(mockCheckContext([at(url)]));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("still flags percent-encoded bytes that are not words", () => {
    const url = "https://example.com/r/%2F%2Fx%3D%26y";
    const result = audit.audit(mockCheckContext([at(url)]));
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("lists at most three offending URLs in found", () => {
    const pages = [1, 2, 3, 4].map((n) => at(`https://example.com/p/${n}`));
    const result = audit.audit(
      mockCheckContext([...pages, at("https://example.com/about-us")]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("4 of 5");
    expect(result.found).not.toContain("/p/4");
  });
});
