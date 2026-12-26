import { describe, it, expect } from "vitest";
import { FormsNoJsAudit } from "./forms-no-js";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";

describe("FormsNoJsAudit", () => {
  const audit = new FormsNoJsAudit();

  it("passes when all forms have action and method", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body>
        <form action="/api/contact" method="POST"><input name="name" /></form>
        <form action="/search" method="GET"><input name="q" /></form>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("2 form(s)");
  });

  it("warns when some forms lack an action attribute", () => {
    // method defaults to GET in the parser, so action is the deciding attribute.
    const page = mockPageContext(
      "https://example.com",
      `<html><body>
        <form action="/api/contact" method="POST"><input name="name" /></form>
        <form method="POST"><input name="email" /></form>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("1/2 forms have action");
  });

  it("fails when no form has an action attribute", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body>
        <form><input name="name" /></form>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("require JavaScript");
  });

  it("returns na when there are no forms (nothing to check)", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><p>no forms</p></body></html>",
    );
    const ctx = mockCheckContext([page]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("0 forms");
  });

  it("sets firstPageUrl from the first page and does not overwrite on subsequent pages", () => {
    const page1 = mockPageContext(
      "https://example.com",
      `<html><body>
        <form action="/api/contact" method="POST"><input name="name" /></form>
      </body></html>`,
    );
    const page2 = mockPageContext(
      "https://example.com/signup",
      `<html><body>
        <form action="/api/signup" method="POST"><input name="email" /></form>
      </body></html>`,
      1,
    );
    const ctx = mockCheckContext([page1, page2]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("2 form(s)");
  });
});

describe("FormsNoJsAudit attribute edge cases", () => {
  const audit = new FormsNoJsAudit();
  const run = (body: string) =>
    audit.audit(
      mockCheckContext([
        mockPageContext(
          "https://example.test/",
          `<html><body>${body}</body></html>`,
        ),
      ]),
    );

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("treats an empty action as missing", () => {
    const result = run('<form action="" method="post"><input name="a"></form>');
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("0/1 forms with action");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("warns when every form has an action but one declares an empty method", () => {
    const result = run(
      '<form action="/a" method=""><input name="a"></form><form action="/b"><input name="b"></form>',
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("2/2 action, 1/2 method");
  });

  it("defaults a missing method to GET and passes", () => {
    const result = run('<form action="/search"><input name="q"></form>');
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.pageUrl).toBe("https://example.test/");
  });

  it("does not throw on an empty body or unclosed forms", () => {
    expect(run("").status).toBe(CheckStatus.NotApplicable);
    expect(run('<form action="/x">'.repeat(200)).status).toBe(CheckStatus.Pass);
  });
});

describe("FormsNoJsAudit — verdict fixes 2026-12-26", () => {
  const audit = new FormsNoJsAudit();
  const at = (html: string) =>
    mockCheckContext([
      mockPageContext(
        "https://example.com/",
        `<html><body>${html}</body></html>`,
      ),
    ]);

  // A javascript: URL is a submission path only script can follow.
  it.each(["javascript:void(0)", " JavaScript:submit()"])(
    "does not count action=%j as a no-JS submission path",
    (action) => {
      const result = audit.audit(
        at(`<form action="${action}" method="post"><input name="q"></form>`),
      );
      expect(result.status).toBe(CheckStatus.Fail);
    },
  );

  it("still counts a real action beside a javascript: one", () => {
    const result = audit.audit(
      at(
        '<form action="/search" method="get"><input name="q"></form><form action="javascript:void(0)" method="post"><input name="e"></form>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found ?? "").toContain("1/2 action");
  });
});
