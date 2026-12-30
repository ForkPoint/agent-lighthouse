import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import { weightForGrade } from "#core/scorer";
import type { CheckContext } from "#core/check-context";
import { probeAuthorUrl } from "#core/gatherers/author";
import {
  hasHttpResponse,
  missingResponseCause,
  REFUSAL_STATUSES,
} from "#core/probe-evidence";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

const CREDENTIAL_KEYWORDS = [
  "team",
  "experience",
  "expertise",
  "credentials",
  "background",
  "qualified",
  "certified",
  "years of experience",
  "specializ",
  "professional",
];

export class AboutCredentialsAudit extends Audit {
  static override meta: AuditMeta = {
    id: "answer-readiness/about-credentials",
    category: "answer-readiness",
    title: "About page with credentials",
    failureTitle: "About page with credentials",
    description:
      "AI engines crawl your about page to build an organizational authority profile. Without an about page containing team credentials, expertise, and experience details, agents cannot assess your organization's authority, reducing your content's trust score in AI-generated recommendations.",
    scoreDisplayMode: ScoreDisplayMode.Informative,
    weight: weightForGrade(EvidenceGrade.C, AuditTier.Informative),
    evidenceGrade: EvidenceGrade.C,
    tier: AuditTier.Informative,
    dossier: "docs/evidence/audits/answer-readiness/about-credentials.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    defaultPriority: CheckPriority.Medium,
    guidance: {
      impact:
        "AI engines crawl your about page to build an organizational authority profile. Without credential-rich content (team bios, expertise areas, certifications), agents cannot assess your organization's authority, reducing your content's trust score in AI-generated recommendations.",
      fix: "Create or expand your /about/ page to include team member bios with qualifications, years of experience, expertise areas, and professional certifications. Use specific credential keywords.",
      code: "<section>\n  <h2>Our Team</h2>\n  <p>With 15+ years of experience in software engineering, our team of certified professionals specializes in AI-powered search optimization.</p>\n</section>",
      effort: FixEffort.Moderate,
      tags: ["trust", "e-e-a-t", "generative-engine"],
    },
  };

  async audit(ctx: CheckContext): Promise<AuditResult> {
    const aboutPaths = [
      "/about/",
      "/about-us/",
      "/about",
      "/pages/about",
      "/pages/about-us",
      "/pages/our-story",
      "/our-story",
    ];

    let aboutResult: import("#core/fetcher").FetchResult | undefined =
      undefined;

    // Check root files first
    for (const path of aboutPaths) {
      const file = ctx.rootFiles[path];
      if (file && file.status === 200 && file.body) {
        aboutResult = file;
        break;
      }
    }

    // Check scanned pages
    if (!aboutResult && ctx.pages) {
      const matchingPage = ctx.pages.find((p) => {
        const urlLower = p.url.toLowerCase();
        return (
          urlLower.includes("/about") ||
          urlLower.includes("/our-story") ||
          urlLower.includes("/who-we-are")
        );
      });
      if (
        matchingPage?.fetchResult?.status === 200 &&
        matchingPage.fetchResult.body
      ) {
        aboutResult = matchingPage.fetchResult;
      }
    }

    // Probe the paths the root fetch did not answer. A path with no HTTP
    // response is unassessed: it says nothing about whether the page exists.
    const unassessed: string[] = [];
    if (!aboutResult) {
      for (const path of aboutPaths) {
        const known = ctx.rootFiles[path];
        let result = hasHttpResponse(known) ? known : undefined;
        if (!result) {
          try {
            // The root fetch follows redirects, so this retry must too: a
            // bare domain that redirects to www still has its about page.
            const probed = await probeAuthorUrl(ctx, `${ctx.baseUrl}${path}`, {
              followRedirects: true,
            });
            if (!hasHttpResponse(probed)) {
              unassessed.push(`${path} ${missingResponseCause(probed)}`);
              continue;
            }
            result = probed;
          } catch {
            unassessed.push(`${path} could not be fetched`);
            continue;
          }
        }
        if (result.status === 200 && result.body) {
          aboutResult = result;
          break;
        }
        // A refusal or a server error does not say whether the page exists.
        if (REFUSAL_STATUSES.has(result.status) || result.status >= 500)
          unassessed.push(`${path} answered HTTP ${result.status}`);
      }
    }

    if (
      (!aboutResult || aboutResult.status !== 200 || !aboutResult.body) &&
      unassessed.length > 0
    ) {
      return this.notApplicable(
        `No about page was found, but ${unassessed.length} of ${aboutPaths.length} common paths were not assessed: ${unassessed.join("; ")}.`,
        'About page returns 200 with content mentioning "team", "experience", "expertise"',
        `${aboutPaths.length - unassessed.length} path(s) answered without an about page; ${unassessed.length} not assessed`,
      );
    }

    if (!aboutResult || aboutResult.status !== 200 || !aboutResult.body) {
      return this.fail(
        `No about page found at ${aboutPaths.join(", ")}.`,
        'About page returns 200 with content mentioning "team", "experience", "expertise"',
        "About page not found",
        {
          priority: CheckPriority.Medium,
          description:
            "AI engines crawl your about page to build an organizational authority profile. Without an about page containing team credentials, expertise, and experience details, agents cannot assess your organization's authority, reducing your content's trust score in AI-generated recommendations.",
          code: "<!-- Create /about/ with sections for:\n  - Company mission and history\n  - Team member bios with qualifications\n  - Years of experience and expertise areas\n  - Certifications and awards -->",
        },
      );
    }

    const bodyLower = aboutResult.body.toLowerCase();
    const foundKeywords = CREDENTIAL_KEYWORDS.filter((kw) =>
      bodyLower.includes(kw),
    );

    if (foundKeywords.length >= 2) {
      return this.pass(
        `About page found with credential signals: ${foundKeywords.join(", ")}.`,
        'About page returns 200 with content mentioning "team", "experience", "expertise"',
        `Keywords: ${foundKeywords.join(", ")}`,
      );
    }

    if (foundKeywords.length === 1) {
      return this.warn(
        `About page found but has limited credential signals (only "${foundKeywords[0]}").`,
        'About page returns 200 with content mentioning "team", "experience", "expertise"',
        `Keywords: ${foundKeywords[0]}`,
        {
          priority: CheckPriority.Medium,
          description:
            "AI engines scan about pages for credential keywords (team, experience, expertise, certified) to build authority profiles. A single keyword provides weak signal. Expand to include team backgrounds, years of experience, expertise areas, and certifications for stronger AI trust scoring.",
          code: '<!-- Add sections covering:\n  - "Our team has 15+ years of experience in..."\n  - "Certified by..." or "Qualified in..."\n  - Specific expertise areas and specializations -->',
        },
      );
    }

    return this.warn(
      "About page exists but lacks credential keywords (team, experience, expertise).",
      'About page returns 200 with content mentioning "team", "experience", "expertise"',
      "No credential keywords found",
      {
        priority: CheckPriority.Medium,
        description:
          "AI engines scan about pages for credential keywords to build authority profiles but found none on yours. Add credential-rich content: team backgrounds with named experts, years of industry experience, expertise areas, and professional certifications. These signals directly influence AI trust scoring.",
        code: '<!-- Add credential-rich content like:\n  - "Our team of 20+ engineers specializes in..."\n  - "With 10 years of experience in..."\n  - "Certified professionals in..." -->',
      },
    );
  }
}
