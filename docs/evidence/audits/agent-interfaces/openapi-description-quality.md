---
audit: agent-interfaces/openapi-description-quality
category: agent-interfaces
source_file: packages/core/src/audits/agent-interfaces/openapi-description-quality.ts
slug: openapi-description-quality
evidence_grade: B
disposition: "keep — fix required"
reviewed: 2026-12-26
sources:
  - fastmcp-openapi
  - openai-gpt-actions-intro
  - openai-gpt-actions-openapi
  - anthropic-tool-use-overview
  - mcp-server-tools
  - openapi-31-spec
---

# openapi-description-quality (`5.26`)

> agent-tools · source `openapi-description-quality.ts` · review verdict **fix** · evidence grade **B** · disposition: **keep — fix required**

## What it checks

When an AI agent converts your OpenAPI spec into callable tools, the description fields become the prompt the LLM uses to decide when and how to call each function. A one-word description like "search" tells the model nothing about what the endpoint does, what the parameter means, or what values are valid — so the agent guesses, calls the wrong tool, or fills parameters with hallucinated values. Every operation and every parameter needs a verbose description (more than 15 characters) that explains purpose, expected input, and behavior.

## Evidence

_No dedicated evidence signal was researched for this audit in the 2026-08-20 pass. Its tier assignment falls to the taxonomy design; unproven mechanisms default to informative per the [evidence policy](../../policy.md)._

## Evidence (2026-08-21)

**Mechanism claim:** When an OpenAPI document is converted into LLM-callable tools, the `description` text on the operation and its parameters becomes the tool and argument descriptions the model reads. It reads them when deciding which endpoint to call and what to pass. An operation with no human-readable text leaves the model with only the operationId to reason from.

**Grade: B** — the conversion step is documented consumer behavior: named converters map OpenAPI descriptions onto tool descriptions, and OpenAI and Anthropic both state that the model picks the call from those descriptions. But every documented path starts with a developer handing the document to the consumer. GPT Actions take a pasted schema, and FastMCP runs in the developer's own server script. No source documents an agent that reads a site's `/openapi.json` on its own, which is the leg this audit uses to find the document (see `openapi-exists`, grade C). The sibling `openapi-endpoints` is graded B on the same chain. The 15-character threshold is the project's own and no source supports it. A grade earned for a registered document is therefore B for a site-level probe.

**Evidence:**

- FastMCP's OpenAPI integration "creates MCP components using a variety of metadata from the OpenAPI spec, such as incorporating the OpenAPI description into the MCP component description", and derives the tool name from the `operationId` — https://gofastmcp.com/integrations/openapi (verified 2026-12-26). A developer calls `FastMCP.from_openapi()` in their own server script.
- OpenAI GPT Actions: "A custom GPT uses function calling to choose an operation and supply its arguments" — https://developers.openai.com/api/docs/actions/introduction (verified 2026-12-26). The getting-started guide has the builder "Paste the OpenAPI schema" and says "ChatGPT uses those names and descriptions to understand (a) which API action should be called" — https://developers.openai.com/api/docs/actions/getting-started (verified 2026-12-26)
- Anthropic states the consuming behavior plainly: "Claude determines when to call a tool based on the user's request and the tool's description" — https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview (verified 2026-12-26)
- MCP's tool shape confirms where that text lands: `description` is the "Human-readable description of functionality", and per-property descriptions live in the `inputSchema` — https://modelcontextprotocol.io/specification/2025-06-18/server/tools (verified 2026-12-26)

**Counter-evidence:** The mechanism is proven for the _described text_, not for the `description` key specifically. OpenAPI 3.1 defines `summary` as "A short summary of what the operation does", alongside `description`, "A verbose explanation of the operation behavior"; many specs carry only the former. The same document confirms that path-level `parameters` are inherited by operations — they "can be overridden at the operation level, but cannot be removed there" — and that parameters may be `$ref`-ed into `components/parameters` — https://spec.openapis.org/oas/v3.1.0.html (verified 2026-08-21). A spec that is perfectly legible to a converter can therefore score 0% here. Nothing in any source supports the specific 15-character threshold, which measures length rather than informativeness.

## Implementation deviations

- No OpenAPI document is `notApplicable`, through the shared `NO_OPENAPI_SPEC` constant. That enrols the audit in `absent-artifact-contract.test.ts`.
- The `paths` walk comes from `gatherers/openapi.ts`.
- A malformed `paths` is not failed here, unlike `openapi-endpoints`, `openapi-schemas` and `openapi-operation-ids`. No readable operation means nothing to check, so the result is `notApplicable`. No source documents a description consumer worse off for a broken `paths` than for an absent one.
- A description counts when its trimmed length is more than 15 characters, so 16 is the first passing length. At least 90% described passes, at least 50% warns, below 50% fails.
- Only the `description` key is read. An operation carrying only `summary` counts as undescribed.
- Only operation-level `parameters` are counted. Path-level parameters are not read, and a `$ref` parameter is counted as an undescribed item named `(unnamed)`, since the reference is not resolved.
- `details.missingDescriptions` lists at most 10 items. The message counts the rest.

## Review history

- 2026-12-26: grade A corrected to B. The conversion step is documented, but every documented consumer receives the document from a developer; no source documents an agent reading a site's `/openapi.json` unprompted. The sibling `openapi-endpoints` is B on the same chain. The OpenAI Actions introduction no longer carries the old "decide which API call is relevant" sentence; it now says a GPT "uses function calling to choose an operation and supply its arguments". The getting-started guide (`openai-gpt-actions-openapi`) is added for the descriptions quote. Tier stays scored; weight moves from 1.0 to 0.6.
