import { describe, it, expect, vi } from "vitest";
import {
  OrganizationIdentifierRegistryResolutionAudit,
  leiCheckDigitsValid,
  nameSimilarity,
} from "./organization-identifier-registry-resolution";
import {
  mockPageContext,
  mockCheckContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import type { AuditResult } from "#core/types";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";
import { AuditResultSchema } from "#core/schemas";

vi.mock("#core/fetcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#core/fetcher")>();
  return {
    ...actual,
    isSafeUrl: async (url: string) => url.startsWith("https://api.gleif.org"),
  };
});

const strings = (result: AuditResult, key: string): string[] =>
  (result.details?.[key] ?? []) as string[];

/** A real-shaped LEI whose ISO/IEC 7064 check digits are correct. */
const VALID_LEI = "5493001KJTIIGC8Y1R12";

interface Site {
  /** Organization node fields. */
  organization: Record<string, unknown>;
  /** The GLEIF record, or null for "no record". */
  gleif?: {
    entityStatus?: string;
    registrationStatus?: string;
    legalName?: string;
  } | null;
  gleifStatus?: number;
}

function run(site: Site) {
  const audit = new OrganizationIdentifierRegistryResolutionAudit();
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Organization",
    ...site.organization,
  });
  const html = `<html><head><script type="application/ld+json">${jsonLd}</script></head><body><p>Home.</p></body></html>`;
  const ctx = mockCheckContext([mockPageContext("https://example.com/", html)]);
  const requests: FetchOptions[] = [];

  ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
    requests.push(o);
    if (site.gleifStatus !== undefined && site.gleifStatus !== 200) {
      return mockFetchResult("", site.gleifStatus, "application/vnd.api+json");
    }
    // `undefined` means "the caller did not care": a healthy record. Only an
    // explicit null stands for "GLEIF holds nothing".
    const record = site.gleif === null ? null : (site.gleif ?? {});
    const body = JSON.stringify({
      data:
        record === null || record === undefined
          ? []
          : [
              {
                attributes: {
                  entity: {
                    legalName: {
                      name: record.legalName ?? "Example Incorporated",
                    },
                    status: record.entityStatus ?? "ACTIVE",
                  },
                  registration: {
                    status: record.registrationStatus ?? "ISSUED",
                  },
                },
              },
            ],
    });
    return mockFetchResult(body, 200, "application/vnd.api+json");
  };

  return { result: audit.audit(ctx), requests };
}

/** Arbitrary JSON-LD on one page, and GLEIF answering with `gleifBody` verbatim. */
function runRaw(jsonLd: unknown, gleifBody = '{"data":[]}') {
  const audit = new OrganizationIdentifierRegistryResolutionAudit();
  const html = `<html><head><script type="application/ld+json">${JSON.stringify(jsonLd)}</script></head><body><p>Home.</p></body></html>`;
  const ctx = mockCheckContext([mockPageContext("https://example.com/", html)]);
  const requests: FetchOptions[] = [];
  ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
    requests.push(o);
    return mockFetchResult(gleifBody, 200, "application/vnd.api+json");
  };
  return { result: audit.audit(ctx), requests };
}

describe("OrganizationIdentifierRegistryResolutionAudit", () => {
  const audit = new OrganizationIdentifierRegistryResolutionAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when no organization identifier is declared", async () => {
    const { result, requests } = run({ organization: { name: "Example Inc" } });
    expect((await result).status).toBe(CheckStatus.NotApplicable);
    expect(requests).toHaveLength(0);
  });

  describe("leiCheckDigitsValid", () => {
    it("accepts a correct LEI and rejects a one-digit typo", () => {
      expect(leiCheckDigitsValid(VALID_LEI)).toBe(true);
      expect(leiCheckDigitsValid("5493001KJTIIGC8Y1R13")).toBe(false);
      expect(leiCheckDigitsValid("TOO-SHORT")).toBe(false);
    });
  });

  describe("nameSimilarity", () => {
    it("matches across legal suffixes and punctuation", () => {
      expect(
        nameSimilarity("Example Incorporated", "Example, Inc."),
      ).toBeGreaterThan(0.6);
      expect(
        nameSimilarity("Example Incorporated", "Totally Different Holdings"),
      ).toBeLessThan(0.6);
    });
  });

  it("passes an LEI that resolves to an active, issued record with a matching name", async () => {
    const { result, requests } = run({
      organization: {
        name: "Example Inc",
        legalName: "Example Incorporated",
        iso6523Code: `0199:${VALID_LEI}`,
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(requests[0]?.url).toContain(`filter[lei]=${VALID_LEI}`);
    expect(strings(r, "resolved").join(" ")).toContain("ACTIVE/ISSUED");
  });

  it("fails an LEI whose check digits are wrong, before spending a request", async () => {
    const { result, requests } = run({
      organization: { name: "Example Inc", leiCode: "5493001KJTIIGC8Y1R13" },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("check digits");
    expect(requests).toHaveLength(0);
  });

  it("fails an identifier GLEIF holds no record for", async () => {
    const { result } = run({
      organization: { name: "Example Inc", leiCode: VALID_LEI },
      gleif: null,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("no record");
  });

  it("fails when the registered legal name names a different organization", async () => {
    const { result } = run({
      organization: {
        name: "Example Inc",
        legalName: "Example Incorporated",
        leiCode: VALID_LEI,
      },
      gleif: { legalName: "Unrelated Holdings SA" },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("Unrelated Holdings");
  });

  it("warns on a lapsed registration", async () => {
    const { result } = run({
      organization: {
        name: "Example Inc",
        legalName: "Example Incorporated",
        iso6523Code: `0199:${VALID_LEI}`,
      },
      gleif: { registrationStatus: "LAPSED" },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "warnings").join(" ")).toContain("LAPSED");
  });

  it("warns on a leiCode published without its 0199 twin", async () => {
    const { result } = run({
      organization: {
        name: "Example Inc",
        legalName: "Example Incorporated",
        leiCode: VALID_LEI,
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "advisories").join(" ")).toContain(`0199:${VALID_LEI}`);
  });

  it("fails an iso6523Code with no issuing-agency prefix", async () => {
    const { result } = run({
      organization: { name: "Example Inc", iso6523Code: VALID_LEI },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("issuing-agency prefix");
  });

  it("warns when the registry itself does not answer", async () => {
    const { result } = run({
      organization: {
        name: "Example Inc",
        legalName: "Example Incorporated",
        iso6523Code: `0199:${VALID_LEI}`,
      },
      gleifStatus: 503,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "warnings").join(" ")).toContain("503");
  });

  it("scores a name with no comparable tokens as no match", () => {
    expect(nameSimilarity("Inc.", "Example Inc")).toBe(0);
    expect(nameSimilarity("Example", "")).toBe(0);
  });

  it("reads identifiers only off organization-typed nodes", async () => {
    const { result, requests } = runRaw({
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebSite", name: "Example", leiCode: VALID_LEI },
        { "@type": ["Thing", 7], duns: "123456789" },
      ],
    });
    expect((await result).status).toBe(CheckStatus.NotApplicable);
    expect(requests).toHaveLength(0);
  });

  it("reads an Organization subtype, a typed array and an iso6523Code array", async () => {
    const { result, requests } = run({
      organization: {
        "@type": ["Thing", "NewsMediaOrganization"],
        name: "Example Inc",
        iso6523Code: ["0060:123456789", `0199:${VALID_LEI}`],
        duns: "123456789",
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(requests).toHaveLength(1);
    expect(r.details?.["identifiersFound"]).toBe(1);
  });

  it("reads a Corporation node", async () => {
    const { result } = run({
      organization: {
        "@type": "Corporation",
        name: "Example Inc",
        iso6523Code: `0199:${VALID_LEI}`,
      },
    });
    expect((await result).status).toBe(CheckStatus.Pass);
  });

  // DUNS has no free registry, so only its encoding is advised on.
  it("warns on a duns published without its 0060 twin, and resolves nothing", async () => {
    const { result, requests } = run({
      organization: { name: "Example Inc", duns: "123456789" },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "advisories")[0]).toContain('"0060:123456789"');
    expect(requests).toHaveLength(0);
    expect(r.details?.["identifiersFound"]).toBe(0);
  });

  it("resolves an LEI repeated across pages once", async () => {
    const audit = new OrganizationIdentifierRegistryResolutionAudit();
    const org = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "Example Inc",
      iso6523Code: `0199:${VALID_LEI}`,
    });
    const html = `<html><head><script type="application/ld+json">${org}</script></head><body></body></html>`;
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", html),
      mockPageContext("https://example.com/about", html),
    ]);
    const requests: string[] = [];
    ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
      requests.push(o.url);
      return mockFetchResult(
        JSON.stringify({
          data: [
            {
              attributes: {
                entity: {
                  legalName: { name: "Example Incorporated" },
                  status: "ACTIVE",
                },
                registration: { status: "ISSUED" },
              },
            },
          ],
        }),
        200,
        "application/vnd.api+json",
      );
    };
    const r = await audit.audit(ctx);
    expect(r.status).toBe(CheckStatus.Pass);
    expect(requests).toHaveLength(1);
  });

  it("fails a value that is not the shape of an LEI, before spending a request", async () => {
    const { result, requests } = run({
      organization: { name: "Example Inc", leiCode: "not-an-lei" },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain(
      "is not the shape of an LEI",
    );
    expect(requests).toHaveLength(0);
  });

  it("fails when the registry answers with something that is not JSON", async () => {
    const { result } = runRaw(
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: "Example Inc",
        iso6523Code: `0199:${VALID_LEI}`,
      },
      "<html>maintenance</html>",
    );
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain("GLEIF holds no record");
  });

  // A record with no readable status cannot be vouched for.
  it("fails a record whose attributes carry no status, and skips the name check", async () => {
    const { result } = runRaw(
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: "Example Inc",
        iso6523Code: `0199:${VALID_LEI}`,
      },
      JSON.stringify({ data: [{}] }),
    );
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "resolved")[0]).toContain(
      "no registered name (UNKNOWN/UNKNOWN)",
    );
    expect(strings(r, "warnings")[0]).toContain("status is UNKNOWN");
    expect(strings(r, "failures")[0]).toContain(
      "registration status of UNKNOWN",
    );
    expect(strings(r, "failures").join(" ")).not.toContain("does not match");
  });

  it("warns on an entity that is not ACTIVE", async () => {
    const { result } = run({
      organization: {
        name: "Example Inc",
        iso6523Code: `0199:${VALID_LEI}`,
      },
      gleif: { entityStatus: "INACTIVE" },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "warnings")[0]).toContain("INACTIVE");
  });

  it("fails a registration status that is neither issued nor lapsed", async () => {
    const { result } = run({
      organization: {
        name: "Example Inc",
        iso6523Code: `0199:${VALID_LEI}`,
      },
      gleif: { registrationStatus: "DUPLICATE" },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain("DUPLICATE");
  });

  it("compares against the markup name when no legalName is given", async () => {
    const { result } = run({
      organization: {
        name: "Totally Different Holdings",
        iso6523Code: `0199:${VALID_LEI}`,
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures")[0]).toContain("Totally Different Holdings");
  });

  it("skips the name check when the markup names no organization", async () => {
    const { result } = run({
      organization: { iso6523Code: `0199:${VALID_LEI}` },
    });
    expect((await result).status).toBe(CheckStatus.Pass);
  });

  it("registers as an informative grade-C audit", () => {
    const { meta } = OrganizationIdentifierRegistryResolutionAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.C);
    expect(meta.tier).toBe(AuditTier.Informative);
    expect(meta.weight).toBe(0);
    expect(meta.id.length).toBeLessThanOrEqual(64);
  });
});

describe("OrganizationIdentifierRegistryResolutionAudit — evidence pass 2026-12-24", () => {
  const lei = { iso6523Code: `0199:${VALID_LEI}` };

  it.each(["PENDING_TRANSFER", "PENDING_ARCHIVAL", "RETIRED", "ANNULLED"])(
    "warns, not fails, on a %s registration",
    async (registrationStatus) => {
      const { result } = run({
        organization: { legalName: "Example Incorporated", ...lei },
        gleif: { registrationStatus },
      });
      const r = await result;
      expect(r.status).toBe(CheckStatus.Warn);
      expect(r.message).toContain(registrationStatus);
    },
  );

  it("passes a name overlap of exactly 0.6 and fails one of 0.5", async () => {
    const at = await run({
      organization: { legalName: "Alpha Beta Gamma Zeta Eta", ...lei },
      gleif: { legalName: "Alpha Beta Gamma Delta Epsilon" },
    }).result;
    expect(at.status).toBe(CheckStatus.Pass);
    const below = await run({
      organization: { legalName: "Alpha Beta Zeta Eta", ...lei },
      gleif: { legalName: "Alpha Beta Gamma Delta" },
    }).result;
    expect(below.status).toBe(CheckStatus.Fail);
    expect(below.message).toContain("does not match");
  });

  it("reads a lower-case 0199 prefix and a lower-case LEI", async () => {
    const { result, requests } = run({
      organization: {
        legalName: "Example Incorporated",
        iso6523Code: `0199:${VALID_LEI.toLowerCase()}`,
      },
    });
    expect((await result).status).toBe(CheckStatus.Pass);
    expect(requests[0]?.url).toContain(VALID_LEI);
  });

  it("prefers the iso6523Code LEI over a different bare leiCode", async () => {
    const { result, requests } = run({
      organization: {
        legalName: "Example Incorporated",
        leiCode: "XXXXXXXXXXXXXXXXXX00",
        ...lei,
      },
    });
    expect((await result).status).toBe(CheckStatus.Pass);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toContain(VALID_LEI);
  });

  it("warns when the registry URL fails the safety gate", async () => {
    // The module mock admits only api.gleif.org, so a 0-status probe stands in
    // for an unreachable registry here.
    const { result } = run({
      organization: { legalName: "Example Incorporated", ...lei },
      gleifStatus: 0,
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(r.message).toContain("HTTP 0");
  });

  it("parses through AuditResultSchema on pass, warn, fail and notApplicable", async () => {
    const runs = [
      run({ organization: { legalName: "Example Incorporated", ...lei } }),
      run({
        organization: { legalName: "Example Incorporated", ...lei },
        gleifStatus: 503,
      }),
      run({
        organization: { legalName: "Example Incorporated", ...lei },
        gleif: null,
      }),
      run({ organization: { name: "No identifier" } }),
    ];
    for (const { result } of runs) {
      const r = await result;
      expect(() => AuditResultSchema.parse(r)).not.toThrow();
    }
  });

  it("does not throw on hostile registry bodies", async () => {
    for (const body of [
      "",
      "null",
      '{"data":"x"}',
      '{"data":[{"attributes":[]}]}',
      `{"data":[${'{"attributes":{}},'.repeat(500)}{}]}`,
    ]) {
      const { result } = runRaw(
        { "@context": "https://schema.org", "@type": "Organization", ...lei },
        body,
      );
      await expect(result).resolves.toBeDefined();
    }
  });

  it("does not throw on non-string identifier values", async () => {
    const { result } = runRaw({
      "@context": "https://schema.org",
      "@type": "Organization",
      leiCode: 12345,
      iso6523Code: [null, 7, { a: 1 }],
      duns: [],
    });
    await expect(result).resolves.toBeDefined();
  });
});

describe("OrganizationIdentifierRegistryResolutionAudit malformed registry answers", () => {
  it("treats a null GLEIF record as no record instead of throwing", async () => {
    const { result } = runRaw(
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: "Example",
        leiCode: VALID_LEI,
      },
      '{"data":[null]}',
    );
    const r = await result;
    expect(() => AuditResultSchema.parse(r)).not.toThrow();
    expect(r.status).toBe(CheckStatus.Fail);
    expect(r.message ?? "").not.toContain("TypeError");
  });
});
