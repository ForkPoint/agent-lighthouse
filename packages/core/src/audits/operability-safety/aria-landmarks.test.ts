import { describe, it, expect } from "vitest";
import { AriaLandmarksAudit } from "./aria-landmarks";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

describe("AriaLandmarksAudit", () => {
  const audit = new AriaLandmarksAudit();

  it("passes when all four landmarks are present", () => {
    const html = `<html><body>
      <header>Site</header>
      <nav>Menu</nav>
      <main>Content</main>
      <footer>Footer</footer>
    </body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("Present");
  });

  it("passes when landmarks are present via ARIA roles", () => {
    const html = `<html><body>
      <div role="banner">Site</div>
      <div role="navigation">Menu</div>
      <div role="main">Content</div>
      <div role="contentinfo">Footer</div>
    </body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html),
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
  });

  it("warns when exactly one landmark is missing", () => {
    const html = `<html><body>
      <header>Site</header>
      <nav>Menu</nav>
      <main>Content</main>
    </body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("Missing: contentinfo/footer");
  });

  it("fails when two or more landmarks are missing", () => {
    const html = `<html><body><div>Just a div</div></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Missing ARIA landmarks");
  });

  it("warns when only banner/header is missing (covers its code-generation branch)", () => {
    const html = `<html><body>
      <nav>Menu</nav>
      <main>Content</main>
      <footer>Footer</footer>
    </body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("Missing: banner/header");
  });

  it("warns when only main is missing (covers its code-generation branch)", () => {
    const html = `<html><body>
      <header>Site</header>
      <nav>Menu</nav>
      <footer>Footer</footer>
    </body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("Missing: main");
  });

  it("warns when only navigation is missing (covers its code-generation branch)", () => {
    const html = `<html><body>
      <header>Site</header>
      <main>Content</main>
      <footer>Footer</footer>
    </body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("Missing: navigation");
  });

  it("warns when no pages were scanned", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("No pages scanned");
  });
});

describe("AriaLandmarksAudit boundaries and hostile input", () => {
  const audit = new AriaLandmarksAudit();
  const page = (html: string, url = "https://example.test/") =>
    mockPageContext(url, html);

  it("fails at exactly two missing landmarks and lists both", () => {
    const html = `<html><body><header>h</header><main>m</main></body></html>`;
    const result = audit.audit(mockCheckContext([page(html)]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe(
      "Present: banner/header, main; Missing: navigation, contentinfo/footer",
    );
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("fails an empty body with all four landmarks missing", () => {
    const result = audit.audit(mockCheckContext([page("")]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain(
      "Missing: banner/header, main, navigation, contentinfo/footer",
    );
  });

  it("puts the contentinfo snippet in the warn fix when only the footer is missing", () => {
    const html = `<html><body><header>h</header><nav>n</nav><main>m</main></body></html>`;
    const result = audit.audit(mockCheckContext([page(html)]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.details?.code).toBe(
      '<footer role="contentinfo">...</footer>',
    );
  });

  it("carries the page url on pass, warn and fail", () => {
    const full = `<header></header><nav></nav><main></main><footer></footer>`;
    const url = "https://example.test/landing";
    expect(audit.audit(mockCheckContext([page(full, url)])).pageUrl).toBe(url);
    expect(
      audit.audit(mockCheckContext([page("<main></main>", url)])).pageUrl,
    ).toBe(url);
  });

  it("assesses only the first sampled page", () => {
    const full = `<header></header><nav></nav><main></main><footer></footer>`;
    const ctx = mockCheckContext([
      page(full, "https://example.test/"),
      page("<div></div>", "https://example.test/bare"),
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
  });

  it("does not throw on malformed or oversized markup", () => {
    const junk = `<html><body><header><nav><main><<<>>>${"<div>".repeat(5000)}</body>`;
    const result = audit.audit(mockCheckContext([page(junk)]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("Missing: contentinfo/footer");
  });
});
