import { describe, it, expect, vi } from "vitest";
import { ChangePasswordUrlAudit } from "./change-password-url";
import {
  mockCheckContext,
  mockFetchResult,
  mockPageContext,
} from "#core/__tests__/test-utils";
import type { CheckContext } from "#core/check-context";
import type { FetchResult } from "#core/fetcher";
import { AuditResultSchema } from "#core/schemas";
import { CheckStatus } from "#core/types";

vi.mock("#core/fetcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#core/fetcher")>();
  return {
    ...actual,
    isSafeUrl: async (url: string) => {
      try {
        const { protocol } = new URL(url);
        return protocol === "http:" || protocol === "https:";
      } catch {
        return false;
      }
    },
  };
});

const WELL_KNOWN = "https://example.com/.well-known/change-password";

const LOGIN_PAGE = mockPageContext(
  "https://example.com/login",
  '<html><body><form><input type="email"><input type="password" autocomplete="current-password"></form></body></html>',
);

const PLAIN_PAGE = mockPageContext(
  "https://example.com/",
  "<html><body><h1>Bakery</h1></body></html>",
);

function redirect(status: number, location: string): FetchResult {
  const result = mockFetchResult("", status, "text/html");
  return { ...result, headers: { ...result.headers, location } };
}

/** A site whose fetch answers by absolute URL. */
function site(
  responses: Record<string, FetchResult>,
  pages = [LOGIN_PAGE],
): CheckContext {
  const ctx = mockCheckContext(pages, {});
  return {
    ...ctx,
    fetch: async ({ url }) => responses[url] ?? mockFetchResult("", 404),
  };
}

describe("ChangePasswordUrlAudit", () => {
  const audit = new ChangePasswordUrlAudit();

  it("is not applicable when no sampled page has a password field", async () => {
    const result = await audit.audit(site({}, [PLAIN_PAGE]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("passes a 302 to a change-password page that answers 200", async () => {
    const result = await audit.audit(
      site({
        [WELL_KNOWN]: redirect(302, "/account/password"),
        "https://example.com/account/password": mockFetchResult(
          "<html></html>",
          200,
          "text/html",
        ),
      }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("warns when an account site has no change-password URL", async () => {
    const result = await audit.audit(site({}));
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("fails a redirect to a page that answers 404", async () => {
    const result = await audit.audit(
      site({ [WELL_KNOWN]: redirect(302, "/gone") }),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  // A change-password page refuses an anonymous visitor by design; the
  // redirect still reaches the right page.
  it.each([401, 403])(
    "passes a redirect to a page that answers %i to an anonymous request",
    async (status) => {
      const result = await audit.audit(
        site({
          [WELL_KNOWN]: redirect(302, "/account/password"),
          "https://example.com/account/password": mockFetchResult(
            "",
            status,
            "text/html",
          ),
        }),
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.message).toContain(`HTTP ${status}`);
    },
  );

  it("warns on a permanent redirect, which the spec does not list", async () => {
    const result = await audit.audit(
      site({
        [WELL_KNOWN]: redirect(301, "https://example.com/account/password"),
        "https://example.com/account/password": mockFetchResult(
          "<html></html>",
          200,
          "text/html",
        ),
      }),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("301");
  });

  it("passes a 200 page that redirects with meta refresh", async () => {
    const result = await audit.audit(
      site({
        [WELL_KNOWN]: mockFetchResult(
          '<html><head><meta http-equiv="refresh" content="0;url=/account/password"></head></html>',
          200,
          "text/html",
        ),
      }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("warns when the form is hosted at the well-known URL itself", async () => {
    const result = await audit.audit(
      site({
        [WELL_KNOWN]: mockFetchResult(
          '<html><body><form><input type="password" autocomplete="new-password"></form></body></html>',
          200,
          "text/html",
        ),
      }),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("MUST NOT");
  });

  it("is not applicable on a 200 catch-all with no redirect and no form", async () => {
    const result = await audit.audit(
      site({
        [WELL_KNOWN]: mockFetchResult(
          "<html><body>Home</body></html>",
          200,
          "text/html",
        ),
      }),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("is not applicable when the probe is refused", async () => {
    const result = await audit.audit(
      site({ [WELL_KNOWN]: mockFetchResult("", 403) }),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });
  it("is not applicable when the probe gets no response, naming the error", async () => {
    const ctx = site({});
    const result = await audit.audit({
      ...ctx,
      fetch: async () => ({
        ...mockFetchResult("", 0),
        error: "ECONNRESET",
      }),
    });
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("could not be fetched");
    expect(result.found).toBe("ECONNRESET");
  });

  it("is not applicable when the fetch throws and no probe result exists", async () => {
    const ctx = site({});
    const result = await audit.audit({
      ...ctx,
      fetch: async () => {
        throw new Error("socket hang up");
      },
    });
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("No response");
  });

  it("fails a redirect with no Location header", async () => {
    const result = await audit.audit(
      site({ [WELL_KNOWN]: mockFetchResult("", 302, "text/html") }),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("no usable Location header");
    expect(result.found).toBe("HTTP 302, Location: (none)");
  });

  it("fails a redirect whose Location does not parse as a URL", async () => {
    const result = await audit.audit(
      site({ [WELL_KNOWN]: redirect(307, "http://[bad") }),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("HTTP 307, Location: http://[bad");
  });

  it("warns when the redirect target gives no response", async () => {
    const result = await audit.audit(
      site({
        [WELL_KNOWN]: redirect(303, "/account/password"),
        "https://example.com/account/password": {
          ...mockFetchResult("", 0),
          error: "ETIMEDOUT",
        },
      }),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain(
      "redirects to https://example.com/account/password, but that page could not be fetched",
    );
    expect(result.found).toBe("ETIMEDOUT");
  });

  it("names the target when the redirect target throws with no error text", async () => {
    const ctx = site({ [WELL_KNOWN]: redirect(302, "/account/password") });
    const result = await audit.audit({
      ...ctx,
      fetch: async (req) => {
        if (req.url === WELL_KNOWN) return ctx.fetch(req);
        throw new Error("boom");
      },
    });
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe(
      "Redirect target https://example.com/account/password gave no response",
    );
  });
});

describe("ChangePasswordUrlAudit remaining branches", () => {
  const audit = new ChangePasswordUrlAudit();
  const target = "https://example.com/account/password";
  const ok = () => mockFetchResult("<form></form>", 200, "text/html");

  it("warns on a 410 the same way as a 404", async () => {
    const result = await audit.audit(
      site({ [WELL_KNOWN]: mockFetchResult("", 410) }),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("HTTP 410");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it.each([303, 307])(
    "passes a %i redirect to a working page",
    async (code) => {
      const result = await audit.audit(
        site({
          [WELL_KNOWN]: redirect(code, "/account/password"),
          [target]: ok(),
        }),
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toBe(`HTTP ${code} to ${target}`);
    },
  );

  it("warns on a 308 redirect", async () => {
    const result = await audit.audit(
      site({
        [WELL_KNOWN]: redirect(308, "/account/password"),
        [target]: ok(),
      }),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("HTTP 308");
  });

  it("fails a permanent redirect whose target is broken, before the permanence warning", async () => {
    const result = await audit.audit(
      site({
        [WELL_KNOWN]: redirect(301, "/account/password"),
        [target]: mockFetchResult("", 404),
      }),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("Redirect target answers HTTP 404");
  });

  it("fails a redirect whose target answers a server error", async () => {
    const result = await audit.audit(
      site({
        [WELL_KNOWN]: redirect(302, "/account/password"),
        [target]: mockFetchResult("", 500),
      }),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("HTTP 500");
  });

  it.each([500, 503, 204, 300])(
    "is notApplicable on a non-redirect status %i",
    async (code) => {
      const result = await audit.audit(
        site({ [WELL_KNOWN]: mockFetchResult("", code) }),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.found).toBe(`HTTP ${code}`);
    },
  );

  it("prefers the meta refresh pass over a password field on the same page", async () => {
    const result = await audit.audit(
      site({
        [WELL_KNOWN]: mockFetchResult(
          '<meta http-equiv="refresh" content="0;url=/account/password"><input type="password">',
          200,
          "text/html",
        ),
      }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("is notApplicable on an empty 200 body", async () => {
    const result = await audit.audit(
      site({ [WELL_KNOWN]: mockFetchResult("", 200, "text/html") }),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("detects a password field in any case and on any sampled page", async () => {
    const upper = mockPageContext(
      "https://example.com/account",
      '<html><body><input TYPE="PASSWORD"></body></html>',
      1,
    );
    const result = await audit.audit(
      site({ [WELL_KNOWN]: mockFetchResult("", 404) }, [PLAIN_PAGE, upper]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("resolves a relative Location against the well-known URL", async () => {
    const result = await audit.audit(
      site({
        [WELL_KNOWN]: redirect(302, "../account/password"),
        [target]: ok(),
      }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe(`HTTP 302 to ${target}`);
  });
});
