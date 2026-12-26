import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { AiContentDeclarationAudit } from "./ai-content-declaration";
import {
  challengedSiteContext,
  mockCheckContext,
  mockPageContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { AuditResultSchema } from "#core/schemas";
import type { PageContext } from "#core/check-context";
import {
  AuditTier,
  CheckPriority,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
} from "#core/types";

const page = (head: string, url = "https://example.com/"): PageContext =>
  mockPageContext(
    url,
    `<html lang="en"><head>${head}</head><body></body></html>`,
  );

/** Attach a response header to a page, the way a real fetch would. */
function withHeader(p: PageContext, name: string, value: string): PageContext {
  p.fetchResult.headers[name] = value;
  return p;
}

describe("AiContentDeclarationAudit", () => {
  const audit = new AiContentDeclarationAudit();

  it("returns na on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  describe("absence is not a defect", () => {
    // The old audit failed 100% of real sites at medium priority for a tag
    // that does not exist as a standard. Pure score noise, and misinformation.
    it("is na when the site declares nothing", () => {
      const result = audit.audit(
        mockCheckContext([page("<title>Plain</title>")]),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.status).not.toBe(CheckStatus.Fail);
    });

    it("never returns fail for any input", () => {
      for (const html of [
        "",
        '<meta name="noai">',
        '<meta name="ai-content-declaration" content="x">',
      ]) {
        expect(audit.audit(mockCheckContext([page(html)])).status).not.toBe(
          CheckStatus.Fail,
        );
      }
    });
  });

  describe("AIPREF Content-Usage — the standards-track path", () => {
    it("passes on a Content-Usage response header", () => {
      const result = audit.audit(
        mockCheckContext([withHeader(page(""), "content-usage", "ai-train=n")]),
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("Content-Usage");
      expect(result.found).toContain("ai-train=n");
    });

    it("passes on a Content-Usage rule in robots.txt", () => {
      const result = audit.audit(
        mockCheckContext([page("")], {
          "/robots.txt": mockFetchResult(
            "User-agent: *\nContent-Usage: ai-train=n\nAllow: /",
            200,
            "text/plain",
          ),
        }),
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("robots.txt");
    });

    it("prefers the header over a head-level declaration", () => {
      const result = audit.audit(
        mockCheckContext([
          withHeader(page('<meta name="noai">'), "content-usage", "ai-train=n"),
        ]),
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });
  });

  describe("noai / noimageai — real convention, no documented consumer", () => {
    it('warns on a bare <meta name="noai"> with no content attribute', () => {
      const result = audit.audit(
        mockCheckContext([page('<meta name="noai">')]),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.found).toContain("noai");
    });

    it("reads noai and noimageai as tokens of meta robots", () => {
      const result = audit.audit(
        mockCheckContext([
          page('<meta name="robots" content="index, noai, noimageai">'),
        ]),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.found).toContain("noai");
      expect(result.found).toContain("noimageai");
    });

    it("does not match noai inside an unrelated robots token", () => {
      const result = audit.audit(
        mockCheckContext([
          page('<meta name="robots" content="noarchive, nosnippet">'),
        ]),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
    });

    it("says plainly that no AI vendor documents honoring these names", () => {
      const result = audit.audit(
        mockCheckContext([page('<meta name="noai">')]),
      );
      expect((result.message ?? "").toLowerCase()).toContain(
        "no ai vendor documents",
      );
      expect(result.message).toContain("robots.txt");
    });

    it("scans every page, not just the first", () => {
      const result = audit.audit(
        mockCheckContext([
          page(""),
          page('<meta name="noai">', "https://example.com/blog"),
        ]),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.pageUrl).toBe("https://example.com/blog");
    });
  });

  describe("the invented directive name is reported as invented", () => {
    it("warns that ai-content-declaration is not a real directive", () => {
      const result = audit.audit(
        mockCheckContext([
          page(
            '<meta name="ai-content-declaration" content="https://example.com/llms.txt">',
          ),
        ]),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("ai-content-declaration");
      expect(result.message).toContain("no specification");
    });

    // A bare `<meta name="ai-content-declaration">` carries no content
    // attribute, so it never reaches `page.meta` — the tag is still on the
    // page, and it is still the invented name.
    it("detects the tag when it carries no content attribute", () => {
      const result = audit.audit(
        mockCheckContext([page('<meta name="ai-content-declaration">')]),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("no specification");
    });

    // The old audit warned "not a valid URL" against the value format the real
    // aicontentdeclaration.org proposal actually uses. It no longer judges the
    // value at all, because no spec defines what a valid one would be.
    it("does not judge the value format", () => {
      const url = audit.audit(
        mockCheckContext([
          page(
            '<meta name="ai-content-declaration" content="https://x.test/p">',
          ),
        ]),
      );
      const prose = audit.audit(
        mockCheckContext([
          page('<meta name="ai-content-declaration" content="AI-generated">'),
        ]),
      );
      expect(url.status).toBe(prose.status);
      expect(prose.message).not.toContain("not a valid URL");
    });
  });

  describe("non-double-counting with tdm-rep", () => {
    it("ignores tdm-reservation, which access-crawl-control/tdm-rep owns", () => {
      const result = audit.audit(
        mockCheckContext([page('<meta name="tdm-reservation" content="1">')]),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
    });
  });

  describe("meta contract", () => {
    const meta = AiContentDeclarationAudit.meta;

    it("is grade D, experimental, weight 0, informative", () => {
      expect(meta.id).toBe("access-crawl-control/ai-content-declaration");
      expect(meta.evidenceGrade).toBe(EvidenceGrade.D);
      expect(meta.tier).toBe(AuditTier.Experimental);
      expect(meta.weight).toBe(0);
      expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
    });

    // The misinformation the code review called out: the shipped copy told
    // users GPTBot and ClaudeBot read this tag. Both document robots.txt only.
    it("no longer claims GPTBot or ClaudeBot consume a meta tag", () => {
      const copy = JSON.stringify(meta);
      expect(copy).not.toContain("GPTBot");
      expect(copy).not.toContain("ClaudeBot");
    });

    it("drops the priority to low", () => {
      expect(meta.defaultPriority).toBe(CheckPriority.Low);
    });
  });

  // Finding 1 of the pre-merge review: a bot wall served at HTTP 200 through the
  // site's own edge carries the site's head fragment and its site-wide response
  // headers on a body the site did not write. `origin-reachable` is met there,
  // so the runner must not run this audit against the wall's declaration.
  it("declines a Content-Usage header read off a bot wall answering 200", () => {
    const pages = [
      withHeader(page("<title>Plain</title>"), "content-usage", "train-ai=n"),
    ];
    expect(
      audit.audit(mockCheckContext(pages)).status,
      "the same header reached is judged",
    ).toBe(CheckStatus.Pass);
    const plan = planAudits(challengedSiteContext(pages), defaultConfig);
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      AiContentDeclarationAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === AiContentDeclarationAudit.meta.id)
        ?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
});

// Edge cases added in the evidence and test pass.
describe("AiContentDeclarationAudit edge cases", () => {
  const audit = new AiContentDeclarationAudit();
  const robotsCtx = (body: string, status = 200) =>
    mockCheckContext([page("")], {
      "/robots.txt": mockFetchResult(body, status),
    });

  it("does not read a commented-out Content-Usage rule", () => {
    const result = audit.audit(
      robotsCtx("User-agent: *\n# Content-Usage: train-ai=n\nAllow: /"),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("does not read Content-Usage from a non-200 robots.txt", () => {
    const result = audit.audit(robotsCtx("Content-Usage: train-ai=n", 404));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("reads the robots.txt rule case-insensitively", () => {
    const result = audit.audit(
      robotsCtx("User-agent: *\ncontent-usage: train-ai=n"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("train-ai=n (robots.txt)");
  });

  it("does not read the next line as the value of an empty Content-Usage rule", () => {
    const result = audit.audit(
      robotsCtx("User-agent: *\nContent-Usage:   \nAllow: /"),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found ?? "").not.toContain("Allow");
  });

  it("reads a later non-empty Content-Usage rule after an empty one", () => {
    const result = audit.audit(
      robotsCtx(
        "User-agent: *\r\nContent-Usage:\r\nAllow: /\r\nContent-Usage: train-ai=n\r\n",
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("train-ai=n (robots.txt)");
  });

  it("ignores a whitespace-only Content-Usage header", () => {
    const result = audit.audit(
      mockCheckContext([withHeader(page(""), "content-usage", "   ")]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("warns once per name when noai appears in both forms", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          '<meta name="noai"><meta name="robots" content="noai, noimageai">',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("Head-level declarations only: noai, noimageai");
  });

  it("names both the opt-out and the invented name when both appear", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          '<meta name="noai"><meta name="ai-content-declaration" content="x">',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe(
      "Head-level declarations only: noai, ai-content-declaration",
    );
  });

  it("does not throw on a huge or binary robots.txt", () => {
    expect(() =>
      audit.audit(robotsCtx("Disallow: /x\n".repeat(60_000))),
    ).not.toThrow();
    expect(() => audit.audit(robotsCtx("\u0000\uFFFD:::\n"))).not.toThrow();
  });

  it("returns results that satisfy the result schema", () => {
    for (const ctx of [
      robotsCtx("Content-Usage: train-ai=n"),
      mockCheckContext([page('<meta name="noai">')]),
      mockCheckContext([page("")]),
    ]) {
      expect(() => AuditResultSchema.parse(audit.audit(ctx))).not.toThrow();
    }
  });
});
