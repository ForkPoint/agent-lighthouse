import { describe, it, expect } from "vitest";
import { SectionHeadingsAudit } from "./section-headings";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

describe("SectionHeadingsAudit", () => {
  const audit = new SectionHeadingsAudit();

  it("passes when all sections have a heading or aria-label", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body>
        <section><h2>Pricing</h2><p>x</p></section>
        <section aria-label="Testimonials"><p>y</p></section>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("2/2");
  });

  // Absence of <section> is not a defect (dossier required fix).
  it("is notApplicable when no <section> elements are present", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><div>No sections</div></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No <section> elements found");
  });

  it("warns when a majority but not all sections are labeled", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body>
        <section><h2>A</h2></section>
        <section><h2>B</h2></section>
        <section><p>unlabeled</p></section>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("2/3");
  });

  it("fails when half or fewer sections are labeled", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body>
        <section><h2>Labeled</h2></section>
        <section><p>unlabeled</p></section>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("1/2");
  });

  // A page builder's empty row slot has nothing to label.
  it("skips empty layout sections", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body>
        <section class="row-1"> </section>
        <section class="row-2"><h2>Pricing</h2><p>x</p></section>
        <section class="row-3">
        </section>
        <section class="row-4"><script>window.slot = 4;</script></section>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("1/1");
    expect(result.found).toContain("3 empty section(s) skipped");
  });

  it("is notApplicable when every section is an empty slot", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><section> </section><section>&nbsp;</section></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("empty layout slots");
  });

  // True positive: a section holding only an image has content and no name.
  it("still counts a media-only section as content to label", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body>
        <section><h2>Labeled</h2><p>x</p></section>
        <section><img src="/banner.jpg" alt="Summer sale"></section>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("1/2");
  });

  describe("label forms", () => {
    const judge = (html: string) =>
      audit.audit(
        mockCheckContext([
          mockPageContext(
            "https://example.com",
            `<html><body>${html}</body></html>`,
          ),
        ]),
      );

    it("accepts aria-labelledby", () => {
      const result = judge(
        '<h2 id="t">Team</h2><section aria-labelledby="t"><p>x</p></section>',
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toBe("1/1 labeled sections");
    });

    // Recorded under Deferred: a heading at any depth is accepted.
    it("accepts a heading nested below the first level", () => {
      const result = judge(
        "<section><div><div><h3>Deep</h3></div><p>x</p></div></section>",
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("does not read a styled pseudo-heading as a label", () => {
      const result = judge(
        '<section><div class="h2" role="heading" aria-level="2">Fake</div><p>x</p></section>',
      );
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toBe("0/1 labeled sections");
    });

    it("treats template and noscript content as an empty slot", () => {
      const result = judge(
        "<section><template><p>Later</p></template><noscript>Enable JS</noscript></section><section><h2>Real</h2></section>",
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toBe(
        "1/1 labeled sections; 1 empty section(s) skipped",
      );
    });

    it("counts an inline SVG as content to label", () => {
      const result = judge("<section><svg><circle r='4'/></svg></section>");
      expect(result.status).toBe(CheckStatus.Fail);
    });
  });

  it("fails at exactly half across several pages", () => {
    const a = mockPageContext(
      "https://example.com/a",
      "<section><h2>A</h2></section><section><p>x</p></section>",
    );
    const b = mockPageContext(
      "https://example.com/b",
      "<section><h2>B</h2></section><section><p>y</p></section>",
    );
    const result = audit.audit(mockCheckContext([a, b]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("2/4 labeled sections");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("warns at three of five and parses through the result schema", () => {
    const page = mockPageContext(
      "https://example.com",
      "<section><h2>A</h2></section><section><h2>B</h2></section><section><h2>C</h2></section><section><p>x</p></section><section><p>y</p></section>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toBe(
      "3/5 <section> element(s) have a heading or label.",
    );
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("declines empty and malformed pages without throwing", () => {
    const pages = [
      mockPageContext("https://example.com/a", ""),
      mockPageContext("https://example.com/b", "<section"),
    ];
    expect(audit.audit(mockCheckContext(pages)).status).toBe(
      CheckStatus.NotApplicable,
    );
    expect(audit.audit(mockCheckContext([])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
});
