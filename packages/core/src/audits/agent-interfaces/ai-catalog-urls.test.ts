import { describe, it, expect, vi } from "vitest";
import { AiCatalogUrlsAudit } from "./ai-catalog-urls";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import type { FetchResult } from "#core/fetcher";
import { CheckStatus } from "#core/types";

// isSafeUrl does a real DNS lookup before the audit probes a site-controlled
// URL. Stub it with an offline stand-in that still refuses loopback, private
// ranges and non-HTTP schemes, so the refusal test proves the gate not the mock.
vi.mock("#core/fetcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#core/fetcher")>();
  return {
    ...actual,
    isSafeUrl: async (url: string) => {
      try {
        const { protocol, hostname } = new URL(url);
        if (protocol !== "http:" && protocol !== "https:") return false;
        return !/^(localhost$|127\.|\[?::1\]?$|10\.|192\.168\.)/.test(hostname);
      } catch {
        return false;
      }
    },
  };
});

function entry(over: Record<string, unknown>): Record<string, unknown> {
  return {
    identifier: "urn:air:example.com:server:s",
    displayName: "Service",
    type: "application/mcp-server-card+json",
    ...over,
  };
}

function manifest(entries: Record<string, unknown>[]): string {
  return JSON.stringify({
    specVersion: "1.0",
    host: { displayName: "Example" },
    entries,
  });
}

function ctxWith(entries: Record<string, unknown>[]) {
  return mockCheckContext([], {
    "/.well-known/ai-catalog.json": mockFetchResult(
      manifest(entries),
      200,
      "application/ai-catalog+json",
    ),
  });
}

function responder(byUrl: (url: string) => number) {
  return async ({ url }: { url: string }): Promise<FetchResult> => {
    const r = mockFetchResult("", byUrl(url));
    r.url = url;
    return r;
  };
}

describe("AiCatalogUrlsAudit", () => {
  const audit = new AiCatalogUrlsAudit();

  it("passes when every entry url is reachable", async () => {
    const ctx = ctxWith([
      entry({ url: "https://example.com/a" }),
      entry({ url: "https://example.com/b" }),
    ]);
    ctx.fetch = responder(() => 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("2/2");
  });

  it("skips entries that embed the artifact inline instead of linking it", async () => {
    const ctx = ctxWith([
      entry({ url: "https://example.com/a" }),
      entry({ displayName: "Inline", data: { name: "inline-card" } }),
    ]);
    ctx.fetch = responder(() => 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("1/1");
    expect(result.message).toContain("inline");
  });

  // ── auth-gated and method-restricted endpoints are reachable, not broken ──

  it.each([301, 302, 401, 403, 405, 204])(
    "treats HTTP %i as reachable",
    async (status) => {
      const ctx = ctxWith([entry({ url: "https://example.com/a" })]);
      ctx.fetch = responder(() => status);
      expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
    },
  );

  it.each([404, 410, 500, 0])("treats HTTP %i as broken", async (status) => {
    const ctx = ctxWith([entry({ url: "https://example.com/a" })]);
    ctx.fetch = responder(() => status);
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Fail);
  });

  it("warns when only some entry urls are reachable", async () => {
    const ctx = ctxWith([
      entry({ url: "https://example.com/ok" }),
      entry({ url: "https://example.com/gone" }),
    ]);
    ctx.fetch = responder((url) => (url.includes("/ok") ? 200 : 404));
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("1/2");
  });

  it("counts a thrown fetch as unreachable", async () => {
    const ctx = ctxWith([entry({ url: "https://example.com/a" })]);
    ctx.fetch = async () => {
      throw new Error("network error");
    };
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Fail);
  });

  it("resolves a relative entry url against the site base url", async () => {
    const ctx = ctxWith([entry({ url: "/api/search" })]);
    const seen: string[] = [];
    ctx.fetch = async ({ url }) => {
      seen.push(url);
      return mockFetchResult("", 200);
    };
    const result = await audit.audit(ctx);
    expect(seen).toEqual(["https://example.com/api/search"]);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("refuses to probe an unsafe url and never fetches it", async () => {
    const ctx = ctxWith([entry({ url: "http://127.0.0.1:8080/admin" })]);
    const seen: string[] = [];
    ctx.fetch = async ({ url }) => {
      seen.push(url);
      return mockFetchResult("", 200);
    };
    const result = await audit.audit(ctx);
    expect(seen).toEqual([]);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("not safe to probe");
  });

  it("caps how many probes run at once", async () => {
    const entries = Array.from({ length: 12 }, (_, i) =>
      entry({ url: `https://example.com/e${i}` }),
    );
    const ctx = ctxWith(entries);
    let inFlight = 0;
    let peak = 0;
    ctx.fetch = async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight -= 1;
      return mockFetchResult("", 200);
    };
    await audit.audit(ctx);
    expect(peak).toBeLessThanOrEqual(5);
  });

  it("bounds the list of broken urls in the message", async () => {
    const entries = Array.from({ length: 30 }, (_, i) =>
      entry({ url: `https://example.com/very/long/broken/path/number/${i}` }),
    );
    const ctx = ctxWith(entries);
    ctx.fetch = responder(() => 404);
    const result = await audit.audit(ctx);
    expect((result.message ?? "").length).toBeLessThan(600);
    expect(result.message).toContain("more");
  });

  // ── no second zero for a file ai-catalog-exists already scores ──

  it("is not applicable when no manifest is served", async () => {
    expect((await audit.audit(mockCheckContext([], {}))).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("is not applicable when the served file is not an ARD manifest", async () => {
    const ctx = mockCheckContext([], {
      "/.well-known/ai-catalog.json": mockFetchResult(
        JSON.stringify({ services: [{ url: "https://example.com/a" }] }),
        200,
        "application/json",
      ),
    });
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.NotApplicable);
  });

  it("is not applicable when every entry is inline and there is nothing to probe", async () => {
    const ctx = ctxWith([entry({ data: { name: "inline" } })]);
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.NotApplicable);
  });

  it("counts several inline entries in the plural when nothing is linked", async () => {
    const ctx = ctxWith([
      entry({ data: { name: "a" } }),
      entry({ data: { name: "b" } }),
    ]);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toBe(
      "All 2 catalog entries embed their artifact inline, so there is no url to dereference.",
    );
    expect(result.found).toBe("0 linked entries (2 inline)");
  });

  it("is not applicable when no entry carries a url or inline data", async () => {
    const result = await audit.audit(ctxWith([entry({})]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toBe(
      "No catalog entry carries a url to dereference.",
    );
  });

  it("names several skipped inline entries in the plural", async () => {
    const ctx = ctxWith([
      entry({ url: "https://example.com/a" }),
      entry({ data: { name: "b" } }),
      entry({ data: { name: "c" } }),
    ]);
    ctx.fetch = responder(() => 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toBe(
      "All 1 catalog entry url(s) resolve to a live endpoint; 2 inline entries were skipped.",
    );
    expect(result.found).toBe(
      "1/1 entry urls reachable; 2 inline entries skipped",
    );
  });

  it("refuses an entry url that cannot be parsed, without fetching it", async () => {
    const ctx = ctxWith([entry({ url: "http://[bad" })]);
    const seen: string[] = [];
    ctx.fetch = async ({ url }) => {
      seen.push(url);
      return mockFetchResult("", 200);
    };
    const result = await audit.audit(ctx);
    expect(seen).toEqual([]);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Service (refused)");
  });

  it("ships guidance about entries[].url, not a services array", () => {
    const code = AiCatalogUrlsAudit.meta.guidance?.code ?? "";
    expect(code).toContain("entries");
    expect(code).not.toContain("services");
  });

  // ── evidence and test pass 2026-12-24 ──

  it.each([
    [199, CheckStatus.Fail],
    [200, CheckStatus.Pass],
    [399, CheckStatus.Pass],
    [400, CheckStatus.Fail],
    [402, CheckStatus.Fail],
    [406, CheckStatus.Pass],
    [429, CheckStatus.Pass],
  ])(
    "reads HTTP %i at the reachability boundary as %s",
    async (status, want) => {
      const ctx = ctxWith([entry({ url: "https://example.com/a" })]);
      ctx.fetch = responder(() => status);
      expect((await audit.audit(ctx)).status).toBe(want);
    },
  );

  it("names exactly three broken entries without a remainder, and counts a fourth", async () => {
    const named = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        entry({ displayName: `E${i}`, url: `https://example.com/e${i}` }),
      );
    const three = ctxWith(named(3));
    three.fetch = responder(() => 404);
    const r3 = await audit.audit(three);
    expect(r3.message).toContain("E2 (HTTP 404).");
    expect(r3.message).not.toContain("more");
    const four = ctxWith(named(4));
    four.fetch = responder(() => 404);
    const r4 = await audit.audit(four);
    expect(r4.message).toContain(", and 1 more.");
    expect(r4.message).not.toContain("E3");
  });

  it('labels a transport failure "unreachable" in the message', async () => {
    const ctx = ctxWith([
      entry({ displayName: "Down", url: "https://example.com/a" }),
    ]);
    ctx.fetch = responder(() => 0);
    const result = await audit.audit(ctx);
    expect(result.message).toContain("Down (unreachable)");
    expect(result.message).not.toContain("not safe to probe");
  });

  it("refuses a non-HTTP scheme and keeps live entries as a warning", async () => {
    const ctx = ctxWith([
      entry({ displayName: "Live", url: "https://example.com/a" }),
      entry({ displayName: "Ftp", url: "ftp://example.com/card.json" }),
    ]);
    ctx.fetch = responder(() => 200);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Ftp (refused)");
    expect(result.message).toContain("not safe to probe");
    expect(result.found).toBe("1/2 entry urls reachable");
  });

  it("probes an entry that carries both url and data", async () => {
    const ctx = ctxWith([
      entry({ url: "https://example.com/a", data: { inline: true } }),
    ]);
    const seen: string[] = [];
    ctx.fetch = async ({ url }) => {
      seen.push(url);
      return mockFetchResult("", 404);
    };
    const result = await audit.audit(ctx);
    expect(seen).toEqual(["https://example.com/a"]);
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("uses singular wording for one skipped inline entry on a pass", async () => {
    const ctx = ctxWith([
      entry({ url: "https://example.com/a" }),
      entry({ data: "# inline" }),
    ]);
    ctx.fetch = responder(() => 200);
    const result = await audit.audit(ctx);
    expect(result.message).toContain("1 inline entry was skipped");
    expect(result.found).toBe(
      "1/1 entry urls reachable; 1 inline entry skipped",
    );
  });

  it("probes every one of two hundred linked entries, with no cap", async () => {
    const entries = Array.from({ length: 200 }, (_, i) =>
      entry({ url: `https://example.com/e${i}` }),
    );
    const ctx = ctxWith(entries);
    let calls = 0;
    ctx.fetch = async () => {
      calls += 1;
      return mockFetchResult("", 200);
    };
    const result = await audit.audit(ctx);
    expect(calls).toBe(200);
    expect(result.found).toBe("200/200 entry urls reachable");
  });

  it("is not applicable on an invalid JSON manifest, without probing", async () => {
    const ctx = mockCheckContext([], {
      "/.well-known/ai-catalog.json": mockFetchResult(
        "{ not json",
        200,
        "application/json",
      ),
    });
    let calls = 0;
    ctx.fetch = async () => {
      calls += 1;
      return mockFetchResult("", 200);
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("is not a valid ARD manifest");
    expect(calls).toBe(0);
  });
});
