import { describe, it, expect } from "vitest";
import { AiCatalogMetadataAudit } from "./ai-catalog-metadata";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

/** An entry carrying everything hf-discover indexes. */
function richEntry(n: number): Record<string, unknown> {
  return {
    identifier: `urn:air:example.com:server:s${n}`,
    displayName: `Service ${n}`,
    type: "application/mcp-server-card+json",
    url: `https://example.com/mcp/s${n}.json`,
    description: `Service ${n} does something useful.`,
    capabilities: ["search"],
    representativeQueries: [`use service ${n}`],
    tags: ["api"],
  };
}

/** An entry with only the three fields ARD requires — nothing indexable. */
function bareEntry(n: number): Record<string, unknown> {
  return {
    identifier: `urn:air:example.com:server:b${n}`,
    displayName: `Bare ${n}`,
    type: "application/mcp-server-card+json",
    url: `https://example.com/mcp/b${n}.json`,
  };
}

function manifest(over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    specVersion: "1.0",
    host: { displayName: "Example", identifier: "did:web:example.com" },
    entries: [richEntry(1)],
    ...over,
  });
}

const ctxWith = (body: string) =>
  mockCheckContext([], {
    "/.well-known/ai-catalog.json": mockFetchResult(
      body,
      200,
      "application/ai-catalog+json",
    ),
  });

describe("AiCatalogMetadataAudit", () => {
  const audit = new AiCatalogMetadataAudit();

  it("passes when the host is named and every entry is indexable", () => {
    const result = audit.audit(
      ctxWith(manifest({ entries: [richEntry(1), richEntry(2)] })),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("2/2");
  });

  it("passes without the optional updatedAt / trustManifest bonuses", () => {
    const result = audit.audit(ctxWith(manifest()));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // ARD §4.2 puts updatedAt on the entry, and §4.2/§4.3 put trustManifest on
  // the entry and the host. Neither is a root-level manifest field.

  it("reports an entry-level updatedAt and a host-level trustManifest as bonuses", () => {
    const result = audit.audit(
      ctxWith(
        manifest({
          host: {
            displayName: "Example",
            identifier: "did:web:example.com",
            trustManifest: { issuer: "did:web:example.com" },
          },
          entries: [{ ...richEntry(1), updatedAt: "2026-08-01T00:00:00Z" }],
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("updatedAt");
    expect(result.found).toContain("trustManifest");
  });

  it("reports an entry-level trustManifest as a bonus", () => {
    const result = audit.audit(
      ctxWith(
        manifest({
          entries: [
            {
              ...richEntry(1),
              trustManifest: { issuer: "did:web:example.com" },
            },
          ],
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("trustManifest");
  });

  it("ignores root-level updatedAt and trustManifest, which the spec does not define", () => {
    const result = audit.audit(
      ctxWith(
        manifest({
          updatedAt: "2026-08-01",
          trustManifest: { issuer: "did:web:example.com" },
        }),
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).not.toContain("updatedAt");
    expect(result.found).not.toContain("trustManifest");
  });

  it("counts how many entries carry updatedAt, not merely that one does", () => {
    const result = audit.audit(
      ctxWith(
        manifest({
          entries: [
            { ...richEntry(1), updatedAt: "2026-08-01T00:00:00Z" },
            richEntry(2),
          ],
        }),
      ),
    );
    expect(result.found).toContain("1/2 entries with updatedAt");
  });

  it("warns when only some entries carry indexable metadata", () => {
    const result = audit.audit(
      ctxWith(manifest({ entries: [richEntry(1), bareEntry(2)] })),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Bare 2");
  });

  it("names the first five thin entries and counts the rest", () => {
    const bare = [1, 2, 3, 4, 5, 6, 7].map(bareEntry);
    const result = audit.audit(
      ctxWith(manifest({ entries: [richEntry(1), ...bare] })),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toBe(
      "7 of 8 catalog entries are too thin for a consumer to match on: Bare 1, Bare 2, Bare 3, Bare 4, Bare 5, and 2 more.",
    );
  });

  it("is not applicable on a valid manifest that lists no entries", () => {
    const result = audit.audit(ctxWith(manifest({ entries: [] })));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("Valid ARD manifest with 0 entries");
  });

  it("fails when no entry carries any indexable metadata", () => {
    const result = audit.audit(
      ctxWith(manifest({ entries: [bareEntry(1), bareEntry(2)] })),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("warns when host.displayName is missing even though every entry is rich", () => {
    const result = audit.audit(
      ctxWith(manifest({ host: { identifier: "did:web:example.com" } })),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("host.displayName");
  });

  // host is optional in ARD v0.91; only a host object that is present but
  // unnamed is worth a warning.
  it("does not warn when the manifest has no host object at all", () => {
    const result = audit.audit(ctxWith(manifest({ host: undefined })));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("mentions a missing host.identifier without failing on it", () => {
    const result = audit.audit(
      ctxWith(manifest({ host: { displayName: "Example" } })),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("host.identifier");
  });

  it("does not count whitespace-only descriptions or empty arrays as metadata", () => {
    const hollow = {
      ...bareEntry(1),
      description: "   ",
      capabilities: [],
      representativeQueries: [],
      tags: [],
    };
    expect(audit.audit(ctxWith(manifest({ entries: [hollow] }))).status).toBe(
      CheckStatus.Fail,
    );
  });

  it("requires more than a description alone to call an entry indexable", () => {
    const descOnly = { ...bareEntry(1), description: "Just a description." };
    const result = audit.audit(ctxWith(manifest({ entries: [descOnly] })));
    expect(result.status).toBe(CheckStatus.Warn);
  });

  // ── no second zero for a file ai-catalog-exists already scores ──

  it("is not applicable when no manifest is served", () => {
    expect(audit.audit(mockCheckContext([], {})).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("is not applicable when the served file is not an ARD manifest", () => {
    const legacy = JSON.stringify({
      version: "1.0",
      name: "Site",
      services: [],
    });
    expect(audit.audit(ctxWith(legacy)).status).toBe(CheckStatus.NotApplicable);
  });

  it("is not applicable when the manifest body is not valid JSON", () => {
    expect(audit.audit(ctxWith("nope {{{")).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  // ── guidance must not teach the invented field list ──

  it("drops owner / contact / lastUpdated from its guidance", () => {
    const code = AiCatalogMetadataAudit.meta.guidance?.code ?? "";
    const fix = AiCatalogMetadataAudit.meta.guidance?.fix ?? "";
    for (const invented of ["owner", "contact", "lastUpdated", "services"]) {
      expect(code).not.toContain(invented);
      expect(fix).not.toContain(invented);
    }
    expect(code).toContain("representativeQueries");
  });

  // ── evidence and test pass 2026-12-24 ──

  const describedWith = (facet: Record<string, unknown>) => ({
    ...bareEntry(1),
    description: "Searches the product catalog.",
    ...facet,
  });

  it.each([
    ["tags", { tags: ["commerce"] }],
    ["capabilities", { capabilities: ["search"] }],
    ["representativeQueries", { representativeQueries: ["find shoes"] }],
  ])("passes a description plus only %s", (_label, facet) => {
    const result = audit.audit(
      ctxWith(manifest({ entries: [describedWith(facet)] })),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("1/1 entries");
  });

  it("warns, not fails, when facets are present but no entry has a description", () => {
    const entry = {
      ...bareEntry(1),
      tags: ["a"],
      capabilities: ["b"],
      representativeQueries: ["c"],
    };
    const result = audit.audit(ctxWith(manifest({ entries: [entry] })));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("1 of 1 catalog entries are too thin");
    expect(result.message).toContain("Bare 1");
  });

  it("lists exactly five thin entries without a remainder, and counts a sixth", () => {
    const five = audit.audit(
      ctxWith(
        manifest({
          entries: [richEntry(0), ...[1, 2, 3, 4, 5].map(bareEntry)],
        }),
      ),
    );
    expect(five.message).toContain("Bare 5.");
    expect(five.message).not.toContain("more");
    const six = audit.audit(
      ctxWith(
        manifest({
          entries: [richEntry(0), ...[1, 2, 3, 4, 5, 6].map(bareEntry)],
        }),
      ),
    );
    expect(six.message).toContain(", and 1 more.");
    expect(six.message).not.toContain("Bare 6");
  });

  it("uses singular wording when the one entry carries nothing", () => {
    const result = audit.audit(ctxWith(manifest({ entries: [bareEntry(1)] })));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("None of the 1 catalog entry carries");
  });

  it("labels a thin entry by identifier, then by position, when it has no displayName", () => {
    const noName = { identifier: "urn:air:example.com:server:x", type: "t" };
    const result = audit.audit(
      ctxWith(manifest({ entries: [richEntry(1), noName, "not an object"] })),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("urn:air:example.com:server:x");
    expect(result.message).toContain("entry #3");
  });

  it("drops non-string tag members, so they do not count as a facet", () => {
    const entry = describedWith({ tags: [1, null, {}] });
    const result = audit.audit(ctxWith(manifest({ entries: [entry] })));
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("reports the unnamed host ahead of thin entries", () => {
    const result = audit.audit(
      ctxWith(manifest({ host: {}, entries: [richEntry(1), bareEntry(2)] })),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("host.displayName is missing");
    expect(result.found).toContain("no host.identifier");
  });

  it("is not applicable, as unread, when both paths answered HTTP 403", () => {
    const result = audit.audit(
      mockCheckContext([], {
        "/.well-known/ard.json": mockFetchResult("", 403),
        "/.well-known/ai-catalog.json": mockFetchResult("", 403),
      }),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("was not read");
  });

  it("is not applicable on a JSON array body and does not throw on a BOM", () => {
    expect(audit.audit(ctxWith("[]")).status).toBe(CheckStatus.NotApplicable);
    expect(() => audit.audit(ctxWith("\uFEFF" + manifest()))).not.toThrow();
  });

  it("grades five thousand entries", () => {
    const entries = Array.from({ length: 5000 }, (_, i) => richEntry(i));
    const result = audit.audit(ctxWith(manifest({ entries })));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("5000/5000");
  });
});
