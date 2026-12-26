import { describe, it, expect, vi } from "vitest";
import { MachineActionable402PaidAccessAudit } from "./machine-actionable-402-paid-access";
import {
  mockPageContext,
  mockCheckContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { AuditResultSchema } from "#core/schemas";
import { BASELINE_UA } from "#core/gatherers/ua-parity";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import type { AuditResult } from "#core/types";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";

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

const PAGE = `<html><body><main><p>${"the resole kit ships in three sizes ".repeat(40)}</p></main></body></html>`;

const strings = (result: AuditResult, key: string): string[] =>
  (result.details?.[key] ?? []) as string[];

const RSL_CRAWL = `<rsl xmlns="https://rslstandard.org/rsl"><content url="/">
  <license><payment type="crawl"><amount currency="USD">0.01</amount></payment></license>
</content></rsl>`;

interface RunOptions {
  /** Headers on the 402 every crawler UA receives. Omit for no 402 at all. */
  challenge?: Record<string, string>;
  challengeBody?: string;
  /** Answer the browser baseline 402 as well. */
  hitBrowsers?: boolean;
  robots?: string;
  inlineRsl?: string;
  /** Served at /llms.txt with HTTP 200. */
  llms?: { body: string; contentType: string };
  /** Collects every URL the audit requests. */
  seen?: string[];
}

function run(options: RunOptions = {}) {
  const audit = new MachineActionable402PaidAccessAudit();
  const rootFiles: Record<string, FetchResult> = {};
  if (options.robots)
    rootFiles["/robots.txt"] = mockFetchResult(
      options.robots,
      200,
      "text/plain",
    );
  if (options.llms)
    rootFiles["/llms.txt"] = mockFetchResult(
      options.llms.body,
      200,
      options.llms.contentType,
    );

  const body = options.inlineRsl
    ? `${PAGE}<script type="application/rsl+xml">${options.inlineRsl}</script>`
    : PAGE;
  const ctx = mockCheckContext(
    [mockPageContext("https://example.com/", body)],
    rootFiles,
  );

  const challenge = (): FetchResult => {
    const result = mockFetchResult(
      options.challengeBody ?? "<html>Pay up.</html>",
      402,
      "text/html",
    );
    Object.assign(result.headers, options.challenge ?? {});
    return result;
  };

  ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
    options.seen?.push(o.url);
    if (new URL(o.url).pathname === "/sitemap.xml")
      return mockFetchResult("", 404, "text/plain");
    if (o.userAgent === BASELINE_UA) {
      return options.hitBrowsers
        ? challenge()
        : mockFetchResult(PAGE, 200, "text/html");
    }
    return options.challenge === undefined && !options.hitBrowsers
      ? mockFetchResult(PAGE, 200, "text/html")
      : challenge();
  };
  return audit.audit(ctx);
}

/** A valid x402 challenge, base64 as the header carries it. */
const x402 = (overrides: Record<string, unknown> = {}) =>
  Buffer.from(
    JSON.stringify({
      x402Version: 1,
      accepts: [
        {
          scheme: "exact",
          network: "base",
          amount: "1000",
          asset: "USDC",
          payTo: "0xabc",
        },
      ],
      ...overrides,
    }),
  ).toString("base64");

describe("MachineActionable402PaidAccessAudit", () => {
  const audit = new MachineActionable402PaidAccessAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when no 402 is observed, never a failure", async () => {
    const result = await run();
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("none answered 402");
    expect(result.message).toBe(
      "No 402 was observed: the site did not charge any request whose User-Agent names an AI crawler.",
    );
  });

  it("accepts a well-formed crawler-price header", async () => {
    const result = await run({
      challenge: { "crawler-price": "USD 0.01", "cache-control": "no-store" },
    });
    expect(result.status).toBe(CheckStatus.Pass);
    expect(strings(result, "mechanisms")).toContain("crawler-price header");
  });

  it("accepts an x402 PAYMENT-REQUIRED challenge", async () => {
    const result = await run({
      challenge: { "payment-required": x402(), "cache-control": "no-store" },
    });
    expect(result.status).toBe(CheckStatus.Pass);
    expect(strings(result, "mechanisms")).toContain(
      "x402 PAYMENT-REQUIRED challenge",
    );
  });

  it("accepts an RSL crawl payment covering the path", async () => {
    const result = await run({
      challenge: { "cache-control": "no-store" },
      inlineRsl: RSL_CRAWL,
      robots: "License: https://example.com/license.xml\n",
    });
    expect(result.status).toBe(CheckStatus.Pass);
    expect(strings(result, "mechanisms")).toContain(
      "RSL licence with a crawl payment",
    );
  });

  it("fails a 402 that carries only HTML", async () => {
    const result = await run({ challenge: {} });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(strings(result, "findings")[0]).toContain("no crawler-price");
    expect(strings(result, "findings")[0]).toMatch(/^request naming \S+ at /);
  });

  it("reports a malformed price and a malformed x402 challenge as their own findings", async () => {
    const price = await run({ challenge: { "crawler-price": "dollars 1" } });
    expect(strings(price, "findings").join(" ")).toContain(
      'is not "<ISO 4217 code> <decimal>"',
    );

    const currency = await run({ challenge: { "crawler-price": "XYZ 1.00" } });
    expect(strings(currency, "findings").join(" ")).toContain(
      "not an active ISO 4217 code",
    );

    const empty = await run({
      challenge: { "payment-required": x402({ accepts: [] }) },
    });
    expect(strings(empty, "findings").join(" ")).toContain(
      "no non-empty accepts array",
    );

    const missing = await run({
      challenge: {
        "payment-required": Buffer.from(
          JSON.stringify({ x402Version: 1, accepts: [{ scheme: "exact" }] }),
        ).toString("base64"),
      },
    });
    expect(strings(missing, "findings").join(" ")).toContain(
      "is missing network, amount, asset, payTo",
    );
  });

  it("reports a 402 a shared cache may store", async () => {
    const result = await run({
      challenge: {
        "crawler-price": "USD 0.01",
        "cache-control": "public, max-age=3600",
      },
    });
    expect(result.status).toBe(CheckStatus.Warn);
    expect(strings(result, "findings").join(" ")).toContain("shared cache");
  });

  it("reports a 402 that the browser baseline received too", async () => {
    const result = await run({
      challenge: { "crawler-price": "USD 0.01", "cache-control": "no-store" },
      hitBrowsers: true,
    });
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.details?.["browserFacing402s"]).toBeGreaterThan(0);
    expect(strings(result, "findings").join(" ")).toContain("hitting people");
  });

  it("is a scored grade B audit with an id inside the cap", () => {
    const { meta } = MachineActionable402PaidAccessAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.weight).toBeCloseTo(0.6);
    expect(meta.id.length).toBeLessThanOrEqual(64);
  });

  it("probes /llms.txt when the site publishes one", async () => {
    const seen: string[] = [];
    await run({ llms: { body: "# Site\\n", contentType: "text/plain" }, seen });
    expect(seen.some((url) => new URL(url).pathname === "/llms.txt")).toBe(
      true,
    );
  });

  it("does not probe /llms.txt when it answers with an HTML page", async () => {
    const seen: string[] = [];
    await run({
      llms: {
        body: '<!DOCTYPE html>\n<html lang="fr"><head><title>Home</title></head><body>Shop</body></html>',
        contentType: "text/html",
      },
      seen,
    });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.some((url) => new URL(url).pathname === "/llms.txt")).toBe(
      false,
    );
  });
});

// Edge cases added in the evidence and test pass.
describe("MachineActionable402PaidAccessAudit edge cases", () => {
  it("rejects a crawler-price naming a code that is not ISO 4217", async () => {
    const result = await run({
      challenge: { "crawler-price": "XYZ 0.01", "cache-control": "no-store" },
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(strings(result, "findings").join(" ")).toContain(
      "not an active ISO 4217 code",
    );
  });

  it.each([
    ["no x402Version", x402({ x402Version: undefined })],
    ["an empty accepts array", x402({ accepts: [] })],
    ["an accepts entry that is not an object", x402({ accepts: ["nope"] })],
    [
      "a JSON value that is not an object",
      Buffer.from("42").toString("base64"),
    ],
    ["bytes that are not JSON", "%%%not-base64%%%"],
  ])("fails an x402 challenge with %s", async (_label, header) => {
    const result = await run({
      challenge: { "payment-required": header, "cache-control": "no-store" },
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(strings(result, "findings").join(" ")).toMatch(
      /PAYMENT-REQUIRED|accepts\[0\] is not an object/,
    );
  });

  it("names the missing x402 fields", async () => {
    const result = await run({
      challenge: {
        "payment-required": x402({ accepts: [{ scheme: "exact" }] }),
        "cache-control": "no-store",
      },
    });
    expect(strings(result, "findings").join(" ")).toContain(
      "accepts[0] is missing network, amount, asset, payTo",
    );
  });

  it("accepts Cache-Control private or max-age=0 on a 402", async () => {
    for (const cacheControl of ["private", "max-age=0"]) {
      const result = await run({
        challenge: {
          "crawler-price": "USD 0.01",
          "cache-control": cacheControl,
        },
      });
      expect(result.status).toBe(CheckStatus.Pass);
    }
  });

  it("does not count an RSL document whose crawl amount has no ISO currency", async () => {
    const result = await run({
      challenge: { "cache-control": "no-store" },
      inlineRsl: RSL_CRAWL.replace('currency="USD"', 'currency="BTC"'),
      robots: "License: https://example.com/license.xml\n",
    });
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("does not throw on an empty or malformed inline RSL document", async () => {
    for (const inlineRsl of ["   ", "<rsl><content", "\u0000\uFFFD"]) {
      const result = await run({ challenge: {}, inlineRsl });
      expect(result.status).toBe(CheckStatus.Fail);
    }
  });

  it("returns results that satisfy the result schema", async () => {
    for (const challenge of [
      undefined,
      {},
      { "crawler-price": "USD 0.01", "cache-control": "public, max-age=600" },
    ]) {
      const result = await run(challenge === undefined ? {} : { challenge });
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
    }
  });
});

describe("MachineActionable402PaidAccessAudit malformed RSL", () => {
  it("skips an RSL content url the URL parser rejects instead of throwing", async () => {
    const result = await run({
      challenge: { "content-type": "text/html" },
      inlineRsl: RSL_CRAWL.replace('url="/"', 'url="http://[bad"'),
    });
    expect(() => AuditResultSchema.parse(result)).not.toThrow();
    expect(Object.values(CheckStatus)).toContain(result.status);
  });
});
