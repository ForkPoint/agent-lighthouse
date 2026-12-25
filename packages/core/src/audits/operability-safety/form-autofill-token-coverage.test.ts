import { describe, it, expect } from "vitest";
import { FormAutofillTokenCoverageAudit } from "./form-autofill-token-coverage";
import { mockPageContext, mockCheckContext } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

const page = (body: string) => `<html><body>${body}</body></html>`;

function run(html: string, url = "https://example.test/login") {
  const audit = new FormAutofillTokenCoverageAudit();
  return audit.audit(mockCheckContext([mockPageContext(url, page(html))]));
}

const COVERED_LOGIN = `
  <form action="/login">
    <label for="u">Email or username</label>
    <input id="u" name="u" type="text" autocomplete="username">
    <label for="p">Password</label>
    <input id="p" name="p" type="password" autocomplete="current-password">
    <button type="submit">Sign in</button>
  </form>`;

describe("FormAutofillTokenCoverageAudit", () => {
  const audit = new FormAutofillTokenCoverageAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable on a page with no form", () => {
    const result = run("<main><p>Just prose.</p></main>");
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("passes a sign-in form whose fields carry username and current-password", () => {
    const result = run(COVERED_LOGIN);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("2 of 2 credential field(s) covered");
  });

  // Profile tokens belong to profile-autofill-token-coverage: a checkout with
  // no credential field is not this audit's business.
  it("is notApplicable on a checkout form with only profile fields", () => {
    const result = run(
      `<form action="/checkout">
        <label for="e">Email address</label>
        <input id="e" name="f_2" type="text">
        <label for="z">Postcode *</label>
        <input id="z" name="zip" type="text">
      </form>`,
      "https://example.test/checkout",
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("expects new-password on a signup page", () => {
    const result = run(
      `<form><label for="p">Password</label><input id="p" name="p" type="password"></form>`,
      "https://example.test/signup",
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain('autocomplete="new-password"');
  });

  it("expects current-password on a login page", () => {
    const result = run(
      `<form><label for="p">Password</label><input id="p" name="p" type="password"></form>`,
    );
    expect(result.message).toContain('autocomplete="current-password"');
  });

  // A form not identifiably a signup is far more often a sign-in.
  it("expects current-password on a page that is neither signup nor login", () => {
    const result = run(
      `<form><label for="p">Password</label><input id="p" name="p" type="password"></form>`,
      "https://example.test/account/settings",
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain('autocomplete="current-password"');
  });

  // A sign-in identifier is the username token's documented case.
  it("expects username on an email-or-username sign-in field", () => {
    const result = run(
      `<form action="/login"><label for="u">Email or username</label><input id="u" name="u" type="text"></form>`,
    );
    expect(result.message).toContain('autocomplete="username"');
  });

  it("expects one-time-code on a verification code field", () => {
    const result = run(
      `<form><label for="c">Verification code</label><input id="c" name="c" type="text"></form>`,
      "https://example.test/verify",
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain('autocomplete="one-time-code"');
  });

  it("warns when the password is covered and the identifier is not", () => {
    const result = run(`
      <form action="/login">
        <label for="u">Username</label>
        <input id="u" name="u" type="text">
        <label for="p">Password</label>
        <input id="p" name="p" type="password" autocomplete="current-password">
      </form>`);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("1 of 2");
    expect(result.message).toContain('autocomplete="username"');
  });

  // The side findings travel with the form: on a sign-in form they are here.
  it("reports asterisk-only required-ness on a sign-in form", () => {
    const result = run(`
      <form action="/login">
        <label for="u">Username *</label>
        <input id="u" name="u" type="text" autocomplete="username">
        <label for="p">Password</label>
        <input id="p" name="p" type="password" autocomplete="current-password">
      </form>`);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("2 of 2");
    expect(result.found).toContain("1 required by a visual asterisk only");
  });

  // On a form with a password, the email field is the account identifier.
  // type="email" autocomplete="username" is the recommended pattern.
  it("passes an email-as-username sign-in field declaring username", () => {
    const result = run(`
      <form action="/login">
        <label for="e">Email</label>
        <input id="e" name="e" type="email" autocomplete="username">
        <label for="p">Password</label>
        <input id="p" name="p" type="password" autocomplete="current-password">
      </form>`);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("2 of 2");
  });

  it("also accepts autocomplete=email on the sign-in identifier", () => {
    const result = run(`
      <form action="/login">
        <label for="e">Email</label>
        <input id="e" name="e" type="email" autocomplete="email">
        <label for="p">Password</label>
        <input id="p" name="p" type="password" autocomplete="current-password">
      </form>`);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("2 of 2");
  });

  it("judges a tokenless type=email sign-in field as the identifier", () => {
    const result = run(`
      <form action="/login">
        <label for="e">Email</label>
        <input id="e" name="e" type="email">
        <label for="p">Password</label>
        <input id="p" name="p" type="password" autocomplete="current-password">
      </form>`);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("1 of 2");
    expect(result.message).toContain('autocomplete="username"');
  });

  // Only the first email field is the account identifier; a "confirm email"
  // field is not a second one and stays profile data.
  it("promotes only the first email field on a form with a password", () => {
    const result = run(
      `
      <form action="/signup">
        <label for="e">Email</label>
        <input id="e" name="e" type="email" autocomplete="username">
        <label for="e2">Confirm email</label>
        <input id="e2" name="e2" type="email">
        <label for="p">Password</label>
        <input id="p" name="p" type="password" autocomplete="new-password">
      </form>`,
      "https://example.test/signup",
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("2 of 2");
  });

  // A signup form with both a username and an email: the email is profile data.
  it("leaves the email to the profile audit when a username field exists", () => {
    const result = run(
      `
      <form action="/signup">
        <label for="u">Username</label>
        <input id="u" name="u" type="text" autocomplete="username">
        <label for="e">Email</label>
        <input id="e" name="e" type="email">
        <label for="p">Password</label>
        <input id="p" name="p" type="password" autocomplete="new-password">
      </form>`,
      "https://example.test/signup",
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("2 of 2");
  });

  it("is graded B and scored", () => {
    const { meta } = FormAutofillTokenCoverageAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.weight).toBe(0.6);
  });
});

describe("FormAutofillTokenCoverageAudit gaps, side findings and edge input", () => {
  it("fails a wrong token and names the gap", () => {
    const result = run(
      `<form><label for="p">Password</label><input id="p" name="p" type="password" autocomplete="new-password"></form>`,
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("declares a different token");
    expect(result.found).toBe("0 of 1 credential field(s) covered");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("fails a correct token on a field with neither name nor id", () => {
    const result = run(
      `<form><label>Password <input type="password" autocomplete="current-password"></label></form>`,
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("neither a name nor an id");
  });

  it("reads the purpose token after section and qualifier tokens", () => {
    const result = run(
      `<form><label for="p">Password</label><input id="p" name="p" type="password" autocomplete="section-login current-password"></form>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("warns on an error element the field does not reference, and passes once wired", () => {
    const unwired = run(
      `<form><div><label for="p">Password</label><input id="p" name="p" type="password" autocomplete="current-password"><span class="field-error">Wrong password</span></div></form>`,
    );
    expect(unwired.status).toBe(CheckStatus.Warn);
    expect(unwired.found).toContain("1 error message not wired to its field");
    const wired = run(
      `<form><div><label for="p">Password</label><input id="p" name="p" type="password" autocomplete="current-password" aria-describedby="pe"><span id="pe" class="field-error">Wrong password</span></div></form>`,
    );
    expect(wired.status).toBe(CheckStatus.Pass);
  });

  it("does not count an asterisk when the field is really required", () => {
    const result = run(
      `<form><label for="p">Password *</label><input id="p" name="p" type="password" autocomplete="current-password" required></form>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("skips a search form and says so", () => {
    const result = run(
      `<form role="search"><label for="q">Search</label><input id="q" name="q" type="text"></form>`,
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("1 search or store-locator form(s) skipped");
  });

  it("warns with the first uncovered page across pages", () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.test/login", page(COVERED_LOGIN)),
      mockPageContext(
        "https://example.test/verify",
        page(
          `<form><label for="o">Verification code</label><input id="o" name="o"></form>`,
        ),
        1,
      ),
    ]);
    const result = new FormAutofillTokenCoverageAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("2 of 3 credential field(s) covered");
    expect(result.pageUrl).toBe("https://example.test/verify");
  });

  it("does not throw on an empty body or malformed form markup", () => {
    expect(run("").status).toBe(CheckStatus.NotApplicable);
    expect(() =>
      run(
        `<form><input type="password" autocomplete="   "><label for='a"b'>x</label><input id='a"b'>`,
      ),
    ).not.toThrow();
  });
});
