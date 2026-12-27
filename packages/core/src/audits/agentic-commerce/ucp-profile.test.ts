import { describe, it, expect } from "vitest";
import { UcpProfileAudit } from "./ucp-profile";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { AuditResultSchema } from "#core/schemas";
import { CheckStatus } from "#core/types";

/** The shape Google's Merchant UCP guide publishes for version 2026-04-08. */
function profile(
  ucp: Record<string, unknown> = {},
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ucp: {
      version: "2026-04-08",
      services: {
        "dev.ucp.shopping": [
          {
            version: "2026-04-08",
            transport: "rest",
            endpoint: "https://example.com/ucp/v1",
          },
        ],
      },
      capabilities: {
        "dev.ucp.shopping.checkout": [{ version: "2026-04-08" }],
      },
      ...ucp,
    },
    signing_keys: [{ kid: "k1", kty: "EC" }],
    ...over,
  };
}

const withUcp = (body: Record<string, unknown> | string, status = 200) =>
  mockCheckContext([], {
    "/.well-known/ucp": mockFetchResult(
      typeof body === "string" ? body : JSON.stringify(body),
      status,
      "application/json",
    ),
  });

describe("UcpProfileAudit", () => {
  const audit = new UcpProfileAudit();

  it("passes the profile shape Google documents", () => {
    const result = audit.audit(withUcp(profile()));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("is not applicable when no profile is published", () => {
    expect(audit.audit(mockCheckContext([], {})).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("is not applicable on a 404 or a 403", () => {
    expect(audit.audit(withUcp("nope", 404)).status).toBe(
      CheckStatus.NotApplicable,
    );
    expect(audit.audit(withUcp("denied", 403)).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("treats an HTML 200 stand-in as absent", () => {
    expect(
      audit.audit(withUcp("<!doctype html><html><body></body></html>")).status,
    ).toBe(CheckStatus.NotApplicable);
  });

  it("treats a text the site answers every well-known path with as absent", () => {
    const ctx = withUcp("Not available");
    ctx.rootFiles["/.well-known/ard.json"] = mockFetchResult(
      "Not available",
      200,
      "text/plain",
    );
    ctx.rootFiles["/.well-known/agents.json"] = mockFetchResult(
      "Not available",
      200,
      "text/plain",
    );
    expect(audit.audit(ctx).status).toBe(CheckStatus.NotApplicable);
    ctx.rootFiles["/.well-known/agents.json"] = mockFetchResult(
      "Something else",
      200,
      "text/plain",
    );
    expect(audit.audit(ctx).status).toBe(CheckStatus.Fail);
  });

  it("fails a body that does not parse as JSON", () => {
    expect(audit.audit(withUcp("{ ucp: ")).status).toBe(CheckStatus.Fail);
  });

  it("treats JSON with no ucp key as absent, not as a broken profile", () => {
    const result = audit.audit(
      withUcp({ services: { "dev.ucp.shopping": [] } }),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("is not applicable when the server answers every well-known path with the same unrelated JSON", () => {
    const result = audit.audit(
      withUcp({ gpc: true, lastUpdate: "2026-01-01" }),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("no `ucp` key");
  });

  it("fails a profile whose ucp key is not an object", () => {
    const result = audit.audit(withUcp({ ucp: "2026-08-25" }));
    expect(result.status).toBe(CheckStatus.Fail);
    // The body is a JSON object; only its `ucp` key has the wrong type.
    expect(result.message).toContain("`ucp` key is not an object");
    expect(result.message).not.toContain("is not a JSON object");
  });

  it("says the body is not a JSON object when the body is an array", () => {
    const result = audit.audit(withUcp("[]"));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("is not a JSON object");
  });

  it("passes a profile whose bindings declare no endpoint at all: the spec makes endpoint optional for every transport", () => {
    const result = audit.audit(
      withUcp(
        profile({
          services: {
            "dev.ucp.shopping": [{ version: "2026-04-08", transport: "rest" }],
          },
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details).toMatchObject({ endpoints: 0 });
  });

  it("fails a profile that declares no services", () => {
    const result = audit.audit(withUcp(profile({ services: {} })));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("services");
  });

  it.each([
    ["null", null],
    ["an empty array", []],
    ["an array of non-objects", [42]],
    ["a string", "rest"],
  ])(
    "fails a service whose value is %s: it has no readable binding",
    (_, value) => {
      const result = audit.audit(
        withUcp(profile({ services: { "dev.ucp.shopping": value } })),
      );
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.message).toContain("services");
    },
  );

  it("grades the readable bindings and names the malformed entries beside them", () => {
    const result = audit.audit(
      withUcp(
        profile({
          services: {
            "dev.ucp.shopping": [
              42,
              { transport: "rest", endpoint: "https://example.com/ucp/v1" },
            ],
            "dev.ucp.other": null,
          },
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("dev.ucp.shopping[0]");
    expect(result.message).toContain("dev.ucp.other");
    expect(result.details?.["services"]).toBe(1);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("warns when the version is missing", () => {
    const result = audit.audit(withUcp(profile({ version: undefined })));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("version");
  });

  it("passes a profile with no capabilities: the spec says they MAY be omitted", () => {
    const result = audit.audit(withUcp(profile({ capabilities: undefined })));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("passes an embedded binding with no endpoint: endpoint is optional", () => {
    const result = audit.audit(
      withUcp(
        profile({
          services: {
            "dev.ucp.shopping": [
              {
                version: "2026-08-25",
                transport: "rest",
                endpoint: "https://example.com/ucp/v1",
              },
              {
                version: "2026-08-25",
                transport: "embedded",
                schema: "https://ucp.dev/schemas/embedded.json",
              },
            ],
          },
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("reads the 2026-01-11 shape: transport objects and a capabilities array", () => {
    const result = audit.audit(
      withUcp({
        ucp: {
          version: "2026-01-11",
          services: {
            "dev.ucp.shopping": {
              version: "2026-01-11",
              rest: {
                schema: "https://ucp.dev/services/shopping/openapi.json",
                endpoint: "https://example.com/ucp/v1",
              },
              embedded: {
                schema: "https://ucp.dev/services/shopping/embedded.json",
              },
            },
          },
          capabilities: [
            { name: "dev.ucp.shopping.checkout", version: "2026-01-11" },
            { name: "dev.ucp.shopping.fulfillment", version: "2026-01-11" },
          ],
        },
        signing_keys: [{ kid: "k1" }],
      }),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["capabilities"]).toBe(2);
    expect(result.details?.["signingKeys"]).toBe(1);
  });

  it("warns on a non-https endpoint in the 2026-01-11 shape", () => {
    const result = audit.audit(
      withUcp({
        ucp: {
          version: "2026-01-11",
          services: {
            "dev.ucp.shopping": {
              rest: { endpoint: "http://example.com/ucp" },
            },
          },
        },
      }),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("http://example.com/ucp");
  });

  it("counts signing keys from the current top-level keys array", () => {
    const result = audit.audit(
      withUcp(
        profile(
          {},
          { signing_keys: undefined, keys: [{ kid: "a" }, { kid: "b" }] },
        ),
      ),
    );
    expect(result.details?.["signingKeys"]).toBe(2);
  });

  it("warns on a service endpoint that is not absolute https", () => {
    const result = audit.audit(
      withUcp(
        profile({
          services: {
            "dev.ucp.shopping": [
              { version: "2026-04-08", transport: "rest", endpoint: "/ucp/v1" },
            ],
          },
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("https");
  });

  it("carries only scalar details", () => {
    const result = audit.audit(withUcp(profile()));
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
    expect(result.details?.["services"]).toBe(1);
  });
  // Branch coverage added by the evidence and test pass.
  describe("verdict branches", () => {
    const shopping = (binding: Record<string, unknown>) =>
      profile({ services: { "dev.ucp.shopping": [binding] } });

    it("is notApplicable on an empty body", () => {
      expect(audit.audit(withUcp("   ")).status).toBe(
        CheckStatus.NotApplicable,
      );
    });

    it.each([401, 500, 503])("is notApplicable on HTTP %i", (status) => {
      expect(audit.audit(withUcp(profile(), status)).status).toBe(
        CheckStatus.NotApplicable,
      );
    });

    it("fails a profile whose ucp object has no services key", () => {
      const body = profile();
      delete (body["ucp"] as Record<string, unknown>)["services"];
      const result = audit.audit(withUcp(body));
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toBe("`ucp.services` is missing or empty");
    });

    it("warns on an http endpoint", () => {
      const result = audit.audit(
        withUcp(
          shopping({
            version: "2026-04-08",
            transport: "rest",
            endpoint: "http://example.com/ucp/v1",
          }),
        ),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("not absolute https");
      expect(AuditResultSchema.safeParse(result).success).toBe(true);
    });

    it("warns on an endpoint that is not a string", () => {
      const result = audit.audit(
        withUcp(
          shopping({ version: "2026-04-08", transport: "rest", endpoint: 42 }),
        ),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("dev.ucp.shopping (42)");
    });

    it("warns on a blank version string", () => {
      const result = audit.audit(withUcp(profile({ version: "  " })));
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("ucp.version");
    });

    it("counts capabilities given as an array", () => {
      const result = audit.audit(
        withUcp(
          profile({
            capabilities: [
              { name: "dev.ucp.shopping.checkout" },
              { name: "x.y" },
            ],
          }),
        ),
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.details?.["capabilities"]).toBe(2);
    });

    it("does not throw on a very large profile", () => {
      const services: Record<string, unknown> = {};
      for (let i = 0; i < 2_000; i++) {
        services[`com.example.s${i}`] = [
          {
            version: "2026-04-08",
            transport: "rest",
            endpoint: `https://example.com/s${i}`,
          },
        ];
      }
      const result = audit.audit(withUcp(profile({ services })));
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.details?.["services"]).toBe(2_000);
    });

    it("fails truncated JSON", () => {
      const result = audit.audit(withUcp('{"ucp": {"version": "2026-04-08"'));
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toContain("does not parse as JSON");
    });
  });
});
