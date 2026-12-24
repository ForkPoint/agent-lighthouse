import { describe, it, expect, vi } from "vitest";
import {
  TrustTxtReciprocityCoherenceAudit,
  parseTrustTxt,
} from "./trust-txt-reciprocity-coherence";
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
} from "#core/types";

vi.mock("#core/fetcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#core/fetcher")>();
  return {
    ...actual,
    isSafeUrl: async (url: string) => {
      try {
        const { protocol, hostname } = new URL(url);
        return (
          (protocol === "https:" || protocol === "http:") &&
          !/^(localhost|127\.)/.test(hostname)
        );
      } catch {
        return false;
      }
    },
  };
});

const strings = (result: AuditResult, key: string): string[] =>
  (result.details?.[key] ?? []) as string[];

interface Site {
  /** The audited site's own trust.txt, or undefined for none. */
  trustTxt?: string;
  /** Other domains' trust.txt bodies, keyed by host. */
  others?: Record<string, string | number>;
  robotsTxt?: string;
  /** Hosts whose fetch throws, as a refused connection does. */
  unreachable?: string[];
}

function run(site: Site) {
  const audit = new TrustTxtReciprocityCoherenceAudit();
  const rootFiles: Record<string, FetchResult> = {};
  if (site.robotsTxt !== undefined) {
    rootFiles["/robots.txt"] = mockFetchResult(
      site.robotsTxt,
      200,
      "text/plain",
    );
  }
  const ctx = mockCheckContext(
    [
      mockPageContext(
        "https://example.com/",
        "<html><body><p>Hi.</p></body></html>",
      ),
    ],
    rootFiles,
  );
  const requests: FetchOptions[] = [];

  ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
    requests.push(o);
    const url = new URL(o.url);
    if (site.unreachable?.includes(url.host)) throw new Error("ECONNREFUSED");
    if (url.host === "example.com") {
      return url.pathname === "/trust.txt" && site.trustTxt !== undefined
        ? mockFetchResult(site.trustTxt, 200, "text/plain")
        : mockFetchResult("", 404, "text/plain");
    }
    const other = site.others?.[url.host];
    if (other === undefined) return mockFetchResult("", 404, "text/plain");
    if (typeof other === "number")
      return mockFetchResult("", other, "text/plain");
    return mockFetchResult(other, 200, "text/plain");
  };

  return { result: audit.audit(ctx), requests };
}

describe("TrustTxtReciprocityCoherenceAudit", () => {
  const audit = new TrustTxtReciprocityCoherenceAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when the site publishes no trust.txt", async () => {
    const { result } = run({});
    expect((await result).status).toBe(CheckStatus.NotApplicable);
  });

  // A site that redirects unknown paths to its homepage answers /trust.txt
  // with HTML. Read as trust.txt, `<html lang` became an attribute.
  it("is notApplicable when /trust.txt answers with an HTML page", async () => {
    const { result } = run({
      trustTxt:
        '<!DOCTYPE html>\n<html lang="fr"><head><title>Home</title></head><body>Shop</body></html>',
    });
    expect((await result).status).toBe(CheckStatus.NotApplicable);
  });

  describe("parseTrustTxt", () => {
    it("reads name=value lines and drops comments", () => {
      const entries = parseTrustTxt(
        "# a comment\nmember=https://a.test/\ncontact=mailto:x@a.test # trailing\n\n",
      );
      expect(entries).toHaveLength(2);
      expect(entries[0]).toEqual({
        name: "member",
        value: "https://a.test/",
        line: 2,
      });
      expect(entries[1]?.value).toBe("mailto:x@a.test");
    });
  });

  it("passes when every association reciprocates and robots.txt agrees", async () => {
    const { result } = run({
      trustTxt: "belongto=https://assoc.test/\ndatatrainingallowed=yes\n",
      others: { "assoc.test": "member=https://example.com/\n" },
      robotsTxt: "User-agent: *\nAllow: /\n",
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(strings(r, "reciprocated")).toHaveLength(1);
  });

  it("reports an association that does not list this domain back", async () => {
    const { result } = run({
      trustTxt: "belongto=https://assoc.test/\n",
      others: { "assoc.test": "member=https://someone-else.test/\n" },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.message).toContain("1 observation");
    expect(r.message).toContain("No search engine, platform or AI company");
    expect(strings(r, "observations").join(" ")).toContain(
      "no member= line naming example.com",
    );
  });

  it("reports an association whose trust.txt does not answer", async () => {
    const { result } = run({
      trustTxt: "belongto=https://assoc.test/\n",
      others: { "assoc.test": 503 },
    });
    const r = await result;
    expect(strings(r, "observations").join(" ")).toContain("503");
  });

  it("reads a bare domain as an association and checks it", async () => {
    const { result, requests } = run({
      trustTxt: "belongto=assoc.test\n",
      others: { "assoc.test": "member=example.com\n" },
    });
    const r = await result;
    expect(requests.map((o) => o.url)).toContain(
      "https://assoc.test/trust.txt",
    );
    expect(strings(r, "reciprocated")).toEqual(["belongto=assoc.test"]);
    expect(r.displayValue).toBe("1/1 reciprocated");
  });

  it("checks controlledby against the other domain's control= lines", async () => {
    const { result } = run({
      trustTxt: "controlledby=https://parent.test/\n",
      others: { "parent.test": "control=https://www.example.com/\n" },
    });
    const r = await result;
    expect(strings(r, "reciprocated")).toEqual([
      "controlledby=https://parent.test/",
    ]);
  });

  it("names control= as the missing line for an unreciprocated controlledby", async () => {
    const { result } = run({
      trustTxt: "controlledby=https://parent.test/\n",
      others: { "parent.test": "member=https://example.com/\n" },
    });
    const r = await result;
    expect(strings(r, "observations").join(" ")).toContain(
      "no control= line naming example.com",
    );
  });

  it("does not probe an association that names this site or nothing", async () => {
    const { result, requests } = run({
      trustTxt: "belongto=https://www.example.com/\nbelongto=\n",
    });
    const r = await result;
    expect(requests.some((o) => o.url.includes(".test/"))).toBe(false);
    expect(r.details?.["associationsChecked"]).toBe(0);
  });

  it("reports an association whose domain cannot be made into a URL", async () => {
    const { result, requests } = run({
      trustTxt: "belongto=not a host\n",
    });
    const r = await result;
    expect(requests.some((o) => o.url.includes("not a host"))).toBe(false);
    expect(strings(r, "observations").join(" ")).toContain(
      "belongto=not a host: that domain could not be reached",
    );
    expect(r.details?.["associationsChecked"]).toBe(0);
  });

  it("reports HTTP 0 for an association whose host refuses the connection", async () => {
    const { result } = run({
      trustTxt: "belongto=https://assoc.test/\n",
      unreachable: ["assoc.test"],
    });
    const r = await result;
    expect(strings(r, "observations").join(" ")).toContain(
      "trust.txt answered HTTP 0, so the association is unverifiable",
    );
  });

  it("is notApplicable when the scan carries no absolute base URL", async () => {
    const ctx = mockCheckContext([]);
    const r = await audit.audit({ ...ctx, baseUrl: "not a url" });
    expect(r.status).toBe(CheckStatus.NotApplicable);
    expect(r.found).toBe('baseUrl: "not a url"');
  });

  it("flags an attribute name the specification does not define", async () => {
    const { result } = run({ trustTxt: "membr=https://assoc.test/\n" });
    const r = await result;
    expect(strings(r, "observations").join(" ")).toContain(
      "is not a trust.txt attribute",
    );
  });

  it("keeps a result within the schema when an association value is very long", async () => {
    const value = `https://${"a".repeat(6000)}.test/`;
    const { result } = run({ trustTxt: `belongto=${value}\n` });
    const r = await result;
    expect(r.message?.length).toBeLessThanOrEqual(5000);
    expect(() => AuditResultSchema.parse(r)).not.toThrow();
  });

  // Two channels stating one policy, saying opposite things.
  it("reports datatrainingallowed=no beside a robots.txt that lets AI crawlers in", async () => {
    const { result } = run({
      trustTxt: "datatrainingallowed=no\n",
      robotsTxt: "User-agent: *\nAllow: /\n",
    });
    const r = await result;
    expect(strings(r, "observations").join(" ")).toContain("the opposite");
    expect(strings(r, "aiCrawlersAllowed")).toContain("GPTBot");
  });

  it("reports datatrainingallowed=yes beside a robots.txt that blocks them", async () => {
    const { result } = run({
      trustTxt: "datatrainingallowed=yes\n",
      robotsTxt:
        "User-agent: GPTBot\nDisallow: /\n\nUser-agent: ClaudeBot\nDisallow: /\n\nUser-agent: PerplexityBot\nDisallow: /\n",
    });
    const r = await result;
    expect(strings(r, "observations").join(" ")).toContain("the opposite");
  });

  it("checks at most three associations and says what it skipped", async () => {
    const { result, requests } = run({
      trustTxt: ["a", "b", "c", "d", "e"]
        .map((h) => `belongto=https://${h}.test/`)
        .join("\n"),
      others: {},
    });
    const r = await result;
    expect(
      requests.filter((o) => o.url.endsWith(".test/trust.txt")),
    ).toHaveLength(3);
    expect(strings(r, "observations").join(" ")).toContain(
      "further association(s) were not checked",
    );
  });

  it("never warns or fails, whatever the input", async () => {
    const cases: Site[] = [
      {},
      {
        trustTxt: "belongto=https://assoc.test/\n",
        others: { "assoc.test": 404 },
      },
      {
        trustTxt: "datatrainingallowed=no\n",
        robotsTxt: "User-agent: *\nAllow: /\n",
      },
      { trustTxt: "nonsense\nmembr=x\n" },
    ];
    for (const site of cases) {
      const r = await run(site).result;
      expect(r.status, JSON.stringify(site)).not.toBe(CheckStatus.Fail);
      expect(r.status, JSON.stringify(site)).not.toBe(CheckStatus.Warn);
    }
  });

  it("registers as an informative grade-C audit that carries no weight", () => {
    const { meta } = TrustTxtReciprocityCoherenceAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.C);
    expect(meta.tier).toBe(AuditTier.Informative);
    expect(meta.weight).toBe(0);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
    expect(meta.guidance?.impact).toContain("no AI engine");
    expect(meta.id.length).toBeLessThanOrEqual(64);
  });
});

describe("TrustTxtReciprocityCoherenceAudit — evidence pass 2026-12-24", () => {
  it("reads /.well-known/trust.txt when /trust.txt is absent", async () => {
    const audit = new TrustTxtReciprocityCoherenceAudit();
    const ctx = mockCheckContext(
      [
        mockPageContext(
          "https://example.com/",
          "<html><body><p>Hi.</p></body></html>",
        ),
      ],
      {
        "/trust.txt": mockFetchResult("", 404, "text/plain"),
        "/.well-known/trust.txt": mockFetchResult(
          "contact=mailto:a@example.com\n",
          200,
          "text/plain",
        ),
      },
    );
    ctx.fetch = async () => mockFetchResult("", 404, "text/plain");
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["source"]).toBe("/.well-known/trust.txt");
  });

  it("raises no coherence observation when robots.txt is absent", async () => {
    const r = await run({ trustTxt: "datatrainingallowed=no\n" }).result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(strings(r, "observations")).toHaveLength(0);
  });

  it("reads datatrainingallowed case-insensitively", async () => {
    const r = await run({
      trustTxt: "DataTrainingAllowed=NO\n",
      robotsTxt: "User-agent: *\nAllow: /\n",
    }).result;
    expect(strings(r, "observations").join(" ")).toContain(
      "datatrainingallowed=no",
    );
  });

  it("parses through AuditResultSchema with and without observations", async () => {
    for (const site of [
      { trustTxt: "contact=mailto:a@example.com\n" },
      { trustTxt: "bogus=1\n" },
    ]) {
      const r = await run(site).result;
      expect(() => AuditResultSchema.parse(r)).not.toThrow();
    }
  });

  it("does not throw on a huge, binary or equals-free trust.txt", async () => {
    for (const trustTxt of [
      `${"member=https://a.example.org\n".repeat(20000)}`,
      "\u0000\uFFFE=\u0001\n",
      "no equals sign on any line\n#only=comment\n",
    ]) {
      const r = await run({ trustTxt }).result;
      expect(r.status).toBe(CheckStatus.Pass);
    }
  });
});
