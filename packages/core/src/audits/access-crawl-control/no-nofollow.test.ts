import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits, runAudits } from "#core/audit-runner";
import { AuditResultSchema } from "#core/schemas";
import { buildScanEvidence } from "#core/scan-evidence";
import { NoNofollowAudit } from "./no-nofollow";
import {
  attributableFixture,
  mockCheckContext,
  mockPageContext,
  shellSiteContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { CheckStatus, PageType } from "#core/types";

describe("NoNofollowAudit", () => {
  const audit = new NoNofollowAudit();

  const clean =
    '<html><head><meta name="robots" content="index, follow" /></head><body>Hi</body></html>';
  const nofollow =
    '<html><head><meta name="robots" content="nofollow" /></head><body>Hi</body></html>';

  it("passes when no pages have nofollow directives", () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", clean),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("No scanned pages have nofollow");
  });

  it("warns when some pages have nofollow directives", () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", clean),
      mockPageContext("https://example.com/about", nofollow, 1),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("have nofollow directives");
  });

  it("fails when all pages have nofollow directives", () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", nofollow),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("have nofollow directives");
  });

  it("declines when no pages were scanned", () => {
    const ctx = mockCheckContext([]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No pages scanned");
  });

  it('passes on a page with no robots meta tag (covers ?? "" nullish fallback)', () => {
    // No <meta name="robots"> → page.meta['robots'] is undefined → ?? '' right branch
    const noMeta =
      "<html><head><title>Page</title></head><body>Content</body></html>";
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", noMeta),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("No scanned pages have nofollow");
  });

  it('shows "+N more" suffix when more than 5 pages have nofollow (warn path)', () => {
    // 1 clean page + 6 nofollow pages → not all have nofollow → warn, length > 5 → "+N more"
    const pages = [
      mockPageContext("https://example.com/", clean),
      ...Array.from({ length: 6 }, (_, i) =>
        mockPageContext(`https://example.com/page${i + 1}`, nofollow, i + 1),
      ),
    ];
    const ctx = mockCheckContext(pages);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("+1 more");
  });

  const page = (head: string, header?: string) => {
    const ctx = mockPageContext(
      "https://example.com/",
      `<html><head>${head}</head><body>Hi</body></html>`,
    );
    if (header) ctx.fetchResult.headers["x-robots-tag"] = header;
    return ctx;
  };
  const FAIL_MESSAGE = "All 1 scanned page(s) have nofollow directives.";
  const PASS_MESSAGE = "No scanned pages have nofollow directives.";

  // No AI crawler operator documents reading a robots directive addressed to
  // its own name, so a gptbot-scoped nofollow binds no documented consumer.
  it.each([
    ["", "gptbot: nofollow"],
    ["", "claudebot: noindex, nofollow"],
    ["", "yandexbot: nofollow"],
    ['<meta name="GPTBot" content="nofollow">', undefined],
    ['<meta name="google-extended" content="nofollow">', undefined],
    ['<meta name="msnbot" content="nofollow">', undefined],
  ])(
    "does not count an undocumented name as nofollow (%s %s)",
    (head, header) => {
      const result = audit.audit(mockCheckContext([page(head, header)]));
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.message).toBe(PASS_MESSAGE);
    },
  );

  // Google, Bing and Apple document these names; Apple: "nofollow: Applebot
  // won't follow any links on the page".
  it.each([
    ['<meta name="robots" content="index, nofollow">', undefined],
    ['<meta name="applebot" content="nofollow">', undefined],
    ['<meta name="googlebot" content="nofollow">', undefined],
    ["", "nofollow"],
    ["", "applebot: nofollow"],
    ["", "googlebot: noindex, nofollow"],
  ])("counts nofollow under a documented name (%s %s)", (head, header) => {
    const result = audit.audit(mockCheckContext([page(head, header)]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toBe(FAIL_MESSAGE);
    expect(result.found).toBe(
      "1/1 pages have nofollow. Nofollow on: https://example.com/",
    );
  });

  // page.meta is last-wins; a later permissive tag does not cancel nofollow.
  it("counts nofollow when a later robots tag is permissive", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          '<meta name="robots" content="nofollow"><meta name="robots" content="index, follow">',
        ),
      ]),
    );
    expect(result.message).toBe(FAIL_MESSAGE);
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new NoNofollowAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      NoNofollowAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === NoNofollowAudit.meta.id)?.status,
    ).toBe(CheckStatus.NotApplicable);
  });

  // `requires` deliberately omits `rendered-body`: the meta tag and the header
  // this audit reads are served whole by a page whose body renders nothing.
  it("still judges a page that served no readable text", async () => {
    const result = new NoNofollowAudit().audit(shellSiteContext());
    expect(result.status).not.toBe(CheckStatus.NotApplicable);
  });
});

describe("no-nofollow page scope", () => {
  const audit = new NoNofollowAudit();
  const blocked = '<meta name="robots" content="nofollow">';

  it.each([false, true])(
    "keeps findings stable on reorder (clean page: %s)",
    (includeClean) => {
      const pages = [
        mockPageContext("https://example.com/z", blocked),
        mockPageContext("https://example.com/a", blocked),
        ...(includeClean
          ? [mockPageContext("https://example.com/clean", "<p>Clean</p>")]
          : []),
      ];
      const result = audit.audit(mockCheckContext(pages));
      expect(result.status).toBe(
        includeClean ? CheckStatus.Warn : CheckStatus.Fail,
      );
      expect(result.pageUrl).toBe("https://example.com/a");
      expect(result.found).toContain("https://example.com/a");
      expect(result.found).toContain("https://example.com/z");
      expect(audit.audit(mockCheckContext([...pages].reverse()))).toEqual(
        result,
      );
      expect(AuditResultSchema.safeParse(result).success).toBe(true);
    },
  );

  it("bounds long URL evidence on partial coverage", () => {
    const pages = [
      mockPageContext("https://example.com/clean", "<p>Clean</p>"),
      ...Array.from({ length: 6 }, (_, index) =>
        mockPageContext(
          `https://example.com/${index}/${"x".repeat(1800)}`,
          blocked,
        ),
      ),
    ];
    const result = audit.audit(mockCheckContext(pages));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("(truncated)");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
    expect(audit.toCheckResult(result).status).toBe(CheckStatus.Warn);
  });

  for (const source of ["declared", "detected"] as const) {
    it.each<PageType>([
      PageType.Homepage,
      PageType.Product,
      PageType.Category,
      PageType.General,
    ])(
      `reads headers on empty-body %s pages with ${source} provenance`,
      async (pageType) => {
        const page = mockPageContext(
          "https://example.com/page",
          "<html><body></body></html>",
        );
        page.pageType = pageType;
        page.pageTypeSource = source;
        page.fetchResult.headers["x-robots-tag"] = "nofollow";
        const ctx = mockCheckContext([page]);
        ctx.evidence = buildScanEvidence({
          requestedUrl: page.url,
          homepageResult: page.fetchResult,
          pages: [page],
          rootFiles: {},
          wafProtection: null,
        });
        expect(ctx.evidence.renderedByPage[page.url]).toBe(false);
        const output = await runAudits(ctx, {
          categories: [
            {
              id: "access-crawl-control",
              name: "Access",
              weight: NoNofollowAudit.meta.weight,
            },
          ],
          audits: {
            "access-crawl-control": [
              {
                meta: NoNofollowAudit.meta,
                create: () => new NoNofollowAudit(),
              },
            ],
          },
        });
        const check = output.categories[0]!.checks[0]!;
        expect(check.status).toBe(CheckStatus.Fail);
        expect(check.weight).toBe(NoNofollowAudit.meta.weight);
        expect(check.pageUrl).toBe(page.url);
        expect(check.details?.found).toContain(page.url);
        expect(check.tags).not.toContain("scan-error");
      },
    );
  }
});

// Edge cases added in the evidence and test pass.
describe("NoNofollowAudit edge cases", () => {
  const audit = new NoNofollowAudit();
  const at = (url: string, head: string) =>
    mockPageContext(url, `<html><head>${head}</head><body>Hi</body></html>`);

  it("reads the nofollow token case-insensitively", () => {
    const result = audit.audit(
      mockCheckContext([
        at("https://example.com/", '<meta name="ROBOTS" content="NoFollow">'),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("does not read nofollow as a substring of another token", () => {
    const result = audit.audit(
      mockCheckContext([
        at(
          "https://example.com/",
          '<meta name="robots" content="nofollowing">',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not yet count none as nofollow (pinned; see Deferred)", () => {
    const result = audit.audit(
      mockCheckContext([
        at("https://example.com/", '<meta name="robots" content="none">'),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("warns at one of two pages and fails at two of two", () => {
    const one = audit.audit(
      mockCheckContext([
        at("https://example.com/", '<meta name="robots" content="nofollow">'),
        at("https://example.com/a", ""),
      ]),
    );
    expect(one.status).toBe(CheckStatus.Warn);
    expect(one.found).toContain("1/2 pages have nofollow");
    const two = audit.audit(
      mockCheckContext([
        at("https://example.com/", '<meta name="robots" content="nofollow">'),
        at("https://example.com/a", '<meta name="robots" content="nofollow">'),
      ]),
    );
    expect(two.status).toBe(CheckStatus.Fail);
  });

  it("does not throw on an empty content attribute or empty page", () => {
    expect(() =>
      audit.audit(
        mockCheckContext([
          at("https://example.com/", '<meta name="robots" content="">'),
          mockPageContext("https://example.com/b", ""),
        ]),
      ),
    ).not.toThrow();
  });

  it("returns results that satisfy the result schema", () => {
    for (const head of ["", '<meta name="robots" content="nofollow">']) {
      const result = audit.audit(
        mockCheckContext([at("https://example.com/", head)]),
      );
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
    }
  });
});
