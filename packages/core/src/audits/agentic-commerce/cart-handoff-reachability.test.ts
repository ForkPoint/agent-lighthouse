import { describe, it, expect, vi } from "vitest";
import {
  CartHandoffReachabilityAudit,
  challengeIn,
  jsOnlyDocument,
  textLength,
} from "./cart-handoff-reachability";
import {
  mockCheckContext,
  mockPageContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import type { AuditResult } from "#core/types";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

vi.mock("#core/fetcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#core/fetcher")>();
  return {
    ...actual,
    isSafeUrl: async (url: string) =>
      /^https:\/\/(shop\.)?example\.com/.test(url),
  };
});

const strings = (result: AuditResult, key: string): string[] =>
  (result.details?.[key] ?? []) as string[];

/** Enough prose that a document does not read as JS-only. */
const CART_BODY = `<html><body><h1>Your cart</h1><p>${"One item in your basket. ".repeat(12)}</p></body></html>`;

/** Markup that fingerprints the storefront platform. */
const SHOPIFY =
  '<script src="https://cdn.shopify.com/s/files/shop.js"></script>';

interface Answer {
  status?: number;
  body?: string;
  finalUrl?: string;
  headers?: Record<string, string>;
}

interface Store {
  /** Homepage markup, which is what the fingerprint is read from. */
  markup?: string;
  /** Answer per path; a path with no entry answers 404. */
  paths?: Record<string, Answer>;
  /** Answer for ChatGPT-User only, overriding `paths`. */
  agentPaths?: Record<string, Answer>;
  robots?: string;
}

function run(store: Store = {}) {
  const audit = new CartHandoffReachabilityAudit();
  const rootFiles: Record<string, FetchResult> = store.robots
    ? { "/robots.txt": mockFetchResult(store.robots, 200) }
    : {};
  const ctx = mockCheckContext(
    [
      mockPageContext(
        "https://example.com/",
        `<html><body>${store.markup ?? ""}</body></html>`,
      ),
    ],
    rootFiles,
  );
  const requests: FetchOptions[] = [];

  ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
    requests.push(o);
    const path = new URL(o.url).pathname;
    const isAgent = (o.userAgent ?? "").includes("ChatGPT-User");
    const answer =
      (isAgent ? store.agentPaths?.[path] : undefined) ?? store.paths?.[path];
    if (!answer) return mockFetchResult("", 404);
    const result = mockFetchResult(
      answer.body ?? CART_BODY,
      answer.status ?? 200,
      "text/html",
    );
    result.url = o.url;
    result.finalUrl = answer.finalUrl ?? o.url;
    Object.assign(result.headers, answer.headers ?? {});
    return result;
  };

  return { result: audit.audit(ctx), requests };
}

describe("textLength", () => {
  it.each(["</style>", "</style >", "</style/>", "</script >"])(
    "counts the text after the end tag %j",
    (endTag) => {
      const tag = endTag.startsWith("</style") ? "style" : "script";
      expect(
        textLength(`<${tag}>x${endTag}<p>hello</p><${tag}>y</${tag}>`),
      ).toBe("hello".length);
    },
  );
});

describe("CartHandoffReachabilityAudit", () => {
  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(new CartHandoffReachabilityAudit());
  });

  it("is notApplicable with no fingerprint and no cart path answering", async () => {
    const { result } = run();
    expect((await result).status).toBe(CheckStatus.NotApplicable);
  });

  // A 5xx or a transport failure (status 0) is a broken or unreachable cart,
  // not a cart that renders nothing without JavaScript. It does not answer.
  it("is notApplicable with no fingerprint when the cart paths 5xx or fail", async () => {
    for (const status of [500, 503, 0]) {
      const { result } = run({
        paths: {
          "/cart": { status, body: "" },
          "/checkout": { status, body: "" },
        },
      });
      const r = await result;
      expect(r.status).toBe(CheckStatus.NotApplicable);
      expect(r.message ?? "").not.toContain(
        "renders nothing without JavaScript",
      );
    }
  });

  it("fails a fingerprinted storefront whose cart path answers 500", async () => {
    const { result } = run({
      markup: SHOPIFY,
      paths: { "/cart": { status: 500, body: "" } },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain("no discoverable cart surface");
    expect(strings(r, "warnings")).toEqual([]);
  });

  it("fails a fingerprinted storefront whose cart path 404s", async () => {
    const { result } = run({ markup: SHOPIFY });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain("no discoverable cart surface");
  });

  it("passes a cart that answers both user agents", async () => {
    const { result, requests } = run({
      markup: SHOPIFY,
      paths: { "/cart": {} },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["platform"]).toBe("shopify");
    // One path, two user agents, no more.
    expect(requests).toHaveLength(2);
    expect(requests.every((o) => o.body === undefined)).toBe(true);
  });

  it("fails a cart that redirects to a login page", async () => {
    const { result } = run({
      markup: SHOPIFY,
      paths: {
        "/cart": {
          finalUrl: "https://example.com/account/login?checkout_url=%2Fcart",
        },
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain("account wall");
  });

  // The false positive: a readable cart with the site-wide Turnstile loader
  // and its inline config. The widget guards forms, not the document.
  it("passes a readable cart that loads Turnstile for its forms", async () => {
    const { result } = run({
      markup: SHOPIFY,
      paths: {
        "/cart": {
          headers: { server: "cloudflare", "cf-ray": "abc" },
          body: `${CART_BODY}<script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"></script><script>app.captcha.provider = "CloudflareTurnstile"; app.captcha.tokenParam = "cf-turnstile-response";</script>`,
        },
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(strings(r, "failures")).toEqual([]);
  });

  // True positive: the widget is the whole document.
  it("fails a checkout document that is only a bot challenge", async () => {
    const { result } = run({
      markup: '<link href="/wp-content/plugins/woocommerce/style.css">',
      paths: {
        "/cart": {},
        "/checkout": {
          body: '<html><body><form action="/verify"><div class="cf-turnstile" data-sitekey="0x0000"></div></form><script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script></body></html>',
        },
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain("Cloudflare Turnstile");
  });

  // True positive: a managed challenge page served at 200 in place of the cart.
  it("fails a cart answered by a managed challenge page", async () => {
    const { result } = run({
      markup: SHOPIFY,
      paths: {
        "/cart": {
          headers: { server: "cloudflare" },
          body: '<html><head><title>Just a moment...</title></head><body><script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script></body></html>',
        },
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain("Managed Challenge");
    expect(strings(r, "failures")[0]).toMatch(
      /^\/cart answers a request naming ChatGPT-User with .+ instead of the cart \(.+\), so that request never reaches the cart document$/,
    );
  });

  // A challenge served only to the unverified ChatGPT-User request, while the
  // browser got the cart, can be impersonation defence, so it warns.
  it("warns on a challenge page served only to the ChatGPT-User request", async () => {
    const { result } = run({
      markup: SHOPIFY,
      paths: { "/cart": {} },
      agentPaths: {
        "/cart": {
          headers: { server: "cloudflare" },
          body: '<html><head><title>Just a moment...</title></head><body><script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script></body></html>',
        },
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "failures")).toEqual([]);
    expect(r.message).toBe(
      "/cart answers a request naming ChatGPT-User with Cloudflare Turnstile / Managed Challenge instead of the cart (Cloudflare bot challenge detected), so that request never reaches the cart document. A browser got the cart. That can be the edge's defence against an unverified request naming the agent; the real agent, from OpenAI's published ranges, may be answered differently",
    );
  });

  it("warns on a challenge widget served only to the ChatGPT-User request", async () => {
    const { result } = run({
      markup: SHOPIFY,
      paths: { "/cart": {} },
      agentPaths: {
        "/cart": {
          body: '<html><body><div class="cf-turnstile" data-sitekey="0x0000"></div><script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script></body></html>',
        },
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(r.message).toBe(
      "/cart mounts Cloudflare Turnstile on the document served to a request naming ChatGPT-User, which has no readable cart content, so the challenge is the page that request has to read. A browser got the cart. That can be the edge's defence against an unverified request naming the agent; the real agent, from OpenAI's published ranges, may be answered differently",
    );
  });

  // The probe is not the verified agent, so a refusal of it warns, the way an
  // opaque 403 warns in edge parity.
  it("warns on a 403 under ChatGPT-User and names the user agent", async () => {
    const { result } = run({
      markup: SHOPIFY,
      paths: { "/cart": {} },
      agentPaths: { "/cart": { status: 403, body: "" } },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "failures")).toEqual([]);
    expect(r.message).toBe(
      "/cart answers 403 to a request naming ChatGPT-User from the scanner's address, while a browser got 200. That can be the edge's defence against an unverified request naming the agent; the real agent, from OpenAI's published ranges, may be answered differently",
    );
    expect(strings(r, "warnings")[0]).toBe(r.message);
  });

  // A failure beside an agent-only refusal counts the refusal, as edge and
  // commerce parity do.
  it("notes ambiguous agent-only findings beside a failure", async () => {
    const { result } = run({
      paths: {
        "/cart": {},
        "/checkout": {
          finalUrl:
            "https://example.com/account/login?checkout_url=%2Fcheckout",
        },
      },
      agentPaths: { "/cart": { status: 403, body: "" } },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(r.message).toBe(
      "/checkout ends at /account/login for a request naming ChatGPT-User, an account wall on the buy path: a shopper with no account cannot get past it. 1 further finding(s) only the ChatGPT-User request got are ambiguous and listed in details.warnings",
    );
  });

  it("warns on a 429 under ChatGPT-User", async () => {
    const { result } = run({
      markup: SHOPIFY,
      paths: { "/cart": {} },
      agentPaths: { "/cart": { status: 429, body: "" } },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(r.message).toMatch(
      /^\/cart answers 429 to a request naming ChatGPT-User from the scanner's address, while a browser got 200\. /,
    );
  });

  // Compared only against a cart the browser could read: with no cart for the
  // browser either, the refusal shows no difference.
  it("does not compare a ChatGPT-User refusal where the browser got no cart", async () => {
    const { result } = run({
      agentPaths: { "/cart": { status: 403, body: "" } },
    });
    expect((await result).status).toBe(CheckStatus.NotApplicable);
  });

  it("does not judge a cart that rate limits the scanner", async () => {
    const result = await run({
      markup: SHOPIFY,
      paths: { "/cart": { status: 429, body: "" } },
    }).result;
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("rate limit");
  });

  it("asks the store host for its cart when the storefront is on a subdomain", async () => {
    const page = (url: string, body: string) => {
      const context = mockPageContext(url, body);
      context.fetchResult.finalUrl = url;
      return context;
    };
    const ctx = mockCheckContext(
      [
        page(
          "https://example.com/",
          `<html><body>Brand ${SHOPIFY}</body></html>`,
        ),
        page(
          "https://shop.example.com/products/mug",
          `<html><body>${SHOPIFY}<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Mug"}</script></body></html>`,
        ),
      ],
      {},
    );
    const asked: string[] = [];
    ctx.fetch = async (o: FetchOptions) => {
      asked.push(o.url);
      return o.url.endsWith("/robots.txt")
        ? mockFetchResult("", 404)
        : mockFetchResult(CART_BODY, 200, "text/html");
    };
    const result = await new CartHandoffReachabilityAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(new Set(asked)).toEqual(
      new Set([
        "https://shop.example.com/robots.txt",
        "https://shop.example.com/cart",
      ]),
    );
  });

  it("asks its own host when a linked store on another host has no cart", async () => {
    const ctx = mockCheckContext(
      [
        mockPageContext(
          "https://example.com/",
          `<html><body>${SHOPIFY}</body></html>`,
        ),
        mockPageContext(
          "https://shop.example.com/products/mug",
          `<html><body>${SHOPIFY}<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Mug"}</script></body></html>`,
        ),
      ],
      {},
    );
    let ownStatus = 200;
    ctx.fetch = async (o: FetchOptions) =>
      o.url === "https://example.com/cart"
        ? mockFetchResult(CART_BODY, ownStatus, "text/html")
        : mockFetchResult("", 404);
    const passed = await new CartHandoffReachabilityAudit().audit(ctx);
    expect(passed.status).toBe(CheckStatus.Pass);

    ownStatus = 404;
    const failed = await new CartHandoffReachabilityAudit().audit({ ...ctx });
    expect(failed.status).toBe(CheckStatus.Fail);
  });

  describe("with a linked store on another host and a platform on its own", () => {
    const PRODUCT =
      '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Mug"}</script>';
    const OWN = "https://example.com/cart";
    const LINKED = "https://shop.example.com";

    async function twoHosts(
      responses: Record<string, FetchResult>,
      linkedMarkup = SHOPIFY,
    ) {
      const requested: string[] = [];
      const ctx = mockCheckContext(
        [
          mockPageContext(
            "https://example.com/",
            `<html><body>${SHOPIFY}</body></html>`,
          ),
          mockPageContext(
            `${LINKED}/products/mug`,
            `<html><body>${linkedMarkup}${PRODUCT}</body></html>`,
          ),
        ],
        {},
      );
      ctx.fetch = async (o: FetchOptions) => {
        requested.push(o.url);
        return responses[o.url] ?? mockFetchResult("", 404);
      };
      const result = await new CartHandoffReachabilityAudit().audit(ctx);
      return { result, requested };
    }

    const silent = (): FetchResult => ({
      ...mockFetchResult("", 0, ""),
      error: "Request timeout",
    });

    it.each([
      ["answers", mockFetchResult(CART_BODY, 200, "text/html")],
      ["refuses", mockFetchResult("", 403)],
    ])(
      "does not ask its own host, which %s, when robots.txt closes the linked cart",
      async (_, own) => {
        const { result, requested } = await twoHosts({
          [`${LINKED}/robots.txt`]: mockFetchResult(
            "User-agent: *\nDisallow: /cart",
            200,
            "text/plain",
          ),
          [OWN]: own,
        });
        expect(result.status).toBe(CheckStatus.NotApplicable);
        expect(requested).not.toContain(OWN);
      },
    );

    it("does not ask its own host when the linked cart gave no answer", async () => {
      const { result, requested } = await twoHosts({
        [`${LINKED}/cart`]: silent(),
        [OWN]: mockFetchResult("", 403),
      });
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(requested).not.toContain(OWN);
    });

    it("asks each host for the cart path of its own platform", async () => {
      const { result, requested } = await twoHosts(
        { [OWN]: mockFetchResult(CART_BODY, 200, "text/html") },
        '<img src="https://cdn11.bigcommerce.com/s-abc/logo.png">',
      );
      expect(requested).toContain(`${LINKED}/cart.php`);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.details?.["platform"]).toBe("shopify");
      expect(result.found).toContain("cart asked for on https://example.com");
    });
  });

  it("warns on a cart rendered only by JavaScript", async () => {
    const { result } = run({
      markup: SHOPIFY,
      paths: {
        "/cart": {
          body: '<html><body><div id="root"></div><noscript></noscript></body></html>',
        },
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "warnings")[0]).toContain("without JavaScript");
  });

  it("reports a robots.txt Disallow on the cart path and does not fetch it", async () => {
    const { result, requests } = run({
      markup: SHOPIFY,
      paths: { "/cart": {} },
      robots: "User-agent: ChatGPT-User\nDisallow: /cart\n",
    });
    const r = await result;
    expect(strings(r, "disallowedByRobots")).toEqual(["/cart"]);
    expect(requests).toHaveLength(0);
    expect(r.status).toBe(CheckStatus.NotApplicable);
  });

  it("names each challenge widget it knows", () => {
    expect(
      challengeIn('<script src="https://www.google.com/recaptcha/api.js">'),
    ).toBe("reCAPTCHA");
    expect(challengeIn('<div data-sitekey="abc"></div>')).toBe(
      "a data-sitekey widget",
    );
    expect(challengeIn('<script src="https://js.hcaptcha.com/1/api.js">')).toBe(
      "hCaptcha",
    );
    expect(challengeIn(CART_BODY)).toBeUndefined();
  });

  it("does not call a document JS-only when the noscript fallback says something", () => {
    expect(jsOnlyDocument('<div id="root"></div><noscript></noscript>')).toBe(
      true,
    );
    expect(
      jsOnlyDocument(
        `<div id="root"></div><noscript>${"Your cart needs JavaScript. ".repeat(10)}</noscript>`,
      ),
    ).toBe(false);
    expect(jsOnlyDocument(CART_BODY)).toBe(false);
  });
});

describe("CartHandoffReachabilityAudit: verdict branches", () => {
  // Branch coverage added by the evidence and test pass.
  const WOO =
    '<link rel="stylesheet" href="/wp-content/plugins/woocommerce/assets/css/woocommerce.css">';

  it("parses a passing result through AuditResultSchema", async () => {
    const r = await run({ markup: SHOPIFY, paths: { "/cart": {} } }).result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(AuditResultSchema.safeParse(r).success).toBe(true);
    expect(r.displayValue).toBe("1/1 cart path(s) reachable");
  });

  it("parses a failing result through AuditResultSchema", async () => {
    const r = await run({
      markup: SHOPIFY,
      paths: { "/cart": { status: 403 } },
    }).result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(AuditResultSchema.safeParse(r).success).toBe(true);
  });

  it("fails when only the ChatGPT-User request is redirected to a login path", async () => {
    const r = await run({
      markup: SHOPIFY,
      paths: { "/cart": {} },
      agentPaths: {
        "/cart": { finalUrl: "https://example.com/customer/account/login" },
      },
    }).result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain(
      "ends at /customer/account/login for a request naming ChatGPT-User",
    );
  });

  it("probes /cart and /checkout on a WooCommerce store", async () => {
    const { result, requests } = run({
      markup: WOO,
      paths: { "/cart": {}, "/checkout": {} },
    });
    const r = await result;
    const paths = new Set(requests.map((o) => new URL(o.url).pathname));
    expect(paths.has("/cart")).toBe(true);
    expect(paths.has("/checkout")).toBe(true);
    if (r.details?.["platform"] === "woocommerce") {
      expect(r.displayValue).toBe("2/2 cart path(s) reachable");
    }
  });

  it("treats a document with 199 characters of text and no noscript as JS-only", () => {
    expect(jsOnlyDocument(`<html><body>${"a".repeat(199)}</body></html>`)).toBe(
      true,
    );
  });

  it("does not treat a document with 200 characters of text as JS-only", () => {
    expect(jsOnlyDocument(`<html><body>${"a".repeat(200)}</body></html>`)).toBe(
      false,
    );
  });

  it("treats an empty noscript as no fallback", () => {
    expect(
      jsOnlyDocument(
        '<html><body><div id="app"></div><noscript> </noscript></body></html>',
      ),
    ).toBe(true);
  });

  it("does not throw on an unparseable finalUrl", async () => {
    const r = await run({
      markup: SHOPIFY,
      paths: { "/cart": { finalUrl: "http://[" } },
    }).result;
    expect(r.status).toBe(CheckStatus.Pass);
  });

  it("does not say a known store has no cart when robots.txt closes the path", async () => {
    const { result, requests } = run({
      markup: SHOPIFY,
      robots: "User-agent: *\nDisallow: /cart\n",
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.NotApplicable);
    expect(r.message).toContain("robots.txt disallows /cart");
    expect(requests).toHaveLength(0);
    expect(AuditResultSchema.safeParse(r).success).toBe(true);
  });

  it("is notApplicable when every generic path is disallowed for ChatGPT-User", async () => {
    const { result, requests } = run({
      robots:
        "User-agent: ChatGPT-User\nDisallow: /cart\nDisallow: /checkout\n",
      paths: { "/cart": {}, "/checkout": {} },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.NotApplicable);
    expect(requests).toHaveLength(0);
  });
});
