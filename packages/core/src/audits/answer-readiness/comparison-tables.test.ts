import { describe, it, expect } from "vitest";
import { ComparisonTablesAudit } from "./comparison-tables";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

describe("ComparisonTablesAudit", () => {
  const audit = new ComparisonTablesAudit();
  it("returns not applicable on an empty sample", () => {
    expect(audit.audit(mockCheckContext([])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
  it("ordinary prose", () => {
    const page = mockPageContext(
      "https://example.com/deep/content/page",
      "<html><body><main><p>Contact our team.</p></main></body></html>",
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
  it("plain table not comparison", () => {
    const page = mockPageContext(
      "https://example.com/deep/content/page",
      "<html><body><main><table><tr><th>Time</th><th>Event</th></tr><tr><td>9</td><td>Meet</td></tr></table></main></body></html>",
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
  it("prose comparison", () => {
    const page = mockPageContext(
      "https://example.com/deep/content/page",
      "<html><body><main><h1>A versus B</h1><p>A is faster. B costs less.</p></main></body></html>",
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Fail);
  });
  it("marked comparison", () => {
    const page = mockPageContext(
      "https://example.com/deep/content/page",
      "<html><body><main><h1>A versus B</h1><table><tr><th>A</th><th>B</th></tr><tr><td>10</td><td>20</td></tr></table></main></body></html>",
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Pass);
  });
  it("layout table", () => {
    const page = mockPageContext(
      "https://example.com/deep/content/page",
      '<html><body><main><h1>A versus B</h1><table role="presentation"><tr><td>A</td><td>B</td></tr></table></main></body></html>',
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Fail);
  });
  it("hidden comparison", () => {
    const page = mockPageContext(
      "https://example.com/deep/content/page",
      "<html><body><main><h1 hidden>A versus B</h1><p>Contact</p></main></body></html>",
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
});

describe("ComparisonTablesAudit site chrome", () => {
  const audit = new ComparisonTablesAudit();
  it("reads a comparison heading in an article header", () => {
    const page = mockPageContext(
      "https://example.com/blog/a-vs-b",
      '<html><body><main><article><header class="entry-header"><h1>A vs B</h1></header><p>A is faster.</p></article></main></body></html>',
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Fail);
  });
});

describe("ComparisonTablesAudit hidden text", () => {
  const audit = new ComparisonTablesAudit();
  it("ignores hidden comparison text inside a visible heading", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      '<html><body><main><h1>Our news <span style="display:none">A versus B</span></h1><p>Body.</p></main></body></html>',
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
});

describe("review regressions", () => {
  it("recognizes punctuation after comparison", () => {
    const page = mockPageContext(
      "https://example.com/page",
      "<html><body><h1>Plan comparison, explained</h1></body></html>",
    );
    expect(
      new ComparisonTablesAudit().audit(mockCheckContext([page])).status,
    ).toBe(CheckStatus.Fail);
  });
});

describe("ComparisonTablesAudit intent wording", () => {
  const audit = new ComparisonTablesAudit();
  const status = (heading: string) =>
    audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.com/page",
          `<html><body><main><h2>${heading}</h2><p>Body.</p></main></body></html>`,
          1,
        ),
      ]),
    ).status;

  it.each(["Setting up VS Code", "Compare-at price $50", "Compare"])(
    "does not read %j as comparison intent",
    (heading) => {
      expect(status(heading)).toBe(CheckStatus.NotApplicable);
    },
  );

  it.each(["A vs. B", "Plan comparison, explained", "Compare plans"])(
    "reads %j as comparison intent",
    (heading) => {
      expect(status(heading)).toBe(CheckStatus.Fail);
    },
  );
});

describe("ComparisonTablesAudit review follow-ups", () => {
  const audit = new ComparisonTablesAudit();
  const status = (body: string) =>
    audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.com/page",
          `<html><body>${body}</body></html>`,
          1,
        ),
      ]),
    ).status;

  it("ignores a comparison heading in a sidebar", () => {
    expect(
      status(
        "<aside><h3>Comparison guides</h3></aside><main><h1>Contact</h1><p>Body.</p></main>",
      ),
    ).toBe(CheckStatus.NotApplicable);
  });
  it.each([
    '<h3><a href="/blog/a-vs-b">Brand A vs. Brand B</a></h3>',
    '<a href="/blog/a-vs-b"><h3>Brand A vs. Brand B</h3></a>',
  ])("ignores a heading that only links to another page: %s", (card) => {
    expect(status(`<main><h1>Home</h1>${card}</main>`)).toBe(
      CheckStatus.NotApplicable,
    );
  });
  it.each([
    '<h1><a href="/page">Brand A vs. Brand B</a></h1>',
    '<h2><a href="#plans">Compare plans</a></h2>',
    '<h2>Brand A vs. <a href="/b">Brand B</a></h2>',
  ])("still reads a comparison heading on its own page: %s", (heading) => {
    expect(status(`<main>${heading}<p>Body.</p></main>`)).toBe(
      CheckStatus.Fail,
    );
  });
  it("ignores a comparison heading in a complementary region", () => {
    expect(
      status(
        '<div role="complementary"><h3>Compare plans</h3></div><main><h1>Contact</h1></main>',
      ),
    ).toBe(CheckStatus.NotApplicable);
  });
  it.each(["How X compares to Y", "Compared with Postgres"])(
    "reads %j as comparison intent",
    (heading) => {
      expect(status(`<main><h2>${heading}</h2><p>Body.</p></main>`)).toBe(
        CheckStatus.Fail,
      );
    },
  );
  it("reads a heading split by a line break", () => {
    expect(status("<main><h2>iPhone vs<br>Pixel</h2><p>Body.</p></main>")).toBe(
      CheckStatus.Fail,
    );
  });
  const cmp = (body: string, url = "https://example.com/deep/content/page") =>
    mockPageContext(url, `<html><body><main>${body}</main></body></html>`, 1);
  const TABLE =
    "<table><tr><th>A</th><th>B</th></tr><tr><td>10</td><td>20</td></tr></table>";

  it("warns when only some comparison pages carry a table", () => {
    const result = audit.audit(
      mockCheckContext([
        cmp(`<h1>A versus B</h1>${TABLE}`),
        cmp(
          "<h2>Comparing plans</h2><p>Prose only.</p>",
          "https://example.com/b",
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("1/2 comparison pages have data tables");
  });

  it("reads comparison intent from a table caption", () => {
    const result = audit.audit(
      mockCheckContext([
        cmp(
          "<table><caption>Plan comparison</caption><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>",
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("does not take a bare Compare heading as intent", () => {
    const result = audit.audit(mockCheckContext([cmp("<h2>Compare</h2>")]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("does not take a word that only contains vs as intent", () => {
    const result = audit.audit(mockCheckContext([cmp("<h2>Canvses</h2>")]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("fails a table with a header row but a single data column", () => {
    const result = audit.audit(
      mockCheckContext([
        cmp(
          "<h1>A vs B</h1><table><tr><th>A</th><th>B</th></tr><tr><td>only</td></tr></table>",
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No data tables");
  });

  it("does not count rows of a nested table toward the outer table", () => {
    const result = audit.audit(
      mockCheckContext([
        cmp(
          "<h1>A vs B</h1><table><tr><td><table><tr><th>A</th><th>B</th></tr></table></td></tr><tr><td>1</td><td>2</td></tr></table>",
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("does not throw on unclosed markup", () => {
    const result = audit.audit(
      mockCheckContext([
        cmp("<h1>A versus B<table><tr><th>A<th>B<tr><td>1<td>2"),
      ]),
    );
    expect([CheckStatus.Pass, CheckStatus.Fail]).toContain(result.status);
  });
});
