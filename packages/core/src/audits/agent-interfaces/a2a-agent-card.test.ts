import { describe, it, expect } from "vitest";
import { A2aAgentCardAudit } from "./a2a-agent-card";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { AuditResultSchema } from "#core/schemas";
import { CheckStatus } from "#core/types";

/** An A2A 1.0 §4.4.1 card with every Required field. */
function card(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: "Booking Agent",
    description: "Books tables at the restaurant.",
    version: "1.2.0",
    supportedInterfaces: [
      {
        url: "https://example.com/a2a",
        protocolBinding: "JSONRPC",
        protocolVersion: "1.0",
      },
    ],
    capabilities: { streaming: true },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/plain"],
    skills: [{ id: "book", name: "Book a table", description: "Books" }],
    ...over,
  };
}

const at = (path: string, body: string, status = 200) =>
  mockCheckContext([], {
    [path]: mockFetchResult(body, status, "application/json"),
  });

const withCard = (body: Record<string, unknown> | string) =>
  at(
    "/.well-known/agent-card.json",
    typeof body === "string" ? body : JSON.stringify(body),
  );

describe("A2aAgentCardAudit", () => {
  const audit = new A2aAgentCardAudit();

  it("passes a complete A2A 1.0 card", () => {
    const result = audit.audit(withCard(card()));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  // ── Absent ──

  it("is not applicable when neither path is published", () => {
    const result = audit.audit(mockCheckContext([], {}));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("is not applicable on a 404", () => {
    const result = audit.audit(
      at("/.well-known/agent-card.json", "Not found", 404),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("treats an HTML 200 stand-in as absent", () => {
    const result = audit.audit(
      withCard("<!doctype html><html><body>Home</body></html>"),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("does not read a non-A2A JSON file at the legacy path as a card", () => {
    const result = audit.audit(
      at("/.well-known/agent.json", JSON.stringify({ name: "x", foo: 1 })),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("is not applicable when the server answers every well-known path with the same unrelated JSON", () => {
    const body = JSON.stringify({ gpc: true, lastUpdate: "2026-01-01" });
    const ctx = mockCheckContext([], {
      "/.well-known/agent-card.json": mockFetchResult(
        body,
        200,
        "application/json",
      ),
      "/.well-known/agent.json": mockFetchResult(body, 200, "application/json"),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("none of the Agent Card's keys");
  });

  it("reads a minimal card at agent-card.json and warns about the missing Required fields", () => {
    const result = audit.audit(
      withCard({
        name: "Booking Agent",
        description: "Books tables.",
        version: "1.0.0",
        url: "https://example.com/a2a",
      }),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("skills");
  });

  it("does not read a bare name at agent-card.json as a card", () => {
    const result = audit.audit(withCard({ name: "x", lastUpdate: "2026" }));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("keeps the legacy path strict: name and description alone are not an A2A card there", () => {
    const result = audit.audit(
      at(
        "/.well-known/agent.json",
        JSON.stringify({ name: "x", description: "some other agent format" }),
      ),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  // ── Broken ──

  it("treats a text the site answers every well-known path with as absent", () => {
    const ctx = withCard("Not available");
    for (const path of ["/.well-known/ucp", "/.well-known/ard.json"])
      ctx.rootFiles[path] = mockFetchResult("Not available", 200, "text/plain");
    expect(audit.audit(ctx).status).toBe(CheckStatus.NotApplicable);

    // A readable card at the older path is still found behind the stand-in.
    ctx.rootFiles["/.well-known/agent.json"] = mockFetchResult(
      JSON.stringify({ name: "Shop", skills: [] }),
      200,
      "application/json",
    );
    expect(audit.audit(ctx).status).not.toBe(CheckStatus.NotApplicable);
  });

  it("fails one broken card published at both the current and the older path", () => {
    const ctx = withCard("{ name: oops");
    for (const path of ["/.well-known/agent.json", "/.well-known/ucp"])
      ctx.rootFiles[path] = mockFetchResult(
        "{ name: oops",
        200,
        "application/json",
      );
    expect(audit.audit(ctx).status).toBe(CheckStatus.Fail);
  });

  it("fails a card that does not parse as JSON", () => {
    const result = audit.audit(withCard("{ name: oops"));
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("fails a card that is a JSON array", () => {
    const result = audit.audit(withCard("[1,2]"));
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("fails interface fields of the wrong type", () => {
    const result = audit.audit(
      withCard(
        card({
          supportedInterfaces: [
            { url: 42, protocolBinding: {}, protocolVersion: [] },
          ],
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("supportedInterfaces[0].url");
    expect(result.message).toContain("supportedInterfaces[0].protocolBinding");
    expect(result.message).toContain("supportedInterfaces[0].protocolVersion");
  });

  it("fails a 0.3 card whose top-level url is not a string", () => {
    const { supportedInterfaces: _, ...legacy } = card({ url: 42 });
    const result = audit.audit(withCard(legacy));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("`url`");
  });

  it("still warns, not fails, on an interface field that is an empty string", () => {
    const result = audit.audit(
      withCard(
        card({
          supportedInterfaces: [
            {
              url: "https://example.com/a2a",
              protocolBinding: "",
              protocolVersion: "1.0",
            },
          ],
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("protocolBinding");
  });

  it("fails capabilities sent as an array", () => {
    const result = audit.audit(withCard(card({ capabilities: ["streaming"] })));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("capabilities");
  });

  it("fails skills that is not an array", () => {
    const result = audit.audit(withCard(card({ skills: { id: "book" } })));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("skills");
  });

  it("fails supportedInterfaces that is not an array", () => {
    const result = audit.audit(
      withCard(card({ supportedInterfaces: "https://example.com/a2a" })),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("supportedInterfaces");
  });

  it("fails a string field sent as another type", () => {
    const result = audit.audit(withCard(card({ name: 42 })));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("`name` is not a string");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("fails a skills list holding an entry that is not an object", () => {
    const result = audit.audit(withCard(card({ skills: ["book"] })));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("`skills` has an entry that is not an object");
  });

  // ── Readable but incomplete ──

  it("warns on an interface entry with no url, without calling it insecure", () => {
    const result = audit.audit(
      withCard(
        card({
          supportedInterfaces: [
            { protocolBinding: "JSONRPC", protocolVersion: "1.0" },
          ],
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe(
      "interface entries miss Required fields: supportedInterfaces[0] lacks url",
    );
  });

  it("warns on a relative interface URL", () => {
    const result = audit.audit(
      withCard(
        card({
          supportedInterfaces: [
            {
              url: "/a2a",
              protocolBinding: "JSONRPC",
              protocolVersion: "1.0",
            },
          ],
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe(
      "interface URLs that are not absolute https or wss: /a2a",
    );
  });

  it("warns on missing Required fields, naming name and description first", () => {
    const body = card();
    delete body["name"];
    delete body["version"];
    const result = audit.audit(withCard(body));
    expect(result.status).toBe(CheckStatus.Warn);
    const message = result.message ?? "";
    expect(message.indexOf("name")).toBeLessThan(message.indexOf("version"));
  });

  it("passes a 0.3-shape card, which the reference SDK converts, and records the shape", () => {
    const body = card({
      url: "https://example.com/a2a",
      preferredTransport: "JSONRPC",
      protocolVersion: "0.3.0",
    });
    delete body["supportedInterfaces"];
    const result = audit.audit(withCard(body));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["legacyShape"]).toBe(true);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("warns on an interface entry that lacks protocolBinding or protocolVersion", () => {
    const result = audit.audit(
      withCard(
        card({ supportedInterfaces: [{ url: "https://example.com/a2a" }] }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("protocolBinding");
    expect(result.message).toContain("protocolVersion");
  });

  it("warns on an interface URL that is not absolute https", () => {
    const result = audit.audit(
      withCard(
        card({
          supportedInterfaces: [
            {
              url: "http://example.com/a2a",
              protocolBinding: "JSONRPC",
              protocolVersion: "1.0",
            },
          ],
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("https");
  });

  it("accepts a wss interface URL, which the spec's own examples use", () => {
    const result = audit.audit(
      withCard(
        card({
          supportedInterfaces: [
            {
              url: "wss://example.com/a2a/ws",
              protocolBinding: "websocket",
              protocolVersion: "1.0",
            },
          ],
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("warns when the card sits only at the legacy agent.json path", () => {
    const result = audit.audit(
      at("/.well-known/agent.json", JSON.stringify(card())),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("agent-card.json");
    expect(result.message).toContain("pre-1.0");
  });

  it("prefers agent-card.json when both paths are published", () => {
    const ctx = mockCheckContext([], {
      "/.well-known/agent-card.json": mockFetchResult(
        JSON.stringify(card()),
        200,
        "application/json",
      ),
      "/.well-known/agent.json": mockFetchResult("{}", 200, "application/json"),
    });
    expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
  });

  it("reports whether the card is signed as a scalar detail", () => {
    const result = audit.audit(
      withCard(card({ signatures: [{ protected: "x", signature: "y" }] })),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
    expect(result.details?.["signed"]).toBe(true);
  });

  // ── Evidence and test pass 2026-12-24 ──

  it("treats an empty 200 body at either path as absent", () => {
    const ctx = mockCheckContext([], {
      "/.well-known/agent-card.json": mockFetchResult(
        "",
        200,
        "application/json",
      ),
      "/.well-known/agent.json": mockFetchResult(
        "  \n",
        200,
        "application/json",
      ),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it.each([500, 403, 301])(
    "is not applicable when agent-card.json answers HTTP %i",
    (status) => {
      const result = audit.audit(
        at("/.well-known/agent-card.json", JSON.stringify(card()), status),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
    },
  );

  it("names the JSON-is-not-an-object reason in found", () => {
    const result = audit.audit(withCard('"just a string"'));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("HTTP 200, but the JSON is not an object");
  });

  it("names the does-not-parse reason in found", () => {
    const result = audit.audit(withCard("{ name: oops"));
    expect(result.found).toBe("HTTP 200, but the body does not parse as JSON");
  });

  it("does not throw on a byte-order mark or a NUL byte in the body", () => {
    expect(() =>
      audit.audit(withCard("\uFEFF" + JSON.stringify(card()))),
    ).not.toThrow();
    expect(() => audit.audit(withCard("{\u0000}"))).not.toThrow();
  });

  it("reads an invalid legacy-path body as absent, not broken", () => {
    const result = audit.audit(at("/.well-known/agent.json", "{ broken"));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("falls back to the legacy card when agent-card.json holds an unrelated JSON file", () => {
    const ctx = mockCheckContext([], {
      "/.well-known/agent-card.json": mockFetchResult(
        JSON.stringify({ gpc: true }),
        200,
        "application/json",
      ),
      "/.well-known/agent.json": mockFetchResult(
        JSON.stringify(card()),
        200,
        "application/json",
      ),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.details?.["path"]).toBe("/.well-known/agent.json");
  });

  it.each(["description", "version"])("fails %s sent as a number", (key) => {
    const result = audit.audit(withCard(card({ [key]: 7 })));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe(`\`${key}\` is not a string`);
  });

  it.each(["defaultInputModes", "defaultOutputModes"])(
    "fails %s that is not an array",
    (key) => {
      const result = audit.audit(withCard(card({ [key]: "text/plain" })));
      expect(result.status).toBe(CheckStatus.Fail);
      expect(result.found).toBe(`\`${key}\` is not an array`);
    },
  );

  it("fails a supportedInterfaces entry that is not an object", () => {
    const result = audit.audit(
      withCard(card({ supportedInterfaces: ["https://example.com/a2a"] })),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe(
      "`supportedInterfaces` has an entry that is not an object",
    );
  });

  it("lists every type error at once and keeps details schema-valid", () => {
    const result = audit.audit(
      withCard(card({ name: 1, capabilities: null, skills: "x" })),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("`name` is not a string");
    expect(result.found).toContain("`capabilities` is not an object");
    expect(result.found).toContain("`skills` is not an array");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("reads a null interface field as missing, which warns rather than fails", () => {
    const result = audit.audit(
      withCard(
        card({
          supportedInterfaces: [
            {
              url: "https://example.com/a2a",
              protocolBinding: null,
              protocolVersion: "1.0",
            },
          ],
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain(
      "supportedInterfaces[0] lacks protocolBinding",
    );
  });

  it("reads a whitespace-only name as missing", () => {
    const result = audit.audit(withCard(card({ name: "   " })));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("missing Required fields: name");
  });

  it("warns on an interface URL that does not parse", () => {
    const result = audit.audit(
      withCard(
        card({
          supportedInterfaces: [
            {
              url: "not a url",
              protocolBinding: "JSONRPC",
              protocolVersion: "1.0",
            },
          ],
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("not absolute https or wss: not a url");
  });

  it("warns on a 0.3-shape card whose top-level url is plain http", () => {
    const body = card({ url: "http://example.com/a2a" });
    delete body["supportedInterfaces"];
    const result = audit.audit(withCard(body));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("http://example.com/a2a");
    expect(result.details?.["legacyShape"]).toBe(true);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("joins the legacy-path, missing-field and insecure-URL problems in one warning", () => {
    const body = card({
      supportedInterfaces: [
        {
          url: "http://example.com/a2a",
          protocolBinding: "JSONRPC",
          protocolVersion: "1.0",
        },
      ],
    });
    delete body["skills"];
    const result = audit.audit(
      at("/.well-known/agent.json", JSON.stringify(body)),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("pre-1.0 path");
    expect(result.found).toContain("missing Required fields: skills");
    expect(result.found).toContain("http://example.com/a2a");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("reports an empty signatures list as unsigned", () => {
    const result = audit.audit(withCard(card({ signatures: [] })));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["signed"]).toBe(false);
  });

  it("passes a card with ten thousand skills and non-ASCII text", () => {
    const skills = Array.from({ length: 10_000 }, (_, i) => ({
      id: `s${i}`,
      name: "Réserver une table 予約",
      description: "x",
    }));
    const result = audit.audit(withCard(card({ name: "Агент 予約", skills })));
    expect(result.status).toBe(CheckStatus.Pass);
  });
});
