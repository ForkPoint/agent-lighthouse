import { describe, it, expect, vi } from "vitest";
import {
  SyntheticMediaDisclosureValidityAudit,
  classifyDisclosure,
  digitalSourceType,
  DIGITAL_SOURCE_BASE,
} from "./synthetic-media-disclosure-validity";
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
    isSafeUrl: async (url: string) => url.startsWith("https://example.com"),
  };
});

const strings = (result: AuditResult, key: string): string[] =>
  (result.details?.[key] ?? []) as string[];

/** An XMP packet declaring `value` as the digital source type. */
function packet(value: string): string {
  return `<?xpacket begin="?"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"><rdf:Description Iptc4xmpExt:DigitalSourceType="${value}"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
}

/** A JPEG carrying an XMP packet, and optionally a C2PA store. */
function jpegWith(xmp?: string, manifestPayload?: string): Uint8Array {
  const parts: number[] = [0xff, 0xd8];
  const segment = (marker: number, body: string) => {
    const length = body.length + 2;
    parts.push(
      0xff,
      marker,
      (length >> 8) & 0xff,
      length & 0xff,
      ...Buffer.from(body, "latin1"),
    );
  };
  if (xmp !== undefined)
    segment(0xe1, `http://ns.adobe.com/xap/1.0/\x00${xmp}`);
  if (manifestPayload !== undefined)
    segment(0xeb, `JP\x00\x01jumbc2pa${manifestPayload}`);
  parts.push(0xff, 0xd9);
  return new Uint8Array(parts);
}

function run(
  images: Record<string, Uint8Array>,
  html = '<html><body><img src="/a.jpg"></body></html>',
) {
  const audit = new SyntheticMediaDisclosureValidityAudit();
  const ctx = mockCheckContext([
    mockPageContext("https://example.com/post", html),
  ]);
  ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
    const bytes = images[o.url];
    if (!bytes) return mockFetchResult("", 404, "image/jpeg");
    const result = mockFetchResult("", 200, "image/jpeg");
    result.bytes = bytes;
    return result;
  };
  return audit.audit(ctx);
}

const VALID_URI = `${DIGITAL_SOURCE_BASE}trainedAlgorithmicMedia`;

describe("SyntheticMediaDisclosureValidityAudit", () => {
  const audit = new SyntheticMediaDisclosureValidityAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when no image declares a source type", async () => {
    const result = await run({ "https://example.com/a.jpg": jpegWith() });
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  describe("digitalSourceType", () => {
    it("reads the attribute, element and rdf:resource forms", () => {
      expect(digitalSourceType(packet(VALID_URI))).toBe(VALID_URI);
      expect(
        digitalSourceType(
          `<Iptc4xmpExt:DigitalSourceType>${VALID_URI}</Iptc4xmpExt:DigitalSourceType>`,
        ),
      ).toBe(VALID_URI);
      expect(
        digitalSourceType(
          `<Iptc4xmpExt:DigitalSourceType rdf:resource="${VALID_URI}"/>`,
        ),
      ).toBe(VALID_URI);
      expect(digitalSourceType("<x:xmpmeta/>")).toBeUndefined();
    });
  });

  describe("classifyDisclosure", () => {
    it("grades each near-miss class of its own", () => {
      expect(classifyDisclosure(VALID_URI).kind).toBe("valid");
      expect(classifyDisclosure("trainedAlgorithmicMedia").kind).toBe(
        "bare-concept",
      );
      expect(
        classifyDisclosure(VALID_URI.replace("http://", "https://")).kind,
      ).toBe("wrong-scheme");
      expect(classifyDisclosure(`${VALID_URI}/`).kind).toBe("trailing-slash");
      expect(
        classifyDisclosure(`${DIGITAL_SOURCE_BASE}madeUpConcept`).kind,
      ).toBe("unknown-concept");
      expect(classifyDisclosure("AI-generated").kind).toBe("free-text");
    });

    it("reads an empty or whitespace-only value as free text", () => {
      expect(classifyDisclosure("").kind).toBe("free-text");
      expect(classifyDisclosure("   ").kind).toBe("free-text");
    });
  });

  it("fails a vocabulary URI naming a concept outside the vocabulary", async () => {
    const result = await run({
      "https://example.com/a.jpg": jpegWith(
        packet(`${DIGITAL_SOURCE_BASE}madeUpConcept`),
      ),
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toBe(
      'https://example.com/a.jpg: "madeUpConcept" is not a member of the IPTC DigitalSourceType vocabulary',
    );
    expect(strings(result, "declarations")).toEqual([
      `https://example.com/a.jpg: "${DIGITAL_SOURCE_BASE}madeUpConcept" (unknown-concept)`,
    ]);
  });

  it("fails a synthetic XMP declaration on an asset the manifest calls a capture", async () => {
    const result = await run({
      "https://example.com/a.jpg": jpegWith(
        packet(VALID_URI),
        "actions digitalCapture",
      ),
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(strings(result, "failures").join(" ")).toContain(
      'the XMP declares "trainedAlgorithmicMedia" while the C2PA manifest asserts a camera capture',
    );
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("passes an exact vocabulary member", async () => {
    const result = await run({
      "https://example.com/a.jpg": jpegWith(packet(VALID_URI)),
    });
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["declaredCoverage"]).toBe(100);
  });

  // Google's image-metadata page lists bare codes linked to https URIs and does
  // not say which spelling it reads, so the near-miss spellings warn.
  it("warns on a bare concept id", async () => {
    const result = await run({
      "https://example.com/a.jpg": jpegWith(packet("trainedAlgorithmicMedia")),
    });
    expect(result.status).toBe(CheckStatus.Warn);
    expect(strings(result, "warnings").join(" ")).toContain("bare concept");
    expect(strings(result, "failures")).toEqual([]);
  });

  it("warns on an https spelling of the http vocabulary URI", async () => {
    const result = await run({
      "https://example.com/a.jpg": jpegWith(
        packet(VALID_URI.replace("http://", "https://")),
      ),
    });
    expect(result.status).toBe(CheckStatus.Warn);
    expect(strings(result, "warnings").join(" ")).toContain(
      "https where the vocabulary uses http",
    );
  });

  it("warns on a trailing slash", async () => {
    const result = await run({
      "https://example.com/a.jpg": jpegWith(packet(`${VALID_URI}/`)),
    });
    expect(result.status).toBe(CheckStatus.Warn);
    expect(strings(result, "warnings").join(" ")).toContain("trailing slash");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("fails when one image is free text, even beside a near-miss spelling", async () => {
    const result = await run(
      {
        "https://example.com/a.jpg": jpegWith(
          packet("trainedAlgorithmicMedia"),
        ),
        "https://example.com/b.jpg": jpegWith(packet("AI-generated")),
      },
      '<html><body><img src="/a.jpg"><img src="/b.jpg"></body></html>',
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(strings(result, "failures").join(" ")).toContain("free text");
    expect(strings(result, "warnings").join(" ")).toContain("bare concept");
  });

  it("fails free text", async () => {
    const result = await run({
      "https://example.com/a.jpg": jpegWith(packet("AI-generated")),
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(strings(result, "failures").join(" ")).toContain("free text");
  });

  // Two provenance channels on one asset, disagreeing about who made the pixels.
  it("fails when the XMP and the C2PA manifest contradict each other", async () => {
    const result = await run({
      "https://example.com/a.jpg": jpegWith(
        packet(`${DIGITAL_SOURCE_BASE}digitalCapture`),
        "actions trainedAlgorithmicMedia",
      ),
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(strings(result, "failures").join(" ")).toContain(
      "contradict each other",
    );
  });

  it("accepts an XMP declaration that agrees with the manifest", async () => {
    const result = await run({
      "https://example.com/a.jpg": jpegWith(
        packet(VALID_URI),
        "actions trainedAlgorithmicMedia",
      ),
    });
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // Detecting undisclosed synthetic imagery needs a classifier, which this is not.
  it("never claims to detect undisclosed synthetic imagery", () => {
    const { meta } = SyntheticMediaDisclosureValidityAudit;
    expect(`${meta.description} ${meta.guidance?.impact}`).not.toMatch(
      /detect(s|ing)? undisclosed|classif/i,
    );
  });

  it("registers as a scored grade-B audit", () => {
    const { meta } = SyntheticMediaDisclosureValidityAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.weight).toBeCloseTo(0.6);
    expect(meta.id.length).toBeLessThanOrEqual(64);
  });
});

describe("SyntheticMediaDisclosureValidityAudit — evidence pass 2026-12-24", () => {
  it("warns on a trailing-slash vocabulary URI and keeps the concept", () => {
    expect(classifyDisclosure(`${VALID_URI}/`)).toEqual({
      kind: "trailing-slash",
      concept: "trainedAlgorithmicMedia",
    });
  });

  it("reads a non-AI vocabulary member such as digitalCapture as valid", async () => {
    const result = await run({
      "https://example.com/a.jpg": jpegWith(
        packet(`${DIGITAL_SOURCE_BASE}digitalCapture`),
      ),
    });
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails a capture XMP on an asset whose manifest asserts a trained-algorithmic source", async () => {
    const result = await run({
      "https://example.com/a.jpg": jpegWith(
        packet(`${DIGITAL_SOURCE_BASE}digitalCapture`),
        "c2pa.actions digitalSourceType trainedAlgorithmicMedia",
      ),
    });
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("trained-algorithmic source");
  });

  it("samples at most three images per page", async () => {
    const images: Record<string, Uint8Array> = {};
    const tags: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      images[`https://example.com/i${i}.jpg`] = jpegWith(packet(VALID_URI));
      tags.push(`<img src="/i${i}.jpg">`);
    }
    const result = await run(
      images,
      `<html><body>${tags.join("")}</body></html>`,
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["imagesRead"]).toBeLessThanOrEqual(3);
  });

  it("reports declared coverage across the images it read", async () => {
    const result = await run(
      {
        "https://example.com/a.jpg": jpegWith(packet(VALID_URI)),
        "https://example.com/b.jpg": jpegWith(),
      },
      '<html><body><img src="/a.jpg"><img src="/b.jpg"></body></html>',
    );
    expect(result.details?.["declaredCoverage"]).toBe(50);
    expect(result.found).toContain("1 of 2 image(s)");
  });

  it("parses through AuditResultSchema on pass, warn and fail", async () => {
    for (const value of [
      VALID_URI,
      "trainedAlgorithmicMedia",
      "AI-generated",
    ]) {
      const result = await run({
        "https://example.com/a.jpg": jpegWith(packet(value)),
      });
      expect(() => AuditResultSchema.parse(result)).not.toThrow();
    }
  });

  it("does not throw on truncated, empty or non-image bytes", async () => {
    for (const bytes of [
      new Uint8Array([]),
      new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]),
      new Uint8Array(Buffer.from("<html>not an image</html>")),
      jpegWith(`<x:xmpmeta>${"<".repeat(10000)}`),
    ]) {
      const result = await run({ "https://example.com/a.jpg": bytes });
      expect(result.status).toBeDefined();
    }
  });
});
