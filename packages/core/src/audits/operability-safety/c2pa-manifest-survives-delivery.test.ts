import { describe, it, expect, vi } from "vitest";
import { C2paManifestSurvivesDeliveryAudit } from "./c2pa-manifest-survives-delivery";
import {
  mockPageContext,
  mockCheckContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import { MAX_RESPONSE_BODY_BYTES } from "#core/constants";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import type { AuditResult } from "#core/types";
import { AuditResultSchema } from "#core/schemas";
import { AuditTier, CheckStatus, EvidenceGrade } from "#core/types";

vi.mock("#core/fetcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#core/fetcher")>();
  return {
    ...actual,
    isSafeUrl: async (url: string) => url.startsWith("https://example.com"),
  };
});

const strings = (result: AuditResult, key: string): string[] =>
  (result.details?.[key] ?? []) as string[];

/** A JPEG whose APP11 segment carries a JUMBF store. */
function signedJpeg(): Uint8Array {
  const payload = "JP\x00\x01jumbc2pa manifest store";
  const length = payload.length + 2;
  return new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xeb,
    (length >> 8) & 0xff,
    length & 0xff,
    ...Buffer.from(payload, "latin1"),
    0xff,
    0xd9,
  ]);
}

/** A JPEG with no provenance metadata at all. */
function plainJpeg(): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xd9,
  ]);
}

interface Site {
  html: string;
  /** Bytes per image URL. Anything absent answers 404. */
  images: Record<string, Uint8Array>;
}

function run(site: Site) {
  const audit = new C2paManifestSurvivesDeliveryAudit();
  const ctx = mockCheckContext([
    mockPageContext("https://example.com/post", site.html),
  ]);
  const requests: FetchOptions[] = [];

  ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
    requests.push(o);
    const bytes = site.images[o.url];
    if (!bytes) return mockFetchResult("", 404, "image/jpeg");
    const result = mockFetchResult("", 200, "image/jpeg");
    result.bytes = bytes;
    return result;
  };

  return { result: audit.audit(ctx), requests };
}

describe("C2paManifestSurvivesDeliveryAudit", () => {
  const audit = new C2paManifestSurvivesDeliveryAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when the site serves no image", async () => {
    const { result } = run({
      html: "<html><body><p>Text only.</p></body></html>",
      images: {},
    });
    expect((await result).status).toBe(CheckStatus.NotApplicable);
  });

  // Nothing to strip is not a defect.
  it("is notApplicable when no image carries a manifest", async () => {
    const { result } = run({
      html: '<html><body><img src="/a.jpg"></body></html>',
      images: { "https://example.com/a.jpg": plainJpeg() },
    });
    expect((await result).status).toBe(CheckStatus.NotApplicable);
  });

  it("fails when the origin carries a manifest and the served variant does not", async () => {
    const { result } = run({
      html: '<html><body><img src="/_next/image?url=%2Fhero.jpg&w=640&q=75"></body></html>',
      images: {
        "https://example.com/_next/image?url=%2Fhero.jpg&w=640&q=75":
          plainJpeg(),
        "https://example.com/hero.jpg": signedJpeg(),
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "strippedInTransit").join(" ")).toContain("hero.jpg");
    expect(r.details?.["manifestCoverage"]).toBe(0);
  });

  it("passes when the variant keeps the manifest its origin carries", async () => {
    const { result } = run({
      html: '<html><body><img src="/cdn-cgi/image/width=800/hero.jpg"></body></html>',
      images: {
        "https://example.com/cdn-cgi/image/width=800/hero.jpg": signedJpeg(),
        "https://example.com/hero.jpg": signedJpeg(),
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(strings(r, "preserved")).toHaveLength(1);
    expect(r.details?.["manifestCoverage"]).toBe(100);
  });

  it("passes a plain signed asset with no variant form", async () => {
    const { result } = run({
      html: '<html><body><img src="/hero.jpg"></body></html>',
      images: { "https://example.com/hero.jpg": signedJpeg() },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
  });

  // A store may sit past the read cap, so a truncated asset is unknown, not unsigned.
  it("skips an image larger than the read cap rather than calling it unsigned", async () => {
    const huge = new Uint8Array(MAX_RESPONSE_BODY_BYTES);
    huge.set(plainJpeg(), 0);
    const { result } = run({
      html: '<html><body><img src="/big.jpg"><img src="/hero.jpg"></body></html>',
      images: {
        "https://example.com/big.jpg": huge,
        "https://example.com/hero.jpg": signedJpeg(),
      },
    });
    const r = await result;
    expect(strings(r, "skipped").join(" ")).toContain("big.jpg");
    expect(r.details?.["imagesChecked"]).toBe(1);
  });

  it("fetches at most six images and never the same one twice", async () => {
    const images: Record<string, Uint8Array> = {};
    const tags: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      images[`https://example.com/i${i}.jpg`] = signedJpeg();
      tags.push(`<img src="/i${i}.jpg">`);
    }
    // The same image twice: the second must not cost a request.
    tags.push('<img src="/i0.jpg">');
    const { result, requests } = run({
      html: `<html><body>${tags.join("")}</body></html>`,
      images,
    });
    await result;
    expect(requests.length).toBeLessThanOrEqual(6);
    expect(new Set(requests.map((o) => o.url)).size).toBe(requests.length);
    expect(requests.every((o) => o.binary === true)).toBe(true);
  });

  it("registers as a scored grade-B audit", () => {
    const { meta } = C2paManifestSurvivesDeliveryAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.weight).toBeCloseTo(0.6);
    expect(meta.id.length).toBeLessThanOrEqual(64);
  });
});

describe("C2paManifestSurvivesDeliveryAudit branches and hostile input", () => {
  const page = (imgs: string) => `<html><body>${imgs}</body></html>`;

  it("fails a WordPress rendition that drops its origin's manifest", async () => {
    const { result } = run({
      html: page('<img src="/uploads/hero-300x200.jpg">'),
      images: {
        "https://example.com/uploads/hero-300x200.jpg": plainJpeg(),
        "https://example.com/uploads/hero.jpg": signedJpeg(),
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(r.message).toContain("1 image(s) lose their Content Credentials");
    expect(r.displayValue).toBe("0% signed");
    expect(AuditResultSchema.safeParse(r).success).toBe(true);
  });

  it("fails a Cloudflare variant that drops its origin's manifest", async () => {
    const { result } = run({
      html: page('<img src="/cdn-cgi/image/width=400/a.jpg">'),
      images: {
        "https://example.com/cdn-cgi/image/width=400/a.jpg": plainJpeg(),
        "https://example.com/a.jpg": signedJpeg(),
      },
    });
    expect((await result).status).toBe(CheckStatus.Fail);
  });

  it("passes a mix of signed and unsigned plain assets and reports coverage", async () => {
    const { result } = run({
      html: page('<img src="/a.jpg"><img src="/b.jpg">'),
      images: {
        "https://example.com/a.jpg": signedJpeg(),
        "https://example.com/b.jpg": plainJpeg(),
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["manifestCoverage"]).toBe(50);
    expect(r.displayValue).toBe("50% signed");
    expect(r.found).toContain("2 image(s) read, 1 signed (50%)");
    expect(AuditResultSchema.safeParse(r).success).toBe(true);
  });

  it("is notApplicable when an unsigned variant's origin does not answer", async () => {
    const { result } = run({
      html: page('<img src="/_next/image?url=%2Fgone.jpg&w=640">'),
      images: {
        "https://example.com/_next/image?url=%2Fgone.jpg&w=640": plainJpeg(),
      },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.NotApplicable);
    expect(r.message).toContain("nothing for the pipeline to strip");
  });

  it("is notApplicable when no sampled image answers", async () => {
    const { result } = run({ html: page('<img src="/a.jpg">'), images: {} });
    const r = await result;
    expect(r.status).toBe(CheckStatus.NotApplicable);
    expect(r.message).toContain("could be read");
    expect(r.found).toContain("1 image(s) sampled; 0 skipped");
  });

  it("is notApplicable when every image is over the read cap", async () => {
    const huge = new Uint8Array(MAX_RESPONSE_BODY_BYTES);
    const { result } = run({
      html: page('<img src="/big.jpg">'),
      images: { "https://example.com/big.jpg": huge },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.NotApplicable);
    expect(r.found).toContain("1 skipped");
  });

  it("reads an image one byte under the cap", async () => {
    const big = new Uint8Array(MAX_RESPONSE_BODY_BYTES - 1);
    big.set(signedJpeg(), 0);
    const { result } = run({
      html: page('<img src="/big.jpg">'),
      images: { "https://example.com/big.jpg": big },
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["imagesChecked"]).toBe(1);
  });

  it("samples at most three images per page", async () => {
    const images: Record<string, Uint8Array> = {};
    const tags: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      images[`https://example.com/p${i}.jpg`] = signedJpeg();
      tags.push(`<img src="/p${i}.jpg">`);
    }
    const { result, requests } = run({ html: page(tags.join("")), images });
    await result;
    expect(requests.map((o) => o.url)).not.toContain(
      "https://example.com/p3.jpg",
    );
  });

  it("ignores cross-host, data: and malformed image sources", async () => {
    const { result, requests } = run({
      html: page(
        '<img src="https://cdn.other.test/a.jpg"><img src="data:image/png;base64,AAAA"><img src="http://[bad">',
      ),
      images: {},
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.NotApplicable);
    expect(r.found).toBe("No image found on any crawled page");
    expect(requests).toHaveLength(0);
  });

  it("does not throw when an image URL returns non-image bytes", async () => {
    const { result } = run({
      html: page('<img src="/a.jpg">'),
      images: {
        "https://example.com/a.jpg": new TextEncoder().encode(
          "<html>not an image</html>",
        ),
      },
    });
    expect((await result).status).toBe(CheckStatus.NotApplicable);
  });
});
