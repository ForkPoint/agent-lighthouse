import { describe, it, expect } from "vitest";
import { OpenApiOperationIdsAudit } from "./openapi-operation-ids";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { CheckStatus } from "#core/types";

describe("OpenApiOperationIdsAudit", () => {
  const audit = new OpenApiOperationIdsAudit();

  it("passes when all operations have unique operationIds", () => {
    const spec = JSON.stringify({
      paths: {
        "/search": { get: { operationId: "searchContent" } },
        "/contact": { post: { operationId: "submitContact" } },
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("unique, registrable operationIds");
  });

  // The same bad id copied onto two operations is one naming defect. Printing
  // it twice reads as two different ids to fix.
  it("names a repeated illegal operationId once", () => {
    const spec = JSON.stringify({
      paths: {
        "/search": { get: { operationId: "search content" } },
        "/contact": { post: { operationId: "search content" } },
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found?.match(/search content/g)).toHaveLength(1);
  });

  it("warns when some operationIds are missing", () => {
    const spec = JSON.stringify({
      paths: {
        "/search": { get: { operationId: "searchContent" } },
        "/contact": { post: {} },
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("1 missing");
  });

  it("warns when operationIds are duplicated", () => {
    const spec = JSON.stringify({
      paths: {
        "/a": { get: { operationId: "dup" } },
        "/b": { get: { operationId: "dup" } },
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("duplicate");
  });

  // The naming rule folded in from 5.23 (webmcp-tool-naming) on 2026-08-22.
  // It is the structural, consumer-documented half: an operationId is the
  // function name a tool-calling runtime registers, and OpenAI, the strictest
  // documented consumer, limits that name to `^[a-zA-Z0-9_-]{1,64}$`
  // (Anthropic allows up to 128). 5.23's English-verb allowlist and
  // 20-character description floor are NOT ported — no spec or vendor doc
  // constrains either.
  describe("operationId legality (naming rule ported from 5.23)", () => {
    const specWith = (ids: string[]) =>
      JSON.stringify({
        paths: Object.fromEntries(
          ids.map((id, i) => [`/p${i}`, { get: { operationId: id } }]),
        ),
      });
    const ctxWith = (ids: string[]) =>
      mockCheckContext([], {
        "/openapi.json": mockFetchResult(specWith(ids), 200),
      });

    it("fails an operationId containing spaces and punctuation, naming it", () => {
      const result = audit.audit(ctxWith(["Get user's profile (v2)"]));
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain("cannot be registered");
      expect(result.found).toContain("Get user's profile (v2)");
    });

    it("fails an operationId longer than 64 characters", () => {
      const result = audit.audit(ctxWith(["a".repeat(65)]));
      expect(result.status).toBe(CheckStatus.Fail);
    });

    // The 64 cap is OpenAI's documented limit; Anthropic's is 128. The
    // fix text must name the source that actually sets the cap.
    it("attributes the 64-character cap to OpenAI, not Anthropic", () => {
      const result = audit.audit(ctxWith(["a".repeat(100)]));
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.remediation).toContain("OpenAI");
      expect(result.remediation).not.toContain("Anthropic requires");
    });

    it("accepts exactly 64 characters (boundary)", () => {
      expect(audit.audit(ctxWith(["a".repeat(64)])).status).toBe(
        CheckStatus.Pass,
      );
    });

    // 5.23's VERB_PATTERN rejected these; the structural rule accepts them,
    // and MCP's own example tool is snake_case `get_weather`.
    it("accepts snake_case and kebab-case ids that 5.23’s verb allowlist rejected", () => {
      expect(
        audit.audit(ctxWith(["get_weather", "search-products"])).status,
      ).toBe(CheckStatus.Pass);
    });

    it("accepts a non-English / domain verb that 5.23’s allowlist rejected", () => {
      expect(
        audit.audit(ctxWith(["provisionTenant", "ingestDocument"])).status,
      ).toBe(CheckStatus.Pass);
    });

    // Deviation from 5.23's suggested "namespaced separator" escape hatch: a
    // dot is not legal in a tool-call function name, so it still fails.
    it("fails a dotted namespace, which no runtime can register verbatim", () => {
      const result = audit.audit(ctxWith(["products.search"]));
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toContain("products.search");
    });

    it("reports illegality ahead of a missing id when both are present", () => {
      const spec = JSON.stringify({
        paths: {
          "/a": { get: { operationId: "bad name" } },
          "/b": { get: {} },
        },
      });
      const ctx = mockCheckContext([], {
        "/openapi.json": mockFetchResult(spec, 200),
      });
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain("1 missing");
    });

    it("lists every offending id, not just a count", () => {
      const result = audit.audit(ctxWith(["bad one", "bad two", "goodOne"]));
      expect(result.found).toContain("bad one");
      expect(result.found).toContain("bad two");
      expect(result.found).not.toContain("goodOne");
    });
  });

  // Absent artifact, absent verdict: an operationId is a property of an
  // operation, so no document and no operations leave nothing to have read.
  // The missing/duplicate/illegal verdicts above are unchanged.
  it("declines when there is no spec", () => {
    const result = audit.audit(mockCheckContext([], {}));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("No readable OpenAPI document");
  });

  it("declines on a scan that read nothing", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("declines when the spec has no operations", () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(JSON.stringify({ paths: {} }), 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("no operationIds");
  });

  it("declines when openapi.json contains invalid JSON", () => {
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult("invalid json {{{", 200),
    });
    expect(audit.audit(ctx).status).toBe(CheckStatus.NotApplicable);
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

  // Present and broken, not absent. A `paths` the author wrote and a runtime
  // cannot walk to register a function name is a defective document.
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
  // The ids that can be seen are checked. On released `main` this document
  // passed on its two good ids; it still does, with the defect named.
  it("checks the ids it can see beside a broken entry", () => {
    const spec = JSON.stringify({
      paths: {
        "/a": { get: { operationId: "listA" } },
        "/b": { post: { operationId: "createB" } },
        "/legacy": null,
      },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("All 2 operation(s)");
    expect(result.message).toContain("Skipped 1 unreadable entry");
    expect(result.found).toBe("2 unique operationId(s); 1 unreadable");
  });

  // A real defect in the readable part is still a real finding, and the
  // skipped entry does not soften it.
  it("still warns on a missing operationId beside a broken entry", () => {
    const spec = JSON.stringify({
      paths: { "/a": { get: {} }, "/legacy": "GET" },
    });
    const ctx = mockCheckContext([], {
      "/openapi.json": mockFetchResult(spec, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("1 missing");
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

  it("counts an empty-string or non-string operationId as missing", () => {
    const result = audit.audit(
      withPaths({
        "/a": { get: { operationId: "" } },
        "/b": { get: { operationId: 42 } },
        "/c": { get: { operationId: "okId" } },
      }),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("2 missing");
  });

  it("reports missing and duplicate counts together in a warn", () => {
    const result = audit.audit(
      withPaths({
        "/a": { get: { operationId: "same" }, post: { operationId: "same" } },
        "/b": { get: {} },
      }),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("1 missing, 1 duplicate(s)");
    expect(result.message).toContain("out of 3 operation(s)");
  });

  it("names missing and duplicate counts beside an illegal id in a fail", () => {
    const result = audit.audit(
      withPaths({
        "/a": {
          get: { operationId: "bad id" },
          post: { operationId: "bad id" },
        },
        "/b": { get: {} },
      }),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe(
      "Illegal operationId(s): bad id; 1 missing; 1 duplicate(s)",
    );
  });

  it("fails a non-ASCII operationId", () => {
    const result = audit.audit(
      withPaths({ "/a": { get: { operationId: "suche_größe" } } }),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("suche_größe");
  });

  it("appends the unreadable count to the fail found line", () => {
    const result = audit.audit(
      withPaths({ "/a": { get: { operationId: "a b" } }, "/z": null }),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("Illegal operationId(s): a b; 1 unreadable");
    expect(result.message).toContain("Skipped 1 unreadable entry");
  });

  it("declines a non-200, HTML or non-object document", () => {
    const valid = JSON.stringify({
      paths: { "/a": { get: { operationId: "a" } } },
    });
    for (const file of [
      mockFetchResult(valid, 404),
      mockFetchResult("<!DOCTYPE html><html></html>", 200),
      mockFetchResult("[1,2]", 200),
      mockFetchResult("", 200),
    ]) {
      const result = audit.audit(
        mockCheckContext([], { "/openapi.json": file }),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
    }
  });

  it("handles a large document without throwing", () => {
    const paths: Record<string, unknown> = {};
    for (let i = 0; i < 5000; i++)
      paths[`/r${i}`] = { get: { operationId: `op${i}` } };
    const result = audit.audit(withPaths(paths));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("5000 unique operationId(s)");
  });
});
