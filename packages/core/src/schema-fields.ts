import type { CheckContext } from "./check-context";
import { flattenJsonLd } from "./parser";
import { isObject } from "./json-utils";

/** Preserve the spelling of schema types. Consumers that accept full
 * vocabulary URLs normalize those names separately. */
export function declaredTypes(node: Record<string, unknown>): string[] {
  const raw = node["@type"];
  return (Array.isArray(raw) ? raw : [raw]).filter(
    (t): t is string => typeof t === "string",
  );
}

export function matchesType(
  node: Record<string, unknown>,
  type: string,
): boolean {
  const value = node["@type"];
  return Array.isArray(value) ? value.includes(type) : value === type;
}

export function matchesAnyType(
  node: Record<string, unknown>,
  types: readonly string[],
): boolean {
  return types.some((type) => matchesType(node, type));
}

export function allSchemas(pages: CheckContext["pages"]): object[] {
  return pages.flatMap((p) => flattenJsonLd(p.structuredData ?? p.jsonLd));
}

/** Only blocks and @graph members count here. An embedded author or publisher
 * must not become a separate article. Keep typed graph containers in order. */
export function graphNodesByType(
  blocks: object[],
  types: readonly string[],
): Record<string, unknown>[] {
  const accepted = new Set(types.map((t) => t.toLowerCase()));
  const results: Record<string, unknown>[] = [];
  const pending: unknown[] = [...blocks].reverse();
  while (pending.length) {
    const node = pending.pop();
    if (
      isObject(node) &&
      declaredTypes(node).some((t) => accepted.has(t.toLowerCase()))
    )
      results.push(node);
    const members = Array.isArray(node)
      ? node
      : isObject(node)
        ? node["@graph"]
        : undefined;
    if (Array.isArray(members)) {
      for (let i = members.length - 1; i >= 0; i--) pending.push(members[i]);
    }
  }
  return results;
}

/** Pull a publication or modification date from nested structured data. */
export function findJsonLdDate(jsonLd: object[]): string | null {
  for (const node of flattenJsonLd(jsonLd)) {
    const n = node as Record<string, unknown>;
    const v =
      n["datePublished"] ??
      n["dateModified"] ??
      n["uploadDate"] ??
      n["dateCreated"];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

/** Accept either a bare enum name or the last segment of its schema.org URL. */
export function enumName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const parts = value.split("/");
  return parts[parts.length - 1] || undefined;
}

/** Preserve numeric identifiers and discard empty strings. */
export function schemaText(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  if (typeof value === "number") return String(value);
  return undefined;
}
