// Redemption rewrite landed 2026-08-22 (Plan 4, Task 16). The audit used to
// demand a `/.well-known/webmcp` manifest — an invented artifact (dossier
// grade D): the WebMCP spec defines no manifest format at all, `webmcp` is not
// in the IANA Well-Known URIs registry, and every deployment in the wild is a
// different private schema (Zapier's self-identifies as
// "zapier-webmcp-discovery/1"). It was a binary hard FAIL at `high` priority
// for effectively every site on the web, and a site correctly implementing real
// WebMCP failed it too, because the real API leaves no static artifact.
// Evidence dossier: docs/evidence/audits/agent-interfaces/webmcp-registered-tools.md
//
// What replaces it is the mechanism Google Lighthouse 13.3+ reports in its
// Agentic Browsing category as "Registered WebMCP tools" (grade B): tools
// registered at runtime through `document.modelContext`. Lighthouse reads them
// from a live browser; this scanner has no JS runtime, so it reports the
// registrations it can see in the served document and says plainly that absence
// is not evidence of absence. That honesty is why the tier is `experimental`
// and the weight 0 — the check informs, it never scores.
//
// RE-CHECK TRIGGER: if this project ever gains a headless-browser gatherer,
// this audit should read `document.modelContext.getTools()` after load instead
// of reading source syntax, and the `warn`/`na` branches below collapse.
import { parse, type AnyNode, type Program } from "acorn";
import { isTag, type Element } from "domhandler";
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import { weightForGrade } from "#core/scorer";
import type { CheckContext } from "#core/check-context";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

// Bound parsing work for a zero-weight audit over untrusted inline code.
const MAX_SCRIPT_CHARS = 128 * 1024;
const MAX_PAGE_SCRIPT_CHARS = 512 * 1024;
const GLOBAL_RECEIVERS = new Set(["window", "globalThis", "self"]);
// The JavaScript MIME type essence match list in the MIME Sniffing Standard.
const JAVASCRIPT_TYPES = new Set([
  "application/ecmascript",
  "application/javascript",
  "application/x-ecmascript",
  "application/x-javascript",
  "text/ecmascript",
  "text/javascript",
  "text/javascript1.0",
  "text/javascript1.1",
  "text/javascript1.2",
  "text/javascript1.3",
  "text/javascript1.4",
  "text/javascript1.5",
  "text/jscript",
  "text/livescript",
  "text/x-ecmascript",
  "text/x-javascript",
]);

function scriptSourceType(
  type: string | undefined,
  language: string | undefined,
): Program["sourceType"] | undefined {
  const label = (type ?? (language ? `text/${language}` : "")).toLowerCase();
  if (label === "module") return "module";
  if (label === "" || JAVASCRIPT_TYPES.has(label)) return "script";
  return undefined;
}

function inInertMarkup(script: Element): boolean {
  // Cheerio's ancestor selector stops at a template's content fragment.
  for (let parent = script.parent; parent; parent = parent.parent) {
    if (
      isTag(parent) &&
      (parent.name === "template" || parent.name === "noscript")
    )
      return true;
  }
  return false;
}

function staticString(node: AnyNode | undefined): string | undefined {
  if (node?.type === "Literal" && typeof node.value === "string")
    return node.value;
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0)
    return node.quasis[0]?.value.cooked ?? undefined;
  return undefined;
}

function propertyName(node: AnyNode, computed: boolean): string | undefined {
  return !computed && node.type === "Identifier"
    ? node.name
    : staticString(node);
}

function modelContextSurface(node: AnyNode): string | undefined {
  if (node.type === "ChainExpression") node = node.expression;
  if (
    node.type !== "MemberExpression" ||
    propertyName(node.property, node.computed) !== "modelContext"
  )
    return undefined;
  let receiver = node.object;
  if (receiver.type === "ChainExpression") receiver = receiver.expression;
  const name =
    receiver.type === "Identifier"
      ? receiver.name
      : receiver.type === "MemberExpression" &&
          receiver.object.type === "Identifier" &&
          GLOBAL_RECEIVERS.has(receiver.object.name)
        ? propertyName(receiver.property, receiver.computed)
        : undefined;
  return name === "document" || name === "navigator" ? name : undefined;
}

function ownProperty(
  object: AnyNode | undefined,
  name: string,
): AnyNode | undefined {
  if (object?.type !== "ObjectExpression") return undefined;
  // The last definition wins. A later unknown key or spread could replace it.
  for (let i = object.properties.length - 1; i >= 0; i--) {
    const property = object.properties[i]!;
    if (property.type === "SpreadElement") return undefined;
    const key = propertyName(property.key, property.computed);
    if (property.computed && key === undefined) return undefined;
    if (key === name)
      return property.kind === "init" ? property.value : undefined;
  }
  return undefined;
}

function registrationDescriptors(node: AnyNode): AnyNode[] {
  if (node.type !== "CallExpression") return [];
  const { arguments: args } = node;
  const callee =
    node.callee.type === "ChainExpression"
      ? node.callee.expression
      : node.callee;
  if (callee.type !== "MemberExpression") return [];
  const surface = modelContextSurface(callee.object);
  if (!surface || !args[0]) return [];
  const method = propertyName(callee.property, callee.computed);
  if (method === "registerTool") return [args[0]];
  if (surface === "navigator" && method === "provideContext") {
    const tools = ownProperty(args[0], "tools");
    if (tools?.type === "ArrayExpression")
      return tools.elements.filter((element) => element !== null);
  }
  return [];
}

function isAstNode(value: unknown): value is AnyNode {
  // Only used on values from Acorn's AST. Scalar metadata has no node type.
  return typeof value === "object" && value !== null && "type" in value;
}

function readInlineSource(source: string, sourceType: Program["sourceType"]) {
  let program: Program;
  try {
    program = parse(source, { ecmaVersion: "latest", sourceType });
  } catch (error) {
    // A malformed or exceptionally deeply nested script supplies no evidence.
    if (!(error instanceof SyntaxError || error instanceof RangeError))
      throw error;
    return undefined;
  }

  let referenced = false;
  const names: string[] = [];
  const pending: AnyNode[] = [program];
  while (pending.length > 0) {
    const node = pending.pop()!;
    if (modelContextSurface(node) !== undefined) referenced = true;
    for (const descriptor of registrationDescriptors(node)) {
      const name = staticString(ownProperty(descriptor, "name"));
      if (name?.trim()) names.push(name);
    }

    // Push children in reverse to preserve source order during traversal.
    const children: unknown[] = Object.values(node);
    for (const child of children.reverse()) {
      if (isAstNode(child)) pending.push(child);
      else if (Array.isArray(child)) {
        for (let i = child.length - 1; i >= 0; i--) {
          const item: unknown = child[i];
          if (isAstNode(item)) pending.push(item);
        }
      }
    }
  }
  return { referenced, names };
}

interface Registration {
  /** Tool names observed in the served document, deduplicated and ordered. */
  tools: string[];
  /** A page carries a declarative WebMCP form, which another audit owns. */
  declarativeForms: boolean;
  /** First page with a supported WebMCP context reference. */
  referencePageUrl?: string;
  /** First page contributing a named registration. */
  registrationPageUrl?: string;
}

function survey(ctx: CheckContext): Registration {
  const tools = new Set<string>();
  const result: Registration = {
    tools: [],
    declarativeForms: false,
  };

  for (const page of ctx.pages) {
    if (page.$("form[toolname]").length > 0) result.declarativeForms = true;

    // External bundles and inert script content do not supply inline evidence.
    let remainingChars = MAX_PAGE_SCRIPT_CHARS;
    page.$("script:not([src])").each((_, el) => {
      const script = page.$(el);
      const sourceType = scriptSourceType(
        script.attr("type"),
        script.attr("language"),
      );
      if (!sourceType || inInertMarkup(el)) return;
      const source = script.text();
      if (
        source.length > Math.min(remainingChars, MAX_SCRIPT_CHARS) ||
        !source.includes("modelContext")
      )
        return;
      remainingChars -= source.length;
      const inline = readInlineSource(source, sourceType);
      if (inline?.referenced) result.referencePageUrl ??= page.url;
      if (inline?.names.length) {
        result.registrationPageUrl ??= page.url;
        for (const name of inline.names) tools.add(name);
      }
    });
  }

  result.tools = [...tools];
  return result;
}

const EXPECTED =
  "Tools registered through document.modelContext or legacy navigator.modelContext, observable in the served document";

const SAMPLE = `<!-- WebMCP is a JavaScript API: tools are registered imperatively at
     runtime. There is no manifest file, and no well-known path. -->
<script>
  document.modelContext.registerTool({
    name: "search_products",
    description: "Search the product catalog by keyword or category",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "Search keywords" } },
      required: ["query"],
    },
    async execute({ query }) {
      const results = await fetch(\`/api/search?q=\${query}\`).then((r) => r.json());
      return { content: [{ type: "text", text: JSON.stringify(results) }] };
    },
  });
</script>`;

export class WebmcpRegisteredToolsAudit extends Audit {
  static override meta: AuditMeta = {
    id: "agent-interfaces/webmcp-registered-tools",
    category: "agent-interfaces",
    title: "WebMCP registered tools",
    failureTitle: "WebMCP registered tools",
    description:
      "WebMCP lets a page register agent-callable tools through document.modelContext; older integrations use navigator.modelContext. This scanner has no JavaScript runtime, so it reports the registrations visible in the served document and treats silence as unknown rather than as absence. The audit is experimental and never scores.",
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: weightForGrade(EvidenceGrade.B, AuditTier.Experimental),
    evidenceGrade: EvidenceGrade.B,
    // The mechanism is real and shipped in a Google product, but this scanner
    // can only observe it partially: no JS runtime means a tool registered from
    // an external bundle is invisible. `experimental` is the honest tier for a
    // detector that cannot distinguish "no tools" from "cannot see the tools".
    tier: AuditTier.Experimental,
    dossier: "docs/evidence/audits/agent-interfaces/webmcp-registered-tools.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    // Was `high` on an admittedly non-standard convention, so it outranked
    // genuinely actionable items in the recommendation list.
    defaultPriority: CheckPriority.Low,
    guidance: {
      impact:
        "A page with no registered tools gives an in-browser agent nothing structured to call, so it falls back to reading the DOM and clicking — slower, and wrong more often on anything past a single text input. Note that this is upside rather than a deficiency: the API is an origin trial, and no site is penalised here for not having adopted it.",
      fix: "Register your tools from the page with document.modelContext.registerTool(), giving each a name, a description an agent can select on, and an inputSchema. For tools that map onto a form, the declarative toolname/tooldescription attributes are simpler and are covered by the agent-interfaces/webmcp-declarative-forms audit.",
      code: SAMPLE,
      effort: FixEffort.Moderate,
      docsUrl: "https://developer.chrome.com/docs/ai/webmcp",
      tags: ["webmcp", "agent-protocol", "runtime-tools", "experimental"],
    },
  };

  audit(ctx: CheckContext): AuditResult {
    const found = survey(ctx);

    if (found.tools.length > 0) {
      const count = `${found.tools.length} tool${found.tools.length === 1 ? "" : "s"}`;
      return this.pass(
        `Inline WebMCP registration names observed: ${found.tools.join(", ")}.`,
        EXPECTED,
        `${count} named in inline WebMCP registrations: ${found.tools.join(", ")}`,
        found.registrationPageUrl,
      );
    }

    if (found.referencePageUrl !== undefined) {
      return this.warn(
        "A script references WebMCP modelContext but no tool name is observable in the served document, so it cannot be confirmed that any tool is registered.",
        EXPECTED,
        "WebMCP modelContext referenced, no tool name observable",
        CheckPriority.Low,
        found.referencePageUrl,
      );
    }

    // Declarative forms are a different registration path, audited separately.
    // Reporting them here too would score one adoption decision twice.
    if (found.declarativeForms) {
      return this.notApplicable(
        "This site declares WebMCP tools through forms, which agent-interfaces/webmcp-declarative-forms assesses. No inline imperative WebMCP registration was observed.",
        EXPECTED,
        "Declarative WebMCP forms only",
      );
    }

    // Absence of evidence, stated as such. A static scan cannot execute the
    // page's JavaScript, so a site registering tools from an external bundle
    // looks identical to a site with no WebMCP at all — and failing both was
    // the defect this rewrite removes.
    return this.notApplicable(
      "No WebMCP registration was observed. This scan cannot execute the page JavaScript, so tools registered from an external bundle are invisible to it and absence here is not evidence of absence.",
      EXPECTED,
      "No inline WebMCP registration observed in the served document",
    );
  }
}
