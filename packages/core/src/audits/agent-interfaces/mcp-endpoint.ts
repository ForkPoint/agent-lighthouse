import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import { weightForGrade } from "#core/scorer";
import type { CheckContext } from "#core/check-context";
import { isSafeUrl } from "#core/url-utils";
import { isObject } from "#core/json-utils";
import {
  discoverMcpEndpoint,
  parseRpcResponse,
  rpcRequest,
  mcpFetch,
  MCP_PROTOCOL_VERSION as PROTOCOL_VERSION,
} from "#core/gatherers/mcp";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
  HttpMethod,
} from "#core/types";
import {
  hasHttpResponse,
  missingResponseCause,
  wasNotSent,
} from "#core/probe-evidence";

const CAPABILITY_KEYS = ["tools", "resources", "prompts"];

const EXPECTED =
  "A declared MCP endpoint answers a spec-compliant initialize handshake, negotiates capabilities, and annotates its tools";

const SAMPLE = `// Request (Streamable HTTP — both Accept types are required)
POST /mcp
Accept: application/json, text/event-stream
Content-Type: application/json

{"jsonrpc":"2.0","id":1,"method":"initialize","params":{
  "protocolVersion":"${PROTOCOL_VERSION}","capabilities":{},
  "clientInfo":{"name":"agent-lighthouse","version":"1.0.0"}}}

// Response — capabilities are negotiated here, not in a static file
{"jsonrpc":"2.0","id":1,"result":{
  "protocolVersion":"${PROTOCOL_VERSION}",
  "serverInfo":{"name":"your-server","version":"1.0.0"},
  "capabilities":{"tools":{},"resources":{}}}}

// tools/list — every tool should carry a boolean readOnlyHint
{"jsonrpc":"2.0","id":2,"result":{"tools":[
  {"name":"searchProducts","annotations":{"readOnlyHint":true}},
  {"name":"addToCart","annotations":{"readOnlyHint":false,"destructiveHint":false}}]}}`;

export class McpEndpointAudit extends Audit {
  static override meta: AuditMeta = {
    id: "agent-interfaces/mcp-endpoint",
    category: "agent-interfaces",
    title: "MCP endpoint functional",
    failureTitle: "MCP endpoint functional",
    description:
      "One MCP endpoint audit: it finds the endpoint your site declares, speaks a spec-compliant JSON-RPC 2.0 initialize handshake to it, reports the capabilities the server negotiates on the wire, and checks that the tools it lists carry safety annotations.",
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: weightForGrade(EvidenceGrade.C, AuditTier.Informative),
    evidenceGrade: EvidenceGrade.C,
    tier: AuditTier.Informative,
    dossier: "docs/evidence/audits/agent-interfaces/mcp-endpoint.md",
    requires: [EvidenceKey.OriginReachable, EvidenceKey.UnblockedFetches],
    defaultPriority: CheckPriority.High,
    guidance: {
      impact:
        "If your MCP endpoint does not answer an initialize handshake, AI assistants cannot connect at all. Capabilities and tool annotations come off the same connection: without them an agent cannot tell whether your server offers tools, or which of them are destructive enough to need user confirmation.",
      fix: "Declare your MCP endpoint somewhere machine-readable, make it answer a JSON-RPC 2.0 initialize request over Streamable HTTP, return your real capabilities in the initialize result, and give every tool returned by tools/list a boolean readOnlyHint annotation.",
      code: SAMPLE,
      effort: FixEffort.Complex,
      docsUrl:
        "https://modelcontextprotocol.io/specification/2026-07-28/server/discover",
      tags: [
        "mcp",
        "endpoint",
        "json-rpc",
        "capabilities",
        "annotations",
        "agent-protocol",
      ],
    },
  };

  private recommendation() {
    return {
      priority: CheckPriority.High,
      description: McpEndpointAudit.meta.description,
      code: SAMPLE,
    };
  }

  async audit(ctx: CheckContext): Promise<AuditResult> {
    const endpoint = await discoverMcpEndpoint(ctx);

    // Absent artifact, absent verdict: a site without an MCP server has done
    // nothing wrong. Only a declared endpoint can be judged.
    if (!endpoint) {
      return this.notApplicable(
        "No MCP endpoint is declared by this site (no servers.json, UCP service, or ai-catalog MCP entry).",
        EXPECTED,
        "No declared MCP endpoint",
      );
    }
    if (endpoint.source === "no-array") {
      return this.fail(
        "servers.json has no servers array.",
        EXPECTED,
        "No servers array",
        this.recommendation(),
      );
    }
    if (endpoint.source === "no-url") {
      return this.fail(
        "No server URL found in servers.json.",
        EXPECTED,
        "No server URL",
        this.recommendation(),
      );
    }

    if (endpoint.source === "card-unsent") {
      return this.notApplicable(
        `The declared MCP Server Card was not read: ${endpoint.found}.`,
        EXPECTED,
        endpoint.found,
      );
    }
    if (endpoint.source === "card-unreadable") {
      return this.fail(
        `The MCP Server Card declared in ai-catalog.json at ${endpoint.cardUrl} could not be read.`,
        EXPECTED,
        endpoint.found,
        this.recommendation(),
      );
    }
    if (endpoint.source === "card-no-remote") {
      return this.fail(
        `The MCP Server Card at ${endpoint.cardUrl} declares no remote endpoint (no remotes[].url).`,
        EXPECTED,
        endpoint.found,
        this.recommendation(),
      );
    }

    const url = endpoint.url;
    // The URL comes out of a site-controlled file and we are about to POST to
    // it, which is SSRF-adjacent. Validate the target first.
    if (!(await isSafeUrl(url))) {
      return this.fail(
        `The declared MCP endpoint ${url} is not safe to probe (non-HTTP scheme or private address).`,
        EXPECTED,
        `${url} -> refused`,
        this.recommendation(),
      );
    }

    let response;
    try {
      response = await mcpFetch(ctx, url, {
        method: HttpMethod.Post,
        headers: { "Content-Type": "application/json" },
        body: rpcRequest(1, "initialize", {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: "agent-lighthouse", version: "1.0.0" },
        }),
      });
      if (!response) throw new Error("Unreachable");
    } catch {
      return this.fail(
        `MCP endpoint at ${url} is not reachable.`,
        EXPECTED,
        `${url} -> unreachable`,
        this.recommendation(),
      );
    }

    if (wasNotSent(response)) {
      return this.notApplicable(
        `The MCP endpoint was not assessed: ${url} ${missingResponseCause(response)}.`,
        EXPECTED,
        `${url} -> not sent`,
      );
    }
    if (!hasHttpResponse(response)) {
      return this.fail(
        `MCP endpoint at ${url} is not reachable: it ${missingResponseCause(response)}.`,
        EXPECTED,
        `${url} -> unreachable`,
        this.recommendation(),
      );
    }

    // An OAuth-protected server answering an unauthenticated initialize with
    // 401 + WWW-Authenticate is behaving correctly, and is the norm for
    // anything non-public. That is a present server, not a broken one.
    if (response.status === 401 && response.headers?.["www-authenticate"]) {
      return this.pass(
        `MCP endpoint at ${url} is present but authorization required (HTTP 401 with WWW-Authenticate).`,
        EXPECTED,
        `${url} -> HTTP 401, ${response.headers["www-authenticate"]}`,
      );
    }

    if (response.status !== 200) {
      return this.fail(
        `MCP endpoint at ${url} returned HTTP ${response.status}.`,
        EXPECTED,
        `${url} -> HTTP ${response.status}`,
        this.recommendation(),
      );
    }

    const outcome = parseRpcResponse(response);
    const result = outcome.ok ? outcome.value : undefined;
    if (!result || typeof result["protocolVersion"] !== "string") {
      return this.warn(
        `MCP endpoint at ${url} returned HTTP 200 but the response is not valid JSON-RPC.`,
        EXPECTED,
        `${url} -> HTTP 200, non-JSON-RPC response`,
        this.recommendation(),
      );
    }

    // Absorbed from mcp-capabilities (5.14): capabilities are protocol state
    // negotiated here, not a static file. A null/0/"" value is not a
    // declaration — the old audit counted anything that was not `false`.
    const negotiated = isObject(result["capabilities"])
      ? result["capabilities"]
      : {};
    const capabilities = CAPABILITY_KEYS.filter((key) => {
      const value = negotiated[key];
      return (
        value !== undefined &&
        value !== null &&
        value !== false &&
        value !== 0 &&
        value !== ""
      );
    });

    if (capabilities.length === 0) {
      return this.warn(
        `MCP endpoint at ${url} answered the initialize handshake but negotiated no capabilities (tools, resources or prompts).`,
        EXPECTED,
        `${url} -> HTTP 200, valid JSON-RPC, no capabilities`,
        this.recommendation(),
      );
    }

    const base = `${url} -> HTTP 200, valid JSON-RPC, capabilities: ${capabilities.join(", ")}`;
    if (!capabilities.includes("tools")) {
      return this.pass(
        `MCP endpoint at ${url} responded with valid JSON-RPC initialize result and negotiated ${capabilities.join(", ")}.`,
        EXPECTED,
        base,
      );
    }

    // Absorbed from webmcp-tool-annotations (5.24): read the real annotations
    // off a live tools/list response, and require a *boolean* readOnlyHint —
    // presence alone let `{"readOnlyHint": null}` claim safety metadata.
    let tools: unknown[] | undefined;
    try {
      const listed = await mcpFetch(ctx, url, {
        method: HttpMethod.Post,
        headers: { "Content-Type": "application/json" },
        body: rpcRequest(2, "tools/list"),
      });
      if (listed && listed.status === 200) {
        const listOutcome = parseRpcResponse(listed);
        if (listOutcome.ok && Array.isArray(listOutcome.value["tools"])) {
          tools = listOutcome.value["tools"] as unknown[];
        }
      }
    } catch {
      tools = undefined;
    }

    if (!tools) {
      return this.pass(
        `MCP endpoint at ${url} responded with valid JSON-RPC initialize result and negotiated ${capabilities.join(", ")}.`,
        EXPECTED,
        `${base}; tools/list not answered, annotations not assessed`,
      );
    }

    const annotated = tools.filter((tool) => {
      if (!isObject(tool)) return false;
      const annotations = tool["annotations"];
      return (
        isObject(annotations) &&
        typeof annotations["readOnlyHint"] === "boolean"
      );
    }).length;

    const coverage = `${annotated}/${tools.length} tools with a boolean readOnlyHint`;
    if (tools.length > 0 && annotated < tools.length) {
      return this.warn(
        `MCP endpoint at ${url} is functional, but ${tools.length - annotated} of its ${tools.length} tool(s) carry no boolean readOnlyHint annotation, so an agent cannot tell which are safe to invoke without confirmation.`,
        EXPECTED,
        `${base}; ${coverage}`,
        this.recommendation(),
      );
    }

    // An empty list is vacuously complete; say so instead of claiming coverage.
    const toolsClause =
      tools.length === 0
        ? "but lists no tools, so no annotation could be checked"
        : "and annotates every listed tool";
    return this.pass(
      `MCP endpoint at ${url} responded with valid JSON-RPC initialize result, negotiated ${capabilities.join(", ")}, ${toolsClause}.`,
      EXPECTED,
      `${base}; ${coverage}`,
    );
  }
}
