import { isObject, tryParseJson } from "#core/json-utils";
/**
 * Shared reader for the A2A Agent Card at `/.well-known/agent-card.json`.
 *
 * A2A 1.0 §8.2 names that path, and IANA registered it permanently on
 * 2025-08-01. The reference client (a2a-python) reads only that path: its
 * `AGENT_CARD_WELL_KNOWN_PATH` constant has no fallback to the pre-0.3
 * `/.well-known/agent.json`, which the A2A 0.3.0 changelog renamed.
 *
 * The absent / broken / readable split lives here, beside the read, so no
 * caller has to guess it:
 *
 * - **Absent.** No 200 at either path, an HTML stand-in, or an empty body. A
 *   site that runs no A2A agent has withheld nothing, so callers decline with
 *   {@link NO_AGENT_CARD}.
 * - **Broken.** A 200 at `agent-card.json` whose body is not a JSON object.
 *   The SDK raises `AgentCardResolutionError` on it, so a client gets no card.
 * - **Readable.** A JSON object that carries at least one key only an A2A
 *   card uses, handed back for the caller to judge.
 *
 * Only a body that looks like an A2A card counts, at either path (at the
 * current path a `name` beside one more card field is enough). Some servers
 * answer every `/.well-known/*` path with the same unrelated JSON document; a
 * JSON object with none of the card's keys is somebody else's file, so it
 * reads as absent rather than as a card missing every field. The legacy path
 * is read only when the current path has nothing. `/.well-known/agents.json`
 * (plural) is a different, dead format.
 */

import type { CheckContext } from "#core/check-context";
import {
  isRootArtifact,
  rootArtifactMiss,
  isWellKnownStandIn,
} from "#core/gatherers/root-files";

/** A2A 1.0 §8.2 discovery path, IANA permanent. */
export const AGENT_CARD_PATH = "/.well-known/agent-card.json";

/** The pre-0.3 path. A2A 0.3.0 renamed it to {@link AGENT_CARD_PATH}. */
export const LEGACY_AGENT_CARD_PATH = "/.well-known/agent.json";

/**
 * The shared precondition. An audit that reads it judges the card's contents,
 * so `absent-artifact-contract.test.ts` holds it to `notApplicable` on a site
 * that publishes no card.
 */
export const NO_AGENT_CARD = {
  message: `No A2A Agent Card at ${AGENT_CARD_PATH}, so there is nothing to check.`,
  found: "No Agent Card published",
} as const;

/**
 * Keys only an A2A card carries. One of them on an object is enough to read it
 * as a card; a bare `name` or `url` is not.
 */
const A2A_KEYS = [
  "skills",
  "capabilities",
  "protocolVersion",
  "supportedInterfaces",
  "defaultInputModes",
  "defaultOutputModes",
  "preferredTransport",
] as const;

export type AgentCardRead =
  | { kind: "absent"; found: string }
  | { kind: "broken"; path: string; found: string }
  | {
      kind: "card";
      path: string;
      /** True when the card was found only at the pre-0.3 path. */
      legacy: boolean;
      card: Record<string, unknown>;
    };

/** True when an object carries at least one key only an A2A card uses. */
function looksLikeA2aCard(val: Record<string, unknown>): boolean {
  return A2A_KEYS.some((key) => key in val);
}

/**
 * Card fields that, beside a string `name`, mark a minimal card. Read only at
 * {@link AGENT_CARD_PATH}, a path A2A alone owns: there a card that names
 * itself and carries one more card field is a card missing Required fields,
 * which the audit should report, not a stranger's file. The legacy path is
 * shared with other formats, so it keeps the stricter {@link A2A_KEYS} test.
 */
const MINIMAL_CARD_KEYS = [
  "description",
  "version",
  "url",
  ...A2A_KEYS,
] as const;

function looksLikeMinimalCard(val: Record<string, unknown>): boolean {
  return (
    typeof val["name"] === "string" &&
    MINIMAL_CARD_KEYS.some((key) => key in val)
  );
}

/** Read the site's Agent Card, current path first. */
export function readAgentCard(
  ctx: Pick<CheckContext, "rootFiles">,
): AgentCardRead {
  const current = ctx.rootFiles[AGENT_CARD_PATH];
  let standIn = false;
  if (isRootArtifact(current) && current.body.trim()) {
    const parsed = tryParseJson(current.body);
    standIn =
      parsed === undefined &&
      isWellKnownStandIn(ctx.rootFiles, AGENT_CARD_PATH);
    if (!standIn && !isObject(parsed)) {
      return {
        kind: "broken",
        path: AGENT_CARD_PATH,
        found:
          parsed === undefined
            ? "HTTP 200, but the body does not parse as JSON"
            : "HTTP 200, but the JSON is not an object",
      };
    }
    if (
      isObject(parsed) &&
      (looksLikeA2aCard(parsed) || looksLikeMinimalCard(parsed))
    ) {
      return {
        kind: "card",
        path: AGENT_CARD_PATH,
        legacy: false,
        card: parsed,
      };
    }
  }

  // Either path proves an A2A agent only when its body is shaped like one.
  // Anything else there is somebody else's file, so it reads as absent.
  const legacy = ctx.rootFiles[LEGACY_AGENT_CARD_PATH];
  if (isRootArtifact(legacy) && legacy.body.trim()) {
    const parsed = tryParseJson(legacy.body);
    if (isObject(parsed) && looksLikeA2aCard(parsed)) {
      return {
        kind: "card",
        path: LEGACY_AGENT_CARD_PATH,
        legacy: true,
        card: parsed,
      };
    }
  }

  if (standIn) {
    return {
      kind: "absent",
      found: `${AGENT_CARD_PATH}: the same text the site answers other /.well-known/ paths with, not a card`,
    };
  }

  return {
    kind: "absent",
    found: !current
      ? NO_AGENT_CARD.found
      : isRootArtifact(current) && current.body.trim()
        ? `${AGENT_CARD_PATH}: JSON with none of the Agent Card's keys, so not a card`
        : `${AGENT_CARD_PATH}: ${rootArtifactMiss(current)}`,
  };
}
