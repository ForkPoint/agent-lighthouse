import { describe, it, expect } from "vitest";
import { SequentialHeadingsAudit } from "./sequential-headings";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

describe("SequentialHeadingsAudit", () => {
  const audit = new SequentialHeadingsAudit();

  it("passes when headings follow a sequential hierarchy", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><h1>Title</h1><h2>Section</h2><h3>Subsection</h3></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("No heading skips");
  });

  it("warns when fewer than 2 headings exist", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><h1>Only one</h1></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("fewer than 2 headings");
  });

  it("fails when a single page skips a heading level", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><h1>Title</h1><h3>Skipped to h3</h3></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("heading level skips");
    expect(result.found).toContain("h1 -> h3");
  });

  it("warns when only a minority of pages have skips", () => {
    const good = mockPageContext(
      "https://example.com/a",
      "<html><body><h1>Title</h1><h2>Section</h2></body></html>",
    );
    const bad = mockPageContext(
      "https://example.com/b",
      "<html><body><h1>Title</h1><h3>Skip</h3></body></html>",
    );
    const result = audit.audit(mockCheckContext([good, bad]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("1/2");
  });

  const page = (path: string, headings: string) =>
    mockPageContext(
      `https://example.com/${path}`,
      `<html><body>${headings}</body></html>`,
    );

  it("passes steps back up and a first heading at any level", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          "a",
          "<h1>T</h1><h2>A</h2><h3>B</h3><h2>C</h2><h3>D</h3><h1>E</h1><h2>F</h2>",
        ),
        page("b", "<h3>Start</h3><h4>Next</h4><h2>Up</h2>"),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("warns at exactly half the pages and fails above half", () => {
    const skip = (p: string) => page(p, "<h2>A</h2><h4>B</h4>");
    const clean = (p: string) => page(p, "<h2>A</h2><h3>B</h3>");
    const half = audit.audit(
      mockCheckContext([skip("a"), skip("b"), clean("c"), clean("d")]),
    );
    const most = audit.audit(
      mockCheckContext([skip("a"), skip("b"), clean("c")]),
    );
    expect(half.status).toBe(CheckStatus.Warn);
    expect(half.message).toBe("2/4 page(s) have heading level skips.");
    expect(most.status).toBe(CheckStatus.Fail);
    expect(most.message).toBe("2/3 page(s) have heading level skips.");
    expect(AuditResultSchema.safeParse(half).success).toBe(true);
    expect(AuditResultSchema.safeParse(most).success).toBe(true);
  });

  it("records only the first skip on a page", () => {
    const result = audit.audit(
      mockCheckContext([page("a", "<h1>A</h1><h3>B</h3><h6>C</h6>")]),
    );
    expect(result.found).toBe("https://example.com/a: h1 -> h3 (skipped h2)");
  });

  it("lists at most three skipped pages", () => {
    const pages = ["a", "b", "c", "d"].map((p) =>
      page(p, "<h1>A</h1><h3>B</h3>"),
    );
    const result = audit.audit(mockCheckContext(pages));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found?.split("; ")).toHaveLength(3);
    expect(result.found).not.toContain("example.com/d");
  });

  // Recorded under Implementation deviations: a page too short to judge
  // still counts in the denominator.
  it("counts a page with one heading as a page without a skip", () => {
    const result = audit.audit(
      mockCheckContext([
        page("a", "<h1>A</h1><h3>B</h3>"),
        page("b", "<h1>Only</h1>"),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toBe("1/2 page(s) have heading level skips.");
  });

  // Recorded under Deferred: site-chrome headings are read too.
  it("reads a footer heading after the body headings", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          "a",
          "<main><h1>T</h1><h2>A</h2></main><footer><h4>Links</h4></footer>",
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("h2 -> h4");
  });

  it("does not throw on empty or malformed pages", () => {
    const pages = [
      page("a", ""),
      mockPageContext("https://example.com/b", "<h2"),
      mockPageContext("https://example.com/c", "<h1>A</h2><h3>B"),
    ];
    expect(() => audit.audit(mockCheckContext(pages))).not.toThrow();
  });
});
