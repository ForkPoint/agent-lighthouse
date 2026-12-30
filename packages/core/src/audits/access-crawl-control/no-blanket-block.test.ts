import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { NoBlanketBlockAudit } from "./no-blanket-block";
import {
  attributableFixture,
  mockCheckContext,
  mockFetchResult,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { AuditResultSchema } from "#core/schemas";
import { CheckStatus } from "#core/types";

describe("NoBlanketBlockAudit", () => {
  const audit = new NoBlanketBlockAudit();

  it("passes when wildcard does not blanket-block", async () => {
    const robots = "User-agent: *\nAllow: /\nDisallow: /api/";
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("No blanket Disallow");
  });

  it("passes when wildcard has Disallow: / countered by Allow: /", async () => {
    const robots = "User-agent: *\nDisallow: /\nAllow: /";
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails when wildcard has blanket Disallow: /", async () => {
    const robots = "User-agent: *\nDisallow: /";
    const ctx = mockCheckContext([], {
      "/robots.txt": mockFetchResult(robots, 200),
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("wildcard");
  });

  it("declines an unrecorded read without prescribing a file", async () => {
    const result = await audit.audit(mockCheckContext([], {}));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("no response");
    expect(result.remediation).toBeUndefined();
  });

  it.each([0, 403, 404, 429])(
    "declines status %i even with a rule in the body",
    async (status) => {
      const result = await audit.audit(
        mockCheckContext([], {
          "/robots.txt": mockFetchResult("User-agent: *\nDisallow: /", status),
        }),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.found).toContain(status ? `HTTP ${status}` : "no response");
      expect(result.remediation).toBeUndefined();
    },
  );

  it.each(["", "  ", "<html>Missing</html>", "# no rules"])(
    "declines a response with no parseable directives (%s)",
    async (body) => {
      const result = await audit.audit(
        mockCheckContext([], {
          "/robots.txt": mockFetchResult(body, 200),
        }),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
    },
  );

  it.each([
    "Sitemap: https://example.org/map.xml",
    "User-agent: ExampleBot\nDisallow: /",
  ])("accepts a file without a wildcard block (%s)", async (body) => {
    const result = await audit.audit(
      mockCheckContext([], {
        "/robots.txt": mockFetchResult(body, 200),
      }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new NoBlanketBlockAudit();
    const reached = await instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      NoBlanketBlockAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === NoBlanketBlockAudit.meta.id)
        ?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
});

// Edge cases added in the evidence and test pass.
describe("NoBlanketBlockAudit edge cases", () => {
  const audit = new NoBlanketBlockAudit();
  const ctxFor = (body: string) =>
    mockCheckContext([], { "/robots.txt": mockFetchResult(body, 200) });

  it("fails on a wildcard-pattern blanket block", async () => {
    const result = await audit.audit(ctxFor("User-agent: *\nDisallow: /*"));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("The wildcard rules disallow /");
  });

  it("still fails when a named group allows its own crawler", async () => {
    const result = await audit.audit(
      ctxFor("User-agent: GPTBot\nAllow: /\n\nUser-agent: *\nDisallow: /"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Named groups may allow it");
  });

  it("merges two wildcard groups before deciding", async () => {
    const result = await audit.audit(
      ctxFor("User-agent: *\nDisallow: /admin/\n\nUser-agent: *\nDisallow: /"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("passes on a Sitemap-only file", async () => {
    const result = await audit.audit(
      ctxFor("Sitemap: https://example.com/sitemap.xml"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("passes when only named groups block the root", async () => {
    const result = await audit.audit(ctxFor("User-agent: GPTBot\nDisallow: /"));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not throw on a huge or binary robots.txt", async () => {
    await expect(
      audit.audit(ctxFor("Disallow: /x\n".repeat(60_000))),
    ).resolves.toBeDefined();
    await expect(
      audit.audit(ctxFor("\u0000\uFFFD:::\n")),
    ).resolves.toBeDefined();
  });

  it("returns results that satisfy the result schema", async () => {
    for (const body of [
      "User-agent: *\nAllow: /",
      "User-agent: *\nDisallow: /",
    ]) {
      const result = await audit.audit(ctxFor(body));
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
    }
  });
});

describe("NoBlanketBlockAudit — robots.txt answers a server error", () => {
  const run = (
    first: number,
    second: number,
    headers: Record<string, string> = {},
  ) => {
    const answer = (status: number) => ({
      ...mockFetchResult("", status),
      headers,
    });
    const ctx = mockCheckContext([], { "/robots.txt": answer(first) });
    const calls: string[] = [];
    ctx.fetch = async ({ url }) => {
      calls.push(url);
      return answer(second);
    };
    return Promise.resolve(new NoBlanketBlockAudit().audit(ctx)).then(
      (result) => ({ result, calls }),
    );
  };

  it("warns when two reads both answer 5xx", async () => {
    const { result, calls } = await run(500, 502);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("robots.txt returned HTTP 502 on two reads");
    expect(result.priority).toBe("high");
    expect(calls).toHaveLength(1);
    expect(() => AuditResultSchema.parse(result)).not.toThrow();
  });

  it.each([200, 404, 429])(
    "is not applicable when the second read answers %i",
    async (second) => {
      const { result } = await run(503, second);
      expect(result.status).toBe(CheckStatus.NotApplicable);
    },
  );

  it.each([403, 404, 429])("does not read again after a %i", async (first) => {
    const { result, calls } = await run(first, 500);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(calls).toEqual([]);
  });

  it("does not report a bot challenge served as 503", async () => {
    const { result } = await run(503, 503, { "cf-mitigated": "challenge" });
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });
});
