import * as visibility from "#core/dom-visibility";
import { describe, it, expect, vi } from "vitest";
import { TimeElementAudit } from "./time-element";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

describe("TimeElementAudit", () => {
  const audit = new TimeElementAudit();
  it("returns not applicable on an empty sample", () => {
    expect(audit.audit(mockCheckContext([])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
  it("no date obligation", () => {
    const page = mockPageContext(
      "https://example.com/deep/content/page",
      "<html><body><main><p>Contact our team.</p></main></body></html>",
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
  it("plain date", () => {
    const page = mockPageContext(
      "https://example.com/deep/content/page",
      "<html><body><main><p>Published January 15, 2025</p></main></body></html>",
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Fail);
  });
  it("marked date", () => {
    const page = mockPageContext(
      "https://example.com/deep/content/page",
      '<html><body><main><time datetime="2025-01-15">January 15, 2025</time></main></body></html>',
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Pass);
  });
  it("machine readable time text", () => {
    const page = mockPageContext(
      "https://example.com/deep/content/page",
      "<html><body><main><time>2025-01-15</time></main></body></html>",
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Pass);
  });
  it("empty attribute", () => {
    const page = mockPageContext(
      "https://example.com/deep/content/page",
      '<html><body><main><time datetime="">January 15, 2025</time></main></body></html>',
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Fail);
  });
  it("hidden date", () => {
    const page = mockPageContext(
      "https://example.com/deep/content/page",
      "<html><body><main><p hidden>January 15, 2025</p></main></body></html>",
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
  it("footer date", () => {
    const page = mockPageContext(
      "https://example.com/deep/content/page",
      '<html><body><footer><time datetime="2025-01-15">January 15, 2025</time></footer></body></html>',
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
  it("plain time missing machine form", () => {
    const page = mockPageContext(
      "https://example.com/deep/content/page",
      "<html><body><main><time>Tomorrow morning</time></main></body></html>",
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Fail);
  });
});

describe("TimeElementAudit site chrome", () => {
  const audit = new TimeElementAudit();
  it("counts a post date in an article header", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      '<html><body><header><p>Site banner</p></header><main><article><header class="entry-header"><h1>Post</h1><time class="entry-date" datetime="2025-01-15">January 15, 2025</time></header><p>Body.</p></article></main></body></html>',
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Pass);
  });
  it("ignores a date in the page footer", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      "<html><body><main><p>Body.</p></main><footer><p>Updated January 15, 2025</p></footer></body></html>",
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
});

describe("TimeElementAudit hidden text", () => {
  const audit = new TimeElementAudit();
  it("ignores an inline-hidden date inside a visible paragraph", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      '<html><body><main><p>Hello <span style="display:none">January 15, 2025</span></p></main></body></html>',
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(
      CheckStatus.NotApplicable,
    );
  });
});

describe("review regressions", () => {
  it("recognizes date 12/31/2025", () => {
    const page = mockPageContext(
      "https://example.com/page",
      "<html><body><p>12/31/2025</p></body></html>",
    );
    expect(new TimeElementAudit().audit(mockCheckContext([page])).status).toBe(
      CheckStatus.Fail,
    );
  });
  it("recognizes date 15 Jan 2025", () => {
    const page = mockPageContext(
      "https://example.com/page",
      "<html><body><p>15 Jan 2025</p></body></html>",
    );
    expect(new TimeElementAudit().audit(mockCheckContext([page])).status).toBe(
      CheckStatus.Fail,
    );
  });
  it("recognizes date Sept. 3, 2025", () => {
    const page = mockPageContext(
      "https://example.com/page",
      "<html><body><p>Sept. 3, 2025</p></body></html>",
    );
    expect(new TimeElementAudit().audit(mockCheckContext([page])).status).toBe(
      CheckStatus.Fail,
    );
  });
});

it("stops reading candidates once the page has time markup", () => {
  const page = mockPageContext(
    "https://example.com/page",
    '<main><time datetime="2025-01-15">January 15, 2025</time>' +
      "<p>January 15, 2025</p>".repeat(1000) +
      "</main>",
  );
  const spy = vi.spyOn(visibility, "readerText");
  try {
    expect(new TimeElementAudit().audit(mockCheckContext([page])).status).toBe(
      CheckStatus.Pass,
    );
    expect(spy).toHaveBeenCalledTimes(1);
  } finally {
    spy.mockRestore();
  }
});

describe("TimeElementAudit review follow-ups", () => {
  const audit = new TimeElementAudit();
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

  it("ignores dates in a sidebar", () => {
    expect(
      status(
        "<aside><ul><li>Recent: March 3, 2024</li></ul></aside><main><p>Contact us.</p></main>",
      ),
    ).toBe(CheckStatus.NotApplicable);
  });
  it.each([
    ["a div", '<main><div class="post-date">March 3, 2024</div></main>'],
    [
      "a table cell",
      "<main><table><tr><td>March 3, 2024</td></tr></table></main>",
    ],
    ["a heading", "<main><h2>Changelog March 3, 2024</h2></main>"],
    ["an ISO datetime", "<main><p>Updated 2024-03-15T10:00Z</p></main>"],
  ])("finds a date in %s", (_, body) => {
    expect(status(body)).toBe(CheckStatus.Fail);
  });
  it("reads time markup under a body a theme hides until load", () => {
    const page = mockPageContext(
      "https://example.com/page",
      '<html><body style="visibility: hidden;"><main><time datetime="2025-01-15">January 15, 2025</time></main></body></html>',
      1,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Pass);
  });
});

describe("TimeElementAudit verdict branches and hostile input", () => {
  const audit = new TimeElementAudit();
  const page = (url: string, body: string) =>
    mockPageContext(url, `<html><body><main>${body}</main></body></html>`, 1);

  it("passes, warns and fails by covered page count", () => {
    const marked = page(
      "https://example.test/a",
      '<p>Posted <time datetime="2025-01-15">January 15, 2025</time></p>',
    );
    const plain = page("https://example.test/b", "<p>Posted 2025-01-15</p>");
    const pass = audit.audit(mockCheckContext([marked]));
    expect(pass.status).toBe(CheckStatus.Pass);
    expect(pass.found).toBe("1/1 date-bearing pages have time markup");
    const warn = audit.audit(mockCheckContext([marked, plain]));
    expect(warn.status).toBe(CheckStatus.Warn);
    expect(warn.found).toBe("1/2 date-bearing pages have time markup");
    const fail = audit.audit(mockCheckContext([plain]));
    expect(fail.status).toBe(CheckStatus.Fail);
    expect(fail.message).toContain("No machine-readable time markup");
    for (const r of [pass, warn, fail])
      expect(AuditResultSchema.safeParse(r).success).toBe(true);
  });

  it("selects a page on a bare <time> with no date text and counts it unmarked", () => {
    const result = audit.audit(
      mockCheckContext([
        page("https://example.test/", "<p><time>soon</time></p>"),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("accepts a whitespace-free nonempty datetime without calendar validation", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          "https://example.test/",
          '<p><time datetime="not-a-date">Monday</time></p>',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("refuses a date followed by another digit", () => {
    const result = audit.audit(
      mockCheckContext([
        page("https://example.test/", "<p>Order 2025-01-155</p>"),
      ]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("does not select a page on a bare year or a price", () => {
    const result = audit.audit(
      mockCheckContext([
        page("https://example.test/", "<p>Since 1999, from $2025.00</p>"),
      ]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("does not throw on empty, malformed or huge markup", () => {
    const pages = [
      mockPageContext("https://example.test/a", "", 1),
      mockPageContext(
        "https://example.test/b",
        '<time datetime="<p>2025-01-15',
        1,
      ),
      page("https://example.test/c", "<p>no date here</p>".repeat(5000)),
    ];
    expect(() => audit.audit(mockCheckContext(pages))).not.toThrow();
  });
});
