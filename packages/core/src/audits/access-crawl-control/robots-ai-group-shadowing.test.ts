import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { RobotsAiGroupShadowingAudit } from "./robots-ai-group-shadowing";
import {
  attributableFixture,
  mockCheckContext,
  mockFetchResult,
  mockPageContext,
  shellSiteContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import type { FetchResult } from "#core/fetcher";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { AuditResultSchema } from "#core/schemas";
import { CheckStatus } from "#core/types";

function run(
  robots: string | undefined,
  pageUrls: string[] = ["https://example.com/"],
) {
  const audit = new RobotsAiGroupShadowingAudit();
  const pages = pageUrls.map((url, i) =>
    mockPageContext(
      url,
      "<html><head></head><body><main><p>Copy.</p></main></body></html>",
      i,
    ),
  );
  const rootFiles: Record<string, FetchResult> =
    robots === undefined
      ? {}
      : { "/robots.txt": mockFetchResult(robots, 200, "text/plain") };
  return audit.audit(mockCheckContext(pages, rootFiles));
}

describe("RobotsAiGroupShadowingAudit", () => {
  const audit = new RobotsAiGroupShadowingAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when the site serves no robots.txt", () => {
    expect(run(undefined).status).toBe(CheckStatus.NotApplicable);
  });

  // RFC 9309 §2.2.1: once a named group exists, the wildcard is never consulted.
  it("reports a named group that blocks a bot the wildcard allows", () => {
    const result = run(
      "User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n",
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("GPTBot");
  });

  it("reaches the same verdict when the groups are written in the other order", () => {
    const result = run(
      "User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n",
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("GPTBot");
  });

  // The token set is the bot registry's documented AI rows.
  it("reads a documented registry token such as Meta-WebIndexer", () => {
    const result = run(
      "User-agent: *\nAllow: /\n\nUser-agent: Meta-WebIndexer\nDisallow: /\n",
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Meta-WebIndexer");
  });

  it("ignores tokens no operator documents: Bytespider, cohere-ai and Bravebot", () => {
    const result = run(
      [
        "User-agent: *",
        "Allow: /",
        "",
        "User-agent: Bytespider",
        "User-agent: cohere-ai",
        "User-agent: Bravebot",
        "Disallow: /",
      ].join("\n"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("finds nothing when no AI token has a named group", () => {
    const result = run("User-agent: *\nAllow: /\nDisallow: /admin\n");
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // Longest match wins, so the named group's Allow reopens a path the wildcard
  // closed — the protection is silently voided for that bot.
  it("fails when a longer Allow in the named group reopens a wildcard-disallowed path", () => {
    const result = run(
      "User-agent: *\nDisallow: /blog\n\nUser-agent: GPTBot\nDisallow: /blog\nAllow: /blog/2026\n",
      ["https://example.com/", "https://example.com/blog/2026/x"],
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("/blog/2026");
  });

  // RFC 9309 §2.2.2: on equal pattern length, Allow wins.
  it("fails when an equal-length Allow ties with a Disallow in the named group", () => {
    const result = run(
      "User-agent: *\nDisallow: /reports\n\nUser-agent: ClaudeBot\nDisallow: /reports\nAllow: /reports\n",
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("/reports");
  });

  // A named group with no rules matches, obeys nothing, and the wildcard is
  // never read — so every wildcard Disallow evaporates for that bot.
  it("fails a named AI group that carries no Allow or Disallow rule at all", () => {
    const result = run(
      "User-agent: *\nDisallow: /private\n\nUser-agent: PerplexityBot\nCrawl-delay: 10\n",
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("PerplexityBot");
  });

  it("passes when the named group matches the wildcard policy exactly", () => {
    const result = run(
      "User-agent: *\nDisallow: /admin\n\nUser-agent: GPTBot\nDisallow: /admin\n",
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("reports the robots.txt as the finding location", () => {
    const result = run(
      "User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n",
    );
    expect(result.found).toContain("GPTBot");
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new RobotsAiGroupShadowingAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      RobotsAiGroupShadowingAudit.meta.id,
    );
    expect(
      plan.skipped.find(
        (stub) => stub.id === RobotsAiGroupShadowingAudit.meta.id,
      )?.status,
    ).toBe(CheckStatus.NotApplicable);
  });

  // `requires` deliberately omits `rendered-body`: the verdict comes from
  // robots.txt, and the pages only widen the set of probe paths.
  it("still judges a page that served no readable text", async () => {
    const robots = mockFetchResult(
      "User-agent: *\nAllow: /\n",
      200,
      "text/plain",
    );
    const result = new RobotsAiGroupShadowingAudit().audit(
      shellSiteContext(undefined, { "/robots.txt": robots }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });
});

// Edge cases added in the evidence and test pass.
describe("RobotsAiGroupShadowingAudit edge cases", () => {
  const audit = new RobotsAiGroupShadowingAudit();
  const read = (body: string, status = 200) =>
    audit.audit(
      mockCheckContext([], { "/robots.txt": mockFetchResult(body, status) }),
    );

  it("fails when a group holding only Crawl-delay voids wildcard Disallows", () => {
    const result = read(
      "User-agent: *\nDisallow: /admin\n\nUser-agent: GPTBot\nCrawl-delay: 5\n",
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain(
      "has a group with no Allow or Disallow rule",
    );
  });

  it("passes an empty named group when the wildcard disallows nothing", () => {
    const result = read(
      "User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nCrawl-delay: 5\n",
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails when the named group drops one wildcard Disallow", () => {
    const result = read(
      "User-agent: *\nDisallow: /admin\nDisallow: /checkout\n\nUser-agent: ClaudeBot\nDisallow: /admin\n",
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("ClaudeBot is allowed /checkout");
  });

  it("probes the prefix before a wildcard in a Disallow pattern", () => {
    const result = read(
      "User-agent: *\nDisallow: /private*.pdf\n\nUser-agent: GPTBot\nDisallow: /tmp\n",
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("is not applicable on an empty or 5xx robots.txt", () => {
    expect(read("   ").status).toBe(CheckStatus.NotApplicable);
    expect(read("User-agent: GPTBot\nAllow: /", 503).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("does not throw on a huge or binary robots.txt", () => {
    const huge = `User-agent: GPTBot\n${Array.from({ length: 5000 }, (_, i) => `Disallow: /p${i}`).join("\n")}\nUser-agent: *\nDisallow: /`;
    expect(() => read(huge)).not.toThrow();
    expect(() => read("\u0000\uFFFD:::\nUser-agent: \u0001")).not.toThrow();
  });

  it("returns results that satisfy the result schema", () => {
    for (const body of [
      "User-agent: *\nAllow: /",
      "User-agent: *\nDisallow: /admin\n\nUser-agent: GPTBot\nAllow: /",
      "User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /",
    ]) {
      expect(() => AuditResultSchema.parse(read(body))).not.toThrow();
    }
  });
});
