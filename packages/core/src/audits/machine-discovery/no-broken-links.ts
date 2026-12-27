import { resolveDocumentBase } from "#core/parser";
import { scannerPermission } from "#core/gatherers/scanner-path";
import type { AuditMeta, AuditResult } from "#core/types";
import { RedirectFailure } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import { weightForGrade } from "#core/scorer";
import { sharedProbeUrl } from "#core/gatherers/discovery";
import { redirectLimitReached } from "#core/scan-evidence";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";
import { REFUSAL_STATUSES } from "#core/probe-evidence";

const SAMPLE_LIMIT = 20;

export class NoBrokenLinksAudit extends Audit {
  static override meta: AuditMeta = {
    id: "machine-discovery/no-broken-links",
    category: "machine-discovery",
    title: "No broken internal links",
    failureTitle: "No broken internal links",
    description:
      "Broken internal links create dead ends for AI crawlers and waste their limited crawl budget.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    // Grade B: the signal this audit tests, broken internal links, rests on
    // Vercel's request-level 404 rates and Applebot's error throttling. The
    // grade-A soft-404 signal in the dossier is not what it measures.
    weight: weightForGrade(EvidenceGrade.B, AuditTier.Scored),
    evidenceGrade: EvidenceGrade.B,
    tier: AuditTier.Scored,
    dossier: "docs/evidence/audits/machine-discovery/no-broken-links.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.High,
    guidance: {
      impact:
        "Broken internal links waste AI crawlers' limited crawl budget by sending them to dead ends. This means fewer of your pages get indexed, and users asking AI about your site may encounter errors or missing information.",
      fix: "Audit all internal links and fix or remove any that return non-200 status codes. Update href values to point to the correct URLs, and set up redirects for pages that have moved.",
      code: '<!-- Fix broken links by updating the href -->\n<a href="/correct-path">Page title</a>\n\n<!-- Or set up a redirect for moved pages -->\n<!-- In next.config.js -->\nredirects: [{ source: "/old-path", destination: "/new-path", permanent: true }]',
      effort: FixEffort.Easy,
      tags: ["broken-links", "crawl-budget", "discoverability"],
    },
  };

  async audit(ctx: CheckContext): Promise<AuditResult> {
    if (ctx.pages.length === 0) {
      return this.fail(
        "No pages scanned.",
        "All internal links return HTTP 200",
        "No pages scanned",
        {
          priority: CheckPriority.High,
          description: NoBrokenLinksAudit.meta.description,
        },
      );
    }

    const permitted = scannerPermission(ctx.rootFiles["/robots.txt"]);
    const domain = ctx.domain;
    // Only eligible URLs consume slots. A failure after selection still
    // leaves a hole in the sample, including a redirect we cannot follow.
    const internalUrls = new Set<string>();
    const excluded = new Set<string>();

    for (const page of ctx.pages) {
      const $ = page.$;
      if (internalUrls.size >= SAMPLE_LIMIT) break;
      const base = resolveDocumentBase(
        $,
        new URL(page.fetchResult.finalUrl || page.url),
      );
      $("a[href]").each((_, el) => {
        if (internalUrls.size >= SAMPLE_LIMIT) return false;
        /* v8 ignore next -- a[href] selector guarantees attr is always a string */
        const href = $(el).attr("href") ?? "";
        try {
          const resolved = new URL(href, base);
          if (
            resolved.hostname === domain ||
            resolved.hostname.endsWith(`.${domain}`)
          ) {
            // Normalize: remove hash, keep path + query
            resolved.hash = "";
            if (internalUrls.has(resolved.href) || excluded.has(resolved.href))
              return undefined;
            if (permitted?.(resolved)) internalUrls.add(resolved.href);
            else excluded.add(resolved.href);
          }
        } catch {
          // Skip invalid URLs
        }
        return undefined;
      });
    }

    const exclusions = excluded.size
      ? ` Excluded ${excluded.size} internal link(s) without confirmed robots permission.`
      : "";
    if (internalUrls.size === 0 && excluded.size > 0) {
      return this.notApplicable(
        `No internal links were eligible for probing.${exclusions}`,
        "Internal links with confirmed robots permission",
        "No eligible links",
      );
    }
    if (internalUrls.size === 0) {
      return this.warn(
        "No internal links found to validate.",
        "All internal links return HTTP 200",
        "No internal links found",
        {
          priority: CheckPriority.Medium,
          description:
            "No internal links were found on the scanned pages. Add internal links between related pages to help AI crawlers discover your content.",
          code: `<a href="/related-page">Related content</a>`,
        },
      );
    }

    const urlsToCheck = Array.from(internalUrls);
    const results = await Promise.all(
      urlsToCheck.map((url) =>
        sharedProbeUrl(ctx, url, {
          followRedirects: true,
          ...(permitted && { allowRedirect: permitted }),
        }),
      ),
    );
    const observed = results
      .map((result, i) => ({
        url: urlsToCheck[i]!,
        status: result?.status ?? 0,
        // A detected loop or a chain that never ends is observed navigation
        // failure, not missing evidence: no client reaches a page.
        redirectFailure:
          result?.error === RedirectFailure.Loop &&
          Boolean(result.redirectChain?.length)
            ? "redirect loop"
            : result && redirectLimitReached(result)
              ? "redirect limit reached"
              : undefined,
      }))
      .filter(
        (result) =>
          result.redirectFailure !== undefined ||
          (result.status >= 100 &&
            result.status <= 599 &&
            !REFUSAL_STATUSES.has(result.status)),
      );
    const unavailable = urlsToCheck.length - observed.length;
    const coverage =
      exclusions +
      (unavailable > 0
        ? ` Incomplete coverage: ${unavailable}/${urlsToCheck.length} sampled link(s) could not be assessed: refused, or without an HTTP response.`
        : "");
    if (observed.length === 0) {
      return this.notApplicable(
        `Incomplete evidence: none of the ${urlsToCheck.length} sampled internal links could be assessed: each was refused or got no HTTP response.${exclusions}`,
        "Observed HTTP responses for sampled internal links",
        `0/${urlsToCheck.length} HTTP responses; links were not assessed`,
      );
    }
    const broken = observed.filter(
      (result) => result.redirectFailure !== undefined || result.status >= 400,
    );

    if (broken.length > 0) {
      const displayValue = `${broken.length}/${observed.length} observed broken`;
      const fullList = broken
        .map((r) => `${r.url} (${r.redirectFailure ?? r.status})`)
        .join(", ");
      const found =
        fullList.length > 900 ? `${fullList.slice(0, 897)}...` : fullList;

      if (broken.length > observed.length / 2) {
        return this.fail(
          `${broken.length}/${observed.length} observed internal link(s) are broken.${coverage}`,
          "All internal links return HTTP 200",
          `Broken: ${found}`,
          {
            priority: CheckPriority.High,
            description:
              "Many internal links are broken, creating dead ends for AI crawlers. Fix or remove these links to ensure crawlers can navigate your site effectively.",
            code: `<!-- Fix broken links -->\n<a href="/correct-path">Page title</a>`,
            displayValue,
          },
        );
      }

      return this.warn(
        `${broken.length}/${observed.length} observed internal link(s) are broken.${coverage}`,
        "All internal links return HTTP 200",
        `Broken: ${found}`,
        {
          priority: CheckPriority.Medium,
          description:
            "Some internal links are broken. Fix them to prevent AI crawlers from encountering dead ends.",
          code: `<!-- Fix broken links -->\n<a href="/correct-path">Page title</a>`,
          displayValue,
        },
      );
    }

    if (unavailable > 0) {
      return this.notApplicable(
        `No broken links in ${observed.length} observed HTTP response(s).${coverage}`,
        "Observed HTTP responses for all sampled internal links",
        `${observed.length}/${urlsToCheck.length} HTTP responses; coverage incomplete`,
      );
    }

    const allOk = observed.every((result) => result.status === 200);
    const observedStatuses = [
      ...new Set(observed.map((result) => result.status)),
    ]
      .sort((a, b) => a - b)
      .join(", ");
    return this.pass(
      allOk
        ? `All ${urlsToCheck.length} sampled internal link(s) return HTTP 200.${exclusions}`
        : `All ${urlsToCheck.length} sampled internal link(s) returned non-error HTTP responses (${observedStatuses}).${exclusions}`,
      "No sampled internal link returns an HTTP error",
      `${urlsToCheck.length} link(s) checked; observed HTTP ${observedStatuses}`,
    );
  }
}
