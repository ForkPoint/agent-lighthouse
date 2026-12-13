import { gunzipSync, gzipSync } from "node:zlib";
import {
  PORTABLE_REPORT_MAX_COMPRESSED_BYTES,
  PORTABLE_REPORT_MAX_REPORT_BYTES,
  type ScanReport,
} from "./contracts";
import { ScanReportSchema } from "./schemas";

function validateReport(input: unknown): ScanReport {
  const parsed = ScanReportSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw new TypeError(
      `Invalid scan report at ${issue.path.join(".") || "root"}. ${issue.message}`,
    );
  }
  // With exact optional property types, Zod's validated shape still allows
  // explicit undefined. The JSON form omits such fields.
  return parsed.data as ScanReport;
}

/** Encode a complete scan report as self-contained compressed JSON. */
export function toPortableReport(report: ScanReport): Uint8Array<ArrayBuffer> {
  const json = JSON.stringify(report);
  if (Buffer.byteLength(json) > PORTABLE_REPORT_MAX_REPORT_BYTES)
    throw new RangeError(
      "Scan report exceeds the 32 MiB portable report limit.",
    );
  validateReport(report);

  const compressed = gzipSync(json);
  if (compressed.length > PORTABLE_REPORT_MAX_COMPRESSED_BYTES)
    throw new RangeError(
      "Compressed report exceeds the 8 MiB portable report limit.",
    );
  return compressed;
}

/** Validate and decode a portable file without re-running scoring or the registry. */
export function hydratePortableReport(input: Uint8Array): ScanReport {
  if (input.byteLength > PORTABLE_REPORT_MAX_COMPRESSED_BYTES)
    throw new RangeError(
      "Compressed report exceeds the 8 MiB portable report limit.",
    );

  let bytes: Buffer;
  try {
    bytes = gunzipSync(input, {
      maxOutputLength: PORTABLE_REPORT_MAX_REPORT_BYTES,
    });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ERR_BUFFER_TOO_LARGE"
    ) {
      throw new RangeError(
        "Scan report exceeds the 32 MiB portable report limit.",
        { cause: error },
      );
    }
    throw new TypeError(
      "Invalid portable report. Open a gzip-compressed JSON report (.json.gz).",
      { cause: error },
    );
  }

  let report: unknown;
  try {
    report = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
  } catch {
    throw new TypeError(
      "Invalid portable report. The payload must be UTF-8 JSON.",
    );
  }
  return validateReport(report);
}
