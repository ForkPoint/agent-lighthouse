import { describe, it, expect } from "vitest";
import { NoBrokenAiEndpointsAudit } from "./no-broken-ai-endpoints";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { CheckPriority, CheckStatus } from "#core/types";

// NOTE: The audit calls isSafeUrl() (which runs dns.lookup) before fetching.
// We use literal public IP hosts so dns.lookup resolves locally without a
// network round-trip, keeping these tests deterministic and offline-safe.
const OK_URL = "http://8.8.8.8/ok";
const BROKEN_URL = "http://8.8.8.8/broken";

describe("NoBrokenAiEndpointsAudit", () => {
  const audit = new NoBrokenAiEndpointsAudit();

  it("is not applicable when no AI file is published", async () => {
    const ctx = mockCheckContext([], {});
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No ai-catalog.json, llms.txt");
  });

  // A homepage redirect answers /llms.txt with HTML. Its links are the
  // homepage's, not AI endpoints, and checking them passed the site.
  it("does not read links out of an HTML page at /llms.txt", async () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(
        `<!DOCTYPE html><html><body><a href="${OK_URL}">x</a></body></html>`,
        200,
        "text/html",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("warns when an AI file is published but lists no URLs", async () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult("# Site\n\nNo links here.", 200),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("No AI endpoint URLs found");
  });

  it("passes when all URLs in llms.txt are reachable", async () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(`# Links\n${OK_URL}\n`, 200, "text/plain"),
    });
    ctx.fetch = async (opts) =>
      mockFetchResult("", opts.url.includes("/broken") ? 404 : 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("reachable");
  });

  it("fails when all URLs are broken", async () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(`${BROKEN_URL}\n`, 200, "text/plain"),
    });
    ctx.fetch = async () => mockFetchResult("", 404);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("broken or unreachable");
    expect(result.message).toContain("404");
  });

  it("warns when some URLs are broken and some are valid", async () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(
        `${OK_URL}\n${BROKEN_URL}\n`,
        200,
        "text/plain",
      ),
    });
    ctx.fetch = async (opts) =>
      mockFetchResult("", opts.url.includes("/broken") ? 404 : 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("broken or unreachable");
  });

  it("collects URLs from ai-catalog.json services", async () => {
    const catalog = JSON.stringify({ services: [{ url: OK_URL }] });
    const ctx = mockCheckContext([], {
      "/.well-known/ai-catalog.json": mockFetchResult(
        catalog,
        200,
        "application/json",
      ),
    });
    ctx.fetch = async () => mockFetchResult("", 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("reachable");
  });

  it("collects URLs from navigation.json objects", async () => {
    const nav = JSON.stringify({ url: OK_URL, nested: { href: OK_URL } });
    const ctx = mockCheckContext([], {
      "/navigation.json": mockFetchResult(nav, 200, "application/json"),
    });
    ctx.fetch = async () => mockFetchResult("", 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("collects URLs from navigation.json arrays", async () => {
    const nav = JSON.stringify([{ url: OK_URL }, { href: OK_URL }]);
    const ctx = mockCheckContext([], {
      "/navigation.json": mockFetchResult(nav, 200, "application/json"),
    });
    ctx.fetch = async () => mockFetchResult("", 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("collects markdown-format links from llms.txt", async () => {
    const body = `# AI Endpoints\n- [Page](${OK_URL})\n`;
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(body, 200, "text/plain"),
    });
    ctx.fetch = async () => mockFetchResult("", 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("skips ai-catalog.json when services property is falsy", async () => {
    // Covers `catalog.services && Array.isArray(...)` false branch (line 39)
    const catalog = JSON.stringify({ services: null });
    const ctx = mockCheckContext([], {
      "/.well-known/ai-catalog.json": mockFetchResult(
        catalog,
        200,
        "application/json",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("No AI endpoint URLs found");
  });

  it("skips services without a url property in ai-catalog.json", async () => {
    // Covers `if (service.url)` false branch (line 41): service exists but has no url
    const catalog = JSON.stringify({
      services: [{ name: "no-url" }, { url: OK_URL }],
    });
    const ctx = mockCheckContext([], {
      "/.well-known/ai-catalog.json": mockFetchResult(
        catalog,
        200,
        "application/json",
      ),
    });
    ctx.fetch = async () => mockFetchResult("", 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("reachable");
  });

  it("resolves relative service URLs from ai-catalog.json using baseUrl", async () => {
    // Covers the ternary false branch on line 47: relative URL → `${ctx.baseUrl}${value}`
    // Override baseUrl to an IP so the resolved URL stays network-safe (no real DNS)
    const catalog = JSON.stringify({ services: [{ url: "/api/v1" }] });
    const ctx = mockCheckContext([], {
      "/.well-known/ai-catalog.json": mockFetchResult(
        catalog,
        200,
        "application/json",
      ),
    });
    ctx.baseUrl = "http://8.8.8.8";
    ctx.fetch = async () => mockFetchResult("", 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("reachable");
  });

  it("handles llms.txt with no bare URLs (only text)", async () => {
    // Covers `if (matches)` false branch (line 65) when body has no http:// URLs
    const nav = JSON.stringify({ url: OK_URL });
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(
        "# AI files\n- See navigation.json for details\n",
        200,
        "text/plain",
      ),
      "/navigation.json": mockFetchResult(nav, 200, "application/json"),
    });
    ctx.fetch = async () => mockFetchResult("", 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("handles nav.json with null and relative URL values", async () => {
    // null value → covers else-if(obj && …) false branch (line 81, obj is null)
    // relative URL → covers ternary false branch on line 84 (not startsWith http)
    // Override baseUrl to an IP so the resolved relative URL stays network-safe
    const nav = JSON.stringify({
      url: "/relative-page",
      link: null,
      count: 42,
    });
    const ctx = mockCheckContext([], {
      "/navigation.json": mockFetchResult(nav, 200, "application/json"),
    });
    ctx.baseUrl = "http://8.8.8.8";
    ctx.fetch = async () => mockFetchResult("", 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("reachable");
  });

  it("declines to certify a list whose every URL the safe-URL check refused", async () => {
    // localhost is explicitly blocked by isSafeUrl without DNS lookup → false branch covered
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult("http://localhost/api\n", 200, "text/plain"),
    });
    // No ctx.fetch needed — isSafeUrl filters out localhost before any fetch
    const result = await audit.audit(ctx);
    // The audit used to answer "All 0 AI endpoint URL(s) are reachable" here: a
    // pass for a census of nothing. One URL was listed and none was requested,
    // so the honest verdict names that.
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("none of them could be requested");
    expect(result.found).toContain("0 reachable to check");
  });

  it("counts fetch errors as broken (status 0)", async () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(`${BROKEN_URL}\n`, 200, "text/plain"),
    });
    ctx.fetch = async () => {
      throw new Error("network error");
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("Broken: 1");
  });
});

describe("NoBrokenAiEndpointsAudit caps and parsing", () => {
  const audit = new NoBrokenAiEndpointsAudit();

  it("checks at most the first twenty URLs", async () => {
    const lines = Array.from({ length: 25 }, (_, i) => `http://8.8.8.8/p${i}`);
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(lines.join("\n"), 200, "text/plain"),
    });
    const seen = new Set<string>();
    ctx.fetch = async (opts) => {
      seen.add(opts.url);
      return mockFetchResult("", 200);
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toBe("All 20 AI endpoint URL(s) are reachable.");
    expect(seen.has("http://8.8.8.8/p19")).toBe(true);
    expect(seen.has("http://8.8.8.8/p20")).toBe(false);
  });

  it("strips trailing punctuation from a bare URL in llms.txt", async () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(
        `See ${OK_URL}. Also \`${OK_URL}\`, and (${OK_URL}).`,
        200,
        "text/plain",
      ),
    });
    const seen: string[] = [];
    ctx.fetch = async (opts) => {
      seen.push(opts.url);
      return mockFetchResult("", 200);
    };
    const result = await audit.audit(ctx);
    expect(result.message).toBe("All 1 AI endpoint URL(s) are reachable.");
    expect(new Set(seen)).toEqual(new Set([OK_URL]));
  });

  it("counts a 3xx answer as reachable", async () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(OK_URL, 200, "text/plain"),
    });
    ctx.fetch = async () => mockFetchResult("", 301);
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
  });

  it("skips an ai-catalog.json that is not valid JSON", async () => {
    const ctx = mockCheckContext([], {
      "/.well-known/ai-catalog.json": mockFetchResult(
        "{ not json",
        200,
        "application/json",
      ),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("No URLs to validate");
  });

  it("skips a navigation.json that is not valid JSON", async () => {
    const ctx = mockCheckContext([], {
      "/navigation.json": mockFetchResult("[[[", 200, "application/json"),
    });
    expect((await audit.audit(ctx)).found).toBe("No URLs to validate");
  });

  it("names at most five broken URLs", async () => {
    const lines = Array.from({ length: 7 }, (_, i) => `http://8.8.8.8/b${i}`);
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(lines.join("\n"), 200, "text/plain"),
    });
    ctx.fetch = async () => mockFetchResult("", 500);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("7 of 7");
    expect(result.message).toContain("http://8.8.8.8/b4 (500)");
    expect(result.message).not.toContain("http://8.8.8.8/b5");
    expect(result.priority).toBe(CheckPriority.High);
  });
});

describe("an endpoint that answers HTTP 406", () => {
  it("is live: it only refuses the media type a plain GET asks for", async () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(`${OK_URL}\n`, 200, "text/plain"),
    });
    ctx.fetch = async () => mockFetchResult("", 406);
    const result = await new NoBrokenAiEndpointsAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });
});
