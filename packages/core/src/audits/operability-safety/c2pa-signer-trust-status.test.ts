import { describe, it, expect, vi } from "vitest";
import {
  C2paSignerTrustStatusAudit,
  certificatesIn,
  leafOf,
} from "./c2pa-signer-trust-status";
import {
  mockPageContext,
  mockCheckContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import type { AuditResult } from "#core/types";
import { AuditResultSchema } from "#core/schemas";
import { withScanEnvironment } from "#core/scan-environment";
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

// Fixtures generated with OpenSSL: a self-signed certificate, a CA-issued one
// valid until 2046, and the same CA-issued subject with a notAfter before its
// notBefore, so it was never valid at any time.
const SELF_SIGNED =
  "MIIDPzCCAiegAwIBAgIUWMpkp4QEifXRXln6j2FJUYw+LrcwDQYJKoZIhvcNAQELBQAwLzEXMBUGA1UEAwwORXhhbXBsZSBT" +
  "aWduZXIxFDASBgNVBAoMC0V4YW1wbGUgSW5jMB4XDTI2MDgyMzE4MzcxNloXDTQ2MDgxODE4MzcxNlowLzEXMBUGA1UEAwwO" +
  "RXhhbXBsZSBTaWduZXIxFDASBgNVBAoMC0V4YW1wbGUgSW5jMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAz+1o" +
  "slvSk3jcwKd6bjuQH1ajlrjCEstcVPMiIlXBXbLkruHrsMPU7WsmaXOJEFPXaPwHuO81ocgNZRn2vpIWapGqJdJ93aJJcPfn" +
  "IIiOnjbSI+39dnD7FnzRO2bsl+2+ua7c3iMeeYTFOiKw+Z+LUfEVjuailR4oLa2LzAK4BkHyJt72wXXE4k9WTaeJDT82gmQL" +
  "KTLDWJpcOVOW78RvI1QYJNdygu91shq4X82uRhJ+ogusTRGs9Cizwenm20T0d/X5advqJmrTz9V7L4H3+4JfktMD1/axiT/C" +
  "MN6ZhFtXtg4LoQZ5Uk933MUnKoygdz+1hPnWK+kzZFInXLleXwIDAQABo1MwUTAdBgNVHQ4EFgQUUz1YOAoKiQwhD2C1Xz9B" +
  "vBn6iN0wHwYDVR0jBBgwFoAUUz1YOAoKiQwhD2C1Xz9BvBn6iN0wDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOC" +
  "AQEAv1eQQfE6nX4uXjXXBOlbTnG3D0ODWwqh5gxvIXHHU0S0hYKAf01TbSeU9E0TgbasQOcxpQm1V5NCOgM15CFpZJCdRGDZ" +
  "b3hm51PsbgPzmVnFxP+2ZaHOUmaKbx87Vn74NboGuIp8Tx+cOSuBKlHROiBWyxckpnkZANcg+/pcR41Tc4R5qfNdnuP6w2U4" +
  "q97eJIVYgqdoOxXMEx6rzRvECpr5FQDAFL9hjmbjYL/EvO+Cn8xIJJ3pFwWkODO0cZM/bavwjTyrFtN51ib9flV9WWPA3L2R" +
  "DMeBAKhWGf/LGQw8pZlExEUQ90EZF3iLc745k3fz2+CB55NQOIyKeEjsRw==";

const CA_ISSUED =
  "MIIC6zCCAdMCFAtflILmJjRqABnenSvzvG/DYievMA0GCSqGSIb3DQEBCwUAMDMxGDAWBgNVBAMMD0V4YW1wbGUgVGVzdCBD" +
  "QTEXMBUGA1UECgwORXhhbXBsZSBDQSBJbmMwHhcNMjYwODIzMTgzNzE2WhcNNDYwODE4MTgzNzE2WjAxMRkwFwYDVQQDDBBs" +
  "ZWFmLmV4YW1wbGUuY29tMRQwEgYDVQQKDAtFeGFtcGxlIEluYzCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBALm+" +
  "I179+oRPvgfy2q3IG6FECGiyladDcTYTnEgm4ACLMrBBtlpht+vrs38TC9dnLriHuQq8WxrHaVjaIuSOB0t5o3Qz0e6ks6Zf" +
  "oWvzoeXp9IgjBK5vjP8txYuWSl4ZSruvIsz8Z+FPgr/OKnLinhYvWTNvjIqRY19JiwVUNZy6s2Lgy2URv609+mVhtajwFKzw" +
  "J5qEAcIJbFYWyzA7ip9T1PAabg6ayp+HwaLo4julnrShGe5qKXl1+TA67UIUjh1q7aa7UAtTS10ONIaSUuHFWaQ2PBoh0zen" +
  "Q9xGS8xgcYqSlh/v5K7ucAuLcTT1HOH/UWU0GKU79bEVo0t6MkkCAwEAATANBgkqhkiG9w0BAQsFAAOCAQEAAHDLKJLuJO4q" +
  "AhXag2MaO65aM4nRJujvpoXJl8ByDXktCkxGkPtAewlcGGZbln+ThsnPXjEi+RXSUH10WflIfeqi/U+CXsmf/3F8oHt/CDMQ" +
  "VzjKaZiDHCyeQQHRYoWVDaYukvVtPfYKHgs0rWscm8gbT9QaG2Mb5Ihyoj38r0SYCgNhwrIQTsWjUHlj5sot9j2hDo2C7XZi" +
  "jsf7Fzkm0O88ogbGXz+x6xoRMLX9YOszntu6/dDrWGQqUdbqYtsmOK+hZmy/BuFlCurnMreIis1YB1r2M4nnnGnKx3fOaRf+" +
  "iHfP6gDinYRzXGmQfCVFWML8JIzhZHqYxnphSsaB8w==";

const EXPIRED =
  "MIIC6zCCAdMCFAtflILmJjRqABnenSvzvG/DYieuMA0GCSqGSIb3DQEBCwUAMDMxGDAWBgNVBAMMD0V4YW1wbGUgVGVzdCBD" +
  "QTEXMBUGA1UECgwORXhhbXBsZSBDQSBJbmMwHhcNMjYwODIzMTgzNzA3WhcNMjYwODIyMTgzNzA3WjAxMRkwFwYDVQQDDBBs" +
  "ZWFmLmV4YW1wbGUuY29tMRQwEgYDVQQKDAtFeGFtcGxlIEluYzCCASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBALm+" +
  "I179+oRPvgfy2q3IG6FECGiyladDcTYTnEgm4ACLMrBBtlpht+vrs38TC9dnLriHuQq8WxrHaVjaIuSOB0t5o3Qz0e6ks6Zf" +
  "oWvzoeXp9IgjBK5vjP8txYuWSl4ZSruvIsz8Z+FPgr/OKnLinhYvWTNvjIqRY19JiwVUNZy6s2Lgy2URv609+mVhtajwFKzw" +
  "J5qEAcIJbFYWyzA7ip9T1PAabg6ayp+HwaLo4julnrShGe5qKXl1+TA67UIUjh1q7aa7UAtTS10ONIaSUuHFWaQ2PBoh0zen" +
  "Q9xGS8xgcYqSlh/v5K7ucAuLcTT1HOH/UWU0GKU79bEVo0t6MkkCAwEAATANBgkqhkiG9w0BAQsFAAOCAQEAG5RLKTQqyjMZ" +
  "+RXD1CtJbfyglk39jgamc6+FxpR3npqtZcNBeKsMlMdUITqNNCbjM9lyGKj6kpH/j+o/3mv3IiyR6owHrA95HVXiekIqi8rj" +
  "Vg0OB4RKXWkMsiozpw+Rt399zxUP7YELorexFJFXkTVWT6ZkXtvMcTrMCHwnWSCmC3Piyg8mSX1aiyWt0a8zrU7Q4vuVIUFQ" +
  "OAxfO4lDkSQbWgznmB7fbWFjWN0GkZR6uE/b1y06nTvrpXdro+LS+CFIJJpi12HpfwU6w3FVxFoW1li+GyTWS9X/u5Pxxc/t" +
  "01DIUU6wT+WrFQdPSvV9l9w9WcXNiegdC3iBFzMF2g==";

// A CA-issued certificate that was valid from 2020-01-01 to 2021-01-01: a
// real window, now closed.
const EXPIRED_AFTER_USE =
  "MIIDNDCCAhygAwIBAgIUYjPJOc1lGTBlxPMi43lhOaxZ/AIwDQYJKoZIhvcNAQELBQAwMzEYMBYGA1UEAwwPRXhhbXBsZSBUZXN0IENB" +
  "MRcwFQYDVQQKDA5FeGFtcGxlIENBIEluYzAeFw0yMDAxMDEwMDAwMDBaFw0yMTAxMDEwMDAwMDBaMDExGTAXBgNVBAMMEGxlYWYuZXhh" +
  "bXBsZS5jb20xFDASBgNVBAoMC0V4YW1wbGUgSW5jMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA9w07g4lYKpQZ3oqEjTKz" +
  "cNNYXa6kiSEKqRkcCkJ4Ql1cG7RZj2ZGmX4mjNLLGK7Gl5e53hcB4xDkB1DwnmoPjeyww8Qr9OoSx676CoCRElDXRtr44AYjhC17uJuK" +
  "ypHnjR4PO6yBUg9HiqoUSW9KF3wWeJSBGdTBZXqNqo7HEYdXQw67T67uMy5a4nYHQvwpPFgyDsh7irFr7ctu0EGBQc5Fu57q0K+ySfD0" +
  "xjNS1Btd+h3dLUfE1pOHUqd5KNys0bmSZztK51V5FuCoYe6QkMzNLxj2RAIu7dYkJD35mpcALZ+0oI2ARG1oMogXC7aTAabWZLBUrVRF" +
  "eC8gctPHcQIDAQABo0IwQDAdBgNVHQ4EFgQUdA2foTEhTx7d6XVWCSKJWvfGWfowHwYDVR0jBBgwFoAUVQnHU6D0/05AIrZPZdzJWJrs" +
  "8skwDQYJKoZIhvcNAQELBQADggEBAM3hkySIGxJthkZOFOGuM2F/ATmdtjOCJpIPxttkuIYY99gLFjQiVKTvnb++6vrkZNEYx1xCOGta" +
  "7eceAS8KpZwjPZW7NFODQAmvBfMVfySqNoN+5k2D7M3wgmjhX8u0SVnotrxTMWPBXpq3z7NmZYgsztASe3XDzP6KRAm/sKSOieWHdiqt" +
  "IASJlLOHNpZcwat+DvCEuQF28+K+A2KbepTbTJUwnFLm+cXAwQ+TXIK68rTHebHUfnVTehkGdLRm0CPNhRJ7YXhh/OWH5KnzCVjz0NZd" +
  "YNtRV/kMeQBn5Uq+AsrKHLkhQ9G1a4B6Se0cKrBsXqgbDngQZ3P7QWiKm2o=";

/** A JPEG whose APP11 segment carries a JUMBF store holding `payload`. */
function signedJpeg(payload: string): Uint8Array {
  const body = `JP\x00\x01jumbc2pa${payload}`;
  const length = body.length + 2;
  return new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xeb,
    (length >> 8) & 0xff,
    length & 0xff,
    ...Buffer.from(body, "latin1"),
    0xff,
    0xd9,
  ]);
}

/**
 * The COSE unprotected-header entry C2PA uses for a time-stamp: the CBOR
 * text key "sigTst" (0x66 + 6 bytes) whose value is a one-entry
 * tstContainer map (0xA1) keyed "tstTokens" (0x69 + 9 bytes).
 */
const SIG_TST_HEADER = "\x66sigTst\xa1\x69tstTokens";

/** A store carrying a DER certificate, and optionally a timestamp header. */
function store(certBase64: string, timestamped = true): string {
  const der = Buffer.from(certBase64, "base64").toString("latin1");
  return `${timestamped ? SIG_TST_HEADER : ""}${der}`;
}

function run(
  images: Record<string, Uint8Array>,
  html = '<html><body><img src="/hero.jpg"></body></html>',
) {
  const audit = new C2paSignerTrustStatusAudit();
  const ctx = mockCheckContext([
    mockPageContext("https://example.com/post", html),
  ]);
  const requests: FetchOptions[] = [];
  ctx.fetch = async (o: FetchOptions): Promise<FetchResult> => {
    requests.push(o);
    const bytes = images[o.url];
    if (!bytes) return mockFetchResult("", 404, "image/jpeg");
    const result = mockFetchResult("", 200, "image/jpeg");
    result.bytes = bytes;
    return result;
  };
  return { result: audit.audit(ctx), requests };
}

describe("C2paSignerTrustStatusAudit", () => {
  const audit = new C2paSignerTrustStatusAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when no image carries a manifest", async () => {
    const plain = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xd9,
    ]);
    const { result } = run({ "https://example.com/hero.jpg": plain });
    expect((await result).status).toBe(CheckStatus.NotApplicable);
  });

  describe("certificatesIn", () => {
    it("finds a DER certificate embedded in a manifest store", () => {
      const bytes = new Uint8Array(Buffer.from(store(CA_ISSUED), "latin1"));
      const certs = certificatesIn(bytes);
      expect(certs).toHaveLength(1);
      expect(certs[0]?.subject).toContain("leaf.example.com");
    });

    it("finds nothing in bytes that hold no certificate", () => {
      expect(
        certificatesIn(
          new Uint8Array(Buffer.from("no certificate here", "latin1")),
        ),
      ).toHaveLength(0);
    });

    it("picks the end-entity certificate as the leaf", () => {
      const bytes = new Uint8Array(Buffer.from(store(CA_ISSUED), "latin1"));
      const leaf = leafOf(certificatesIn(bytes));
      expect(leaf?.subject).toContain("leaf.example.com");
    });
  });

  it("fails a self-signed signing certificate", async () => {
    const { result } = run({
      "https://example.com/hero.jpg": signedJpeg(store(SELF_SIGNED)),
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("self-signed");
    // C2PA 14.4.3: a user may trust one signer by hand, so "never" overclaims.
    expect(strings(r, "failures").join(" ")).toContain(
      "no validator trusts one by default",
    );
  });

  it("fails a signing certificate outside its validity window", async () => {
    const { result } = run({
      "https://example.com/hero.jpg": signedJpeg(store(EXPIRED)),
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("expired on");
  });

  // C2PA 15.8.2: a trusted time-stamp moves the validity check to the attested
  // time. The audit does not read the token, so it cannot fail the signer.
  it("warns, not fails, on an expired certificate whose manifest carries a time-stamp", async () => {
    const { result } = run({
      "https://example.com/hero.jpg": signedJpeg(store(EXPIRED_AFTER_USE)),
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "failures")).toEqual([]);
    expect(strings(r, "warnings").join(" ")).toContain("time-stamp");
  });

  it("fails an expired certificate whose manifest carries no time-stamp", async () => {
    const { result } = run({
      "https://example.com/hero.jpg": signedJpeg(
        store(EXPIRED_AFTER_USE, false),
      ),
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(strings(r, "failures").join(" ")).toContain("no time-stamp");
  });

  it("passes a CA-issued certificate inside its window with a timestamp", async () => {
    const { result } = run({
      "https://example.com/hero.jpg": signedJpeg(store(CA_ISSUED)),
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Pass);
    expect(r.details?.["timestamped"]).toBe(1);
    expect(strings(r, "signers").join(" ")).toContain("Example Test CA");
  });

  // Without a timestamp the credential dies with the certificate.
  it("warns on a CA-issued certificate with no timestamp token", async () => {
    const { result } = run({
      "https://example.com/hero.jpg": signedJpeg(store(CA_ISSUED, false)),
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "warnings").join(" ")).toContain("no timestamp token");
  });

  it("reports a manifest whose certificate cannot be read, and does not throw", async () => {
    const { result } = run({
      "https://example.com/hero.jpg": signedJpeg("not a certificate at all"),
    });
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(strings(r, "unreadable").join(" ")).toContain(
      "no signing certificate",
    );
  });

  // The reduced audit must never claim what it did not check.
  it("never claims the certificate is on the C2PA Trust List", async () => {
    const { result } = run({
      "https://example.com/hero.jpg": signedJpeg(store(CA_ISSUED)),
    });
    const r = await result;
    const text = `${r.message} ${r.found} ${r.expected} ${JSON.stringify(r.details)}`;
    expect(text).not.toMatch(/on the C2PA Trust List|is trusted|chains to/i);
    expect(C2paSignerTrustStatusAudit.meta.description).not.toMatch(
      /Trust List membership is checked/i,
    );
  });

  it("registers as a scored grade-B audit", () => {
    const { meta } = C2paSignerTrustStatusAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.weight).toBeCloseTo(0.6);
    expect(meta.id.length).toBeLessThanOrEqual(64);
  });

  // The store comes out of a site-controlled image. A blob of repeated DER
  // sequence headers used to buy one parse attempt per byte.
  it("bounds how many candidate offsets it hands to the DER parser", () => {
    const store = new Uint8Array(1024 * 512);
    for (let i = 0; i < store.length; i += 4) {
      store[i] = 0x30;
      store[i + 1] = 0x82;
      store[i + 3] = 0x10;
    }
    const started = Date.now();
    expect(certificatesIn(store)).toEqual([]);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe("C2paSignerTrustStatusAudit clock boundaries and mixed results", () => {
  const at = (iso: string) => ({ now: () => Date.parse(iso) });
  const hero = (payload: string) => ({
    "https://example.com/hero.jpg": signedJpeg(payload),
  });

  it("fails a CA-issued certificate that is not yet valid at scan time", async () => {
    const r = await withScanEnvironment(
      at("2026-01-01T00:00:00Z"),
      () => run(hero(store(CA_ISSUED))).result,
    );
    expect(r.status).toBe(CheckStatus.Fail);
    expect(r.message).toContain("not valid until");
    expect(r.displayValue).toBe("0/1 signers usable");
    expect(AuditResultSchema.safeParse(r).success).toBe(true);
  });

  it("passes one second before notAfter and warns one second after it when time-stamped", async () => {
    const before = await withScanEnvironment(
      at("2046-08-18T18:37:15Z"),
      () => run(hero(store(CA_ISSUED))).result,
    );
    expect(before.status).toBe(CheckStatus.Pass);
    const after = await withScanEnvironment(
      at("2046-08-18T18:37:17Z"),
      () => run(hero(store(CA_ISSUED))).result,
    );
    expect(after.status).toBe(CheckStatus.Warn);
    expect(after.message).toContain("expired on");
  });

  it("fails one second after notAfter when no time-stamp is carried", async () => {
    const r = await withScanEnvironment(
      at("2046-08-18T18:37:17Z"),
      () => run(hero(store(CA_ISSUED, false))).result,
    );
    expect(r.status).toBe(CheckStatus.Fail);
    expect(r.message).toContain("no time-stamp");
  });

  it("fails a self-signed certificate even with a time-stamp, before expiry checks", async () => {
    const r = await withScanEnvironment(
      at("2050-01-01T00:00:00Z"),
      () => run(hero(store(SELF_SIGNED))).result,
    );
    expect(r.status).toBe(CheckStatus.Fail);
    expect(r.message).toContain("self-signed");
  });

  it("lets a failure outrank warnings and unreadable manifests on other images", async () => {
    const { result } = run(
      {
        "https://example.com/a.jpg": signedJpeg("no cert"),
        "https://example.com/b.jpg": signedJpeg(store(CA_ISSUED, false)),
        "https://example.com/c.jpg": signedJpeg(store(SELF_SIGNED)),
      },
      '<html><body><img src="/a.jpg"><img src="/b.jpg"><img src="/c.jpg"></body></html>',
    );
    const r = await result;
    expect(r.status).toBe(CheckStatus.Fail);
    expect(r.message).toContain("self-signed");
    expect(r.details?.["manifestsRead"]).toBe(3);
    // The unreadable manifest is not a usable signer either.
    expect(r.displayValue).toBe("1/3 signers usable");
    expect(r.found).toBe(
      "3 manifest(s) read, 1 carrying a timestamp; 1 unusable signer(s), 1 unreadable.",
    );
    expect(AuditResultSchema.safeParse(r).success).toBe(true);
  });

  it("leads the warning with the unreadable manifest over a timestamp warning", async () => {
    const { result } = run(
      {
        "https://example.com/a.jpg": signedJpeg(store(CA_ISSUED, false)),
        "https://example.com/b.jpg": signedJpeg("no cert"),
      },
      '<html><body><img src="/a.jpg"><img src="/b.jpg"></body></html>',
    );
    const r = await result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(r.message).toContain("no signing certificate could be read");
  });

  it("is notApplicable when the image does not answer or the page has none", async () => {
    expect((await run({}).result).status).toBe(CheckStatus.NotApplicable);
    const none = await run({}, "<html><body><p>text</p></body></html>").result;
    expect(none.status).toBe(CheckStatus.NotApplicable);
    expect(none.found).toContain("0 image candidate(s)");
  });

  it("reads at most three images per page", async () => {
    const images: Record<string, Uint8Array> = {};
    const tags: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      images[`https://example.com/p${i}.jpg`] = signedJpeg(store(CA_ISSUED));
      tags.push(`<img src="/p${i}.jpg">`);
    }
    const { result, requests } = run(
      images,
      `<html><body>${tags.join("")}</body></html>`,
    );
    expect((await result).details?.["manifestsRead"]).toBe(3);
    expect(requests.map((o) => o.url)).not.toContain(
      "https://example.com/p3.jpg",
    );
  });

  it("does not throw on a truncated DER certificate inside the store", async () => {
    const der = Buffer.from(CA_ISSUED, "base64").toString("latin1");
    const { result } = run(hero(`sigTst${der.slice(0, der.length / 2)}`));
    expect((await result).status).toBe(CheckStatus.Warn);
  });
});

describe("C2paSignerTrustStatusAudit — verdict fixes 2026-12-26", () => {
  const at = (iso: string) => ({ now: () => Date.parse(iso) });
  const der = (b64: string) => Buffer.from(b64, "base64").toString("latin1");

  // The label alone, as text inside some assertion, is not a time-stamp.
  it("fails an expired signer whose store only mentions sigTst in text", async () => {
    const r = await withScanEnvironment(
      at("2046-08-18T18:37:17Z"),
      () =>
        run({
          "https://example.com/hero.jpg": signedJpeg(
            `{"note":"sigTst is the time-stamp header"}${der(CA_ISSUED)}`,
          ),
        }).result,
    );
    expect(r.status).toBe(CheckStatus.Fail);
    expect(r.message).toContain("no time-stamp");
    expect(r.details?.["timestamped"]).toBe(0);
  });

  it("still reads a sigTst2 time-stamp header", async () => {
    const r = await withScanEnvironment(
      at("2046-08-18T18:37:17Z"),
      () =>
        run({
          "https://example.com/hero.jpg": signedJpeg(
            `\x67sigTst2\xa1\x69tstTokens${der(CA_ISSUED)}`,
          ),
        }).result,
    );
    expect(r.status).toBe(CheckStatus.Warn);
    expect(r.details?.["timestamped"]).toBe(1);
  });

  it("does not count an unreadable certificate as a usable signer", async () => {
    const r = await run({
      "https://example.com/hero.jpg": signedJpeg("no cert"),
    }).result;
    expect(r.status).toBe(CheckStatus.Warn);
    expect(r.displayValue).toBe("0/1 signers usable");
  });
});
