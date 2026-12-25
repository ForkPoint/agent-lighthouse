import { describe, it, expect, vi } from "vitest";
import { NoBrokenLinksAudit } from "./no-broken-links";
import { AuditResultSchema } from "#core/schemas";
import {
  mockCheckContext as makeContext,
  mockPageContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { FETCHER_REDIRECT_LIMIT } from "#core/scan-evidence";

vi.mock("#core/fetcher", () => ({ isSafeUrl: async () => true }));

const robotsUrl = "https://example.com/robots.txt";
function mockCheckContext(
  pages: Parameters<typeof makeContext>[0],
  rules = "User-agent: *\nAllow: /",
) {
  return makeContext(pages, {
    "/robots.txt": {
      ...mockFetchResult(rules, 200, "text/plain"),
      url: robotsUrl,
      finalUrl: robotsUrl,
    },
  });
}

function fetchStub(statusByUrl: Record<string, number>) {
  return async ({ url }: { url: string }) => {
    const r = mockFetchResult("", statusByUrl[url] ?? 200);
    r.url = url;
    r.finalUrl = url;
    return r;
  };
}

describe("NoBrokenLinksAudit", () => {
  const audit = new NoBrokenLinksAudit();

  const twoLinks =
    '<html><body><a href="/a">A</a><a href="/b">B</a></body></html>';

  it("uses the document base before testing origin and robots permission", async () => {
    const page = mockPageContext(
      "https://example.com/",
      '<base href="/en/"><a href="private">Skip</a><a href="guide#top">Guide</a>',
    );
    const other = mockPageContext(
      "https://example.com/two",
      '<base href="https://outside.test/"><a href="/elsewhere">External</a>',
    );
    const ctx = mockCheckContext(
      [page, other],
      "User-agent: *\nDisallow: /en/private",
    );
    const probe = vi.fn(fetchStub({}));
    ctx.fetch = probe;
    await audit.audit(ctx);
    expect(probe.mock.calls.map(([r]) => r.url)).toEqual([
      "https://example.com/en/guide",
    ]);
  });

  it("checks robots rules before requesting links or following redirects", async () => {
    const html = [
      "/private",
      "/%70rivate",
      "/private%2Fchild",
      "/shop?secret=yes",
      "https://other.example.com/link",
      "/open",
    ]
      .map((href) => `<a href="${href}">Details</a>`)
      .join("");
    const ctx = mockCheckContext(
      [mockPageContext("https://example.com/", html)],
      "User-agent: *\nDisallow: /private\nDisallow: /shop?secret",
    );
    const probe = vi.fn<typeof ctx.fetch>(async ({ allowRedirect }) => {
      expect(allowRedirect?.(new URL("https://example.com/private"))).toBe(
        false,
      );
      expect(allowRedirect?.(new URL("https://example.com/public"))).toBe(true);
      return mockFetchResult("", 404);
    });
    ctx.fetch = probe;
    const result = await audit.audit(ctx);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(probe.mock.calls[0]?.[0].url).toBe("https://example.com/open");
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Excluded 5");
  });

  it("fills the sample with distinct permitted links after excluded candidates", async () => {
    const links = ["private", "open"].flatMap((prefix) =>
      Array.from(
        { length: 25 },
        (_, i) => `<a href="/${prefix}/${i}">More</a>`,
      ),
    );
    const ctx = mockCheckContext(
      [mockPageContext("https://example.com/", links.join(""))],
      "User-agent: *\nDisallow: /private",
    );
    const probe = vi.fn(fetchStub({}));
    ctx.fetch = probe;
    const result = await audit.audit(ctx);
    expect(probe.mock.calls.map(([r]) => r.url)).toEqual(
      Array.from({ length: 20 }, (_, i) => `https://example.com/open/${i}`),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Excluded 25");
    expect(result.message).toContain("All 20 sampled");
  });

  it("does not pass a sample when an allowed link redirects to a blocked path", async () => {
    const ctx = mockCheckContext(
      [mockPageContext("https://example.com/", twoLinks)],
      "User-agent: *\nDisallow: /private",
    );
    ctx.fetch = async ({ url, allowRedirect }) =>
      url.endsWith("/a") &&
      !allowRedirect?.(new URL("https://example.com/private"))
        ? mockFetchResult("", 0)
        : mockFetchResult("", 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("Incomplete coverage");
  });

  it("does not probe links when robots permissions could not be read", async () => {
    const ctx = makeContext([
      mockPageContext("https://example.com/", twoLinks),
    ]);
    const probe = vi.fn(fetchStub({}));
    ctx.fetch = probe;
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.NotApplicable);
    expect(probe).not.toHaveBeenCalled();
  });

  it("allows links after an observed robots 404", async () => {
    const ctx = makeContext(
      [mockPageContext("https://example.com/", twoLinks)],
      {
        "/robots.txt": {
          ...mockFetchResult("", 404),
          url: robotsUrl,
          finalUrl: robotsUrl,
        },
      },
    );
    ctx.fetch = fetchStub({});
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
  });

  it("passes when all sampled internal links return 200", async () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", twoLinks),
    ]);
    ctx.fetch = fetchStub({});
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("return HTTP 200");
  });

  it("warns when a minority of internal links are broken", async () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", twoLinks),
    ]);
    // 1 of 2 broken -> not more than half -> warn
    ctx.fetch = fetchStub({ "https://example.com/b": 404 });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("404");
  });

  it("fails when a majority of internal links are broken", async () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", twoLinks),
    ]);
    ctx.fetch = fetchStub({
      "https://example.com/a": 404,
      "https://example.com/b": 500,
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("broken");
  });

  it("warns when there are no internal links to validate", async () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        '<html><body><a href="https://other.com/x">External</a></body></html>',
      ),
    ]);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("No internal links found");
  });

  it("fails when no pages were scanned", async () => {
    const ctx = mockCheckContext([]);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No pages scanned");
  });

  it("skips hrefs that fail URL parsing (catch branch)", async () => {
    // 'http://host name.com/' has a space in the hostname → new URL throws → catch fires
    const html =
      "<html><body>" +
      '<a href="http://host name.com/">Bad URL</a>' +
      '<a href="/good">Good</a>' +
      "</body></html>";
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html),
    ]);
    ctx.fetch = fetchStub({});
    const result = await audit.audit(ctx);
    // 'Bad URL' skipped; '/good' resolves and returns 200 → pass
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("return HTTP 200");
  });

  it("follows redirects and treats 3xx leading to 200 as healthy", async () => {
    const html =
      '<html><body><a href="/redirect-me">Redirect</a></body></html>';
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html),
    ]);
    ctx.fetch = async ({
      followRedirects,
    }: {
      url: string;
      followRedirects?: boolean;
    }) => {
      expect(followRedirects).toBe(true);
      return mockFetchResult("<html>OK</html>", 200);
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("truncates long broken link lists and conforms to AuditResultSchema", async () => {
    const links = Array.from(
      { length: 20 },
      (_, i) =>
        `<a href="/very-long-path-segment-with-query-parameters-that-keeps-going-${i}?param1=value1&param2=value2&param3=value3">Link ${i}</a>`,
    ).join("");
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        `<html><body>${links}</body></html>`,
      ),
    ]);
    ctx.fetch = fetchStub(
      Object.fromEntries(
        Array.from({ length: 20 }, (_, i) => [
          `https://example.com/very-long-path-segment-with-query-parameters-that-keeps-going-${i}?param1=value1&param2=value2&param3=value3`,
          404,
        ]),
      ),
    );
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
    expect(result.displayValue!.length).toBeLessThanOrEqual(1000);
  });
  it.each(["unsent", "timeout", "throw"])(
    "does not call %s probes broken",
    async (mode) => {
      const ctx = mockCheckContext([
        mockPageContext("https://example.com/", twoLinks),
      ]);
      ctx.fetch = async () => {
        if (mode === "throw") throw new Error("unavailable");
        return { ...mockFetchResult("", 0), error: mode };
      };
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.message).toContain("Incomplete evidence");
      expect(AuditResultSchema.safeParse(result).success).toBe(true);
    },
  );

  it("keeps actual HTTP errors and names incomplete coverage", async () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        '<a href="/ok">OK</a><a href="/gone">Gone</a><a href="/unavailable">Unknown</a>',
      ),
    ]);
    ctx.fetch = fetchStub({
      "https://example.com/gone": 410,
      "https://example.com/unavailable": 0,
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("1/2 observed");
    expect(result.message).toContain("Incomplete coverage");
    expect(result.found).toContain("410");
    expect(result.found).not.toContain("unavailable");
  });

  it("does not pass a partial sample with only good observed responses", async () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", twoLinks),
    ]);
    ctx.fetch = fetchStub({ "https://example.com/b": 0 });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("Incomplete coverage");
  });
  it.each([204, 302])(
    "reports a complete HTTP %s sample without claiming HTTP 200",
    async (status) => {
      const ctx = mockCheckContext([
        mockPageContext("https://example.com/", twoLinks),
      ]);
      ctx.fetch = fetchStub({
        "https://example.com/a": status,
        "https://example.com/b": status,
      });
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.message).toContain(`non-error HTTP responses (${status})`);
      expect(result.message).not.toContain("HTTP 200");
      expect(result.found).toContain(`HTTP ${status}`);
    },
  );
  it("uses the observed denominator for one 404 and two unavailable probes", async () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        '<a href="/a">A</a><a href="/b">B</a><a href="/c">C</a>',
      ),
    ]);
    ctx.fetch = fetchStub({
      "https://example.com/a": 404,
      "https://example.com/b": 0,
      "https://example.com/c": 0,
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.displayValue).toBe("1/1 observed broken");
    expect(result.message).toContain("Incomplete coverage");
  });

  it("keeps a confirmed redirect loop as a navigation failure", async () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        '<a href="/loop">Loop</a><a href="/unknown">Unknown</a>',
      ),
    ]);
    ctx.fetch = async ({ url }) => ({
      ...mockFetchResult("", 0),
      url,
      finalUrl: url,
      error: url.endsWith("/loop") ? "redirect-loop" : "unsent",
      ...(url.endsWith("/loop")
        ? { redirectChain: [{ status: 302, from: url, to: url }] }
        : {}),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("redirect loop");
    expect(result.found).not.toContain("unknown");
    expect(result.message).toContain("Incomplete coverage");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it.each([
    [FETCHER_REDIRECT_LIMIT, CheckStatus.Fail],
    [FETCHER_REDIRECT_LIMIT - 1, CheckStatus.Pass],
  ])(
    "judges a redirect chain of %i hops that ends on a 302 (%s)",
    async (hops, status) => {
      const ctx = mockCheckContext([
        mockPageContext("https://example.com/", '<a href="/chain">Chain</a>'),
      ]);
      ctx.fetch = async ({ url }) => ({
        ...mockFetchResult("", 302),
        url,
        finalUrl: `${url}?n=${hops}`,
        redirectChain: Array.from({ length: hops }, (_, n) => ({
          status: 302,
          from: `${url}?n=${n}`,
          to: `${url}?n=${n + 1}`,
        })),
      });
      const result = await audit.audit(ctx);
      expect(result.status).toBe(status);
      if (status === CheckStatus.Fail) {
        expect(result.found).toContain("redirect limit reached");
      }
    },
  );
});

describe("NoBrokenLinksAudit sampling and thresholds", () => {
  const audit = new NoBrokenLinksAudit();
  const page = (links: string[]) =>
    mockPageContext(
      "https://example.com/",
      `<html><body>${links.map((h) => `<a href="${h}">x</a>`).join("")}</body></html>`,
    );

  it("fails when two of three links are broken", async () => {
    const ctx = mockCheckContext([page(["/a", "/b", "/c"])]);
    ctx.fetch = fetchStub({
      "https://example.com/a": 404,
      "https://example.com/b": 410,
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("2/3 observed internal link(s)");
  });

  it("samples at most twenty distinct internal links", async () => {
    const links = Array.from({ length: 30 }, (_, i) => `/p${i}`);
    const ctx = mockCheckContext([page(links)]);
    const seen = new Set<string>();
    ctx.fetch = async ({ url }) => {
      seen.add(url);
      return { ...mockFetchResult("", 200), url, finalUrl: url };
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("All 20 sampled internal link(s)");
    expect(seen.has("https://example.com/p20")).toBe(false);
  });

  it("ignores external links, excludes a subdomain with no robots evidence, and drops fragments", async () => {
    const ctx = mockCheckContext([
      page([
        "https://other.example.net/x",
        "https://blog.example.com/post",
        "/a#top",
        "/a#bottom",
      ]),
    ]);
    const seen: string[] = [];
    ctx.fetch = async ({ url }) => {
      seen.push(url);
      return { ...mockFetchResult("", 200), url, finalUrl: url };
    };
    const result = await audit.audit(ctx);
    expect(result.found).toContain("1 link(s) checked");
    expect(result.message).toContain("Excluded 1 internal link(s)");
    expect(seen).not.toContain("https://other.example.net/x");
    expect(seen).not.toContain("https://blog.example.com/post");
  });

  it("names non-200 success statuses in the pass message", async () => {
    const ctx = mockCheckContext([page(["/a", "/b"])]);
    ctx.fetch = fetchStub({ "https://example.com/b": 204 });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("non-error HTTP responses (200, 204)");
  });

  it("does not throw on javascript: and mailto: hrefs", async () => {
    const ctx = mockCheckContext([
      page(["javascript:void(0)", "mailto:x@example.com", "tel:+100"]),
    ]);
    ctx.fetch = fetchStub({});
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("No internal links found");
  });
});
