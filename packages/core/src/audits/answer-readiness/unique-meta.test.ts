import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { UniqueMetaAudit } from "./unique-meta";
import {
  attributableFixture,
  mockCheckContext,
  mockPageContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";

const doc = (title: string, desc: string) =>
  `<html lang="en"><head><title>${title}</title><meta name="description" content="${desc}"></head><body></body></html>`;

describe("UniqueMetaAudit", () => {
  const audit = new UniqueMetaAudit();

  it("passes when all pages have unique title + description", () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/a",
        doc("Page A", "Description A"),
        0,
      ),
      mockPageContext(
        "https://example.com/b",
        doc("Page B", "Description B"),
        1,
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("unique");
  });

  it("fails when two pages share title + description", () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/a",
        doc("Same Title", "Same desc"),
        0,
      ),
      mockPageContext(
        "https://example.com/b",
        doc("Same Title", "Same desc"),
        1,
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Duplicate");
  });

  // Uniqueness needs two pages to compare. With one there is no verdict, which
  // is what this branch always said in words while scoring a pass — and a scan
  // of a JS shell, whose links never render, routinely lands here.
  it("is not applicable when fewer than 2 pages are scanned", () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/a", doc("A", "a")),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("not applicable");
  });

  it("is not applicable when there are no pages", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it('uses meta[name="title"] as the title source when no <title> element exists', () => {
    const pageA = `<html lang="en"><head><meta name="title" content="Meta Title A"><meta name="description" content="Desc A"></head><body></body></html>`;
    const pageB = `<html lang="en"><head><meta name="title" content="Meta Title B"><meta name="description" content="Desc B"></head><body></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/a", pageA, 0),
      mockPageContext("https://example.com/b", pageB, 1),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("unique");
  });

  it("passes when pages have unique titles but no descriptions", () => {
    const pageA = `<html lang="en"><head><title>Page A</title></head><body></body></html>`;
    const pageB = `<html lang="en"><head><title>Page B</title></head><body></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/a", pageA, 0),
      mockPageContext("https://example.com/b", pageB, 1),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails when pages share the same title and both lack descriptions", () => {
    const page = `<html lang="en"><head><title>Same Title</title></head><body></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/a", page, 0),
      mockPageContext("https://example.com/b", page, 1),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Duplicate");
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    // Two distinct pages, or the single-page branch answers `na` for its own
    // reason and the control below proves nothing.
    const second = mockPageContext(
      "https://example.com/widgets/other",
      doc("Other", "Other."),
      1,
    );
    const instance = new UniqueMetaAudit();
    const reached = instance.audit(
      mockCheckContext([...pages, second], rootFiles),
    );
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext([...pages, second], rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      UniqueMetaAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === UniqueMetaAudit.meta.id)?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
  it("groups URLs that differ only in query or fragment", () => {
    const result = audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.com/shoe?variant=1",
          doc("Shoe", "A shoe"),
          0,
        ),
        mockPageContext(
          "https://example.com/shoe?variant=2#x",
          doc("Shoe", "A shoe"),
          1,
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it('groups variants that share a <link rel="canonical">', () => {
    const variant = (path: string, i: number) =>
      mockPageContext(
        `https://example.com/${path}`,
        `<html lang="en"><head><title>Shoe</title><meta name="description" content="A shoe"><link rel="canonical" href="/shoe"></head><body></body></html>`,
        i,
      );
    const result = audit.audit(
      mockCheckContext([variant("shoe-red", 0), variant("shoe-blue", 1)]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  // A template bug: every page names the homepage as canonical.
  it("still reports duplicates when every page's canonical is the homepage", () => {
    const templated = (path: string, i: number) =>
      mockPageContext(
        `https://example.com/${path}`,
        `<html lang="en"><head><title>Store</title><meta name="description" content="Our store"><link rel="canonical" href="/"></head><body></body></html>`,
        i,
      );
    const result = audit.audit(
      mockCheckContext([templated("shoes", 0), templated("hats", 1)]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("names every duplicate pair against the first page", () => {
    const result = audit.audit(
      mockCheckContext(
        ["a", "b", "c"].map((id, i) =>
          mockPageContext(`https://example.com/${id}`, doc("Same", "Same"), i),
        ),
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe(
      '"https://example.com/b" duplicates "https://example.com/a"; "https://example.com/c" duplicates "https://example.com/a"',
    );
  });

  it("treats titles that differ only in surrounding whitespace as duplicates", () => {
    const result = audit.audit(
      mockCheckContext([
        mockPageContext("https://example.com/a", doc("  Same ", "D"), 0),
        mockPageContext("https://example.com/b", doc("Same", " D "), 1),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("registers as a scored grade-A audit", () => {
    expect(UniqueMetaAudit.meta.evidenceGrade).toBe(EvidenceGrade.A);
    expect(UniqueMetaAudit.meta.tier).toBe(AuditTier.Scored);
    expect(UniqueMetaAudit.meta.weight).toBe(1);
  });

  // A noindex page never shows a title link or snippet in Google Search, so
  // a duplicate there costs the site nothing.
  it("leaves a noindex page out of the comparison", () => {
    const noindex = `<html lang="en"><head><title>Same</title><meta name="description" content="Same"><meta name="robots" content="noindex, follow"></head><body></body></html>`;
    const result = audit.audit(
      mockCheckContext([
        mockPageContext("https://example.com/a", doc("Same", "Same"), 0),
        mockPageContext("https://example.com/b", noindex, 1),
        mockPageContext("https://example.com/c", doc("Other", "Other"), 2),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("leaves a page with a googlebot noindex header out of the comparison", () => {
    const hidden = mockPageContext(
      "https://example.com/b",
      doc("Same", "Same"),
      1,
    );
    hidden.fetchResult.headers["x-robots-tag"] = "googlebot: noindex";
    const result = audit.audit(
      mockCheckContext([
        mockPageContext("https://example.com/a", doc("Same", "Same"), 0),
        hidden,
        mockPageContext("https://example.com/c", doc("Other", "Other"), 2),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("still compares a page whose noindex names another crawler", () => {
    const other = `<html lang="en"><head><title>Same</title><meta name="description" content="Same"><meta name="bingbot" content="noindex"></head><body></body></html>`;
    const result = audit.audit(
      mockCheckContext([
        mockPageContext("https://example.com/a", doc("Same", "Same"), 0),
        mockPageContext("https://example.com/b", other, 1),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });
});
