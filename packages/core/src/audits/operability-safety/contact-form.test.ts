import { describe, it, expect } from "vitest";
import { ContactFormAudit } from "./contact-form";
import {
  mockCheckContext,
  mockPageContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";

describe("ContactFormAudit", () => {
  const audit = new ContactFormAudit();

  it("passes when a page has a contact form (matched by action)", () => {
    const page = mockPageContext(
      "https://example.com/contact",
      `<html><body>
        <form action="/api/contact" method="POST">
          <input type="text" name="name" />
          <input type="email" name="email" />
        </form>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("contact");
  });

  it("passes when a form input name matches a contact indicator", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body>
        <form action="/submit" method="POST">
          <textarea name="message"></textarea>
        </form>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
  });

  it("passes when OpenAPI has a POST contact endpoint", () => {
    const spec = JSON.stringify({
      paths: { "/api/contact": { post: { operationId: "submitContact" } } },
    });
    const page = mockPageContext(
      "https://example.com",
      "<html><body><p>no forms</p></body></html>",
    );
    const ctx = mockCheckContext([page], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("POST");
  });

  it("fails when no contact form or endpoint exists", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body>
        <form action="/newsletter" method="POST"><input type="text" name="q" /></form>
      </body></html>`,
    );
    const ctx = mockCheckContext([page]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No contact");
  });

  // The scan samples a few pages. A form on a linked page it never fetched
  // was not observed, which is not the same as absent.
  it("is notApplicable when a sampled page links to an unscanned contact page", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body><header><a href="/support/">Support</a><a href="https://other.example.org/contact">Partner</a></header><p>Home.</p></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("https://example.com/support/");
    expect(result.message).not.toContain("other.example.org");
  });

  it("still fails when no sampled page links to a contact page", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body><a href="/leadership">Leadership</a><a href="https://other.example.org/contact">Partner</a></body></html>`,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Fail);
  });

  it("fails when openapi.json contains invalid JSON and no forms match", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><p>No forms</p></body></html>",
    );
    const ctx = mockCheckContext([page], {
      "/openapi.json": mockFetchResult("not valid json {{{", 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("fails when spec has no paths property and no contact forms", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><p>No forms</p></body></html>",
    );
    const ctx = mockCheckContext([page], {
      "/openapi.json": mockFetchResult(
        JSON.stringify({ info: { title: "API" } }),
        200,
      ),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("fails when only a GET contact endpoint exists (not POST)", () => {
    const spec = JSON.stringify({
      paths: { "/api/contact": { get: { operationId: "getContact" } } },
    });
    const page = mockPageContext(
      "https://example.com",
      "<html><body></body></html>",
    );
    const ctx = mockCheckContext([page], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("skips path items that are not objects in getOperations", () => {
    const spec = JSON.stringify({
      paths: {
        "/api/null-path": null,
        "/api/submit-order": { post: { operationId: "placeOrder" } },
      },
    });
    const page = mockPageContext(
      "https://example.com",
      "<html><body></body></html>",
    );
    const ctx = mockCheckContext([page], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    // POST /api/submit-order doesn't match any contact indicator → fail
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("fails when paths is an array (covers Array.isArray branch of isObject)", () => {
    const spec = JSON.stringify({ paths: ["get", "post"] });
    const page = mockPageContext(
      "https://example.com",
      "<html><body></body></html>",
    );
    const ctx = mockCheckContext([page], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("fails when path item is a string (covers typeof branch of isObject)", () => {
    const spec = JSON.stringify({ paths: { "/newsletter": "POST" } });
    const page = mockPageContext(
      "https://example.com",
      "<html><body></body></html>",
    );
    const ctx = mockCheckContext([page], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("fails when path item is an array (covers Array.isArray branch of isObject at pathItem)", () => {
    const spec = JSON.stringify({ paths: { "/newsletter": ["get", "post"] } });
    const page = mockPageContext(
      "https://example.com",
      "<html><body></body></html>",
    );
    const ctx = mockCheckContext([page], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
  });
});

describe("ContactFormAudit link fallback and matching", () => {
  const audit = new ContactFormAudit();
  const home = (body: string, url = "https://example.test/") =>
    mockPageContext(url, `<html><body>${body}</body></html>`);

  it("passes on a label that names the form's purpose", () => {
    const page = home(
      '<form action="/x"><label for="m">Your enquiry</label><textarea id="m" name="body"></textarea></form>',
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain('"enquiry"');
    expect(result.pageUrl).toBe("https://example.test/");
  });

  it("passes on a POST support path in the OpenAPI document", () => {
    const spec = JSON.stringify({
      paths: { "/v1/support/tickets": { post: {} } },
    });
    const result = audit.audit(
      mockCheckContext([home("<p>no forms</p>")], {
        "/openapi.json": mockFetchResult(spec, 200),
      }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("POST /v1/support/tickets");
  });

  it.each([
    ['<a href="/kontakt">Kontakt</a>', "https://example.test/kontakt"],
    ['<a href="/about">Get in touch</a>', "https://example.test/about"],
    ['<a href="/help">Reach out</a>', "https://example.test/help"],
  ])("is notApplicable on an unscanned link like %s", (link, href) => {
    const result = audit.audit(mockCheckContext([home(link)]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe(`Unscanned contact link(s): ${href}`);
  });

  it("still fails on a cross-origin contact link", () => {
    const result = audit.audit(
      mockCheckContext([
        home('<a href="https://other.test/contact">Contact</a>'),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("still fails when the contact page was sampled, even via a #fragment link", () => {
    const contact = home("<p>Call us</p>", "https://example.test/contact");
    const result = audit.audit(
      mockCheckContext([home('<a href="/contact#form">Contact</a>'), contact]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("names at most three unscanned contact links", () => {
    const links = ["a", "b", "c", "d"]
      .map((s) => `<a href="/contact-${s}">x</a>`)
      .join("");
    const result = audit.audit(mockCheckContext([home(links)]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).not.toContain("contact-d");
    expect((result.found ?? "").split(", ")).toHaveLength(3);
  });

  it("does not throw on a malformed href", () => {
    const result = audit.audit(
      mockCheckContext([home('<a href="http://[bad">Contact</a>')]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });
});

describe("ContactFormAudit — verdict fixes 2026-12-26", () => {
  const audit = new ContactFormAudit();
  const at = (html: string) =>
    mockCheckContext([
      mockPageContext(
        "https://example.com/",
        `<html><body>${html}</body></html>`,
      ),
    ]);

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  // Field names are often camelCase; the indicator is still a word there.
  it.each([
    '<form action="/send" method="post"><input name="contactName"><input name="email"></form>',
    '<form action="/send" method="post"><textarea name="messageBody"></textarea></form>',
    '<form action="/send" method="post"><select name="inquiryType"></select></form>',
  ])("counts a camelCase field name holding an indicator: %s", (html) => {
    expect(audit.audit(at(html)).status).toBe(CheckStatus.Pass);
  });

  // The indicator is a word, not a substring: `/leaderboard` is not a lead
  // form and `supportive` is not a support form.
  it.each([
    '<form action="/leaderboard" method="get"><input name="q"></form>',
    '<form action="/search"><input name="messageboard_id"><input name="q"></form>',
    '<form action="/newsletter"><label for="e">Supportive updates</label><input id="e" name="email"></form>',
  ])(
    "does not count a form whose words only contain an indicator: %s",
    (html) => {
      expect(audit.audit(at(html)).status).toBe(CheckStatus.Fail);
    },
  );

  it.each([
    [
      '<form action="/contact-us" method="post"><input name="email"></form>',
      "contact",
    ],
    ['<form action="/contactus"><input name="email"></form>', "contact"],
    [
      '<form action="/x"><textarea name="your_message"></textarea></form>',
      "message",
    ],
    ['<form action="/api/leads"><input name="email"></form>', "lead"],
    [
      '<form action="/get-in-touch"><input name="email"></form>',
      "get-in-touch",
    ],
  ])("still counts %s", (html, indicator) => {
    const result = audit.audit(at(html));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found ?? "").toContain(`"${indicator}"`);
  });

  it("matches OpenAPI paths on words too", () => {
    const ctx = mockCheckContext(
      [
        mockPageContext(
          "https://example.com/",
          "<html><body><p>x</p></body></html>",
        ),
      ],
      {
        "/openapi.json": mockFetchResult(
          JSON.stringify({ paths: { "/leaderboard": { post: {} } } }),
          200,
        ),
      },
    );
    expect(audit.audit(ctx).status).toBe(CheckStatus.Fail);
  });
});
