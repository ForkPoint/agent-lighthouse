import { describe, it, expect, vi } from "vitest";
import { LlmsTxtLinksValidAudit } from "./llms-txt-links-valid";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

// isSafeUrl performs a real DNS lookup; stub it so link resolution is
// deterministic and offline-safe. ctx.fetch is stubbed per-test below.
vi.mock("#core/fetcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#core/fetcher")>();
  return { ...actual, isSafeUrl: async () => true };
});

function fetchStub(statusByUrl: Record<string, number>) {
  return async ({ url }: { url: string }) => {
    const r = mockFetchResult("", statusByUrl[url] ?? 200);
    r.url = url;
    r.finalUrl = url;
    return r;
  };
}

describe("LlmsTxtLinksValidAudit", () => {
  const audit = new LlmsTxtLinksValidAudit();

  it("passes when all links return HTTP 200", async () => {
    const body =
      "# Site\n\n## Pages\n" +
      "- [Home](https://example.com/): Home\n" +
      "- [About](https://example.com/about): About";
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(body, 200),
    });
    ctx.fetch = fetchStub({});
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("return HTTP 200");
  });

  it("reports a broken link without warning", async () => {
    const body =
      "# Site\n\n## Pages\n" +
      "- [Home](https://example.com/): Home\n" +
      "- [Gone](https://example.com/gone): Gone";
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(body, 200),
    });
    ctx.fetch = fetchStub({ "https://example.com/gone": 404 });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("404");
    expect(result.message).toContain("are broken");
    expect(result.message).toContain("No AI vendor documents reading llms.txt");
  });

  it("reports an llms.txt with no links to validate", async () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult("# Site\n\n> Summary, no links.", 200),
    });
    ctx.fetch = fetchStub({});
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("No links found");
  });

  // This audit measures the links inside a published file. Whether the file
  // exists is `machine-discovery/llms-txt-exists`, and reporting it twice made
  // one absent file cost two rows.
  it("is not applicable when llms.txt is missing", async () => {
    const ctx = mockCheckContext([], {});
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("no links to validate");
  });

  it("is not applicable when /llms.txt redirects to the homepage", async () => {
    const home = mockFetchResult(
      '<!DOCTYPE html>\n<html lang="fr"><head><title>Home</title></head><body>Shop</body></html>',
      200,
      "text/html",
    );
    home.url = "https://example.com/llms.txt";
    home.finalUrl = "https://example.com/";
    const result = await audit.audit(
      mockCheckContext([], { "/llms.txt": home }),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe(
      "HTTP 200 with an HTML page, redirected to https://example.com/, not the file",
    );
  });

  it("skips malformed URLs in the link list (catch branch)", async () => {
    // http://[invalid has an unclosed IPv6 bracket → new URL throws → catch fires
    const body =
      "# Site\n\n## Pages\n" +
      "- [Bad](http://[invalid): Malformed URL\n" +
      "- [Home](https://example.com/): Home";
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(body, 200),
    });
    ctx.fetch = fetchStub({});
    const result = await audit.audit(ctx);
    // Malformed URL skipped; valid link fetched and returns 200
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("return HTTP 200");
  });

  const listing = (paths: string[]) =>
    "# Site\n\n## Pages\n" +
    paths.map((p) => `- [Page](https://example.com${p}): Page`).join("\n");

  it("checks at most 20 links, spread over the file, 4 at a time", async () => {
    const paths = Array.from({ length: 300 }, (_, i) => `/p${i}`);
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(listing(paths), 200),
    });
    const seen: string[] = [];
    let inFlight = 0;
    let peak = 0;
    ctx.fetch = async ({ url }) => {
      seen.push(url);
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight -= 1;
      return mockFetchResult("", 200);
    };
    const result = await audit.audit(ctx);
    expect(seen).toHaveLength(20);
    expect(seen).toContain("https://example.com/p0");
    expect(seen).toContain("https://example.com/p285");
    expect(peak).toBeLessThanOrEqual(4);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("20 of 300 link(s) checked");
  });

  it("names the broken link, not the one before it", async () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(listing(["/", "/gone"]), 200),
    });
    ctx.fetch = fetchStub({ "https://example.com/gone": 404 });
    const result = await audit.audit(ctx);
    expect(result.found).toContain("https://example.com/gone (404)");
    expect(result.found).not.toContain("https://example.com/ (404)");
  });

  it("does not call a refused or unanswered link broken", async () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(
        listing(["/", "/login", "/waf", "/slow", "/busy"]),
        200,
      ),
    });
    ctx.fetch = fetchStub({
      "https://example.com/login": 401,
      "https://example.com/waf": 403,
      "https://example.com/slow": 0,
      "https://example.com/busy": 429,
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("4 could not be verified");
  });

  // A fetch that throws gets no answer at all, the same as a status of 0. It
  // says nothing about the link, so it is unverifiable, not broken.
  it("counts a link whose fetch threw as unverifiable, not broken", async () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(listing(["/", "/throws"]), 200),
    });
    ctx.fetch = async ({ url }) => {
      if (url === "https://example.com/throws") throw new Error("socket hang");
      return mockFetchResult("", 200);
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("1 could not be verified");
    expect(result.found).toContain("https://example.com/throws (0)");
  });

  it("is not applicable when no checked link could be verified", async () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(listing(["/a", "/b"]), 200),
    });
    ctx.fetch = fetchStub({
      "https://example.com/a": 403,
      "https://example.com/b": 403,
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("follows a redirect before judging a link", async () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(listing(["/moved"]), 200),
    });
    const follow: Array<boolean | undefined> = [];
    ctx.fetch = async ({ followRedirects }) => {
      follow.push(followRedirects);
      return mockFetchResult("", followRedirects ? 200 : 301);
    };
    const result = await audit.audit(ctx);
    expect(follow).toEqual([true]);
    expect(result.status).toBe(CheckStatus.Pass);
  });
  describe("boundaries and caps", () => {
    it("checks all 20 links when the file lists exactly 20", async () => {
      const paths = Array.from({ length: 20 }, (_, i) => `/q${i}`);
      const ctx = mockCheckContext([], {
        "/llms.txt": mockFetchResult(listing(paths), 200),
      });
      ctx.fetch = fetchStub({});
      const result = await audit.audit(ctx);
      expect(result.found).toBe("20 link(s) checked; 20 valid");
    });

    it("samples 20 of 21 links", async () => {
      const paths = Array.from({ length: 21 }, (_, i) => `/q${i}`);
      const ctx = mockCheckContext([], {
        "/llms.txt": mockFetchResult(listing(paths), 200),
      });
      ctx.fetch = fetchStub({});
      const result = await audit.audit(ctx);
      expect(result.found).toContain("20 of 21 link(s) checked");
    });

    it("names ten broken links and counts the rest", async () => {
      const paths = Array.from({ length: 12 }, (_, i) => `/dead${i}`);
      const ctx = mockCheckContext([], {
        "/llms.txt": mockFetchResult(listing(paths), 200),
      });
      ctx.fetch = async () => mockFetchResult("", 404);
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.message).toContain("12 of 12 checked link(s) are broken");
      expect(result.found).toContain("(+2 more)");
      expect(result.found).toContain("https://example.com/dead9 (404)");
      expect(result.found).not.toContain("dead10 (404)");
    });

    it("lists at most five unverifiable links beside a broken one", async () => {
      const paths = ["/gone", ...Array.from({ length: 7 }, (_, i) => `/w${i}`)];
      const ctx = mockCheckContext([], {
        "/llms.txt": mockFetchResult(listing(paths), 200),
      });
      ctx.fetch = async ({ url }) =>
        mockFetchResult("", url.endsWith("/gone") ? 410 : 403);
      const result = await audit.audit(ctx);
      expect(result.found).toContain("Broken: https://example.com/gone (410)");
      expect(result.found).toContain("7 could not be verified");
      expect(result.found).toContain("https://example.com/w4 (403)");
      expect(result.found).not.toContain("https://example.com/w5 (403)");
    });

    it("counts a 500 and a 301 that did not resolve as broken", async () => {
      const ctx = mockCheckContext([], {
        "/llms.txt": mockFetchResult(listing(["/err", "/loop"]), 200),
      });
      ctx.fetch = fetchStub({
        "https://example.com/err": 500,
        "https://example.com/loop": 301,
      });
      const result = await audit.audit(ctx);
      expect(result.message).toContain("2 of 2 checked link(s) are broken");
    });

    it("is not applicable when llms.txt itself answers 503", async () => {
      const ctx = mockCheckContext([], {
        "/llms.txt": mockFetchResult(listing(["/a"]), 503),
      });
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.found).toBe("HTTP 503");
    });

    it("does not throw on an empty 200 body", async () => {
      const ctx = mockCheckContext([], {
        "/llms.txt": mockFetchResult("", 200),
      });
      ctx.fetch = fetchStub({});
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toBe("No links found");
    });
  });
});
