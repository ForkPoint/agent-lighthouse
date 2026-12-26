import { describe, it, expect } from "vitest";
import { ChunkBoundaryReferentIntegrityAudit } from "./chunk-boundary-referent-integrity";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { AuditResultSchema } from "#core/schemas";
import type { CheckContext } from "#core/check-context";
import {
  AuditTier,
  CheckPriority,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
} from "#core/types";

/** Forty-plus words that never name the product, so entity presence is the variable. */
const FILLER =
  "Fill the vessel to the marked line and wait for the water to reach a rolling boil. " +
  "Leave the lid closed while it heats, then pour slowly to avoid splashing the counter. " +
  "Rinse afterwards and leave it upside down to dry completely before the next use today.";

const page = (sections: string, h1 = "Copper kettle"): CheckContext =>
  mockCheckContext([
    mockPageContext(
      "https://example.com/kettles",
      `<html><head><meta property="og:title" content="${h1}"></head><body><main><h1>${h1}</h1>${sections}</main></body></html>`,
      1,
    ),
  ]);

const clean = (heading: string) =>
  `<h2>${heading}</h2><p>The copper kettle ${FILLER}</p>`;

describe("ChunkBoundaryReferentIntegrityAudit", () => {
  const audit = new ChunkBoundaryReferentIntegrityAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable on a page with no h2 or h3", async () => {
    expect(
      audit.audit(page("<p>Just prose about the copper kettle.</p>")).status,
    ).toBe(CheckStatus.NotApplicable);
  });

  it("passes a page whose every section names its subject", async () => {
    const result = audit.audit(
      page([clean("Boiling"), clean("Descaling"), clean("Warranty")].join("")),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("flags a chunk that opens on a demonstrative with no referent", async () => {
    const result = audit.audit(
      page(
        `${clean("Boiling")}${clean("Descaling")}${clean("Warranty")}<h2>Storage</h2><p>This means the copper kettle ${FILLER}</p>`,
      ),
    );
    expect(result.found).toContain("anaphoraOpen");
  });

  it("does not flag the same opening when the heading word follows it", async () => {
    const result = audit.audit(
      page(
        `${clean("Boiling")}<h2>Storage</h2><p>This storage step keeps the copper kettle ${FILLER}</p>`,
      ),
    );
    expect(result.found ?? "").not.toContain("anaphoraOpen");
  });

  it("flags a forty-word chunk that never names the subject", async () => {
    const result = audit.audit(
      page(
        `${clean("Boiling")}${clean("Descaling")}<h2>Storage</h2><p>${FILLER}</p>`,
      ),
    );
    expect(result.found).toContain("entityAbsent");
  });

  it("counts positional references but not the words that merely look like them", async () => {
    const flagged = audit.audit(
      page(
        `${clean("Boiling")}<h2>Storage</h2><p>As described above, the copper kettle ${FILLER}</p>`,
      ),
    );
    expect(flagged.found).toContain("positionalRefs");
    const notFlagged = audit.audit(
      page(
        `${clean("Boiling")}<h2>Storage</h2><p>Above all the copper kettle ${FILLER}</p>`,
      ),
    );
    expect(notFlagged.found ?? "").not.toContain("positionalRefs");
  });

  it("builds the entity set from h1, og:title and JSON-LD, with aliases", async () => {
    const jsonLd = `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Product",
      name: "Nordic Brew Kettle",
    })}</script>`;
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/kettles",
        `<html><head>${jsonLd}</head><body><main><h1>Nordic Brew Kettle</h1><h2>Boiling</h2><p>The Nordic ${FILLER}</p></main></body></html>`,
        1,
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect((result.details!["entities"] as string[]).length).toBeGreaterThan(1);
  });

  it("fails below 0.8 passing chunks and passes above it", async () => {
    const broken = `<h2>Storage</h2><p>${FILLER}</p>`;
    // 4 clean of 5 -> 0.80 exactly, which is not below the floor.
    const atFloor = audit.audit(
      page([clean("A"), clean("B"), clean("C"), clean("D"), broken].join("")),
    );
    expect(atFloor.status).not.toBe(CheckStatus.Fail);
    // 2 clean of 4 -> 0.50.
    const below = audit.audit(
      page(
        [clean("A"), clean("B"), broken, `<h2>Care</h2><p>${FILLER}</p>`].join(
          "",
        ),
      ),
    );
    expect(below.status).toBe(CheckStatus.Fail);
  });

  // At 0.95 or more the audit passes, but a flagged chunk is still listed in
  // `found`; the message must not claim every section is clean.
  it("does not say all sections stand alone when one is flagged", async () => {
    const sections = Array.from({ length: 19 }, (_, i) => clean(`S${i}`));
    sections.push(`<h2>Storage</h2><p>${FILLER}</p>`);
    const result = audit.audit(page(sections.join("")));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message ?? "").not.toContain("All 20");
    expect(result.message ?? "").toContain("19 of 20");
  });

  it("quotes the offending sentence under its heading", async () => {
    const result = audit.audit(
      page(`${clean("Boiling")}<h2>Storage</h2><p>${FILLER}</p>`),
    );
    expect(result.found).toContain("Storage");
    expect(result.found).toContain("Fill the vessel");
  });

  it("registers as an informative grade-C audit with high priority", () => {
    const { meta } = ChunkBoundaryReferentIntegrityAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.C);
    expect(meta.tier).toBe(AuditTier.Informative);
    expect(meta.weight).toBe(0);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
    expect(meta.defaultPriority).toBe(CheckPriority.High);
  });
  it("warns between 0.8 and 0.95 and passes at 0.95", () => {
    const broken = `<h2>Storage</h2><p>${FILLER}</p>`;
    const cleanN = (n: number) =>
      Array.from({ length: n }, (_, i) => clean(`Step ${i}`)).join("");
    // 9 clean of 10 -> 0.90.
    const warn = audit.audit(page(cleanN(9) + broken));
    expect(warn.status).toBe(CheckStatus.Warn);
    expect(warn.displayValue).toBe("90% self-contained");
    expect(warn.message).toContain("1 of 10 sections");
    // 19 clean of 20 -> 0.95, the pass floor.
    const pass = audit.audit(page(cleanN(19) + broken));
    expect(pass.status).toBe(CheckStatus.Pass);
    expect(pass.found).toContain("1 of 20 chunks");
  });

  it("does not flag entity absence below forty words", () => {
    const result = audit.audit(
      page(`${clean("Boiling")}<h2>Storage</h2><p>Keep it dry.</p>`),
    );
    expect(result.found ?? "").not.toContain("entityAbsent");
  });

  it("treats an h3 as a chunk boundary", () => {
    const result = audit.audit(
      page(`<h3>Storage</h3><p>${FILLER}</p><h3>Care</h3><p>${FILLER}</p>`),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["chunks"]).toBe(2);
  });

  it("is notApplicable when every heading has an empty section", () => {
    const result = audit.audit(page("<h2>One</h2><h2>Two</h2>"));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("carries details that pass the result schema", () => {
    const result = audit.audit(
      page(`${clean("Boiling")}<h2>Storage</h2><p>${FILLER}</p>`),
    );
    expect(() => AuditResultSchema.parse(result)).not.toThrow();
    expect(result.details?.["failingChunks"]).toBe(1);
    expect(result.details?.["score"]).toBe(0.5);
  });

  it("does not throw on a huge section", () => {
    const result = audit.audit(
      page(`<h2>Storage</h2><p>The copper kettle ${FILLER.repeat(2000)}</p>`),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });
});
