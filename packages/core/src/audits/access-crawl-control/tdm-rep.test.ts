import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { TdmRepAudit } from "./tdm-rep";
import {
  challengedSiteContext,
  mockPageContext,
  mockCheckContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { AuditResultSchema } from "#core/schemas";
import type { PageContext } from "#core/check-context";
import {
  AuditTier,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
} from "#core/types";

const page = (head = "", url = "https://example.com/"): PageContext =>
  mockPageContext(
    url,
    `<html lang="en"><head>${head}</head><body></body></html>`,
  );

function withHeader(p: PageContext, name: string, value: string): PageContext {
  p.fetchResult.headers[name] = value;
  return p;
}

/** A spec-shaped TDM-Rep policy: an array of objects with location + reservation. */
const specFile = (reservation: number) =>
  JSON.stringify([
    {
      location: "https://example.com/",
      "tdm-reservation": reservation,
      "tdm-policy": "https://example.com/tdm-policy",
    },
  ]);

describe("TdmRepAudit", () => {
  const audit = new TdmRepAudit();

  it("returns na on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  describe("absence is not a penalty", () => {
    // Roughly every site on the web was losing 0.5 for not adopting a
    // convention nothing consumes.
    it("is na when nothing is declared anywhere", () => {
      const result = audit.audit(
        mockCheckContext([page()], {
          "/.well-known/tdmrep.json": mockFetchResult("", 404),
        }),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.status).not.toBe(CheckStatus.Warn);
    });

    it("is na when the well-known path was never fetched", () => {
      expect(audit.audit(mockCheckContext([page()])).status).toBe(
        CheckStatus.NotApplicable,
      );
    });

    it("never returns fail", () => {
      expect(audit.audit(mockCheckContext([page()])).status).not.toBe(
        CheckStatus.Fail,
      );
    });
  });

  describe("reservation direction is reported, not flattened", () => {
    it("distinguishes reservation=1 (rights reserved)", () => {
      const result = audit.audit(
        mockCheckContext([page('<meta name="tdm-reservation" content="1">')]),
      );
      expect(result.message).toContain("reserved");
      expect(result.message).not.toContain("permitted");
      expect(result.found).toContain("1");
    });

    it("distinguishes reservation=0 (mining permitted)", () => {
      const result = audit.audit(
        mockCheckContext([page('<meta name="tdm-reservation" content="0">')]),
      );
      expect(result.message).toContain("permitted");
      expect(result.message).not.toContain("rights reserved");
    });

    // describeReservation used to call anything that was not "1" an
    // affirmative grant of mining rights the publisher never made.
    it("does not report an unrecognized value as permission", () => {
      const result = audit.audit(
        mockCheckContext([page('<meta name="tdm-reservation" content="yes">')]),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).not.toContain("permitted");
      expect(result.message).toContain("not a value the protocol defines");
    });

    it("warns when pages disagree instead of returning whichever came first", () => {
      const result = audit.audit(
        mockCheckContext([
          page('<meta name="tdm-reservation" content="1">'),
          page(
            '<meta name="tdm-reservation" content="0">',
            "https://example.com/blog",
          ),
        ]),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("disagree");
    });

    it("passes when every page declares the same value", () => {
      const result = audit.audit(
        mockCheckContext([
          page('<meta name="tdm-reservation" content="1">'),
          page(
            '<meta name="tdm-reservation" content="1">',
            "https://example.com/blog",
          ),
        ]),
      );
      expect(result.status).toBe(CheckStatus.Pass);
    });

    it("reports the policy URL when one is declared", () => {
      const result = audit.audit(
        mockCheckContext([
          page(
            '<meta name="tdm-reservation" content="1"><meta name="tdm-policy" content="https://example.com/p">',
          ),
        ]),
      );
      expect(result.message).toContain("https://example.com/p");
    });
  });

  describe("the HTTP header — the CG calls it the preferred technique", () => {
    it("passes on a tdm-reservation response header", () => {
      const result = audit.audit(
        mockCheckContext([withHeader(page(), "tdm-reservation", "1")]),
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("header");
    });

    it("reports the tdm-policy header beside the reservation", () => {
      const p = withHeader(page(), "tdm-reservation", "0");
      withHeader(p, "tdm-policy", "https://example.com/tdm-policy");
      const result = audit.audit(mockCheckContext([p]));
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.message).toBe(
        "TDM-Rep declared by response header: mining explicitly permitted. Policy: https://example.com/tdm-policy.",
      );
    });

    it("warns on a header value the protocol does not define", () => {
      const result = audit.audit(
        mockCheckContext([withHeader(page(), "tdm-reservation", "yes")]),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.found).toBe("tdm-reservation header: yes (unrecognized)");
      expect(result.message).not.toContain("permitted");
      expect(result.message).not.toContain("reserved —");
    });

    it("prefers the header over the meta tag", () => {
      const result = audit.audit(
        mockCheckContext([
          withHeader(
            page('<meta name="tdm-reservation" content="0">'),
            "tdm-reservation",
            "1",
          ),
        ]),
      );
      expect(result.found).toContain("header");
      expect(result.message).toContain("reserved");
    });
  });

  describe("/.well-known/tdmrep.json validation", () => {
    it("passes on the spec-defined array-of-objects shape", () => {
      const result = audit.audit(
        mockCheckContext([page()], {
          "/.well-known/tdmrep.json": mockFetchResult(
            specFile(1),
            200,
            "application/json",
          ),
        }),
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.message).toContain("reserved");
      expect(result.found).toContain("tdmrep.json");
    });

    const fileCtx = (entries: unknown[]) =>
      mockCheckContext([page()], {
        "/.well-known/tdmrep.json": mockFetchResult(
          JSON.stringify(entries),
          200,
          "application/json",
        ),
      });

    it("passes a file with no tdm-policy and names no policy", () => {
      const result = audit.audit(
        fileCtx([{ location: "/", "tdm-reservation": 0 }]),
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.message).toBe(
        "TDM-Rep declared site-wide at /.well-known/tdmrep.json: mining explicitly permitted.",
      );
    });

    it("warns on a file whose reservation value the protocol does not define", () => {
      const result = audit.audit(
        fileCtx([{ location: "/", "tdm-reservation": 2 }]),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.found).toBe(
        "/.well-known/tdmrep.json: tdm-reservation 2 (unrecognized)",
      );
    });

    it("warns when entries declare different reservations", () => {
      const result = audit.audit(
        fileCtx([
          { location: "/", "tdm-reservation": 1 },
          { location: "/blog/", "tdm-reservation": 0 },
        ]),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.found).toBe(
        "/.well-known/tdmrep.json: mixed reservations 1, 0",
      );
      expect(result.message).toContain("legal per-location");
    });

    // An SPA catch-all answering 200 + text/html at an unknown well-known path
    // used to be reported as "a file exists but is not valid JSON" — a
    // confident statement about a file that does not exist.
    it("treats a 200 HTML soft-404 as no file at all", () => {
      const result = audit.audit(
        mockCheckContext([page()], {
          "/.well-known/tdmrep.json": mockFetchResult(
            "<!doctype html><html><body>Not found</body></html>",
            200,
            "text/html",
          ),
        }),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
    });

    it("guards on a leading < even when the content-type claims JSON", () => {
      const result = audit.audit(
        mockCheckContext([page()], {
          "/.well-known/tdmrep.json": mockFetchResult(
            "<html></html>",
            200,
            "application/json",
          ),
        }),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
    });

    it("warns when a JSON document is served but does not parse", () => {
      const result = audit.audit(
        mockCheckContext([page()], {
          "/.well-known/tdmrep.json": mockFetchResult(
            "{ nope",
            200,
            "application/json",
          ),
        }),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.message).toContain("does not parse");
    });

    it("rejects parseable JSON that is not the spec shape", () => {
      for (const body of [
        "123",
        '{"tdm-reservation":1}',
        "[]",
        '[{"location":"/"}]',
      ]) {
        const result = audit.audit(
          mockCheckContext([page()], {
            "/.well-known/tdmrep.json": mockFetchResult(
              body,
              200,
              "application/json",
            ),
          }),
        );
        expect(result.status, body).toBe(CheckStatus.Warn);
        expect(result.message, body).toContain("array of objects");
      }
    });

    it("treats JSON with no TDM-Rep keys as no file, not as a malformed one", () => {
      // Some servers answer every /.well-known/* path with one unrelated JSON
      // document; that is somebody else's file, not a broken policy.
      for (const body of [
        '{"gpc":true,"lastUpdate":"2026-01-01"}',
        '[{"gpc":true}]',
      ]) {
        const result = audit.audit(
          mockCheckContext([page()], {
            "/.well-known/tdmrep.json": mockFetchResult(
              body,
              200,
              "application/json",
            ),
          }),
        );
        expect(result.status, body).toBe(CheckStatus.NotApplicable);
      }
    });

    it("prefers the site-wide file over the page meta tag", () => {
      const result = audit.audit(
        mockCheckContext([page('<meta name="tdm-reservation" content="0">')], {
          "/.well-known/tdmrep.json": mockFetchResult(
            specFile(1),
            200,
            "application/json",
          ),
        }),
      );
      expect(result.found).toContain("tdmrep.json");
      expect(result.message).toContain("reserved");
    });
  });

  describe("meta contract", () => {
    const meta = TdmRepAudit.meta;

    it("is grade C, informative tier, weight 0", () => {
      expect(meta.id).toBe("access-crawl-control/tdm-rep");
      expect(meta.evidenceGrade).toBe(EvidenceGrade.C);
      expect(meta.tier).toBe(AuditTier.Informative);
      expect(meta.weight).toBe(0);
      expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
    });

    // The internal incoherence: a legal-compliance signal was being described
    // as if it made agents behave differently.
    it("does not claim that AI crawlers act on the declaration", () => {
      const copy = JSON.stringify(meta).toLowerCase();
      expect(copy).toContain("no major ai crawler");
      expect(copy).not.toContain(
        "puts you in control of how ai systems may use your content",
      );
    });
  });

  // Finding 1 of the pre-merge review: a bot wall served at HTTP 200 through the
  // site's own edge carries the site's head fragment and its site-wide response
  // headers on a body the site did not write. `origin-reachable` is met there,
  // so the runner must not run this audit against the wall's declaration.
  it("declines a reservation read off a bot wall answering 200", () => {
    const pages = [withHeader(page(), "tdm-reservation", "1")];
    expect(
      audit.audit(mockCheckContext(pages)).status,
      "the same header reached is judged",
    ).toBe(CheckStatus.Pass);
    const plan = planAudits(challengedSiteContext(pages), defaultConfig);
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      TdmRepAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === TdmRepAudit.meta.id)?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
});

// Edge cases added in the evidence and test pass.
describe("TdmRepAudit edge cases", () => {
  const audit = new TdmRepAudit();
  const withFile = (body: string, status = 200, type = "application/json") =>
    mockCheckContext([page()], {
      "/.well-known/tdmrep.json": mockFetchResult(body, status, type),
    });

  it("warns on an empty JSON array", () => {
    const result = audit.audit(withFile("[]"));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("non-conforming shape");
  });

  it("warns when one entry lacks a location", () => {
    const result = audit.audit(
      withFile(
        JSON.stringify([
          { location: "/", "tdm-reservation": 1 },
          { "tdm-reservation": 1 },
        ]),
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toContain("non-conforming shape");
  });

  it('reads a string reservation of "1" in the file', () => {
    const result = audit.audit(
      withFile(JSON.stringify([{ location: "/", "tdm-reservation": "1" }])),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("rights reserved");
  });

  it("ignores a tdmrep.json that answers a non-200 status", () => {
    const result = audit.audit(withFile(specFile(1), 404));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("ignores a tdmrep.json served with a non-JSON media type", () => {
    const result = audit.audit(withFile(specFile(1), 200, "image/png"));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("ignores a whitespace-only reservation header", () => {
    const result = audit.audit(
      mockCheckContext([withHeader(page(), "tdm-reservation", "   ")]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("does not throw on huge or binary JSON", () => {
    expect(() =>
      audit.audit(
        withFile(
          `[${'{"location":"/","tdm-reservation":1},'.repeat(20_000)}{}]`,
        ),
      ),
    ).not.toThrow();
    expect(() => audit.audit(withFile("\u0000\uFFFD{[["))).not.toThrow();
  });

  it("returns results that satisfy the result schema", () => {
    for (const ctx of [
      withFile(specFile(1)),
      withFile("{not json"),
      mockCheckContext([withHeader(page(), "tdm-reservation", "2")]),
      mockCheckContext([page()]),
    ]) {
      expect(() => AuditResultSchema.parse(audit.audit(ctx))).not.toThrow();
    }
  });
});
