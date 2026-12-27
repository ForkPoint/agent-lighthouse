import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";
import { isSafeUrl } from "#core/url-utils";
import { extractMarkdownLinks } from "#core/parser";
import { checkEndpointStatus } from "#core/gatherers/discovery";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";
import { isRootArtifact } from "#core/gatherers/root-files";
import { REFUSAL_STATUSES } from "#core/probe-evidence";

export class NoBrokenAiEndpointsAudit extends Audit {
  static override meta: AuditMeta = {
    id: "machine-discovery/no-broken-ai-endpoints",
    category: "machine-discovery",
    title: "No broken AI endpoints",
    failureTitle: "No broken AI endpoints",
    description:
      "Checks that the URLs listed in ai-catalog.json, llms.txt and navigation.json answer successfully. A broken entry points any reader of the file at nothing. No AI vendor documents reading these files or reacting to a broken entry, so this is housekeeping rather than a documented cost. Fix or remove broken URLs.",
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: weightForGrade(EvidenceGrade.C, AuditTier.Informative),
    evidenceGrade: EvidenceGrade.C,
    // Informative: no source documents an agent that reads these manifests
    // and is worse off for a broken URL in them. The grade-A material in the
    // dossier is about soft 404s and WAF blocking, not manifest links.
    tier: AuditTier.Informative,
    dossier: "docs/evidence/audits/machine-discovery/no-broken-ai-endpoints.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.High,
    guidance: {
      impact:
        "A URL listed in ai-catalog.json, llms.txt or navigation.json that answers with an error points any reader of the file at nothing. No AI vendor documents reading these files or reacting to a broken entry, so this is housekeeping rather than a documented cost.",
      fix: "Audit all URLs referenced in your ai-catalog.json, llms.txt, and navigation.json files. Fix or remove any that return 404, 500, or connection errors. Set up monitoring to catch broken endpoints early.",
      code: "# Verify your AI endpoint URLs:\ncurl -sI https://yoursite.com/llms.txt | head -1\ncurl -sI https://yoursite.com/.well-known/ai-catalog.json | head -1\ncurl -sI https://yoursite.com/openapi.json | head -1",
      effort: FixEffort.Easy,
      tags: ["ai-files", "reliability", "endpoints"],
    },
  };

  async audit(ctx: CheckContext): Promise<AuditResult> {
    const page = ctx.pages?.[0];

    // Collect URLs from ai-catalog.json, llms.txt, and navigation.json
    const urlsToCheck = new Set<string>();

    // From ai-catalog.json
    const aiCatalog = ctx.rootFiles["/.well-known/ai-catalog.json"];
    if (isRootArtifact(aiCatalog) && aiCatalog.body) {
      try {
        const catalog = JSON.parse(aiCatalog.body);
        if (catalog.services && Array.isArray(catalog.services)) {
          for (const service of catalog.services) {
            if (service.url) {
              urlsToCheck.add(
                service.url.startsWith("http")
                  ? service.url
                  : `${ctx.baseUrl}${service.url}`,
              );
            }
          }
        }
      } catch {
        // Invalid JSON — skip
      }
    }

    // From llms.txt — extract URLs.
    // Use the shared Markdown-link parser for list/inline links, then add any
    // remaining loose bare URLs. The old `/https?:\/\/[^\s)>]+/g` regex swept up
    // trailing backticks, brackets, and periods (`https://…SKILL.md\``), which
    // fabricated phantom "broken" endpoints. Strip trailing punctuation so each
    // URL is validated as written; the Set de-dupes by normalized URL.
    const llmsTxt = ctx.rootFiles["/llms.txt"];
    if (isRootArtifact(llmsTxt) && llmsTxt.body) {
      for (const link of extractMarkdownLinks(llmsTxt.body)) {
        urlsToCheck.add(link.url);
      }
      const matches = llmsTxt.body.match(/https?:\/\/[^\s)\]>`"']+/g);
      if (matches) {
        for (const raw of matches) {
          const url = raw.replace(/[.,;:!?'")\]`>]+$/, "");
          // v8 ignore next — regex `+` guarantees raw is non-empty; stripping
          // trailing punctuation from `http://…` always leaves ≥7 chars
          /* v8 ignore next */
          if (url) urlsToCheck.add(url);
        }
      }
    }

    // From navigation.json
    const navJson = ctx.rootFiles["/navigation.json"];
    if (isRootArtifact(navJson) && navJson.body) {
      try {
        const nav = JSON.parse(navJson.body);
        const extractUrls = (obj: unknown): void => {
          if (Array.isArray(obj)) {
            for (const item of obj) extractUrls(item);
          } else if (obj && typeof obj === "object") {
            for (const [key, value] of Object.entries(
              obj as Record<string, unknown>,
            )) {
              if (
                (key === "url" || key === "href") &&
                typeof value === "string"
              ) {
                urlsToCheck.add(
                  value.startsWith("http") ? value : `${ctx.baseUrl}${value}`,
                );
              } else {
                extractUrls(value);
              }
            }
          }
        };
        extractUrls(nav);
      } catch {
        // Invalid JSON — skip
      }
    }

    // No AI file at all: there is no endpoint list to check, and an optional
    // file the site never published is not a defect. A file that is there
    // and lists no URLs still warns below.
    const sources = [
      "/.well-known/ai-catalog.json",
      "/llms.txt",
      "/navigation.json",
    ];
    if (!sources.some((path) => isRootArtifact(ctx.rootFiles[path]))) {
      return this.notApplicable(
        "No ai-catalog.json, llms.txt or navigation.json is published, so there are no AI endpoint URLs to validate.",
        "All URLs from AI-related files return 200",
        "No AI files found",
        page?.url,
      );
    }

    if (urlsToCheck.size === 0) {
      return this.warn(
        "No AI endpoint URLs found in ai-catalog.json, llms.txt, or navigation.json to validate.",
        "All URLs from AI-related files return 200",
        "No URLs to validate",
        undefined,
        page?.url,
      );
    }

    const broken: Array<{ url: string; status: number }> = [];
    const valid: string[] = [];

    // Filter out unsafe URLs (SSRF protection) and limit count
    const allUrls = Array.from(urlsToCheck).slice(0, 20);
    const urls: string[] = [];
    for (const url of allUrls) {
      if (await isSafeUrl(url)) urls.push(url);
    }

    // Every listed URL was refused by the SSRF gate: each named localhost, a
    // private address, or a host that resolves nowhere. Nothing was checked, so
    // there is nothing to certify — "All 0 URL(s) are reachable" was a pass
    // awarded for a census that never ran.
    if (urls.length === 0) {
      return this.warn(
        `${allUrls.length} AI endpoint URL(s) are listed, and none of them could be requested: each names localhost, a private address, or a host that does not resolve.`,
        "All URLs from AI-related files return 200",
        `${allUrls.length} URL(s) listed, 0 reachable to check`,
        undefined,
        page?.url,
      );
    }

    const results = await Promise.all(
      urls.map((url) => checkEndpointStatus(ctx, url)),
    );

    let unassessed = 0;
    for (const result of results) {
      // A 406 comes from a live endpoint that does not serve the media type
      // asked for, which is how an MCP endpoint answers a plain GET.
      if (
        (result.status >= 200 && result.status < 400) ||
        result.status === 406
      ) {
        valid.push(result.url);
      } else if (result.unsent || REFUSAL_STATUSES.has(result.status)) {
        unassessed += 1;
      } else {
        broken.push(result);
      }
    }

    const checked = urls.length - unassessed;
    const coverage =
      unassessed > 0
        ? ` ${unassessed} more could not be assessed: the site refused the scanner, or the scan had paused it.`
        : "";
    if (broken.length === 0 && unassessed > 0) {
      return this.notApplicable(
        `No broken AI endpoint URL among ${checked} checked.${coverage}`,
        "All URLs from AI-related files return 200",
        `${checked} URL(s) checked; ${unassessed} not assessed`,
        page?.url,
      );
    }

    if (broken.length === 0) {
      return this.pass(
        `All ${valid.length} AI endpoint URL(s) are reachable.`,
        "All URLs from AI-related files return 200",
        `${valid.length} URL(s) checked, all reachable`,
        page?.url,
      );
    }

    const brokenDetails = broken
      .slice(0, 5)
      .map((b) => `${b.url} (${b.status || "error"})`)
      .join("; ");

    if (broken.length === checked) {
      return this.fail(
        `${broken.length} of ${checked} AI endpoint URL(s) are broken or unreachable: ${brokenDetails}.${coverage}`,
        "All URLs from AI-related files return 200",
        `Broken: ${broken.length}; Valid: ${valid.length}`,
        {
          priority: CheckPriority.High,
          description:
            "Checks that the URLs listed in ai-catalog.json, llms.txt and navigation.json answer successfully. A broken entry points any reader of the file at nothing. No AI vendor documents reading these files or reacting to a broken entry, so this is housekeeping rather than a documented cost. Fix or remove broken URLs.",
          code: "# Verify all URLs in your AI files:\ncurl -I https://yoursite.com/llms.txt\ncurl -I https://yoursite.com/.well-known/ai-catalog.json",
        },
        page?.url,
      );
    }

    return this.warn(
      `${broken.length} of ${checked} AI endpoint URL(s) are broken or unreachable: ${brokenDetails}.${coverage}`,
      "All URLs from AI-related files return 200",
      `Broken: ${broken.length}; Valid: ${valid.length}`,
      {
        priority: CheckPriority.High,
        description:
          "Checks that the URLs listed in ai-catalog.json, llms.txt and navigation.json answer successfully. A broken entry points any reader of the file at nothing. No AI vendor documents reading these files or reacting to a broken entry, so this is housekeeping rather than a documented cost. Fix or remove broken URLs.",
        code: "# Verify all URLs in your AI files:\ncurl -I https://yoursite.com/llms.txt\ncurl -I https://yoursite.com/.well-known/ai-catalog.json",
      },
      page?.url,
    );
  }
}
