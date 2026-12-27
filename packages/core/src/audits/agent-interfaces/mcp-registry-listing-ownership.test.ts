import { describe, it, expect, vi } from "vitest";
import {
  McpRegistryListingOwnershipAudit,
  Namespace,
  namespaceKind,
  parseListings,
} from "./mcp-registry-listing-ownership";
import {
  mockPageContext,
  mockCheckContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import { CheckStatus } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

vi.mock("#core/fetcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#core/fetcher")>();
  return {
    ...actual,
    isSafeUrl: async (url: string) =>
      url.startsWith("https://registry.modelcontextprotocol.io") ||
      url.startsWith("https://example.com"),
  };
});

const strings = (
  // Takes a result as the audit returns it or as the schema parses it.
  result: { details?: Record<string, unknown> | undefined },
  key: string,
): string[] => (result.details?.[key] ?? []) as string[];

const ENDPOINT = "https://mcp.example.com/mcp";
const VALID_PROOF = "v=MCPv1; k=ed25519; p=dGhpcyBpcyBhIGtleQ==";

/** One registry entry, in the shape the live API returns. */
function entry(
  name: string,
  remotes: Array<{ type: string; url: string }>,
  official: Record<string, unknown> = { status: "active", isLatest: true },
): Record<string, unknown> {
  return {
    server: { name, version: "1.2.0", remotes },
    _meta: { "io.modelcontextprotocol.registry/official": official },
  };
}

interface Site {
  /** Declare no MCP endpoint at all. */
  undeclared?: boolean;
  /** Registry entries returned by every search. */
  servers?: Array<Record<string, unknown>>;
  /** Body served at /.well-known/mcp-registry-auth; undefined means 404. */
  proof?: string;
  /** How every registry search ends: a thrown network error or an HTTP status. */
  registryDown?: "network" | number;
}

function run(site: Site = {}) {
  const audit = new McpRegistryListingOwnershipAudit();
  const rootFiles: Record<string, FetchResult> = site.undeclared
    ? {}
    : {
        "/.well-known/mcp/servers.json": mockFetchResult(
          JSON.stringify({ servers: [{ url: ENDPOINT }] }),
          200,
          "application/json",
        ),
      };
  const ctx = mockCheckContext(
    [
      mockPageContext(
        "https://example.com/",
        "<html><body><p>Hi.</p></body></html>",
      ),
    ],
    rootFiles,
  );
  const requests: FetchOptions[] = [];

  ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
    requests.push(o);
    if (o.url.startsWith("https://registry.modelcontextprotocol.io")) {
      if (site.registryDown === "network") throw new Error("socket hang up");
      if (typeof site.registryDown === "number")
        return mockFetchResult("busy", site.registryDown);
      return mockFetchResult(
        JSON.stringify({ servers: site.servers ?? [], metadata: { count: 0 } }),
        200,
        "application/json",
      );
    }
    if (site.proof === undefined) return mockFetchResult("", 404);
    return mockFetchResult(site.proof, 200);
  };

  return { result: audit.audit(ctx), requests };
}

const FIRST_PARTY = () =>
  entry("com.example/analytics", [{ type: "streamable-http", url: ENDPOINT }]);

describe("McpRegistryListingOwnershipAudit", () => {
  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(new McpRegistryListingOwnershipAudit());
  });

  it("is notApplicable when the site declares no MCP endpoint", async () => {
    const { result, requests } = run({ undeclared: true });
    expect((await result).status).toBe(CheckStatus.NotApplicable);
    expect(requests).toHaveLength(0);
  });

  it("sends two searches and one proof request, and never paginates", async () => {
    const { result, requests } = run({
      servers: [FIRST_PARTY()],
      proof: VALID_PROOF,
    });
    await result;
    expect(requests).toHaveLength(3);
    expect(requests[0]?.url).toBe(
      "https://registry.modelcontextprotocol.io/v0.1/servers?search=example.com",
    );
    expect(requests[1]?.url).toBe(
      "https://registry.modelcontextprotocol.io/v0.1/servers?search=example",
    );
    expect(requests[2]?.url).toBe(
      "https://example.com/.well-known/mcp-registry-auth",
    );
    expect(requests.some((r) => r.url.includes("cursor"))).toBe(false);
  });

  it("passes a first-party listing whose ownership proof is served", async () => {
    const { result } = run({ servers: [FIRST_PARTY()], proof: VALID_PROOF });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["ownershipProof"]).toBe("valid");
    expect(r.details?.["firstPartyListings"]).toBe(1);
  });

  // The registry checks the proof at login, by DNS TXT or HTTP file, and
  // requires neither to persist. A TXT-only domain serves no file.
  it("passes a first-party listing whose proof file is not served", async () => {
    const { result } = run({ servers: [FIRST_PARTY()] });
    const r = AuditResultSchema.parse(await result);
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["ownershipProof"]).toBe("absent");
    expect(r.details?.["failures"]).toEqual([]);
    expect(r.details?.["warnings"]).toEqual([]);
    expect(r.found).toContain("ownership proof file absent");
  });

  it("warns rather than fails when a served proof file does not match the grammar", async () => {
    const { result } = run({
      servers: [FIRST_PARTY()],
      proof: "MCPv1 ed25519 abc",
    });
    const raw = await result;
    const r = AuditResultSchema.parse(raw);
    expect(r.status).toBe(CheckStatus.Warn);
    expect(r.details?.["ownershipProof"]).toBe("malformed");
    expect(strings(raw, "warnings")[0]).toContain(
      "/.well-known/mcp-registry-auth",
    );
  });

  it.each(["network", 503] as const)(
    "is notApplicable when no registry search is answered (%s)",
    async (down) => {
      const { result } = run({ servers: [], registryDown: down });
      const r = await result;
      expect(r.status).toBe(CheckStatus.NotApplicable);
      expect(r.message).toMatch(/registry search unavailable/i);
    },
  );

  it("fails when no registry listing names a server on this domain", async () => {
    const { result } = run({ servers: [], proof: VALID_PROOF });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain("No registry listing");
  });

  // The join key is the remote host. A name carrying the brand proves nothing.
  it("ignores an entry whose name mentions the domain but whose remotes point elsewhere", async () => {
    const { result } = run({
      servers: [
        entry("com.example/analytics", [
          { type: "streamable-http", url: "https://evil.test/mcp" },
        ]),
      ],
      proof: VALID_PROOF,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "listings")).toHaveLength(0);
  });

  it("matches a remote on a subdomain of the audited apex", async () => {
    const { result } = run({ servers: [FIRST_PARTY()], proof: VALID_PROOF });
    expect(strings(await result, "listings")[0]).toContain("first-party");
  });

  it("fails an aggregator-only listing and names the proxying host", async () => {
    const { result } = run({
      servers: [
        entry("ai.smithery/example-analytics", [
          { type: "streamable-http", url: ENDPOINT },
          {
            type: "streamable-http",
            url: "https://server.smithery.ai/@example/analytics/mcp",
          },
        ]),
      ],
      proof: VALID_PROOF,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "warnings").join(" ")).toContain("server.smithery.ai");
    expect(r.details?.["firstPartyListings"]).toBe(0);
  });

  // An account-bound listing is at least held by somebody who can update it.
  it("warns rather than fails when the only listing is bound to a GitHub account", async () => {
    const { result } = run({
      servers: [
        entry("io.github.alice/example-analytics", [
          { type: "streamable-http", url: ENDPOINT },
        ]),
      ],
      proof: VALID_PROOF,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "warnings").join(" ")).toContain("GitHub account");
  });

  it("warns on a listing that is not active or not the latest version", async () => {
    const stale = run({
      servers: [
        entry(
          "com.example/analytics",
          [{ type: "streamable-http", url: ENDPOINT }],
          {
            status: "active",
            isLatest: false,
          },
        ),
      ],
      proof: VALID_PROOF,
    });
    expect((await stale.result).status).toBe(CheckStatus.Warn);
    expect(strings(await stale.result, "warnings").join(" ")).toContain(
      "not the latest",
    );

    const deleted = run({
      servers: [
        entry(
          "com.example/analytics",
          [{ type: "streamable-http", url: ENDPOINT }],
          {
            status: "deleted",
            isLatest: true,
          },
        ),
      ],
      proof: VALID_PROOF,
    });
    expect(strings(await deleted.result, "warnings").join(" ")).toContain(
      '"deleted"',
    );
  });

  it("warns on a listing that offers only the deprecated sse transport", async () => {
    const { result } = run({
      servers: [
        entry("com.example/analytics", [{ type: "sse", url: ENDPOINT }]),
      ],
      proof: VALID_PROOF,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "warnings").join(" ")).toContain("sse");
  });

  it("classifies namespaces by prefix", () => {
    expect(namespaceKind("com.example/analytics", "example.com")).toBe(
      "first-party",
    );
    expect(namespaceKind("io.github.alice/thing", "example.com")).toBe(
      "github-account",
    );
    expect(namespaceKind("ai.smithery/example", "example.com")).toBe(
      "aggregator",
    );
    // A namespace that merely starts with the same letters is not the domain.
    expect(namespaceKind("com.example-evil/thing", "example.com")).toBe(
      "aggregator",
    );
  });

  it("parses the live response shape and tolerates junk", () => {
    expect(parseListings("not json")).toEqual([]);
    expect(
      parseListings(JSON.stringify({ servers: [{}, 3, null] })),
    ).toHaveLength(1);
    const parsed = parseListings(JSON.stringify({ servers: [FIRST_PARTY()] }));
    expect(parsed[0]?.name).toBe("com.example/analytics");
    expect(parsed[0]?.status).toBe("active");
    expect(parsed[0]?.isLatest).toBe(true);
  });

  // A remote with no URL cannot be joined to a host, so it is dropped; a remote
  // with no type keeps its URL and an empty type.
  it("keeps remotes by URL and defaults a missing type to empty", () => {
    const parsed = parseListings(
      JSON.stringify({
        servers: [
          {
            name: "com.example/flat",
            remotes: [
              { url: ENDPOINT },
              { type: "sse", url: 42 },
              "not-a-remote",
            ],
          },
        ],
      }),
    );
    expect(parsed).toEqual([
      {
        name: "com.example/flat",
        version: "",
        remotes: [{ type: "", url: ENDPOINT }],
        status: "",
        isLatest: false,
      },
    ]);
  });

  it("is notApplicable on a malformed declaration and names the defect", async () => {
    const audit = new McpRegistryListingOwnershipAudit();
    const ctx = mockCheckContext([], {
      "/.well-known/mcp/servers.json": mockFetchResult(
        JSON.stringify({ servers: {} }),
        200,
        "application/json",
      ),
    });
    const r = await audit.audit(ctx);
    expect(r.status).toBe(CheckStatus.NotApplicable);
    expect(r.found).toBe("Malformed declaration (no-array)");
  });

  it("reports a listing with no version, no status and an untyped remote", async () => {
    const { result } = run({
      servers: [
        {
          server: {
            name: "com.example/analytics",
            remotes: [{ url: ENDPOINT }],
          },
        },
      ],
      proof: VALID_PROOF,
    });
    const raw = await result;
    const r = AuditResultSchema.parse(raw);
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(raw, "listings")).toEqual([
      "com.example/analytics (first-party, no version, no status)",
    ]);
    expect(strings(raw, "warnings")).toEqual([
      "com.example/analytics offers only untyped transport",
    ]);
  });

  it("fails an aggregator listing that serves straight from the domain, without naming a proxy", async () => {
    const { result } = run({
      servers: [
        entry("ai.smithery/example-analytics", [
          { type: "streamable-http", url: ENDPOINT },
        ]),
      ],
      proof: VALID_PROOF,
    });
    const raw = await result;
    expect(raw.status).toBe(CheckStatus.Fail);
    expect(strings(raw, "warnings")).toEqual([
      "ai.smithery/example-analytics is a third-party listing this domain cannot update or revoke",
    ]);
  });

  // One failed search is not the end of the lookup: the second term still runs
  // and its listings count.
  it("uses the listings from the search that answered when the other does not", async () => {
    const audit = new McpRegistryListingOwnershipAudit();
    const ctx = mockCheckContext([], {
      "/.well-known/mcp/servers.json": mockFetchResult(
        JSON.stringify({ servers: [{ url: ENDPOINT }] }),
        200,
        "application/json",
      ),
    });
    ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
      if (o.url.endsWith("search=example.com"))
        return mockFetchResult("upstream error", 502);
      if (o.url.startsWith("https://registry.modelcontextprotocol.io")) {
        return mockFetchResult(
          JSON.stringify({ servers: [FIRST_PARTY()] }),
          200,
          "application/json",
        );
      }
      return mockFetchResult(VALID_PROOF, 200);
    };
    const r = AuditResultSchema.parse(await audit.audit(ctx));
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["searchesSent"]).toBe(2);
    expect(r.details?.["firstPartyListings"]).toBe(1);
  });

  it("does not fetch a proof file on an apex the safety gate refuses, and reports it unchecked", async () => {
    const audit = new McpRegistryListingOwnershipAudit();
    const ctx = mockCheckContext([], {
      "/.well-known/mcp/servers.json": mockFetchResult(
        JSON.stringify({ servers: [{ url: "https://mcp.example.org/mcp" }] }),
        200,
        "application/json",
      ),
    });
    ctx.baseUrl = "https://example.org";
    const requests: string[] = [];
    ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
      requests.push(o.url);
      return mockFetchResult(
        JSON.stringify({
          servers: [
            entry("org.example/analytics", [
              { type: "streamable-http", url: "https://mcp.example.org/mcp" },
            ]),
          ],
        }),
        200,
        "application/json",
      );
    };
    const r = AuditResultSchema.parse(await audit.audit(ctx));
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["ownershipProof"]).toBe("not checked");
    expect(requests.some((u) => u.includes("mcp-registry-auth"))).toBe(false);
  });

  it("reads an empty proof file as malformed", async () => {
    const { result } = run({ servers: [FIRST_PARTY()], proof: "\n  \n" });
    const r = AuditResultSchema.parse(await result);
    expect(r.status).toBe(CheckStatus.Warn);
    expect(r.details?.["ownershipProof"]).toBe("malformed");
  });
  it("warns rather than fails when an aggregator listing sits beside a first-party one", async () => {
    const { result } = run({
      servers: [
        FIRST_PARTY(),
        entry("ai.aggregator/example", [
          { type: "streamable-http", url: ENDPOINT },
        ]),
      ],
      proof: VALID_PROOF,
    });
    const r = AuditResultSchema.parse(await result);
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "failures")).toEqual([]);
    expect(strings(r, "warnings").join(" ")).toContain("ai.aggregator/example");
  });

  it("fails a GitHub-account listing paired with an aggregator listing", async () => {
    const { result } = run({
      servers: [
        entry("io.github.alice/example", [
          { type: "streamable-http", url: ENDPOINT },
        ]),
        entry("ai.aggregator/example", [
          { type: "streamable-http", url: ENDPOINT },
        ]),
      ],
    });
    const r = AuditResultSchema.parse(await result);
    expect(r.status).toBe(CheckStatus.Fail);
    expect(r.message).toContain("no first-party registry listing");
  });

  it("counts a listing returned by both searches once", async () => {
    const { result } = run({ servers: [FIRST_PARTY()], proof: VALID_PROOF });
    const r = AuditResultSchema.parse(await result);
    expect(strings(r, "listings")).toHaveLength(1);
    expect(r.found).toContain("1 listing(s)");
  });

  it("accepts an ecdsap384 proof file as valid", async () => {
    const { result } = run({
      servers: [FIRST_PARTY()],
      proof: "v=MCPv1; k=ecdsap384; p=QUJDRA==\n",
    });
    const r = AuditResultSchema.parse(await result);
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["ownershipProof"]).toBe("valid");
  });

  it("does not warn on a malformed proof when no first-party listing exists", async () => {
    const { result } = run({
      servers: [
        entry("io.github.alice/example", [
          { type: "streamable-http", url: ENDPOINT },
        ]),
      ],
      proof: "not a proof",
    });
    const r = AuditResultSchema.parse(await result);
    expect(r.details?.["ownershipProof"]).toBe("malformed");
    expect(strings(r, "warnings").join(" ")).not.toContain("mcp-registry-auth");
  });

  // The authentication guide binds a domain to `com.example.*/*`, so a
  // subdomain namespace is the domain owner's own, not an aggregator's.
  it("reads a subdomain namespace as first-party", () => {
    expect(namespaceKind("com.example.mcp/server", "example.com")).toBe(
      Namespace.FirstParty,
    );
    expect(namespaceKind("com.example.api.eu/server", "example.com")).toBe(
      Namespace.FirstParty,
    );
    // A dotted lookalike of another domain is still not this one.
    expect(namespaceKind("com.examplex.mcp/server", "example.com")).toBe(
      Namespace.Aggregator,
    );
  });

  it("does not fail a site listed only under a subdomain namespace", async () => {
    const { result } = run({
      servers: [
        entry("com.example.mcp/analytics", [
          { type: "streamable-http", url: ENDPOINT },
        ]),
      ],
      proof: VALID_PROOF,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.found ?? "").toContain("first-party");
  });

  it("reads the namespace prefix case-insensitively", () => {
    expect(namespaceKind("COM.EXAMPLE/x", "example.com")).toBe("first-party");
    expect(namespaceKind("uk.co.example/x", "example.co.uk")).toBe(
      "first-party",
    );
  });

  it("returns no listings for a body that is not JSON or has no servers array", () => {
    expect(parseListings("<html>")).toEqual([]);
    expect(parseListings('{"servers":"x"}')).toEqual([]);
    expect(parseListings("")).toEqual([]);
  });
});
