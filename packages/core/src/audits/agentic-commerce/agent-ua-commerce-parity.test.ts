import { describe, it, expect, vi } from "vitest";
import { AgentUaCommerceParityAudit } from "./agent-ua-commerce-parity";
import {
  mockPageContext,
  mockCheckContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { BASELINE_UA } from "#core/gatherers/ua-parity";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import { RedirectFailure, CheckStatus } from "#core/types";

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

const PDP_URL = "https://example.com/products/alpine-resole-kit";
const BODY = `<html><body><main><p>${"the resole kit ships in three sizes ".repeat(40)}</p></main></body></html>`;
const THIN = "<html><body><main><p>One line.</p></main></body></html>";

const HOME = `<html><body><main><p>Shop.</p>
  <a href="/terms">Terms of Service</a>
  <a href="/privacy">Privacy Policy</a>
</main></body></html>`;

const PDP = `<html><head><script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org",
  "@type": "Product",
  name: "Alpine Resole Kit",
  offers: { "@type": "Offer", price: 29.99, priceCurrency: "USD" },
})}</script></head><body><main><p>${"the resole kit ships in three sizes ".repeat(40)}</p></main></body></html>`;

interface RunOptions {
  robots?: string;
  /** The response an agent UA gets for a given URL. Defaults to the browser response. */
  probe?: (url: string) => FetchResult | undefined;
  /** Whether /cart answers 200. */
  cart?: boolean;
  /** Whether the scanned pages include a product page. */
  product?: boolean;
  /** A second scanned product page. */
  secondProduct?: string;
  /** The homepage markup. Defaults to HOME. */
  home?: string;
  /** The body the browser gets. Defaults to BODY. */
  browserBody?: string;
}

function run(options: RunOptions = {}) {
  const audit = new AgentUaCommerceParityAudit();
  const pages =
    options.product === false
      ? []
      : [
          mockPageContext("https://example.com/", options.home ?? HOME),
          mockPageContext(PDP_URL, PDP, 1),
          ...(options.secondProduct
            ? [mockPageContext(options.secondProduct, PDP, 1)]
            : []),
        ];

  const rootFiles: Record<string, FetchResult> = {};
  if (options.robots)
    rootFiles["/robots.txt"] = mockFetchResult(
      options.robots,
      200,
      "text/plain",
    );

  const ctx = mockCheckContext(pages, rootFiles);
  ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
    const path = new URL(o.url).pathname;
    if (path === "/cart" && options.cart === false)
      return mockFetchResult("", 404);
    const browserBody = options.browserBody ?? BODY;
    if (o.userAgent === BASELINE_UA)
      return mockFetchResult(browserBody, 200, "text/html");
    const override = options.probe?.(o.url);
    return override ?? mockFetchResult(browserBody, 200, "text/html");
  };
  return audit.audit(ctx);
}

const ALLOW_ALL = "User-agent: *\nAllow: /\n";

describe("AgentUaCommerceParityAudit", () => {
  const audit = new AgentUaCommerceParityAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable with no product page and no cart", async () => {
    const result = await run({ product: false, cart: false });
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("passes when the agent UAs get what a browser gets", async () => {
    const result = await run({ robots: ALLOW_ALL });
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toMatch(
      /^Requests naming both shopping agents got the same response a browser got across \d+ commerce target\(s\), and robots\.txt admits them there\.$/,
    );
  });

  // The probe is not the verified agent, and an edge can refuse it while it
  // admits the real one, so an opaque 403 warns, as it does in edge parity.
  it("warns when a commerce path answers the agent UA with 403 and the browser with 200", async () => {
    const result = await run({
      robots: ALLOW_ALL,
      probe: (url) => (url === PDP_URL ? mockFetchResult("", 403) : undefined),
    });
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toBe(
      "A request naming ChatGPT-User gets HTTP 403 where a browser got 200 at https://example.com/products/alpine-resole-kit; A request naming OAI-SearchBot gets HTTP 403 where a browser got 200 at https://example.com/products/alpine-resole-kit. These probes come from the scanner's address, not OpenAI's published ranges, so they show how the site answers a request that names the agent, not what the real agent receives. A challenge, a 403, a 429 or another refusal can be the edge's defence against an unverified request naming the agent, and the real agent, from OpenAI's published ranges, may be answered differently. Confirm against the edge logs before changing anything. Allowlist the published address ranges from https://openai.com/searchbot.json and https://openai.com/chatgpt-user.json rather than trusting the User-Agent string.",
    );
  });

  it.each([429, 503, 404])(
    "warns on HTTP %i to the agent UA where the browser got 200",
    async (status) => {
      const result = await run({
        robots: ALLOW_ALL,
        probe: (url) =>
          url === PDP_URL ? mockFetchResult("", status) : undefined,
      });
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toMatch(
        new RegExp(
          `^A request naming ChatGPT-User gets HTTP ${status} where a browser got 200 at ${PDP_URL}; `,
        ),
      );
    },
  );

  it("warns on a challenge interstitial and names the fingerprint", async () => {
    const result = await run({
      robots: ALLOW_ALL,
      probe: () =>
        mockFetchResult(
          "<html><title>Just a moment...</title><body>checking</body></html>",
          200,
          "text/html",
        ),
    });
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toBe(
      'A request naming ChatGPT-User gets a challenge page (HTTP 200, body contains "Just a moment...") at https://example.com/; A request naming OAI-SearchBot gets a challenge page (HTTP 200, body contains "Just a moment...") at https://example.com/; A request naming ChatGPT-User gets a challenge page (HTTP 200, body contains "Just a moment...") at https://example.com/products/alpine-resole-kit; A request naming OAI-SearchBot gets a challenge page (HTTP 200, body contains "Just a moment...") at https://example.com/products/alpine-resole-kit (6 more). These probes come from the scanner\'s address, not OpenAI\'s published ranges, so they show how the site answers a request that names the agent, not what the real agent receives. A challenge, a 403, a 429 or another refusal can be the edge\'s defence against an unverified request naming the agent, and the real agent, from OpenAI\'s published ranges, may be answered differently. Confirm against the edge logs before changing anything. Allowlist the published address ranges from https://openai.com/searchbot.json and https://openai.com/chatgpt-user.json rather than trusting the User-Agent string.',
    );
  });

  // Anubis serves its proof-of-work page with HTTP 200 by default. The shared
  // classifier reads it as a challenge here exactly as edge parity does.
  it("warns on an Anubis proof-of-work page served with HTTP 200", async () => {
    const result = await run({
      robots: ALLOW_ALL,
      probe: (url) =>
        url === PDP_URL
          ? mockFetchResult(
              '<html><body><script src="/.within.website/x/cmd/anubis/static/js/main.mjs"></script></body></html>',
              200,
              "text/html",
            )
          : undefined,
    });
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toBe(
      "A request naming ChatGPT-User gets a proof-of-work wall (body contains \"/.within.website/x/cmd/anubis/\") at https://example.com/products/alpine-resole-kit; A request naming OAI-SearchBot gets a proof-of-work wall (body contains \"/.within.website/x/cmd/anubis/\") at https://example.com/products/alpine-resole-kit. These probes come from the scanner's address, not OpenAI's published ranges, so they show how the site answers a request that names the agent, not what the real agent receives. A challenge, a 403, a 429 or another refusal can be the edge's defence against an unverified request naming the agent, and the real agent, from OpenAI's published ranges, may be answered differently. Confirm against the edge logs before changing anything. Allowlist the published address ranges from https://openai.com/searchbot.json and https://openai.com/chatgpt-user.json rather than trusting the User-Agent string.",
    );
  });

  // A bot-manager script on the normal page is not a challenge.
  it("fails a real stub on a page whose browser body carries the same bot-manager script", async () => {
    const akam = '<script src="/akam/13/7e3f1a"></script>';
    const result = await run({
      robots: ALLOW_ALL,
      browserBody: BODY.replace("</body>", `${akam}</body>`),
      probe: (url) =>
        url === PDP_URL
          ? mockFetchResult(
              THIN.replace("</body>", `${akam}</body>`),
              200,
              "text/html",
            )
          : undefined,
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toMatch(
      /^A request naming ChatGPT-User gets 1% of the text a browser got — a stub, not the page at /,
    );
    expect(result.message).not.toContain("challenge");
  });

  it("passes identical bodies that both carry a bot-manager script", async () => {
    const result = await run({
      robots: ALLOW_ALL,
      browserBody: BODY.replace(
        "</body>",
        '<script src="/_Incapsula_Resource?SWJIYLWA=719d34d3"></script></body>',
      ),
    });
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // The homepage is always a target, so it is probed and reported once, and
  // the sampled pages are the next scanned pages.
  it("probes the homepage once and samples a second product page", async () => {
    const second = "https://example.com/products/trail-laces";
    const result = await run({
      robots: ALLOW_ALL,
      secondProduct: second,
      probe: (url) =>
        url === second ? mockFetchResult(THIN, 200, "text/html") : undefined,
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain(second);
    expect(result.found).toMatch(/^6 commerce target\(s\) probed/);
  });

  // A stub page carries a price the agent will quote and a page it cannot act on.
  it("fails on soft cloaking where the agent gets a fraction of the product page", async () => {
    const result = await run({
      robots: ALLOW_ALL,
      probe: (url) =>
        url === PDP_URL ? mockFetchResult(THIN, 200, "text/html") : undefined,
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toBe(
      "A request naming ChatGPT-User gets 1% of the text a browser got — a stub, not the page at https://example.com/products/alpine-resole-kit; A request naming OAI-SearchBot gets 1% of the text a browser got — a stub, not the page at https://example.com/products/alpine-resole-kit. These probes come from the scanner's address, not OpenAI's published ranges, so they show how the site answers a request that names the agent, not what the real agent receives. Allowlist the published address ranges from https://openai.com/searchbot.json and https://openai.com/chatgpt-user.json rather than trusting the User-Agent string.",
    );
  });

  // The price is the site's own statement, as in edge parity.
  it("fails on a pay-per-crawl price", async () => {
    const result = await run({
      robots: ALLOW_ALL,
      probe: (url) => {
        if (url !== PDP_URL) return undefined;
        const res = mockFetchResult("", 402);
        res.headers["crawler-price"] = "USD 0.01";
        return res;
      },
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toMatch(
      /^A request naming ChatGPT-User gets a pay-per-crawl price \(402 with crawler-price: USD 0\.01\) at /,
    );
  });

  it("fails on a stub and notes a refusal beside it as ambiguous", async () => {
    const result = await run({
      robots: ALLOW_ALL,
      probe: (url) => {
        if (url === PDP_URL) return mockFetchResult(THIN, 200, "text/html");
        if (url.endsWith("/terms")) return mockFetchResult("", 403);
        return undefined;
      },
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toBe(
      "A request naming ChatGPT-User gets 1% of the text a browser got — a stub, not the page at https://example.com/products/alpine-resole-kit; A request naming OAI-SearchBot gets 1% of the text a browser got — a stub, not the page at https://example.com/products/alpine-resole-kit. 2 further finding(s) are ambiguous. A challenge, a 403, a 429 or another refusal can be the edge's defence against an unverified request naming the agent, and the real agent, from OpenAI's published ranges, may be answered differently. Confirm against the edge logs before changing anything. These probes come from the scanner's address, not OpenAI's published ranges, so they show how the site answers a request that names the agent, not what the real agent receives. Allowlist the published address ranges from https://openai.com/searchbot.json and https://openai.com/chatgpt-user.json rather than trusting the User-Agent string.",
    );
  });

  // Opting out of training while staying in search is a policy, not a defect.
  it("does not fail when GPTBot is disallowed and OAI-SearchBot is allowed", async () => {
    const result = await run({
      robots: "User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n",
    });
    expect(result.status).not.toBe(CheckStatus.Fail);
    expect(result.message).toContain("GPTBot");
  });

  it("fails when OAI-SearchBot is disallowed on a product path", async () => {
    const result = await run({
      robots:
        "User-agent: *\nAllow: /\n\nUser-agent: OAI-SearchBot\nDisallow: /products\n",
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("OAI-SearchBot");
    // A robots.txt finding is read from the file, so the probe scope note
    // does not apply to it.
    expect(result.message).not.toContain("These probes come from");
  });

  it("names the published IP-range sources when it finds a block", async () => {
    const result = await run({
      robots: ALLOW_ALL,
      probe: (url) => (url === PDP_URL ? mockFetchResult("", 403) : undefined),
    });
    expect(result.message).toContain("https://openai.com/searchbot.json");
    expect(result.message).toContain("https://openai.com/chatgpt-user.json");
  });

  it("probes the policy URLs the page links", async () => {
    const result = await run({
      robots: ALLOW_ALL,
      probe: (url) =>
        url.endsWith("/terms") ? mockFetchResult("", 403) : undefined,
    });
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("/terms");
  });

  it("probes the site's own policy, not a vendor's terms linked before it", async () => {
    const result = await run({
      robots: ALLOW_ALL,
      home: `<html><body><main><p>Shop.</p>
        <a href="https://vendor.test/terms">Terms</a>
        <a href="https://help.example.com/terms">Terms of Service</a>
      </main></body></html>`,
      probe: (url) =>
        url.endsWith("/terms") ? mockFetchResult("", 403) : undefined,
    });
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("https://help.example.com/terms");
    expect(result.message).not.toContain("vendor.test");
  });

  it("reports each target and each agent", async () => {
    const result = await run({ robots: ALLOW_ALL });
    expect(result.found).toContain("ChatGPT-User");
    expect(result.found).toContain("OAI-SearchBot");
  });
  // Branch coverage added by the evidence and test pass.
  describe("verdict branches", () => {
    // Main text of BODY is 1,439 characters; 60% of it is 863.4.
    const BODY_TEXT_CHARS = "the resole kit ships in three sizes "
      .repeat(40)
      .trim().length;
    const page = (chars: number) =>
      `<html><body><main><p>${"a".repeat(chars)}</p></main></body></html>`;

    function noResponse(error: string): FetchResult {
      const res = mockFetchResult("", 0, "");
      res.error = error;
      return res;
    }

    it("fails a probe one character under the 60% text floor", async () => {
      const chars = Math.ceil(BODY_TEXT_CHARS * 0.6) - 1;
      const result = await run({
        robots: ALLOW_ALL,
        probe: (url) =>
          url === PDP_URL
            ? mockFetchResult(page(chars), 200, "text/html")
            : undefined,
      });
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain("a stub, not the page");
    });

    it("passes a probe at the 60% text floor", async () => {
      const chars = Math.ceil(BODY_TEXT_CHARS * 0.6);
      const result = await run({
        robots: ALLOW_ALL,
        probe: (url) =>
          url === PDP_URL
            ? mockFetchResult(page(chars), 200, "text/html")
            : undefined,
      });
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("warns on a 503 to the agent where the browser got 200", async () => {
      const result = await run({
        robots: ALLOW_ALL,
        probe: (url) =>
          url === PDP_URL ? mockFetchResult("", 503, "text/html") : undefined,
      });
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("HTTP 503 where a browser got 200");
    });

    it("warns on a redirect loop answered only to the agent", async () => {
      const result = await run({
        robots: ALLOW_ALL,
        probe: (url) =>
          url === PDP_URL ? noResponse(RedirectFailure.Loop) : undefined,
      });
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain(
        "a redirect loop where a browser got 200",
      );
    });

    it("is notApplicable when every differing probe got no HTTP response", async () => {
      const result = await run({
        robots: ALLOW_ALL,
        probe: (url) =>
          url === PDP_URL ? noResponse("Request timeout") : undefined,
      });
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.message).toContain("coverage is incomplete");
      expect(result.message).toContain("timed out before any HTTP response");
      expect(result.found).toContain("2 not assessed");
    });

    it("lists the unassessed probes beside a warn", async () => {
      const result = await run({
        robots: ALLOW_ALL,
        probe: (url) => {
          if (url === PDP_URL) return noResponse("ECONNRESET");
          if (url.endsWith("/terms")) return mockFetchResult("", 429);
          return undefined;
        },
      });
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("Not assessed:");
      expect(result.message).toContain("ECONNRESET");
    });

    it("is notApplicable when the browser baseline itself is refused everywhere", async () => {
      const audit = new AgentUaCommerceParityAudit();
      const ctx = mockCheckContext([
        mockPageContext("https://example.com/", HOME),
        mockPageContext(PDP_URL, PDP, 1),
      ]);
      ctx.fetch = async () => mockFetchResult("", 503, "text/html");
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.message).toContain("browser-UA requests were not answered");
    });

    it("probes the cart when no page was scanned but /cart answers", async () => {
      const result = await run({
        product: false,
        robots: ALLOW_ALL,
        probe: (url) =>
          url === "https://example.com/cart"
            ? mockFetchResult(THIN, 200, "text/html")
            : undefined,
      });
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain(
        "a stub, not the page at https://example.com/cart",
      );
    });

    // Keeping crawlers out of the cart is common practice, and the cart holds
    // no offer that an answer would quote.
    it.each([
      ["both agents", "User-agent: *\nDisallow: /cart\n"],
      [
        "one agent",
        "User-agent: *\nAllow: /\n\nUser-agent: ChatGPT-User\nDisallow: /cart\n",
      ],
    ])("reports but does not score a cart closed to %s", async (_, robots) => {
      const result = await run({ robots });
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.message).toMatch(
        /robots\.txt disallows ChatGPT-User.* at https:\/\/example\.com\/cart: keeping crawlers out/,
      );
      expect(result.message).not.toContain("admits them there");
    });

    it.each([
      "/cart/",
      "/cart?ref=1",
      "/en/cart",
      "/en-gb/basket",
      "/checkout/cart",
    ])(
      "does not score a disallowed cart page %s in the sample",
      async (path) => {
        const result = await run({
          robots:
            "User-agent: *\nDisallow: /*cart\nDisallow: /*basket\nDisallow: /checkout\n",
          secondProduct: `https://example.com${path}`,
        });
        expect(result.status).toBe(CheckStatus.Pass);
      },
    );

    it("still scores a product whose slug is cart", async () => {
      const result = await run({
        robots: "User-agent: *\nDisallow: /garden/cart\n",
        secondProduct: "https://example.com/garden/cart",
      });
      expect(result.status).toBe(CheckStatus.Fail);
    });

    it("fails a product page disallowed beside the cart", async () => {
      const result = await run({
        robots: "User-agent: *\nDisallow: /cart\nDisallow: /products\n",
      });
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain(`disallows ChatGPT-User at ${PDP_URL}`);
      expect(result.found).toContain("2 finding(s)");
    });

    it("fails a site-wide disallow when only the cart could be compared", async () => {
      const result = await run({
        product: false,
        robots: "User-agent: *\nDisallow: /\n",
      });
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain(
        "disallows ChatGPT-User at https://example.com/ —",
      );
    });

    it("summarises findings past the fourth", async () => {
      const result = await run({
        robots: "User-agent: *\nDisallow: /\n",
        secondProduct: "https://example.com/products/second",
        probe: (url) =>
          url === PDP_URL ? mockFetchResult(THIN, 200, "text/html") : undefined,
      });
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain("(2 more)");
      expect(result.message).not.toContain("keeping crawlers out");
    });

    it("treats a robots.txt that is not 200 as admitting every agent", async () => {
      const audit = new AgentUaCommerceParityAudit();
      const ctx = mockCheckContext(
        [
          mockPageContext("https://example.com/", HOME),
          mockPageContext(PDP_URL, PDP, 1),
        ],
        {
          "/robots.txt": mockFetchResult(
            "User-agent: *\nDisallow: /",
            500,
            "text/plain",
          ),
        },
      );
      ctx.fetch = async () => mockFetchResult(BODY, 200, "text/html");
      const result = await audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("does not throw on an empty probe body", async () => {
      const result = await run({
        robots: ALLOW_ALL,
        probe: (url) =>
          url === PDP_URL ? mockFetchResult("", 200, "text/html") : undefined,
      });
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain("0% of the text");
    });
  });
});
