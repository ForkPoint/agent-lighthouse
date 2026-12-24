import { describe, it, expect } from "vitest";
import { OpenApiDescriptionQualityAudit } from "./openapi-description-quality";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { AuditResultSchema } from "#core/schemas";
import { CheckPriority, CheckStatus } from "#core/types";

const LONG_OP_DESC =
  "Searches the product catalog by keyword and returns matches.";
const LONG_PARAM_DESC = "Full-text search query, e.g. 'red running shoes'.";

function specWith(
  body: unknown,
): Record<string, ReturnType<typeof mockFetchResult>> {
  return { "/openapi.json": mockFetchResult(JSON.stringify(body), 200) };
}

describe("OpenApiDescriptionQualityAudit", () => {
  const audit = new OpenApiDescriptionQualityAudit();

  it("is na when there is no spec", () => {
    const ctx = mockCheckContext([], {});
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.score).toBe(0);
  });

  it("is na when openapi.json is invalid JSON", () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult("invalid json {{{", 200),
    });
    expect(audit.audit(ctx).status).toBe(CheckStatus.NotApplicable);
  });

  it("is na when the spec has no operations or parameters", () => {
    const ctx = mockCheckContext([], specWith({ openapi: "3.0.3", paths: {} }));
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("no operations or parameters");
  });

  it("passes when all operations and parameters have verbose descriptions", () => {
    const ctx = mockCheckContext(
      [],
      specWith({
        openapi: "3.0.3",
        paths: {
          "/search": {
            get: {
              operationId: "searchProducts",
              description: LONG_OP_DESC,
              parameters: [
                { name: "q", in: "query", description: LONG_PARAM_DESC },
                {
                  name: "limit",
                  in: "query",
                  description: "Maximum number of results to return.",
                },
              ],
            },
          },
          "/contact": {
            post: {
              operationId: "submitContact",
              description: "Submits a contact inquiry to the support team.",
            },
          },
        },
      }),
    );
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.score).toBe(1.0);
    expect(result.found).toBe("4/4 described (100%)");
  });

  it("warns when 50-90% of descriptions are verbose enough", () => {
    // 2 of 3 described = 67%
    const ctx = mockCheckContext(
      [],
      specWith({
        openapi: "3.0.3",
        paths: {
          "/search": {
            get: {
              operationId: "searchProducts",
              description: LONG_OP_DESC,
              parameters: [
                { name: "q", in: "query", description: LONG_PARAM_DESC },
                { name: "limit", in: "query" },
              ],
            },
          },
        },
      }),
    );
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.score).toBe(0.5);
    expect(result.found).toContain("2/3");
    expect(result.details?.["missingDescriptions"]).toEqual([
      "GET /search param 'limit'",
    ]);
  });

  it("fails when fewer than 50% of descriptions are verbose enough", () => {
    // 0 of 3 described
    const ctx = mockCheckContext(
      [],
      specWith({
        openapi: "3.0.3",
        paths: {
          "/search": {
            get: {
              operationId: "searchProducts",
              parameters: [
                { name: "q", in: "query" },
                { name: "limit", in: "query", description: "short" },
              ],
            },
          },
        },
      }),
    );
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.score).toBe(0);
    expect(result.priority).toBe(CheckPriority.High);
    expect(result.details?.["missingDescriptions"]).toHaveLength(3);
  });

  it("truncates the missing list to 10 items", () => {
    const parameters = Array.from({ length: 12 }, (_, i) => ({
      name: `p${i}`,
      in: "query",
    }));
    const ctx = mockCheckContext(
      [],
      specWith({
        openapi: "3.0.3",
        paths: { "/search": { get: { operationId: "search", parameters } } },
      }),
    );
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["missingDescriptions"]).toHaveLength(10);
    expect(result.message).toContain("and 3 more");
  });
  // Builds a single GET /x operation carrying `n` parameters, of which the
  // first `described` have a verbose description; the operation itself is
  // described too, so the ratio is (described + 1) / (n + 1).
  function ratioSpec(n: number, described: number): unknown {
    const parameters = Array.from({ length: n }, (_, i) => ({
      name: `p${i}`,
      in: "query",
      ...(i < described ? { description: LONG_PARAM_DESC } : {}),
    }));
    return {
      openapi: "3.1.0",
      paths: { "/x": { get: { description: LONG_OP_DESC, parameters } } },
    };
  }

  it("passes at exactly 90% and names what is still thin", () => {
    // 9 of 10 items: the operation plus 8 of 9 parameters.
    const result = audit.audit(mockCheckContext([], specWith(ratioSpec(9, 8))));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("9/10 described (90%)");
    expect(result.message).toContain("Still thin: GET /x param 'p8'");
    expect(result.details?.["missingDescriptions"]).toEqual([
      "GET /x param 'p8'",
    ]);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("warns just below 90%", () => {
    // 8 of 9 items (88.9%).
    const result = audit.audit(mockCheckContext([], specWith(ratioSpec(8, 7))));
    expect(result.found).toBe("8/9 described (89%)");
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("warns at exactly 50%", () => {
    // 2 of 4 items: the operation plus 1 of 3 parameters.
    const result = audit.audit(mockCheckContext([], specWith(ratioSpec(3, 1))));
    expect(result.found).toBe("2/4 described (50%)");
    expect(result.status).toBe(CheckStatus.Warn);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("fails just below 50%", () => {
    // 2 of 5 items (40%).
    const result = audit.audit(mockCheckContext([], specWith(ratioSpec(4, 1))));
    expect(result.found).toBe("2/5 described (40%)");
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("requires more than 15 characters after trimming", () => {
    const result = audit.audit(
      mockCheckContext(
        [],
        specWith({
          paths: {
            "/a": { get: { description: "exactly15chars." } },
            "/b": { get: { description: "sixteen chars ok" } },
            "/c": { get: { description: `   ${"x".repeat(15)}   ` } },
          },
        }),
      ),
    );
    expect(result.found).toBe("1/3 described (33%)");
    expect(result.details?.["missingDescriptions"]).toEqual([
      "GET /a (operation)",
      "GET /c (operation)",
    ]);
  });

  it("ignores a non-string description and a non-object parameter", () => {
    const result = audit.audit(
      mockCheckContext(
        [],
        specWith({
          paths: {
            "/a": {
              post: {
                description: { text: LONG_OP_DESC },
                parameters: ["q", null, { in: "query" }],
              },
            },
          },
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["missingDescriptions"]).toEqual([
      "POST /a (operation)",
      "POST /a param '(unnamed)'",
    ]);
  });

  it("passes with no details when every item is described", () => {
    const result = audit.audit(mockCheckContext([], specWith(ratioSpec(2, 2))));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details).toBeUndefined();
    expect(result.message).not.toContain("Still thin");
  });

  it("is na when paths is malformed rather than failing", () => {
    const result = audit.audit(
      mockCheckContext([], specWith({ paths: ["get", "post"] })),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("is na on a JSON body that is not an object", () => {
    for (const body of ["[]", "null", '"spec"', "42"]) {
      const ctx = mockCheckContext([], {
        "/openapi.json": mockFetchResult(body, 200),
      });
      expect(audit.audit(ctx).status).toBe(CheckStatus.NotApplicable);
    }
  });

  it("is na on a non-200 status, an empty body or an HTML stand-in", () => {
    const valid = JSON.stringify(ratioSpec(1, 1));
    for (const file of [
      mockFetchResult(valid, 404),
      mockFetchResult(valid, 500),
      mockFetchResult("", 200),
      mockFetchResult(
        "<!doctype html><html><body>Not found</body></html>",
        200,
      ),
    ]) {
      const ctx = mockCheckContext([], { "/openapi.json": file });
      expect(audit.audit(ctx).status).toBe(CheckStatus.NotApplicable);
    }
  });

  it("handles a large spec without throwing", () => {
    const paths: Record<string, unknown> = {};
    for (let i = 0; i < 2000; i++) {
      paths[`/r${i}`] = { get: { description: i % 2 ? LONG_OP_DESC : "x" } };
    }
    const result = audit.audit(mockCheckContext([], specWith({ paths })));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("1000/2000 described (50%)");
    expect(result.details?.["missingDescriptions"]).toHaveLength(10);
    expect(result.message).toContain("and 990 more");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });
});
