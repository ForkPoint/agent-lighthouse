import { ARTICLE_GRAPH_TYPES } from "./_article-content";
import { graphNodesByType } from "#core/schema-fields";
import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import { weightForGrade } from "#core/scorer";
import type { CheckContext } from "#core/check-context";
import { probeAuthorUrl } from "#core/gatherers/author";
import { hasHttpResponse, missingResponseCause } from "#core/probe-evidence";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  PageType,
  ScoreDisplayMode,
} from "#core/types";

/**
 * Did following the author link end somewhere that cannot be a bio page: the
 * site root, or a login or sign-in path? Only a redirect counts; an author
 * link that is itself `/` is judged as written.
 */
function landsOffBio(requested: string, finalUrl: string | undefined): boolean {
  if (!finalUrl) return false;
  let from: URL;
  let to: URL;
  try {
    from = new URL(requested);
    to = new URL(finalUrl);
  } catch {
    return false;
  }
  if (from.href === to.href) return false;
  if (to.pathname === "/" || to.pathname === "") return true;
  return /(^|\/)(log-?in|sign-?in|wp-login\.php|account\/login)(\/|$|\?)/i.test(
    to.pathname,
  );
}

export class AuthorPageAudit extends Audit {
  static override meta: AuditMeta = {
    id: "answer-readiness/author-page",
    category: "answer-readiness",
    title: "Author page exists",
    failureTitle: "Author page exists",
    description:
      "AI engines follow author page links to verify credentials and build author expertise profiles. A dedicated author page strengthens E-E-A-T signals.",
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: weightForGrade(EvidenceGrade.C, AuditTier.Informative),
    evidenceGrade: EvidenceGrade.C,
    tier: AuditTier.Informative,
    dossier: "docs/evidence/audits/answer-readiness/author-page.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    applicablePageTypes: [PageType.Article],
    defaultPriority: CheckPriority.Medium,
    guidance: {
      impact:
        "AI engines follow author page URLs from JSON-LD and visible bylines to verify credentials and build expertise profiles. Without a linked, accessible author page, agents cannot validate your content creators' qualifications, reducing trust weight in AI recommendations.",
      fix: "Create a dedicated author page for each content creator with a bio, credentials, and expertise areas. Link to it from the JSON-LD author.url property and ensure it returns HTTP 200.",
      code: '"author": {\n  "@type": "Person",\n  "name": "Jane Smith",\n  "url": "https://yoursite.com/authors/jane-smith"\n}',
      effort: FixEffort.Moderate,
      tags: ["trust", "e-e-a-t", "json-ld", "generative-engine"],
    },
  };

  async audit(ctx: CheckContext): Promise<AuditResult> {
    const page = ctx.pages[0];
    if (!page) {
      return this.fail(
        "No pages scanned.",
        "Author links in content resolve to 200",
        "No pages scanned",
        {
          priority: CheckPriority.Medium,
          description:
            "AI engines follow author page links to verify credentials and build author expertise profiles. A dedicated author page strengthens E-E-A-T signals.",
          code: '"author": { "@type": "Person", "name": "Jane Smith", "url": "https://yoursite.com/authors/jane-smith" }',
        },
      );
    }

    // Find author links from JSON-LD
    const authorUrls: string[] = [];

    for (const p of ctx.pages) {
      const articles = graphNodesByType(p.jsonLd, ARTICLE_GRAPH_TYPES);
      for (const article of articles) {
        const author = article["author"] as
          Record<string, unknown> | Record<string, unknown>[] | undefined;
        if (!author) continue;
        const authors = Array.isArray(author) ? author : [author];
        for (const a of authors) {
          if (typeof a === "object" && a !== null) {
            const url = a["url"];
            if (typeof url === "string" && url.startsWith("http")) {
              authorUrls.push(url);
            }
          }
        }
      }

      // Also check for author links in HTML
      const $ = p.$;
      $('a[rel="author"], [class*="author"] a').each((_, el) => {
        const href = $(el).attr("href");
        if (href) {
          try {
            const resolved = new URL(href, p.url).href;
            authorUrls.push(resolved);
          } catch {
            // ignore invalid URLs
          }
        }
      });
    }

    if (authorUrls.length === 0) {
      return this.fail(
        "No author page links found in content or JSON-LD.",
        "Author links in content resolve to 200",
        "No author URLs found",
        {
          priority: CheckPriority.Medium,
          description:
            "AI engines follow author page URLs from JSON-LD and visible bylines to verify credentials and build expertise profiles. Without a linked author page, agents cannot validate your content creators' qualifications, reducing trust weight in AI-generated recommendations.",
          code: '"author": {\n  "@type": "Person",\n  "name": "Jane Smith",\n  "url": "https://yoursite.com/authors/jane-smith"\n}',
        },
        page.url,
      );
    }

    const urlToCheck = authorUrls[0]!;
    // Follow redirects: an author URL that canonicalises (a trailing slash, a
    // moved /team/ path) still reaches a bio page, and the cited Article doc
    // does not ask for an author URL that never redirects. The
    // fetcher re-applies the URL safety gate on every hop.
    const result = await probeAuthorUrl(ctx, urlToCheck, {
      followRedirects: true,
    });
    // A probe with no HTTP response was held back by the scheduler, timed
    // out, failed in transport or was refused by the URL safety gate. None of
    // these says what the author URL serves, so the link is not judged.
    if (!hasHttpResponse(result)) {
      const cause = missingResponseCause(result);
      return this.notApplicable(
        `An author link points to "${urlToCheck}", but the request ${cause}, so whether it resolves is unknown.`,
        "Author links in content resolve to 200",
        `${urlToCheck} (not assessed: ${cause})`,
        page.url,
      );
    }

    // A redirect that lands on the site root or a sign-in page is the CMS
    // turning author archives off, not a bio page. WordPress sends a
    // disabled author archive to `/`.
    if (result.status === 200 && landsOffBio(urlToCheck, result.finalUrl)) {
      return this.fail(
        `Author link "${urlToCheck}" redirects to ${result.finalUrl}, which is not an author page.`,
        "Author links in content resolve to an author page",
        `${urlToCheck} -> ${result.finalUrl} (HTTP ${result.status})`,
        {
          priority: CheckPriority.Medium,
          description:
            "The author link redirects to the homepage or a sign-in page, so there is no author page for an agent to read.",
        },
        page.url,
      );
    }

    if (result.status === 200) {
      return this.pass(
        `Author page at "${urlToCheck}" returns 200.`,
        "Author links in content resolve to 200",
        `${urlToCheck} (HTTP ${result.status})`,
        page.url,
      );
    }

    return this.fail(
      `Author page at "${urlToCheck}" returned HTTP ${result.status}.`,
      "Author links in content resolve to 200",
      `${urlToCheck} (HTTP ${result.status})`,
      {
        priority: CheckPriority.Medium,
        description:
          "AI engines that follow your author page link and get a non-200 response will flag the author as unverifiable, negating the trust benefit of having named authors. Fix the URL to return a 200 status with real author bio content.",
        code: "# Verify: curl -I https://yoursite.com/authors/jane-smith\n# Ensure the page returns 200 with author bio content",
      },
      page.url,
    );
  }
}
