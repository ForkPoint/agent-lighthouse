import { describe, it, expect } from "vitest";
import { LlmsTxtStructureAudit } from "./llms-txt-structure";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

describe("LlmsTxtStructureAudit", () => {
  const audit = new LlmsTxtStructureAudit();

  const ctxWith = (body: string) =>
    mockCheckContext([], { "/llms.txt": mockFetchResult(body, 200) });

  it("passes when a blockquote follows the H1 and H2 sections exist", () => {
    const result = audit.audit(
      ctxWith(
        "# My Site\n\n> A concise summary of the site.\n\n## Docs\n- item\n\n## Company\n- item",
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("blockquote");
    expect(result.message).toContain("2 H2 section");
  });

  // Ported from llms-txt-blockquote: the summary half of the merged signal.
  it("reports a missing blockquote summary summary is missing but sections exist", () => {
    const result = audit.audit(
      ctxWith("# My Site\n\nSome intro text.\n\n## Docs\n- item"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("no blockquote summary");
  });

  // Ported from llms-txt-sections: the section-shape half of the merged signal.
  it("reports missing H2 sections are missing but the blockquote is present", () => {
    const result = audit.audit(
      ctxWith("# Site\n\n> Summary\n\n- [Home](https://example.com/)"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("no H2 sections");
  });

  it("reports a flat file without failing it", () => {
    const result = audit.audit(
      ctxWith("# Site\n\n- [Home](https://example.com/)"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Chrome Lighthouse");
    expect(result.message).toContain("No AI vendor documents reading llms.txt");
    expect(result.message).toContain("no blockquote summary");
    expect(result.message).toContain("no H2 sections");
  });

  // Both source audits returned a critical fail for an absent file, asserting a
  // malformed llms.txt where there is none. That is llms-txt-exists's signal.
  it("is not applicable when llms.txt is missing", () => {
    const result = audit.audit(mockCheckContext([], {}));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("llms.txt not found");
  });

  it("is not applicable when llms.txt is a 404 body served with 200", () => {
    const result = audit.audit(
      ctxWith(
        "<!doctype html><html><body><h1>Page not found</h1></body></html>",
      ),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("llms.txt not found");
  });

  // Review finding (1.2): a literal '> ' with a trailing space rejected the
  // extremely common '>Summary', which is valid CommonMark.
  it("accepts a blockquote written without a space after the marker", () => {
    const result = audit.audit(
      ctxWith("# Site\n\n>Summary\n\n## Docs\n- item"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // Review finding (1.2): audit 1.1 accepts a bare '#Site' H1 while 1.2 required
  // '# ', so one file passed 1.1 and failed 1.2 with "No H1 heading found".
  it("accepts an H1 written without a space after the hash", () => {
    const result = audit.audit(
      ctxWith("#Site\n\n> Summary\n\n## Docs\n- item"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // Review finding (1.2): the blockquote search scanned the whole remainder of
  // the file, so a footnote at the bottom counted as the summary.
  it("does not count a blockquote far below the H1 as the summary", () => {
    const body =
      "# Site\n\n## Docs\n- item\n\nlots of text\n\nmore text\n\n> footnote at the bottom";
    const result = audit.audit(ctxWith(body));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("no blockquote summary");
  });

  // Review finding (1.3): '##' lines inside a fenced block were counted, so a
  // file documenting llms.txt syntax scored its own examples as real sections.
  it("ignores H2 headings inside fenced code blocks", () => {
    const body =
      "# Site\n\n> Summary\n\n```\n## Not a section\n```\n\n- [Home](/)";
    const result = audit.audit(ctxWith(body));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("no H2 sections");
  });

  // Review finding (1.3): '###' is not an H2.
  it("does not count H3 headings as sections", () => {
    const result = audit.audit(
      ctxWith("# Site\n\n> Summary\n\n### Subsection\n- item"),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("no H2 sections");
  });

  it("reports both halves in the details", () => {
    const result = audit.audit(
      ctxWith("# Site\n\n> Summary\n\n## Docs\n- item"),
    );
    expect(result.found).toContain("blockquote");
    expect(result.found).toContain("1 H2");
  });
  describe("summary window and edge cases", () => {
    it("counts a blockquote on the third non-blank line after the H1", () => {
      const result = audit.audit(
        ctxWith("# Site\n\nintro one\n\nintro two\n\n> Summary\n\n## Docs"),
      );
      expect(result.found).toContain("blockquote summary found");
      expect(result.message).not.toContain("incomplete");
    });

    it("does not count a blockquote on the fourth non-blank line", () => {
      const result = audit.audit(
        ctxWith("# Site\n\none\n\ntwo\n\nthree\n\n> Summary\n\n## Docs"),
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("no blockquote summary");
    });

    it("counts H2 sections and names the count", () => {
      const result = audit.audit(
        ctxWith("# Site\n> S\n## A\n## B\n##   C\n##\n## "),
      );
      expect(result.found).toBe("blockquote summary found, 3 H2 section(s)");
    });

    it("ignores a heading inside an unclosed fence to the end of the file", () => {
      const result = audit.audit(ctxWith("# Site\n> S\n~~~\n## Hidden"));
      expect(result.found).toContain("0 H2 section(s)");
    });

    it("is not applicable when the only heading sits inside a fence", () => {
      const result = audit.audit(ctxWith("```\n# Example\n```\ntext"));
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.found).toBe("No # heading found");
    });

    it("is not applicable on an empty 200 body", () => {
      const result = audit.audit(ctxWith(""));
      expect(result.status).toBe(CheckStatus.NotApplicable);
    });

    it("is not applicable on a non-200 status", () => {
      const result = audit.audit(
        mockCheckContext([], {
          "/llms.txt": mockFetchResult("# Site\n> S\n## A", 503),
        }),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.found).toContain("HTTP 503");
    });

    it("handles CRLF line endings", () => {
      const result = audit.audit(
        ctxWith("# Site\r\n\r\n> S\r\n\r\n## Docs\r\n"),
      );
      expect(result.found).toBe("blockquote summary found, 1 H2 section(s)");
    });

    it("does not throw on a very large file", () => {
      const body = "# Site\n> S\n" + "## Section\n- [a](/a)\n".repeat(100_000);
      const result = audit.audit(ctxWith(body));
      expect(result.found).toContain("100000 H2 section(s)");
    });
  });
});
