import { describe, expect, it } from "vitest";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import type { Audit } from "#core/audit";
import { AuditResultSchema } from "#core/schemas";
import { CheckStatus } from "#core/types";
import { AgentGovernanceAudit } from "./agent-governance";
import { AiBotDirectivesAudit } from "./ai-bot-directives";
import { AnthropicAudit } from "./anthropic-ai";
import { GptbotAudit } from "./gptbot";
import { NoBlanketBlockAudit } from "./no-blanket-block";
import { RobotsAiGroupShadowingAudit } from "./robots-ai-group-shadowing";
import { AiCrawlerSurfaceReachabilityAudit } from "#core/audits/machine-discovery/ai-crawler-surface-reachability";

/** `agent` has only a Crawl-delay; the next group blocks the whole site. */
const joined = (agent: string) =>
  `User-agent: ${agent}\nCrawl-delay: 10\n\nUser-agent: ExampleBot\nDisallow: /\n`;

const context = (robots: string) =>
  mockCheckContext([], { "/robots.txt": mockFetchResult(robots, 200) });

describe("a block that depends on how a parser reads Crawl-delay", () => {
  it.each<[string, Audit, string]>([
    ["no-blanket-block", new NoBlanketBlockAudit(), "*"],
    ["agent-governance", new AgentGovernanceAudit(), "*"],
    ["gptbot", new GptbotAudit(), "GPTBot"],
    ["gptbot through the catch-all", new GptbotAudit(), "*"],
    ["anthropic-ai", new AnthropicAudit(), "ClaudeBot"],
    ["ai-bot-directives", new AiBotDirectivesAudit(), "YouBot"],
  ])("%s warns and names the cause", async (_name, audit, agent) => {
    const result = await audit.audit(context(joined(agent)));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain('has "crawl-delay" but no Allow');
    expect(() => AuditResultSchema.parse(result)).not.toThrow();
  });

  it.each([
    ["a rule under the agent", "User-agent: *\nCrawl-delay: 10\nDisallow: /\n"],
    [
      "agents listed together",
      "User-agent: *\nUser-agent: ExampleBot\nDisallow: /\n",
    ],
    [
      "a second group that blocks it anyway",
      `${joined("*")}\nUser-agent: *\nDisallow: /\n`,
    ],
  ])("still fails on a block every parser sees: %s", async (_name, robots) => {
    const result = await new NoBlanketBlockAudit().audit(context(robots));
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("shadowing warns when only some parsers void the wildcard rules", () => {
    const result = new RobotsAiGroupShadowingAudit().audit(
      context(
        "User-agent: GPTBot\nCrawl-delay: 10\n\nUser-agent: *\nDisallow: /admin/\n",
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("depends on the parser");
  });

  it("surface reachability does not fail on the disputed block", async () => {
    const ctx = context(
      `${joined("*")}\nSitemap: https://example.com/sitemap.xml\n`,
    );
    ctx.fetch = async () => mockFetchResult("", 404);
    const result = await new AiCrawlerSurfaceReachabilityAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("surface reachability declines a robots.txt that answers 5xx", async () => {
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult("", 500),
    });
    const result = await new AiCrawlerSurfaceReachabilityAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("robots.txt returned HTTP 500");
  });
});
