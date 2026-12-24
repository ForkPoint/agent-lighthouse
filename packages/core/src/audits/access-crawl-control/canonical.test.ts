import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { CanonicalLinksAudit } from "./canonical";
import {
  challengedSiteContext,
  mockCheckContext,
  mockPageContext,
} from "#core/__tests__/test-utils";
import { AuditResultSchema } from "#core/schemas";
import { CheckPriority, CheckStatus } from "#core/types";

const page = (url: string, head: string, index = 0) =>
  mockPageContext(
    url,
    `<html lang="en"><head>${head}</head><body>Hi</body></html>`,
    index,
  );

const self = (url: string, index = 0) =>
  page(url, `<link rel="canonical" href="${url}">`, index);

describe("CanonicalLinksAudit", () => {
  const audit = new CanonicalLinksAudit();

  it("passes when every page is self-referentially canonical", () => {
    const ctx = mockCheckContext([
      self("https://example.com/"),
      self("https://example.com/about", 1),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // The failure mode the graded mechanism actually warns about: v1 scored it 1.0.
  it("fails when several pages collapse onto the homepage", () => {
    const ctx = mockCheckContext([
      self("https://example.com/"),
      page(
        "https://example.com/about",
        '<link rel="canonical" href="https://example.com/">',
        1,
      ),
      page(
        "https://example.com/pricing",
        '<link rel="canonical" href="https://example.com/">',
        2,
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.priority).toBe(CheckPriority.High);
    expect(result.message).toContain("homepage");
  });

  // Lower boundary of the non-root collapse threshold: one page pointing at a
  // genuinely different URL is ordinary pagination. Drop the threshold to 1 and
  // this test fails.
  it("does not report one page that legitimately canonicalizes elsewhere", () => {
    const ctx = mockCheckContext([
      self("https://example.com/blog"),
      page(
        "https://example.com/blog/page/2",
        '<link rel="canonical" href="https://example.com/blog">',
        1,
      ),
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
  });

  // Lower boundary of the homepage-collapse threshold. Drop it to 1 and this
  // test fails.
  it("does not fail when exactly one page canonicalizes onto the homepage", () => {
    const ctx = mockCheckContext([
      self("https://example.com/"),
      page(
        "https://example.com/about",
        '<link rel="canonical" href="https://example.com/">',
        1,
      ),
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
  });

  // The majority half of the non-root rule: 2 of 5 declaring pages is a pair of
  // variants, not a template bug.
  it("does not warn when a minority of declaring pages share a non-root target", () => {
    const ctx = mockCheckContext([
      self("https://example.com/"),
      page(
        "https://example.com/a",
        '<link rel="canonical" href="https://example.com/hub">',
        1,
      ),
      page(
        "https://example.com/b",
        '<link rel="canonical" href="https://example.com/hub">',
        2,
      ),
      self("https://example.com/c", 3),
      self("https://example.com/d", 4),
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
  });

  it("warns when most pages collapse onto one non-root URL", () => {
    const ctx = mockCheckContext([
      self("https://example.com/"),
      page(
        "https://example.com/a",
        '<link rel="canonical" href="https://example.com/hub">',
        1,
      ),
      page(
        "https://example.com/b",
        '<link rel="canonical" href="https://example.com/hub">',
        2,
      ),
      page(
        "https://example.com/c",
        '<link rel="canonical" href="https://example.com/hub">',
        3,
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("collapse");
  });

  it("matches rel case-insensitively and token-wise", () => {
    const ctx = mockCheckContext([
      page(
        "https://example.com/",
        '<link rel=" Canonical " href="https://example.com/">',
      ),
      page(
        "https://example.com/x",
        '<link rel="shortlink canonical" href="https://example.com/x">',
        1,
      ),
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
  });

  // v1 warned on a relative canonical; resolving it against the page URL makes
  // it unambiguous, which is exactly what the rewrite header asks for.
  it("resolves a relative canonical against the page URL", () => {
    const ctx = mockCheckContext([
      page("https://example.com/page", '<link rel="canonical" href="/page">'),
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
  });

  it("normalizes trailing slash and case when comparing to the page URL", () => {
    const ctx = mockCheckContext([
      page(
        "https://example.com/Page/",
        '<link rel="canonical" href="https://www.example.com/Page">',
      ),
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
  });

  it("fails on a canonical that is not an http(s) URL", () => {
    const ctx = mockCheckContext([
      page(
        "https://example.com/",
        '<link rel="canonical" href="javascript:void(0)">',
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("not a valid http");
  });

  it("warns on an off-domain canonical", () => {
    const ctx = mockCheckContext([
      self("https://example.com/"),
      page(
        "https://example.com/post",
        '<link rel="canonical" href="https://medium.com/@x/post">',
        1,
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("another domain");
  });

  it("warns when one page carries two conflicting canonicals", () => {
    const ctx = mockCheckContext([
      page(
        "https://example.com/",
        '<link rel="canonical" href="https://example.com/"><link rel="canonical" href="https://example.com/other">',
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("conflicting");
  });

  // Google accepts a canonical in <head> only, so a body-only one has the
  // effect of none: not scored, but the message says why.
  it("treats a body-only canonical as missing and says why", () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        '<html lang="en"><head></head><body><link rel="canonical" href="https://example.com/"></body></html>',
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("outside <head>");
  });

  // Google: "your site will likely do just fine without specifying a canonical
  // preference", because it picks a canonical itself. Absence costs nothing,
  // and the audit grades a declared value, so there is nothing to judge.
  it("is not-applicable when no page declares a canonical", () => {
    const ctx = mockCheckContext([
      page("https://example.com/", ""),
      page("https://example.com/a", "", 1),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  // The declared canonicals are judged; the pages without one are named only.
  it("passes and names the pages without a canonical when the declared ones are sound", () => {
    const ctx = mockCheckContext([
      self("https://example.com/"),
      page("https://example.com/a", "", 1),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("1 page(s) declare none");
    expect(result.found).toContain("https://example.com/a");
  });

  // Absence must not mask a defect in the canonicals that are declared.
  it("still fails a homepage collapse when other pages declare no canonical", () => {
    const ctx = mockCheckContext([
      page("https://example.com/", ""),
      page(
        "https://example.com/a",
        '<link rel="canonical" href="https://example.com/">',
        1,
      ),
      page(
        "https://example.com/b",
        '<link rel="canonical" href="https://example.com/">',
        2,
      ),
      page("https://example.com/c", "", 3),
    ]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.Fail);
  });

  it("is not-applicable when no pages were scanned", () => {
    expect(audit.audit(mockCheckContext([])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  // Finding 1 of the pre-merge review: a bot wall served at HTTP 200 through the
  // site's own edge carries the site's head fragment and its site-wide response
  // headers on a body the site did not write. `origin-reachable` is met there,
  // so the runner must not run this audit against the wall's canonical.
  it("declines a canonical read off a bot wall answering 200", () => {
    const pages = [self("https://example.com/")];
    expect(
      audit.audit(mockCheckContext(pages)).status,
      "the same page reached is judged",
    ).toBe(CheckStatus.Pass);
    const plan = planAudits(challengedSiteContext(pages), defaultConfig);
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      CanonicalLinksAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === CanonicalLinksAudit.meta.id)
        ?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
});

// Edge cases added in the evidence and test pass.
describe("CanonicalLinksAudit edge cases", () => {
  const audit = new CanonicalLinksAudit();

  it("fails on an unparseable canonical href", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          "https://example.com/",
          '<link rel="canonical" href="http://[::1">',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("not a valid http(s) URL");
  });

  it("treats an empty href as no canonical", () => {
    const result = audit.audit(
      mockCheckContext([
        page("https://example.com/", '<link rel="canonical" href="  ">'),
      ]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("collapses duplicate canonicals naming the same URL into one", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          "https://example.com/a",
          '<link rel="canonical" href="https://example.com/a"><link rel="canonical" href="/a">',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not warn at one of two pages sharing a non-root target", () => {
    // The shared-target warning needs at least two pages naming it.
    const result = audit.audit(
      mockCheckContext([
        self("https://example.com/x"),
        page(
          "https://example.com/y",
          '<link rel="canonical" href="https://example.com/z">',
          1,
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("warns at exactly half of the declaring pages sharing one target", () => {
    const shared = '<link rel="canonical" href="https://example.com/z">';
    const result = audit.audit(
      mockCheckContext([
        page("https://example.com/a", shared),
        page("https://example.com/b", shared, 1),
        self("https://example.com/c", 2),
        self("https://example.com/d", 3),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("2 of 4 page(s)");
  });

  it("does not throw on an HTML body with no head", () => {
    const ctx = mockCheckContext([mockPageContext("https://example.com/", "")]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.NotApplicable);
  });

  it("returns results that satisfy the result schema", () => {
    for (const ctx of [
      mockCheckContext([self("https://example.com/")]),
      mockCheckContext([
        page(
          "https://example.com/",
          '<link rel="canonical" href="javascript:alert(1)">',
        ),
      ]),
      mockCheckContext([
        page(
          "https://example.com/",
          '<link rel="canonical" href="https://other.test/">',
        ),
      ]),
    ]) {
      expect(() => AuditResultSchema.parse(audit.audit(ctx))).not.toThrow();
    }
  });
});
