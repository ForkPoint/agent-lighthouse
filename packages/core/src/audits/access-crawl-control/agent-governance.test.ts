import { describe, it, expect } from "vitest";
import { AgentGovernanceAudit } from "./agent-governance";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { AuditResultSchema } from "#core/schemas";
import { CheckStatus } from "#core/types";

describe("AgentGovernanceAudit", () => {
  const audit = new AgentGovernanceAudit();

  it("passes when both categories have >= 2 explicit groups", () => {
    const robots = [
      "User-agent: GPTBot",
      "Disallow: /",
      "",
      "User-agent: CCBot",
      "Disallow: /",
      "",
      "User-agent: ChatGPT-User",
      "Allow: /",
      "",
      "User-agent: Claude-User",
      "Allow: /",
      "",
      "User-agent: *",
      "Allow: /",
    ].join("\n");
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("2 training crawler(s)");
    expect(result.details?.["trainingAgents"]).toEqual(["GPTBot", "CCBot"]);
    expect(result.details?.["realtimeAgents"]).toEqual([
      "ChatGPT-User",
      "Claude-User",
    ]);
  });

  // The details survived inside the raw AuditResult but used to be stripped by
  // schema validation, so no report ever saw them.
  it("exposes the agent lists as structured details on the CheckResult", () => {
    const robots = [
      "User-agent: GPTBot",
      "Disallow: /",
      "",
      "User-agent: CCBot",
      "Disallow: /",
      "",
      "User-agent: ChatGPT-User",
      "Allow: /",
      "",
      "User-agent: Claude-User",
      "Allow: /",
      "",
      "User-agent: *",
      "Allow: /",
    ].join("\n");
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const check = audit.toCheckResult(audit.audit(ctx));
    expect(check.details?.["trainingAgents"]).toEqual(["GPTBot", "CCBot"]);
    expect(check.details?.["hasCatchAll"]).toBe(true);
  });

  it("passes when the two categories are explicitly treated differently", () => {
    const robots = [
      "User-agent: GPTBot",
      "Disallow: /",
      "",
      "User-agent: ChatGPT-User",
      "Allow: /",
      "",
      "User-agent: *",
      "Allow: /",
    ].join("\n");
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("different policies");
  });

  it("warns when only training crawlers are explicitly named", () => {
    const robots = [
      "User-agent: GPTBot",
      "Disallow: /",
      "",
      "User-agent: *",
      "Allow: /",
    ].join("\n");
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Only training crawlers");
    expect(result.details?.["trainingAgents"]).toEqual(["GPTBot"]);
    expect(result.details?.["realtimeAgents"]).toEqual([]);
  });

  // RFC 9309 §2.2.1: a crawler falls back to `*` only when no group matches its
  // own token, so an open catch-all already grants every named agent the same
  // full access that writing the groups out would. Nothing to separate, and no
  // vendor rewards the groups being present, so this is `na` rather than a
  // failure the site owner is asked to fix.
  it("is not applicable when an open catch-all already allows every agent", () => {
    const robots = "User-agent: *\nAllow: /\nDisallow: /api/";
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.details?.["hasCatchAll"]).toBe(true);
  });

  // The one case the evidence does support: the fallback carries a blanket
  // block onto the live retrieval agents too, which is the outcome a site
  // blocking dataset crawlers usually does not intend.
  it("fails when a blanket catch-all block shuts out the live agents as well", () => {
    const robots = "User-agent: *\nDisallow: /";
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("live conversational agents");
  });

  // A blanket block with a named exception is exactly the differentiation the
  // audit exists to reward, so it must not be caught by the blanket-block arm.
  it("does not fail a blanket block that carves out a named live agent", () => {
    const robots =
      "User-agent: *\nDisallow: /\n\nUser-agent: ChatGPT-User\nAllow: /";
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).not.toBe(CheckStatus.Fail);
  });

  it("is not applicable when robots.txt is missing", () => {
    const ctx = mockCheckContext([], {});
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No robots.txt found");
  });

  it("is not applicable when robots.txt returns non-200", () => {
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult("", 404),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });
  // The crawler tables follow the vendors' crawler pages (verified 2026-10-19).
  it("counts ClaudeBot as a training crawler and ignores the legacy anthropic-ai token", () => {
    const robots = [
      "User-agent: anthropic-ai",
      "Disallow: /",
      "",
      "User-agent: ClaudeBot",
      "Disallow: /",
      "",
      "User-agent: Perplexity-User",
      "Allow: /",
    ].join("\n");
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["trainingAgents"]).toEqual(["ClaudeBot"]);
    expect(result.details?.["realtimeAgents"]).toEqual(["Perplexity-User"]);
  });

  it("counts PerplexityBot as a live agent, not a training crawler", () => {
    const robots = "User-agent: PerplexityBot\nDisallow: /";
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.details?.["trainingAgents"]).toEqual([]);
    expect(result.details?.["realtimeAgents"]).toEqual(["PerplexityBot"]);
  });

  it("does not count Bravebot, which Brave says sends no user agent of its own", () => {
    const robots =
      "User-agent: Bravebot\nDisallow: /\n\nUser-agent: *\nAllow: /";
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.details?.["realtimeAgents"]).toEqual([]);
  });

  it("does not count Bytespider or cohere-ai, which no operator documents", () => {
    const robots = [
      "User-agent: Bytespider",
      "Disallow: /",
      "",
      "User-agent: cohere-ai",
      "Disallow: /",
      "",
      "User-agent: *",
      "Allow: /",
    ].join("\n");
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.details?.["trainingAgents"]).toEqual([]);
  });

  it("does not say a category is unnamed when both are named too thinly", () => {
    const robots = [
      "User-agent: GPTBot",
      "Allow: /",
      "",
      "User-agent: OAI-SearchBot",
      "Allow: /",
    ].join("\n");
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).not.toContain("no rules for");
    expect(result.message).toBe(
      "robots.txt names both training crawlers and live conversational agents under the same policy, but only 1 training crawler and 1 live conversational agent, too few to separate the two.",
    );
  });

  // Three training crawlers clear the bar on their own; only the live side is thin.
  it("names only the thin side when the other has enough", () => {
    const robots = [
      "User-agent: GPTBot",
      "User-agent: CCBot",
      "User-agent: ClaudeBot",
      "User-agent: ChatGPT-User",
      "Allow: /",
    ].join("\n");
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toBe(
      "robots.txt names both training crawlers and live conversational agents under the same policy, but only 1 live conversational agent, too few to separate the two.",
    );
  });
});

// Edge cases added in the evidence and test pass.
describe("AgentGovernanceAudit edge cases", () => {
  const audit = new AgentGovernanceAudit();
  const ctxFor = (body: string, status = 200) =>
    mockCheckContext([], { "/robots.txt": mockFetchResult(body, status) });
  const group = (agent: string, rule: string) =>
    `User-agent: ${agent}\n${rule}\n`;

  it("warns when only live conversational agents are named", () => {
    const result = audit.audit(
      ctxFor(
        group("ChatGPT-User", "Allow: /") + group("Claude-User", "Allow: /"),
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain(
      "Only live conversational agents are explicitly governed",
    );
    expect(result.message).toContain("no rules for training crawlers");
  });

  it("warns at two training crawlers and one live agent under one policy", () => {
    const result = audit.audit(
      ctxFor(
        group("GPTBot", "Allow: /") +
          group("CCBot", "Allow: /") +
          group("ChatGPT-User", "Allow: /"),
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("1 live conversational agent");
    expect(result.message).not.toContain("training crawler and");
  });

  it("passes at exactly two of each under one policy", () => {
    const result = audit.audit(
      ctxFor(
        group("GPTBot", "Allow: /") +
          group("CCBot", "Allow: /") +
          group("ChatGPT-User", "Allow: /") +
          group("Claude-User", "Allow: /"),
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).not.toContain("with different policies");
  });

  it("passes one of each when their policies differ", () => {
    const result = audit.audit(
      ctxFor(
        group("GPTBot", "Disallow: /") + group("ChatGPT-User", "Allow: /"),
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("with different policies");
  });

  it("warns one of each under the same policy, naming both thin sides", () => {
    const result = audit.audit(
      ctxFor(
        group("GPTBot", "Disallow: /") + group("ChatGPT-User", "Disallow: /"),
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain(
      "1 training crawler and 1 live conversational agent",
    );
  });

  it("is not applicable when robots.txt names no agent and has no catch-all", () => {
    const result = audit.audit(ctxFor(group("SomeOtherBot", "Disallow: /")));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("No restrictions in robots.txt");
  });

  it("fails a wildcard blanket block in the catch-all", () => {
    const result = audit.audit(ctxFor(group("*", "Disallow: /*")));
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("is not applicable when the catch-all only blocks a sub-path", () => {
    const result = audit.audit(ctxFor(group("*", "Disallow: /admin/")));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("Catch-all grants access");
  });

  it("is not applicable on an empty 200 robots.txt", () => {
    const result = audit.audit(ctxFor(""));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("No robots.txt found");
  });

  it("is not applicable on a 5xx robots.txt", () => {
    expect(audit.audit(ctxFor(group("*", "Disallow: /"), 503)).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("matches agent names case-insensitively", () => {
    const result = audit.audit(
      ctxFor(
        group("gptbot", "Disallow: /") + group("chatgpt-user", "Allow: /"),
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not count a versioned token as a named group", () => {
    // Pinned behaviour: this audit requires the token written bare (see the
    // explicitlyNamed JSDoc), unlike the per-bot audits.
    const result = audit.audit(
      ctxFor(
        group("GPTBot/1.1", "Disallow: /") + group("ChatGPT-User", "Allow: /"),
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Only live conversational agents");
  });

  it("does not throw on an HTML page served as robots.txt", () => {
    const result = audit.audit(ctxFor("<html><body>Not found</body></html>"));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("does not throw on a huge or binary robots.txt", () => {
    expect(() =>
      audit.audit(ctxFor("Disallow: /x\n".repeat(60_000))),
    ).not.toThrow();
    expect(() => audit.audit(ctxFor("\u0000\uFFFD:::\n"))).not.toThrow();
  });

  it("returns results that satisfy the result schema", () => {
    for (const body of [
      group("*", "Disallow: /"),
      group("*", "Allow: /"),
      group("GPTBot", "Disallow: /") + group("ChatGPT-User", "Allow: /"),
      group("GPTBot", "Disallow: /"),
    ]) {
      const result = audit.audit(ctxFor(body));
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
      expect(result.details?.["trainingAgents"]).toBeDefined();
    }
  });
});
