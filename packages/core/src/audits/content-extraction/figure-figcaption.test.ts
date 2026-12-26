import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { FigureFigcaptionAudit } from "./figure-figcaption";
import {
  attributableFixture,
  mockCheckContext,
  shellSiteContext,
  mockPageContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

describe("FigureFigcaptionAudit", () => {
  const audit = new FigureFigcaptionAudit();

  it("passes when all <figure> elements have a <figcaption>", () => {
    const page = mockPageContext(
      "https://example.com",
      '<html><body><figure><img src="c.png" alt="chart"><figcaption>Fig 1.</figcaption></figure></body></html>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("1/1");
  });

  // The status must match the message: a check that does not apply is
  // notApplicable, not a pass that says "not applicable".
  it("is not applicable when there are no figures and no images", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><p>Plain text</p></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message ?? "").toContain("No <figure>");
  });

  // <figure> is an optional convention; a page that never adopted it has
  // done nothing wrong, and the dossier documents no consumer of it.
  it("is not applicable when images exist but no figures do", () => {
    const page = mockPageContext(
      "https://example.com",
      '<html><body><img src="a.jpg" alt="x"></body></html>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("makes no claim that AI agents read <figcaption>", () => {
    const fail = audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.test/",
          '<html><body><figure><img src="a.png" alt="a"></figure></body></html>',
        ),
      ]),
    );
    expect(fail.status).toBe(CheckStatus.Fail);
    for (const text of [
      FigureFigcaptionAudit.meta.description,
      FigureFigcaptionAudit.meta.guidance?.impact ?? "",
      JSON.stringify(fail),
    ]) {
      expect(text).not.toContain("AI agents use");
    }
  });

  it("warns when a majority but not all figures have captions", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body>
        <figure><img src="1.png" alt="a"><figcaption>One</figcaption></figure>
        <figure><img src="2.png" alt="b"><figcaption>Two</figcaption></figure>
        <figure><img src="3.png" alt="c"></figure>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("2/3");
  });

  it("fails when no figures have captions", () => {
    const page = mockPageContext(
      "https://example.com",
      '<html><body><figure><img src="1.png" alt="a"></figure><figure><img src="2.png" alt="b"></figure></body></html>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("0/2");
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new FigureFigcaptionAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      FigureFigcaptionAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === FigureFigcaptionAudit.meta.id)
        ?.status,
    ).toBe(CheckStatus.NotApplicable);
  });

  // A shell serves no images and no figures because it serves no body. Passing
  // it would credit a page that never showed one.
  it("declines a page that served no readable text", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new FigureFigcaptionAudit();
    const rendered = instance.audit(mockCheckContext(pages, rootFiles));
    expect(rendered.status, "the same input rendered is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const shell = instance.audit(shellSiteContext());
    expect(shell.status).toBe(CheckStatus.NotApplicable);
  });

  const figures = (captioned: number, bare: number) =>
    mockPageContext(
      "https://example.test/",
      `<html><body>${'<figure><img src="a.png" alt="a"><figcaption>Cap</figcaption></figure>'.repeat(captioned)}${'<figure><img src="b.png" alt="b"></figure>'.repeat(bare)}</body></html>`,
    );

  it("fails at exactly half captioned and warns just above half", () => {
    const half = audit.audit(mockCheckContext([figures(1, 1)]));
    expect(half.status).toBe(CheckStatus.Fail);
    expect(half.message).toContain("1/2 <figure>");
    const above = audit.audit(mockCheckContext([figures(2, 1)]));
    expect(above.status).toBe(CheckStatus.Warn);
    expect(above.found).toBe("2/3 figures with captions");
    expect(AuditResultSchema.safeParse(half).success).toBe(true);
    expect(AuditResultSchema.safeParse(above).success).toBe(true);
  });

  it("counts figures across every sampled page", () => {
    const result = audit.audit(
      mockCheckContext([
        figures(1, 0),
        mockPageContext(
          "https://example.test/b",
          '<html><body><figure><img src="c.png" alt="c"></figure></body></html>',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("1/2 figures with captions");
  });

  it("counts an empty figcaption as a caption", () => {
    const result = audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.test/",
          '<html><body><figure><img src="a.png" alt="a"><figcaption></figcaption></figure></body></html>',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("judges a figure that holds no image", () => {
    const result = audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.test/",
          "<html><body><figure><pre>code</pre></figure></body></html>",
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("0/1 figures with captions");
  });

  it("does not throw on empty, malformed or huge markup", () => {
    const pages = [
      mockPageContext("https://example.test/a", ""),
      mockPageContext("https://example.test/b", "<figure><figcaption<img src="),
      mockPageContext(
        "https://example.test/c",
        `<html><body>${"<figure><figcaption>c</figcaption></figure>".repeat(5000)}</body></html>`,
      ),
    ];
    expect(() => audit.audit(mockCheckContext(pages))).not.toThrow();
  });
});
