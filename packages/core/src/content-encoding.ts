import { Readable, type Transform } from "node:stream";
import {
  constants,
  createBrotliDecompress,
  createGunzip,
  createInflate,
  createInflateRaw,
  createZstdDecompress,
} from "node:zlib";

/** More codings than this on one response is not a page anyone serves. */
const MAX_CODINGS = 3;

/**
 * The decoder for one content coding, or undefined for one this client does
 * not know. `finishFlush` lets a body cut at the read cap give up what it
 * holds instead of failing for its missing end.
 */
function decoderFor(coding: string, bytes: Uint8Array): Transform | undefined {
  const zlib = { finishFlush: constants.Z_SYNC_FLUSH };
  switch (coding) {
    case "gzip":
    case "x-gzip":
      return createGunzip(zlib);
    case "deflate":
      // RFC 9110 §8.4.1.2 means the zlib format, but some servers send a bare
      // deflate stream. The low nibble of a zlib header is always 8.
      return ((bytes[0] ?? 0) & 0x0f) === 8
        ? createInflate(zlib)
        : createInflateRaw(zlib);
    case "br":
      return createBrotliDecompress({
        finishFlush: constants.BROTLI_OPERATION_FLUSH,
      });
    case "zstd":
      return createZstdDecompress({ finishFlush: constants.ZSTD_e_flush });
    default:
      return undefined;
  }
}

/** Decoded bytes, at most `cap`, and whether the decoder failed on the way. */
async function run(
  bytes: Uint8Array,
  decoder: Transform,
  cap: number,
): Promise<{ bytes: Uint8Array; failed: boolean }> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  let failed = false;
  try {
    // An error on the decoder reaches this loop. Leaving the loop stops the
    // decoder, so a small body that inflates without end costs only the cap.
    for await (const chunk of Readable.from([bytes]).pipe(decoder)) {
      const piece = chunk as Uint8Array;
      const room = cap - size;
      chunks.push(piece.byteLength > room ? piece.subarray(0, room) : piece);
      size += Math.min(piece.byteLength, room);
      if (size >= cap) break;
    }
  } catch {
    failed = true;
  }
  return { bytes: new Uint8Array(Buffer.concat(chunks, size)), failed };
}

/** Length of a gzip header with no optional fields (RFC 1952 §2.3). */
const GZIP_HEADER_BYTES = 10;

/** One coding undone, or undefined when the body is not in that coding. */
async function decodeOne(
  bytes: Uint8Array,
  coding: string,
  cap: number,
): Promise<Uint8Array | undefined> {
  const decoder = decoderFor(coding, bytes);
  if (!decoder) return undefined;
  const decoded = await run(bytes, decoder, cap);
  if (!decoded.failed) return decoded.bytes;
  // A wrong checksum, or text a server appended after compressing, fails the
  // gzip reader and loses the page with it. The deflate stream inside ends by
  // itself, so it is read alone, without the checksum and what follows.
  const plainGzip =
    (coding === "gzip" || coding === "x-gzip") &&
    bytes[0] === 0x1f &&
    bytes[1] === 0x8b &&
    bytes[3] === 0;
  if (!plainGzip) return undefined;
  const inner = await run(
    bytes.subarray(GZIP_HEADER_BYTES),
    createInflateRaw({ finishFlush: constants.Z_SYNC_FLUSH }),
    cap,
  );
  return inner.failed ? undefined : inner.bytes;
}

/**
 * A response body with its `Content-Encoding` undone.
 *
 * The scanner asks for no coding, but some servers and CDN caches compress
 * every response anyway, and undici's `request` hands the bytes over as sent.
 * Read as text, such a page is noise. A body that is not in the coding its
 * header names, or in one this client does not know, is returned as it came.
 */
export async function decodeContent(
  bytes: Uint8Array,
  contentEncoding: string | string[] | undefined,
  cap: number,
): Promise<Uint8Array> {
  if (bytes.byteLength === 0 || contentEncoding === undefined) return bytes;
  const codings = [contentEncoding]
    .flat()
    .join(",")
    .split(",")
    .map((coding) => coding.trim().toLowerCase())
    .filter((coding) => coding !== "" && coding !== "identity");
  if (codings.length > MAX_CODINGS) return bytes;
  let current = bytes;
  // The header lists codings in the order they were applied.
  for (const coding of codings.reverse()) {
    const decoded = await decodeOne(current, coding, cap);
    if (!decoded) return bytes;
    current = decoded;
  }
  return current;
}
