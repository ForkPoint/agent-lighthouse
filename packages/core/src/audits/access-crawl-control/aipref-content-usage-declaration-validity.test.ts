import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { AiprefContentUsageDeclarationValidityAudit } from "./aipref-content-usage-declaration-validity";
import {
  challengedSiteContext,
  mockCheckContext,
  mockPageContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import type { FetchResult } from "#core/fetcher";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { AuditResultSchema } from "#core/schemas";
import type { CheckContext } from "#core/check-context";
import {
  AuditTier,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
} from "#core/types";

function site(
  robots?: string,
  headers: Record<string, string> = {},
): CheckContext {
  const page = mockPageContext(
    "https://example.com/",
    "<html><body><p>Hi.</p></body></html>",
  );
  Object.assign(page.fetchResult.headers, headers);
  const rootFiles: Record<string, FetchResult> = {};
  if (robots !== undefined)
    rootFiles["/robots.txt"] = mockFetchResult(robots, 200, "text/plain");
  return mockCheckContext([page], rootFiles);
}

describe("AiprefContentUsageDeclarationValidityAudit", () => {
  const audit = new AiprefContentUsageDeclarationValidityAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when nothing declares a preference", async () => {
    expect(audit.audit(site("User-agent: *\nAllow: /\n")).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("collects declarations at file scope and inside a group", async () => {
    const result = audit.audit(
      site(
        "Content-Usage: search=y\n\nUser-agent: GPTBot\nContent-Usage: train-ai=n\nAllow: /\n",
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["declarations"]).toBe(2);
  });

  it("splits the leading path token before parsing the dictionary", async () => {
    const result = audit.audit(
      site("User-agent: *\nAllow: /\nContent-Usage: /ai-ok/ train-ai=y\n"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["declarations"]).toBe(1);
  });

  it("fails an unknown category token", async () => {
    const result = audit.audit(
      site("User-agent: *\nAllow: /\nContent-Usage: ai-input=n\n"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect((result.details!["syntaxErrors"] as string[])[0]).toContain(
      "not an AIPREF category",
    );
  });

  // draft-ietf-aipref-vocab-09 (2026-12-14) registers `ai-use` beside
  // `train-ai` and `search`; a declaration valid under the draft must pass.
  it("accepts the ai-use category from vocabulary draft -09", async () => {
    const result = audit.audit(
      site("User-agent: *\nAllow: /\nContent-Usage: ai-use=n, train-ai=n\n", {
        "content-usage": "ai-use=n, train-ai=n",
      }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["syntaxErrors"] ?? []).toEqual([]);
  });

  // `yes` parses as a token, so only the vocabulary can catch it — and the
  // message has to say which directive it belongs to.
  it("fails a Content-Signal value and names the syntax", async () => {
    const result = audit.audit(
      site("User-agent: *\nAllow: /\nContent-Usage: train-ai=yes\n"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect((result.details!["syntaxErrors"] as string[])[0]).toContain(
      "Content-Signal syntax",
    );
  });

  it("fails a declaration attached only to a disallowed path, naming the deciding rule", async () => {
    const result = audit.audit(
      site(
        "User-agent: *\nDisallow: /private/\nContent-Usage: /private/ train-ai=y\n",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect((result.details!["inertDeclarations"] as string[])[0]).toContain(
      '"disallow: /private/"',
    );
  });

  it("warns when a valid declaration sits beside an inert one", async () => {
    const result = audit.audit(
      site(
        "User-agent: *\nDisallow: /private/\nContent-Usage: train-ai=n\nContent-Usage: /private/ search=y\n",
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.details?.["inertDeclarations"]).toHaveLength(1);
  });

  it("fails when robots.txt and the response header disagree for the same path", async () => {
    const result = audit.audit(
      site("User-agent: *\nAllow: /\nContent-Usage: train-ai=n\n", {
        "content-usage": "train-ai=y",
      }),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect((result.details!["channelDisagreements"] as string[])[0]).toContain(
      "train-ai over /",
    );
  });

  it("is not applicable when only the Content-Signal directive is present", async () => {
    const result = audit.audit(
      site("User-agent: *\nContent-Signal: ai-train=no\nAllow: /\n"),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.remediation).toBeUndefined();
  });

  it("passes a valid, crawlable, consistent declaration", async () => {
    const result = audit.audit(
      site("User-agent: *\nAllow: /\nContent-Usage: train-ai=n\n", {
        "content-usage": "train-ai=n",
      }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["effectiveDeclarations"]).toBe(2);
  });

  // Finding 1 of the pre-merge review: a bot wall served at HTTP 200 through the
  // site's own edge carries the site's head fragment and its site-wide response
  // headers on a body the site did not write. `origin-reachable` is met there,
  // so the runner must not run this audit against the wall's declaration.
  it("declines a Content-Usage header a bot wall answering 200 attached", async () => {
    const reached = site(undefined, { "content-usage": "train-ai=n" });
    expect(
      audit.audit(reached).status,
      "the same header reached is judged",
    ).toBe(CheckStatus.Pass);

    const challenged = challengedSiteContext(reached.pages, reached.rootFiles);
    const plan = planAudits(challenged, defaultConfig);
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      AiprefContentUsageDeclarationValidityAudit.meta.id,
    );
    expect(
      plan.skipped.find(
        (stub) =>
          stub.id === AiprefContentUsageDeclarationValidityAudit.meta.id,
      )?.status,
    ).toBe(CheckStatus.NotApplicable);
  });

  it("is an informative grade C audit with an id inside the cap", () => {
    const { meta } = AiprefContentUsageDeclarationValidityAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.C);
    expect(meta.tier).toBe(AuditTier.Informative);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
    expect(meta.weight).toBe(0);
    expect(meta.id.length).toBeLessThanOrEqual(64);
  });
});

// Edge cases added in the evidence and test pass.
describe("AiprefContentUsageDeclarationValidityAudit edge cases", () => {
  const audit = new AiprefContentUsageDeclarationValidityAudit();

  it("fails a value outside y and n", () => {
    const result = audit.audit(
      site("User-agent: *\nContent-Usage: train-ai=maybe\n"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["syntaxErrors"]).toEqual([
      'robots.txt line 2: "train-ai=maybe" is not one of y or n',
    ]);
  });

  it("fails a quoted string value", () => {
    const result = audit.audit(
      site(undefined, { "content-usage": 'train-ai="n"' }),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(String(result.details?.["syntaxErrors"])).toContain(
      "carries a string",
    );
  });

  it("fails an empty dictionary member", () => {
    const result = audit.audit(
      site("User-agent: *\nContent-Usage: train-ai=n,,search=y\n"),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(String(result.details?.["syntaxErrors"])).toContain(
      "empty dictionary member",
    );
  });

  it("fails a path token with no dictionary after it", () => {
    const result = audit.audit(site("User-agent: *\nContent-Usage: /blog/ \n"));
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("names the response header source in the error", () => {
    const result = audit.audit(
      site(undefined, { "content-usage": "ai-train=no" }),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(String(result.details?.["syntaxErrors"])).toContain(
      "Content-Usage header on https://example.com/",
    );
  });

  it("passes a valid header with no robots.txt at all", () => {
    const result = audit.audit(
      site(undefined, { "content-usage": "train-ai=n, search=y" }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.displayValue).toBe("2 valid, 0 problem(s)");
  });

  it("does not read Content-Usage from a non-200 robots.txt", () => {
    const ctx = site();
    ctx.rootFiles["/robots.txt"] = mockFetchResult(
      "User-agent: *\nContent-Usage: train-ai=nope\n",
      503,
      "text/plain",
    );
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("No robots.txt and no Content-Usage header");
  });

  it("passes when robots.txt and header agree on the same path", () => {
    const result = audit.audit(
      site("User-agent: *\nContent-Usage: train-ai=n\n", {
        "content-usage": "train-ai=n",
      }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("caps each reported list at twenty entries", () => {
    const lines = Array.from(
      { length: 30 },
      () => "Content-Usage: bogus=y",
    ).join("\n");
    const result = audit.audit(site(`User-agent: *\n${lines}\n`));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["syntaxErrors"]).toHaveLength(20);
  });

  it("does not throw on a huge or binary robots.txt", () => {
    expect(() =>
      audit.audit(site("Disallow: /x\n".repeat(60_000))),
    ).not.toThrow();
    expect(() =>
      audit.audit(site("Content-Usage: \u0000\uFFFD=\n")),
    ).not.toThrow();
  });

  it("returns results that satisfy the result schema", () => {
    for (const ctx of [
      site("User-agent: *\nContent-Usage: train-ai=n\n"),
      site("User-agent: *\nContent-Usage: ai-train=no\n"),
      site(
        "User-agent: *\nDisallow: /x/\nContent-Usage: /x/ train-ai=n\nContent-Usage: train-ai=n\n",
      ),
    ]) {
      expect(() => AuditResultSchema.parse(audit.audit(ctx))).not.toThrow();
    }
  });
});
