import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { NoBotDetectionAudit } from "./no-bot-detection";
import {
  attributableFixture,
  mockCheckContext,
  shellSiteContext,
  mockPageContext,
  unreachedSiteContext,
  walledSiteContext,
} from "#core/__tests__/test-utils";
import { AuditResultSchema } from "#core/schemas";
import { CheckStatus } from "#core/types";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { WafProvider } from "#core/waf-detector";

describe("NoBotDetectionAudit", () => {
  const audit = new NoBotDetectionAudit();

  it("passes when no bot-detection scripts are present", () => {
    const pages = [
      mockPageContext(
        "https://example.com/",
        "<html><head></head><body>Welcome</body></html>",
      ),
    ];
    const ctx = mockCheckContext(pages);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("No aggressive bot-detection");
  });

  it("warns when a bot-detection script (reCAPTCHA) is detected", () => {
    const pages = [
      mockPageContext(
        "https://example.com/",
        '<html><head><script src="https://www.google.com/recaptcha/api.js"></script></head><body>Hi</body></html>',
      ),
    ];
    const ctx = mockCheckContext(pages);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Bot-detection scripts detected");
    expect(result.found).toContain("reCAPTCHA");
  });

  it("warns when a Cloudflare Turnstile script is detected", () => {
    const pages = [
      mockPageContext(
        "https://example.com/",
        '<html><head><script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script></head><body>Hi</body></html>',
      ),
    ];
    const ctx = mockCheckContext(pages);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("Cloudflare Turnstile");
  });

  // The dossier grades a form-scoped widget D. A page the scan read was not
  // walled, so a loader on it is not a finding.
  it("passes a readable page that loads Turnstile for its forms", () => {
    const prose = "Browse our collection of jackets, boots and bags. ".repeat(
      10,
    );
    const pages = [
      mockPageContext(
        "https://example.com/",
        `<html><head><script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"></script></head><body><main><h1>Shop</h1><p>${prose}</p></main><form action="/newsletter"><input name="email"></form></body></html>`,
      ),
    ];
    const result = audit.audit(mockCheckContext(pages));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Cloudflare Turnstile");
  });

  // Absent artifact, absent verdict: no wall detected and no page read leaves
  // nothing to judge, so the audit must not warn about bot defenses.
  it("is not applicable when no pages were scanned and no wall was seen", () => {
    const ctx = mockCheckContext([]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No pages were scanned");
  });

  it("is not applicable on a scan that read nothing", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("aggregates a bot-detection service detected across multiple pages", () => {
    // When the same service (reCAPTCHA) appears on two pages, the second hit must
    // reuse the existing map entry (exercising the false branch of
    // `if (!detectedServices.has(serviceName))`).
    const pages = [
      mockPageContext(
        "https://example.com/",
        '<html><head><script src="https://www.google.com/recaptcha/api.js"></script></head><body></body></html>',
      ),
      mockPageContext(
        "https://example.com/contact",
        '<html><head><script src="https://www.google.com/recaptcha/api.js"></script></head><body></body></html>',
      ),
    ];
    const ctx = mockCheckContext(pages);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("reCAPTCHA");
    expect(result.message).toContain("2 page(s)");
  });

  describe("when the scan hit a wall", () => {
    it("fails on a genuine bot defense and names it", () => {
      const ctx = mockCheckContext([
        mockPageContext("https://example.com/", "<html><body></body></html>"),
      ]);
      ctx.wafProtection = {
        isBlocked: true,
        provider: WafProvider.Cloudflare,
        name: "Cloudflare Turnstile / Managed Challenge",
        reason: "Cloudflare bot challenge detected",
      };
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain("Cloudflare");
    });

    // HTTP 429 says "too many requests" — a statement about this scan's rate,
    // not about who the site admits. Failing on it told storefronts that serve
    // GPTBot perfectly well that their firewall blocks AI crawlers.
    it("is notApplicable when the scan was rate-limited", () => {
      const ctx = mockCheckContext([
        mockPageContext("https://example.com/", "<html><body></body></html>"),
      ]);
      ctx.wafProtection = {
        isBlocked: true,
        isRateLimit: true,
        provider: WafProvider.RateLimited,
        name: "Rate limit (HTTP 429)",
        reason: "too many requests",
        statusCode: 429,
      };
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.message).toMatch(/rate-limited/i);
    });
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new NoBotDetectionAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      NoBotDetectionAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === NoBotDetectionAudit.meta.id)
        ?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
  // This direct call pins the audit's local WAF branch. The runner does not
  // publish this finding from an unread scan; it emits an `na` stub instead.
  it("reports the firewall when its local WAF branch is called directly", () => {
    const result = new NoBotDetectionAudit().audit(walledSiteContext());
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Bot-defense firewall detected");
    expect(result.message).toContain("Cloudflare");
  });

  // The weight-1.0 vacuous pass this audit shipped. The detection is a
  // substring search over the served HTML, and a shell serves a mount point
  // and a bundle: the Turnstile loader is inside the bundle, where the search
  // cannot reach it. `requires` is empty so the gate does not decline this —
  // the audit has to.
  it("declines a page that served no readable text", () => {
    const result = new NoBotDetectionAudit().audit(shellSiteContext());
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("no readable text");
  });

  // Ordering again: the guard sits below the detection branches, so a shell
  // that ships a challenge loader in its static HTML is still reported.
  it("still reports a loader a shell serves statically", () => {
    const html =
      '<html lang="en"><head><title>Shop</title>' +
      '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script></head>' +
      '<body><div id="root"></div></body></html>';
    const result = new NoBotDetectionAudit().audit(shellSiteContext(html));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Cloudflare Turnstile");
  });
});

// Edge cases added in the evidence and test pass.
describe("NoBotDetectionAudit edge cases", () => {
  const audit = new NoBotDetectionAudit();
  const shell = (head: string) =>
    mockPageContext(
      "https://example.com/",
      `<html><head>${head}</head><body></body></html>`,
    );

  it.each([
    ["DataDome", '<script src="https://js.datadome.co/tags.js"></script>'],
    ["hCaptcha", '<script src="https://js.hcaptcha.com/1/api.js"></script>'],
  ])("warns on a %s loader on a page with no readable text", (name, head) => {
    const result = audit.audit(mockCheckContext([shell(head)]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe(`Detected: ${name}`);
  });

  it("matches loader hostnames case-insensitively", () => {
    const result = audit.audit(
      mockCheckContext([
        shell(
          '<script src="https://CHALLENGES.CLOUDFLARE.COM/turnstile/v0/api.js"></script>',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("Cloudflare Turnstile");
  });

  it("does not let a rate limit hide behind the blocked branch", () => {
    const ctx = mockCheckContext([shell("")]);
    ctx.wafProtection = {
      isBlocked: true,
      isRateLimit: true,
      provider: WafProvider.Cloudflare,
      name: "Cloudflare",
      reason: "HTTP 429",
    };
    expect(audit.audit(ctx).status).toBe(CheckStatus.NotApplicable);
  });

  it("does not throw on an empty page body", () => {
    const page = mockPageContext("https://example.com/", "");
    expect(() => audit.audit(mockCheckContext([page]))).not.toThrow();
  });

  it("returns results that satisfy the result schema", () => {
    const walled = mockCheckContext([shell("")]);
    walled.wafProtection = {
      isBlocked: true,
      provider: WafProvider.Cloudflare,
      name: "Cloudflare",
      reason: "challenge",
    };
    for (const ctx of [
      walled,
      mockCheckContext([
        shell(
          '<script src="https://www.google.com/recaptcha/api.js"></script>',
        ),
      ]),
      mockCheckContext([
        mockPageContext("https://example.com/", "<p>Welcome to the shop.</p>"),
      ]),
    ]) {
      expect(() => AuditResultSchema.parse(audit.audit(ctx))).not.toThrow();
    }
  });
});
