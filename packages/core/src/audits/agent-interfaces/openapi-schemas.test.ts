import { describe, it, expect } from "vitest";
import { OpenApiSchemasAudit } from "./openapi-schemas";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { CheckStatus } from "#core/types";

const responseWithSchema = {
  "200": {
    description: "ok",
    content: { "application/json": { schema: { type: "object" } } },
  },
};
const requestWithSchema = {
  required: true,
  content: { "application/json": { schema: { type: "object" } } },
};

describe("OpenApiSchemasAudit", () => {
  const audit = new OpenApiSchemasAudit();

  it("passes when all operations have response schemas and writes have request schemas", () => {
    const spec = JSON.stringify({
      paths: {
        "/search": {
          get: { operationId: "search", responses: responseWithSchema },
        },
        "/contact": {
          post: {
            operationId: "contact",
            requestBody: requestWithSchema,
            responses: responseWithSchema,
          },
        },
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("response schemas");
  });

  // A schema-less media type on the first status code must not hide a
  // schema declared on a later one. Numeric keys iterate first, so a bare
  // 200 is read before the 201 that carries the schema.
  it("counts a response schema on 201 when the 200 has content but no schema", () => {
    const spec = JSON.stringify({
      paths: {
        "/a": {
          get: {
            operationId: "a",
            responses: {
              "200": { description: "ok", content: { "text/html": {} } },
              "201": {
                description: "created",
                content: {
                  "application/json": { schema: { type: "object" } },
                },
              },
            },
          },
        },
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found ?? "").toContain("1/1 response");
  });

  it("warns on partial schema coverage", () => {
    const spec = JSON.stringify({
      paths: {
        "/a": { get: { operationId: "a", responses: responseWithSchema } },
        "/b": {
          get: {
            operationId: "b",
            responses: { "200": { description: "ok" } },
          },
        },
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Partial schema coverage");
  });

  it("fails on low schema coverage", () => {
    const spec = JSON.stringify({
      paths: {
        "/a": {
          get: {
            operationId: "a",
            responses: { "200": { description: "ok" } },
          },
        },
        "/b": {
          get: {
            operationId: "b",
            responses: { "200": { description: "ok" } },
          },
        },
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Low schema coverage");
  });

  // Absent artifact, absent verdict: no document, and no operations inside
  // one, means no schema coverage was ever observed. The coverage failures
  // above are unchanged — they are what carries the grade B.
  it("declines when there is no spec", () => {
    const result = audit.audit(mockCheckContext([], {}));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("No readable OpenAPI document");
  });

  it("declines on a scan that read nothing", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("declines when there are no operations", () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(JSON.stringify({ paths: {} }), 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("no operations");
  });

  it("declines when openapi.json contains invalid JSON", () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult("invalid json {{{", 200),
    });
    expect(audit.audit(ctx).status).toBe(CheckStatus.NotApplicable);
  });

  it("fails when a POST endpoint has no requestBody schema but has a response schema", () => {
    const spec = JSON.stringify({
      paths: {
        "/contact": {
          post: {
            operationId: "submitContact",
            responses: {
              "200": {
                description: "ok",
                content: { "application/json": { schema: { type: "object" } } },
              },
            },
          },
        },
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("request schemas");
  });

  it("fails when response has content but no schema defined on any media type", () => {
    const spec = JSON.stringify({
      paths: {
        "/a": {
          get: {
            operationId: "a",
            responses: {
              "200": { description: "ok", content: { "application/json": {} } },
            },
          },
        },
        "/b": {
          get: {
            operationId: "b",
            responses: {
              "200": { description: "ok", content: { "application/json": {} } },
            },
          },
        },
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Low schema coverage");
  });

  it("passes when all GET operations have response schemas (no write methods)", () => {
    const spec = JSON.stringify({
      paths: {
        "/search": {
          get: {
            operationId: "search",
            responses: {
              "200": {
                description: "ok",
                content: { "application/json": { schema: { type: "object" } } },
              },
            },
          },
        },
        "/products": {
          get: {
            operationId: "listProducts",
            responses: {
              "200": {
                description: "ok",
                content: { "application/json": { schema: { type: "array" } } },
              },
            },
          },
        },
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).not.toContain("write operation");
  });

  // Present and broken, not absent. A `paths` the author wrote and an agent
  // cannot walk is a defective document, and this audit still says so.
  it("fails and names the defect when a path item is null", () => {
    const spec = JSON.stringify({ paths: { "/null-path": null } });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("paths object is malformed");
    expect(result.found).toBe(
      'paths entry "/null-path" is null, not a path item object',
    );
  });

  it("handles POST with requestBody that has no content property", () => {
    const spec = JSON.stringify({
      paths: {
        "/contact": {
          post: {
            operationId: "contact",
            requestBody: { required: true },
            responses: {
              "200": {
                description: "ok",
                content: { "application/json": { schema: { type: "object" } } },
              },
            },
          },
        },
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    // Has response schema but requestBody has no content → request schema not counted
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("request schemas");
  });

  it("does not count response schema when response entry is not an object", () => {
    const spec = JSON.stringify({
      paths: {
        "/a": { get: { operationId: "a", responses: { "200": null } } },
        "/b": { get: { operationId: "b", responses: { "200": null } } },
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Low schema coverage");
  });

  it("declines on a document with no paths key — no operation was ever read", () => {
    const spec = JSON.stringify({ openapi: "3.0.3", info: {} });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("no operations");
  });

  it("does not count request schema when POST requestBody has content but no schema in media type", () => {
    const spec = JSON.stringify({
      paths: {
        "/contact": {
          post: {
            operationId: "contact",
            requestBody: {
              required: true,
              content: { "application/json": {} },
            },
            responses: {
              "200": {
                description: "ok",
                content: { "application/json": { schema: { type: "object" } } },
              },
            },
          },
        },
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    // Has response schema but requestBody media type has no schema → request not counted
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("request schemas");
  });

  it("does not count response schema when operation has no responses key", () => {
    const spec = JSON.stringify({
      paths: {
        "/a": {
          post: {
            operationId: "a",
            requestBody: {
              required: true,
              content: { "application/json": { schema: { type: "object" } } },
            },
          },
        },
        "/b": {
          post: {
            operationId: "b",
            requestBody: {
              required: true,
              content: { "application/json": { schema: { type: "object" } } },
            },
          },
        },
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    // Has request schemas but no response schemas → low coverage
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Low schema coverage");
  });

  it("fails and names the defect when paths is an array", () => {
    const spec = JSON.stringify({ paths: ["get", "post"] });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("paths is an array, not an object");
  });

  it("fails and names the defect when a path item is a string", () => {
    const spec = JSON.stringify({ paths: { "/products": "GET" } });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe(
      'paths entry "/products" is a string, not a path item object',
    );
  });

  it("fails and names the defect when a path item is an array", () => {
    const spec = JSON.stringify({ paths: { "/products": ["get", "post"] } });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe(
      'paths entry "/products" is an array, not a path item object',
    );
  });
  // Coverage is graded over what can be read. On released `main` this document
  // was graded on its two readable operations; it still is, and the defect is
  // named beside the grade instead of erasing it.
  it("grades coverage over the readable operations beside a broken entry", () => {
    const spec = JSON.stringify({
      paths: {
        "/a": {
          get: {
            responses: {
              "200": { content: { "application/json": { schema: {} } } },
            },
          },
        },
        "/b": {
          get: {
            responses: {
              "200": { content: { "application/json": { schema: {} } } },
            },
          },
        },
        "/legacy": null,
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("Skipped 1 unreadable entry");
    expect(result.found).toContain("2/2 response schemas");
    expect(result.found).toContain("1 unreadable");
  });

  it("fails when the only method value is not an operation object", () => {
    const spec = JSON.stringify({ paths: { "/x": { get: "yes" } } });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe(
      'paths entry "/x" declares get as a string, not an operation object',
    );
  });

  // Legal and declares nothing: an absence one level down, so it declines.
  it("declines an empty path item", () => {
    const spec = JSON.stringify({ paths: { "/x": {} } });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("0 operations");
  });
  function withPaths(paths: unknown) {
    return mockCheckContext([], {
      "/openapi.json": mockFetchResult(JSON.stringify({ paths }), 200),
    });
  }
  const good = { responses: responseWithSchema };
  const bare = { responses: { "204": { description: "none" } } };

  it("warns at exactly half the response schemas", () => {
    const result = audit.audit(
      withPaths({ "/a": { get: good }, "/b": { get: bare } }),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("1/2 response, 0/0 request");
  });

  it("fails just under half the response schemas", () => {
    const result = audit.audit(
      withPaths({
        "/a": { get: good },
        "/b": { get: bare },
        "/c": { get: bare },
      }),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Low schema coverage: 1/3");
  });

  it("warns at exactly half the request schemas when every response has one", () => {
    const result = audit.audit(
      withPaths({
        "/a": { post: { ...good, requestBody: requestWithSchema } },
        "/b": { put: good },
      }),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("2/2 response, 1/2 request");
  });

  it("fails under half the request schemas even with full response coverage", () => {
    const result = audit.audit(
      withPaths({
        "/a": { post: { ...good, requestBody: requestWithSchema } },
        "/b": { put: good },
        "/c": { patch: good },
      }),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("3/3 response, 1/3 request");
  });

  it("does not count a requestBody on GET or DELETE as a write", () => {
    const result = audit.audit(
      withPaths({ "/a": { get: good, delete: good } }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("2/2 response schemas, 0/0 request schemas");
    expect(result.message).not.toContain("write operation");
  });

  it("counts a $ref schema as present without resolving it", () => {
    const ref = {
      responses: {
        "200": {
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/Missing" },
            },
          },
        },
      },
    };
    expect(audit.audit(withPaths({ "/a": { get: ref } })).status).toBe(
      CheckStatus.Pass,
    );
  });

  it("counts a whole-response $ref as schema-less (recorded deferral)", () => {
    const ref = { responses: { "200": { $ref: "#/components/responses/Ok" } } };
    const result = audit.audit(withPaths({ "/a": { get: ref } }));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("0/1 response, 0/0 request");
  });

  it("appends the unreadable count to a warn and a fail", () => {
    const warn = audit.audit(
      withPaths({ "/a": { get: good }, "/b": { get: bare }, "/z": null }),
    );
    expect(warn.status).toBe(CheckStatus.Warn);
    expect(warn.found).toBe("1/2 response, 0/0 request; 1 unreadable");
    const fail = audit.audit(withPaths({ "/b": { get: bare }, "/z": 3 }));
    expect(fail.status).toBe(CheckStatus.Fail);
    expect(fail.found).toBe("0/1 response, 0/0 request; 1 unreadable");
  });

  it("ignores non-object requestBody, content and media types without throwing", () => {
    const result = audit.audit(
      withPaths({
        "/a": {
          post: {
            requestBody: "json",
            responses: { "200": { content: ["application/json"] } },
          },
          put: {
            requestBody: { content: { "application/json": null } },
            responses: [],
          },
        },
      }),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("0/2 response, 0/2 request");
  });

  it("declines a non-200, HTML or non-object document", () => {
    const valid = JSON.stringify({ paths: { "/a": { get: good } } });
    for (const file of [
      mockFetchResult(valid, 500),
      mockFetchResult("<html><body>x</body></html>", 200),
      mockFetchResult('"string"', 200),
    ]) {
      const result = audit.audit(
        mockCheckContext([], { "/openapi.json": file }),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
    }
  });
});
