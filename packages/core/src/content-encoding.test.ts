import {
  brotliCompressSync,
  deflateRawSync,
  deflateSync,
  gzipSync,
  zstdCompressSync,
} from "node:zlib";
import { describe, expect, it } from "vitest";
import { decodeContent } from "./content-encoding";

const CAP = 1024 * 1024;
const page = `<!doctype html><title>Kettles</title><p>${"steel kettle ".repeat(500)}</p>`;
const plain = new TextEncoder().encode(page);
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe("decodeContent", () => {
  it.each([
    ["gzip", gzipSync(page)],
    ["x-gzip", gzipSync(page)],
    ["GZIP", gzipSync(page)],
    ["deflate", deflateSync(page)],
    ["deflate", deflateRawSync(page)],
    ["br", brotliCompressSync(page)],
    ["zstd", zstdCompressSync(page)],
    ["identity, gzip", gzipSync(page)],
    ["gzip, br", brotliCompressSync(gzipSync(page))],
  ])("undoes %s", async (coding, bytes) => {
    expect(text(await decodeContent(bytes, coding, CAP))).toBe(page);
  });

  it("reads a coding sent on several header lines", async () => {
    const bytes = brotliCompressSync(gzipSync(page));
    expect(text(await decodeContent(bytes, ["gzip", "br"], CAP))).toBe(page);
  });

  it.each([
    ["no header", undefined],
    ["identity", "identity"],
    ["an unknown coding", "aws-chunked"],
    ["a coding the body is not in", "gzip"],
    ["more codings than a page has", "gzip, gzip, gzip, gzip"],
  ])("returns the body as it came with %s", async (_name, coding) => {
    expect(await decodeContent(plain, coding, CAP)).toEqual(plain);
  });

  it("returns an empty body for a coded response without one", async () => {
    const empty = new Uint8Array();
    expect(await decodeContent(empty, "gzip", CAP)).toEqual(empty);
  });

  it("stops at the cap when a small body inflates past it", async () => {
    const bomb = gzipSync(Buffer.alloc(20 * CAP));
    expect(bomb.byteLength).toBeLessThan(CAP);
    expect((await decodeContent(bomb, "gzip", CAP)).byteLength).toBe(CAP);
  });

  it.each([
    ["gzip", gzipSync(page + Math.PI)],
    ["br", brotliCompressSync(page + Math.PI)],
  ])("keeps what a cut %s body holds", async (coding, bytes) => {
    const cut = bytes.subarray(0, bytes.byteLength - 4);
    const decoded = text(await decodeContent(cut, coding, CAP));
    expect(decoded.startsWith("<!doctype html>")).toBe(true);
  });

  it.each([
    ["a wrong checksum", (gz: Buffer) => gz.fill(0, gz.length - 8)],
    [
      "text appended after it",
      (gz: Buffer) => Buffer.concat([gz, Buffer.from("<!-- cached -->")]),
    ],
  ])("reads a whole gzip page with %s", async (_name, damage) => {
    const bytes = damage(gzipSync(page));
    expect(text(await decodeContent(bytes, "gzip", CAP))).toBe(page);
  });
});
