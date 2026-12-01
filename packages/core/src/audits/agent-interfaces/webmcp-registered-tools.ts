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
// of pattern-matching source text, and the `warn`/`na` branches below collapse.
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

// Match the browser globals and their explicit window/globalThis/self forms.
// The leading guards reject longer identifiers and unrelated member accesses.
const CONTEXT = String.raw`(?<![\p{ID_Continue}$\u200c\u200d])(?<!\.\s*)(?:(?:window|globalThis|self)\s*(?:\?\.|\.)\s*)?(?:document|navigator)\s*(?:\?\.|\.)\s*modelContext(?![\p{ID_Continue}$\u200c\u200d])`;
const API_RE = new RegExp(CONTEXT, "u");

/**
 * `registerTool("name", …)` — the string-first form.
 *
 * The descriptor-object form (`registerTool({ name: "…" })`) and
 * `provideContext({ tools: [{ name: "…" }] })` are both covered by NAME_KEY_RE
 * below, which is why this one only has to handle the bare string.
 */
const REGISTER_STRING_RE = /^\s*["'`]([^"'`]+)["'`]/;

/**
 * A `name:` key inside the argument text of a registration call. Deliberately
 * scoped to the call's own source slice (see `registrationCalls`) so an unrelated
 * `name:` elsewhere in the bundle cannot be reported as a WebMCP tool.
 */
const NAME_KEY_RE = /\bname\s*:\s*["'`]([^"'`]+)["'`]/g;

/** Registration entry points defined by the WebMCP explainer. */
const CALL_RE = new RegExp(
  String.raw`${CONTEXT}\s*(?:\?\.|\.)\s*(registerTool|registerTools|provideContext)\s*(?:\?\.\s*)?\(`,
  "gu",
);

/**
 * The argument text of each direct registration call. The parenthesis walk
 * stops at the end of the source if it cannot find the closing parenthesis.
 */
function registrationCalls(source: string) {
  const calls: { method: string; argumentsText: string }[] = [];
  for (const match of source.matchAll(CALL_RE)) {
    const start = match.index + match[0].length;
    let depth = 1;
    let i = start;
    for (; i < source.length && depth > 0; i++) {
      const ch = source[i];
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
    }
    calls.push({ method: match[1]!, argumentsText: source.slice(start, i) });
  }
  return calls;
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

    // Inline scripts only. An external bundle is not fetched — following every
    // `<script src>` on every page would multiply the scan's request count for
    // a weight-0 signal, and a minified bundle would rarely survive matching.
    page.$("script:not([src])").each((_, el) => {
      const source = page.$(el).text();
      if (!source || !API_RE.test(source)) return;

      result.referencePageUrl ??= page.url;
      const countBefore = tools.size;

      for (const { method, argumentsText } of registrationCalls(source)) {
        if (method !== "provideContext") {
          const name = REGISTER_STRING_RE.exec(argumentsText)?.[1];
          if (name) tools.add(name);
        }
        for (const match of argumentsText.matchAll(NAME_KEY_RE))
          tools.add(match[1]!);
      }
      if (tools.size > countBefore) result.registrationPageUrl ??= page.url;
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
