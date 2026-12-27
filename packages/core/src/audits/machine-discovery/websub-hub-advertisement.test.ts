import { describe, it, expect, vi } from "vitest";
import { WebsubHubAdvertisementAudit } from "./websub-hub-advertisement";
import {
  mockPageContext,
  mockCheckContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import type { AuditResult } from "#core/types";
import { AuditResultSchema } from "#core/schemas";
import {
  AuditTier,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
  HttpMethod,
} from "#core/types";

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

const strings = (result: AuditResult, key: string): string[] =>
  (result.details?.[key] ?? []) as string[];

interface Site {
  /** Links inside the feed document, as raw XML. */
  documentLinks?: string;
  /** The feed's `Link:` response header. */
  linkHeader?: string;
  /** Status the hub HEAD answers. */
  hubStatus?: number;
  /** The fetcher's error text on the hub answer, as on a status-0 result. */
  hubError?: string;
  /** The hub HEAD throws instead of answering. */
  hubThrows?: boolean;
  /** A whole feed document, replacing the default Atom feed. */
  feedXml?: string;
  /** Extra markup inside the default feed's first entry. */
  entryLinks?: string;
}

const FEED_URL = "https://example.com/feed.xml";

function run(site: Site) {
  const audit = new WebsubHubAdvertisementAudit();
  const html =
    '<html><head><link rel="alternate" type="application/atom+xml" href="/feed.xml"></head><body><p>Home.</p></body></html>';
  const feed =
    site.feedXml ??
    `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Blog</title>${
      site.documentLinks ?? ""
    }<entry><id>https://example.com/a</id><title>A</title><updated>2026-08-20T10:00:00Z</updated><link href="https://example.com/a"/>${
      site.entryLinks ?? ""
    }<summary>S.</summary></entry></feed>`;

  const ctx = mockCheckContext([mockPageContext("https://example.com/", html)]);
  const requests: FetchOptions[] = [];

  ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
    requests.push(o);
    if (o.url === FEED_URL) {
      const result = mockFetchResult(feed, 200, "application/atom+xml");
      result.url = FEED_URL;
      result.finalUrl = FEED_URL;
      if (site.linkHeader !== undefined)
        result.headers["link"] = site.linkHeader;
      return result;
    }
    if (new URL(o.url).pathname === "/feed")
      return mockFetchResult("", 404, "text/plain");
    if (site.hubThrows) throw new Error("ECONNREFUSED");
    const hub = mockFetchResult("", site.hubStatus ?? 200, "text/plain");
    if (site.hubError !== undefined) hub.error = site.hubError;
    return hub;
  };

  return { result: audit.audit(ctx), requests };
}

const SELF_AND_HUB =
  '<link rel="self" href="https://example.com/feed.xml"/><link rel="hub" href="https://hub.example.net/"/>';

describe("WebsubHubAdvertisementAudit", () => {
  const audit = new WebsubHubAdvertisementAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("passes a feed with one canonical self link and a live hub", async () => {
    const { result } = run({ documentLinks: SELF_AND_HUB });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["feedsWithHub"]).toBe(1);
    expect(r.details?.["feedsWithValidSelf"]).toBe(1);
  });

  /** An RSS 2.0 feed whose channel carries `links`, with `ns` declared. */
  const rss = (ns: string, links: string) =>
    `<?xml version="1.0"?><rss version="2.0" ${ns}><channel><title>Blog</title><link>https://example.com/</link>${links}<item><title>A</title><link>https://example.com/a</link><guid>https://example.com/a</guid></item></channel></rss>`;

  // RSS carries its WebSub links as namespace-qualified Atom elements.
  it("reads atom:link self and hub links inside an RSS channel", async () => {
    const { result } = run({
      feedXml: rss(
        'xmlns:atom="http://www.w3.org/2005/Atom"',
        '<atom:link href="https://example.com/feed.xml" rel="self" type="application/rss+xml"/><atom:link rel="hub" href="https://hub.example.net/"/>',
      ),
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["feedsWithValidSelf"]).toBe(1);
  });

  it("reads a link under any prefix bound to the Atom namespace", async () => {
    const { result } = run({
      feedXml: rss(
        'xmlns:a10="http://www.w3.org/2005/Atom"',
        '<a10:link href="https://example.com/feed.xml" rel="self"/><a10:link rel="hub" href="https://hub.example.net/"/>',
      ),
    });
    expect((await result).status).toBe(CheckStatus.Pass);
  });

  it("ignores a link element under a prefix bound to another namespace", async () => {
    const { result } = run({
      feedXml: rss(
        'xmlns:x="https://example.org/not-atom"',
        '<x:link href="https://example.com/feed.xml" rel="self"/><atom:link rel="hub" href="https://hub.example.net/"/>',
      ).replace("<rss ", '<rss xmlns:atom="http://www.w3.org/2005/Atom" '),
    });
    const r = await result;
    expect(strings(r, "observations").join(" ")).toContain("no rel=self");
  });

  // An entry's own self link names the entry, not the feed.
  it("does not count an entry-level self link as a second feed self link", async () => {
    const { result } = run({
      documentLinks: SELF_AND_HUB,
      entryLinks: '<link rel="self" href="https://example.com/a.xml"/>',
    });
    expect((await result).status).toBe(CheckStatus.Pass);
  });

  // The spec gives the response headers discovery precedence over the document.
  it("reads the Link response headers before the document", async () => {
    const { result } = run({
      documentLinks: '<link rel="self" href="https://example.com/wrong.xml"/>',
      linkHeader:
        '<https://example.com/feed.xml>; rel="self", <https://hub.example.net/>; rel="hub"',
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["linksFromHeader"]).toBe(true);
  });

  // The W3C Recommendation sets no absolute-URL rule, and its own
  // content-negotiation examples send `Link: </feed.json>; rel="self"`. A
  // relative self resolves against the feed URL like any other link.
  it("accepts a relative self link in the document", async () => {
    const { result } = run({
      documentLinks:
        '<link rel="self" href="/feed.xml"/><link rel="hub" href="https://hub.example.net/"/>',
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["feedsWithValidSelf"]).toBe(1);
    expect(strings(r, "observations")).toEqual([]);
  });

  it("accepts a relative self link in the Link header", async () => {
    const { result } = run({
      linkHeader:
        '</feed.xml>; rel="self", <https://hub.example.net/>; rel="hub"',
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["feedsWithValidSelf"]).toBe(1);
  });

  it("reports a self link that does not resolve to an http(s) URL", async () => {
    const { result } = run({
      documentLinks:
        '<link rel="self" href="ftp://example.com/feed.xml"/><link rel="hub" href="https://hub.example.net/"/>',
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "observations").join(" ")).toContain(
      "does not resolve to an http(s) URL",
    );
    expect(r.details?.["feedsWithValidSelf"]).toBe(0);
  });

  // The Recommendation: the topic is the self URL, "which may be different
  // from the URL that was used to make the discovery request".
  it("accepts a self link that differs from the fetch URL", async () => {
    const { result } = run({
      documentLinks:
        '<link rel="self" href="https://example.com/other.xml"/><link rel="hub" href="https://hub.example.net/"/>',
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["feedsWithValidSelf"]).toBe(1);
  });

  it("accepts an http self link on an https feed", async () => {
    const { result } = run({
      documentLinks:
        '<link rel="self" href="http://example.com/feed.xml"/><link rel="hub" href="https://hub.example.net/"/>',
    });
    expect((await result).status).toBe(CheckStatus.Pass);
  });

  it("reports more than one self link", async () => {
    const { result } = run({
      documentLinks:
        '<link rel="self" href="https://example.com/feed.xml"/><link rel="self" href="https://example.com/feed.xml"/><link rel="hub" href="https://hub.example.net/"/>',
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "observations").join(" ")).toContain("exactly one");
  });

  // WebSub does not require an HTTPS hub, and http hubs are common.
  it("accepts an absolute http hub URL", async () => {
    const { result } = run({
      documentLinks:
        '<link rel="self" href="https://example.com/feed.xml"/><link rel="hub" href="http://hub.example.net/"/>',
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
  });

  // Same rule for the hub: a relative href resolves against the feed URL,
  // and the resolved hub is the one probed.
  it("resolves a relative hub URL against the feed and probes it", async () => {
    const { result, requests } = run({
      documentLinks:
        '<link rel="self" href="https://example.com/feed.xml"/><link rel="hub" href="/hub"/>',
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(requests.map((o) => o.url)).toContain("https://example.com/hub");
  });

  it("reports a hub URL that does not resolve to an http(s) URL", async () => {
    const { result } = run({
      documentLinks:
        '<link rel="self" href="https://example.com/feed.xml"/><link rel="hub" href="mailto:hub@example.net"/>',
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "observations").join(" ")).toContain(
      "does not resolve to an http(s) URL",
    );
  });

  // A WAF or bot challenge in front of the hub refuses the scanner's HEAD;
  // the hub is there, so the push path is not "unreachable".
  it("accepts a hub that refuses the probe with 401, 403 or 429", async () => {
    for (const hubStatus of [401, 403, 429]) {
      const { result } = run({ documentLinks: SELF_AND_HUB, hubStatus });
      const r = await result;
      expect(r.status, String(hubStatus)).toBe(CheckStatus.Pass);
      expect(strings(r, "hubProbes").join(" ")).toContain(String(hubStatus));
    }
  });

  it("reports a hub that answers 404", async () => {
    const { result } = run({ documentLinks: SELF_AND_HUB, hubStatus: 404 });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "observations").join(" ")).toContain("not reachable");
  });

  it("accepts 405 from a hub that refuses a bare HEAD", async () => {
    const { result } = run({ documentLinks: SELF_AND_HUB, hubStatus: 405 });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(strings(r, "hubProbes").join(" ")).toContain("405");
  });

  it("reports a hub that answers 500", async () => {
    const { result } = run({ documentLinks: SELF_AND_HUB, hubStatus: 500 });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "observations").join(" ")).toContain("not reachable");
  });

  it("names the fetcher's error beside a hub that did not answer", async () => {
    const { result } = run({
      documentLinks: SELF_AND_HUB,
      hubStatus: 0,
      hubError: "ETIMEDOUT",
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(r.message).toBe(
      "https://example.com/feed.xml: hub https://hub.example.net/ failed before any HTTP response (ETIMEDOUT), so the push path is advertised but not reachable",
    );
  });

  it("reports a hub whose HEAD gets no response at all", async () => {
    const { result } = run({ documentLinks: SELF_AND_HUB, hubThrows: true });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "observations")).toContain(
      "https://example.com/feed.xml: hub https://hub.example.net/ answered with no response",
    );
    expect(strings(r, "hubProbes")).toEqual([]);
  });

  it("does not probe a hub on a private address", async () => {
    const { result, requests } = run({
      documentLinks:
        '<link rel="self" href="https://example.com/feed.xml"/><link rel="hub" href="http://10.0.0.5/hub"/>',
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(requests.some((o) => o.url.includes("10.0.0.5"))).toBe(false);
    expect(strings(r, "observations").join(" ")).toContain(
      "hub http://10.0.0.5/hub did not pass the address check, so it was not probed",
    );
  });

  it("probes the hub with a HEAD and never subscribes", async () => {
    const { result, requests } = run({ documentLinks: SELF_AND_HUB });
    await result;
    const hub = requests.filter((o) =>
      o.url.startsWith("https://hub.example.net"),
    );
    expect(hub).toHaveLength(1);
    expect(hub[0]!.method).toBe("HEAD");
    expect(
      requests.every(
        (o) =>
          o.method === undefined ||
          o.method === HttpMethod.Head ||
          o.method === "GET",
      ),
    ).toBe(true);
  });

  // Absent artifact, absent verdict: Google documents WebSub as optional
  // ("you can use WebSub"), so a feed with no hub has nothing to judge.
  it("is notApplicable when no feed advertises a hub", async () => {
    const { result } = run({
      documentLinks: '<link rel="self" href="https://example.com/feed.xml"/>',
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.NotApplicable);
    expect(r.message).toContain("no WebSub hub");
  });

  it("is scored at grade B and never returns fail", async () => {
    const { meta } = WebsubHubAdvertisementAudit;
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.weight).toBe(0.6);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Ternary);
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);

    const cases: Site[] = [
      {},
      { documentLinks: SELF_AND_HUB },
      { documentLinks: SELF_AND_HUB, hubStatus: 500 },
      { documentLinks: '<link rel="hub" href="/relative"/>' },
    ];
    for (const site of cases) {
      const r = await run(site).result;
      expect(r.status, JSON.stringify(site)).not.toBe(CheckStatus.Fail);
    }
  });
});

describe("WebsubHubAdvertisementAudit branches and details", () => {
  it("warns on a hub with no rel=self", async () => {
    const r = await run({
      documentLinks: '<link rel="hub" href="https://hub.example.net/"/>',
    }).result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(r.message).toContain("no rel=self, so a hub cannot verify");
    expect(r.details?.["feedsWithValidSelf"]).toBe(0);
  });

  it("probes at most two hubs per feed", async () => {
    const hubs = [1, 2, 3]
      .map((n) => `<link rel="hub" href="https://hub${n}.example.net/"/>`)
      .join("");
    const { result, requests } = run({
      documentLinks: `<link rel="self" href="https://example.com/feed.xml"/>${hubs}`,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    const probed = requests.filter((o) => o.url.includes("hub"));
    expect(probed.map((o) => o.url)).toEqual([
      "https://hub1.example.net/",
      "https://hub2.example.net/",
    ]);
  });

  it("accepts a 2xx other than 200 from the hub, and counts 399 as dead", async () => {
    const ok = await run({ documentLinks: SELF_AND_HUB, hubStatus: 204 })
      .result;
    expect(ok.status).toBe(CheckStatus.Pass);
    const dead = await run({ documentLinks: SELF_AND_HUB, hubStatus: 302 })
      .result;
    expect(dead.status).toBe(CheckStatus.Warn);
    expect(dead.message).toContain("answered HTTP 302");
  });

  it("parses through the result schema on pass and warn", async () => {
    for (const site of [
      { documentLinks: SELF_AND_HUB },
      { documentLinks: SELF_AND_HUB, hubStatus: 500 },
    ]) {
      const r = await run(site).result;
      const parsed = AuditResultSchema.parse(r);
      expect(parsed.details?.["observations"]).toEqual(
        strings(r, "observations"),
      );
    }
  });

  it("does not throw on a malformed feed document that names a hub", async () => {
    const r = await run({
      feedXml:
        '<feed xmlns="http://www.w3.org/2005/Atom"><link rel="hub" href="https://hub.example.net/"><entry>',
    }).result;
    expect(r).toBeDefined();
  });
});
