import { describe, it, expect } from "vitest";
import { AboutCredentialsAudit } from "./about-credentials";
import {
  mockCheckContext,
  mockFetchResult,
  mockPageContext,
} from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

describe("AboutCredentialsAudit", () => {
  const audit = new AboutCredentialsAudit();

  it("passes when about page has 2+ credential keywords", async () => {
    const ctx = mockCheckContext([], {
      "/about/": mockFetchResult(
        "Our team has years of experience in software.",
        200,
        "text/html",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("credential signals");
  });

  it("warns when about page has a single credential keyword", async () => {
    const ctx = mockCheckContext([], {
      "/about/": mockFetchResult("Meet our team.", 200, "text/html"),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("limited credential signals");
  });

  it("warns when about page lacks credential keywords", async () => {
    const ctx = mockCheckContext([], {
      "/about/": mockFetchResult(
        "Hello world, a page about our company.",
        200,
        "text/html",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("lacks credential keywords");
  });

  it("fails when no about page is found", async () => {
    const result = await audit.audit(mockCheckContext([], {}));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No about page found");
  });

  it("fetches about page when absent from rootFiles and passes with credentials", async () => {
    const ctx = mockCheckContext([], {});
    ctx.fetch = async ({ url }: { url: string }) => {
      if (url.includes("/about/")) {
        return mockFetchResult(
          "Our team has years of experience in software.",
          200,
          "text/html",
        );
      }
      return mockFetchResult("", 404);
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("credential signals");
  });

  it("follows a redirect when it retries a path the root fetch did not answer", async () => {
    const ctx = mockCheckContext([], {});
    ctx.fetch = async ({ url, followRedirects }) => {
      if (!url.endsWith("/about-us/")) return mockFetchResult("", 404);
      return followRedirects
        ? mockFetchResult(
            "Our team has years of experience in software.",
            200,
            "text/html",
          )
        : mockFetchResult("", 301);
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("continues to next path when fetch throws for a path", async () => {
    const ctx = mockCheckContext([], {});
    ctx.fetch = async ({ url }: { url: string }) => {
      if (url.includes("/about/")) throw new Error("Network error");
      if (url.includes("/about-us/")) {
        return mockFetchResult(
          "Our team has years of experience.",
          200,
          "text/html",
        );
      }
      return mockFetchResult("", 404);
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("uses /about-us/ from rootFiles when /about/ is absent", async () => {
    const ctx = mockCheckContext([], {
      "/about-us/": mockFetchResult(
        "Our professional team has expertise in software.",
        200,
        "text/html",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });
  it("uses a scanned page whose URL contains /about", async () => {
    const page = mockPageContext(
      "https://example.com/company/about-the-firm",
      "<html><body><p>Certified professionals with expertise.</p></body></html>",
    );
    const result = await audit.audit(mockCheckContext([page], {}));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("certified");
  });

  it("matches /who-we-are among scanned pages", async () => {
    const page = mockPageContext(
      "https://example.com/who-we-are",
      "<p>Our team</p>",
    );
    const result = await audit.audit(mockCheckContext([page], {}));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain('only "team"');
  });

  it("treats a 200 about page with an empty body as missing", async () => {
    const ctx = mockCheckContext([], {
      "/about/": mockFetchResult("", 200, "text/html"),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("is notApplicable when a probe gets no HTTP response", async () => {
    const ctx = mockCheckContext([], {});
    ctx.fetch = async ({ url }: { url: string }) => {
      if (url === "https://example.com/our-story") {
        return { ...mockFetchResult("", 0), error: "ETIMEDOUT timed out" };
      }
      return mockFetchResult("", 404);
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("1 of 7 common paths were not assessed");
    expect(result.message).toContain("timed out");
  });

  it("is notApplicable when every probe throws", async () => {
    const ctx = mockCheckContext([], {});
    ctx.fetch = async () => {
      throw new Error("socket hang up");
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("7 of 7");
  });

  it("fails when every path answers 404", async () => {
    const ctx = mockCheckContext([], {});
    ctx.fetch = async () => mockFetchResult("error", 404);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("About page not found");
  });

  it.each([401, 403, 429, 500, 503])(
    "does not call the page missing when a path answers %i",
    async (status) => {
      const ctx = mockCheckContext([], {
        "/about-us/": mockFetchResult("error", status),
      });
      ctx.fetch = async () => mockFetchResult("", 404);
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.message).toContain(`/about-us/ answered HTTP ${status}`);
    },
  );

  it("still reads an about page found after a path that answered 503", async () => {
    const ctx = mockCheckContext([], {
      "/about/": mockFetchResult("error", 503),
      "/our-story": mockFetchResult("Our team has experience.", 200),
    });
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
  });

  it("handles a huge about page without throwing", async () => {
    const ctx = mockCheckContext([], {
      "/about": mockFetchResult(
        "x".repeat(2_000_000) + " team experience",
        200,
        "text/html",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });
});
