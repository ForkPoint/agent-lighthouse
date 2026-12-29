import type { AuditMeta, AuditResult } from "#core/types";
import { Audit } from "#core/audit";
import type { CheckContext } from "#core/check-context";
import type { FetchResult } from "#core/fetcher";
import { weightForGrade } from "#core/scorer";
import {
  AI_CRAWLER_UAS,
  BASELINE_UA,
  BlockClass,
  CONTROL_UA,
  SOFT_BLOCK_RATIO,
  sharedUaProbes,
  responseChallenge,
  sharedControlProbe,
  sharedRepeatFetch,
  type UaProbe,
} from "#core/gatherers/ua-parity";
import { INSTRUCTION_LEXICON } from "./invisible-instruction-scan";
import { extractJsonLd, getMainContentText } from "#core/parser";
import { DomWorkLimitError, parseBoundedHtml } from "#core/dom-work";
import {
  AuditTier,
  CheckPriority,
  EvidenceGrade,
  EvidenceKey,
  FixEffort,
  ScoreDisplayMode,
} from "#core/types";

/**
 * Word-set overlap below which two variants are no longer the same page.
 *
 * A page rewritten for a crawler shares boilerplate — navigation, footer,
 * headings — so the interesting divergence sits well above zero. 0.85 leaves
 * room for a rotating promo line and still catches a swapped article body.
 */
const SIMILARITY_FLOOR = 0.85;

/** Pages probed per scan. Each costs one baseline plus one request per UA. */
const MAX_URLS = 2;

/** Block classes that are an access decision, not a content difference. */
const ACCESS_DECISIONS = new Set([
  "opaque-403",
  "cf-challenge",
  "pay-per-crawl",
  "anubis-pow",
  "rate-limited",
  "transport-error",
]);

/** Instruction-shaped text in the crawler copy that the browser copy lacks. */
function instructionOnly(probe: UaProbe): boolean {
  return (
    INSTRUCTION_LEXICON.some((re) => re.test(probe.probeText)) &&
    !INSTRUCTION_LEXICON.some((re) => re.test(probe.baselineText))
  );
}

/**
 * Content words, lowercased, with digits and short tokens dropped.
 *
 * Digits go because a cache-varying timestamp or a request id is not a content
 * difference; tokens under three letters go because they are articles and
 * initials, which move with formatting rather than with meaning.
 */
function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((token) => token.length >= 3),
  );
}

/** Word-set overlap of two texts. Two empty texts count as identical. */
function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  return shared / (a.size + b.size - shared);
}

/** A key-sorted, digit-blind rendering of a value, for comparing two variants. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${key}:${stable(record[key])}`)
      .join(",")}}`;
  }
  return String(value).replace(/\d+/g, "#");
}

/** Every JSON-LD block in a document, order-independent and digit-blind. */
function jsonLdFingerprint(body: string): string {
  return extractJsonLd(parseBoundedHtml(body)).map(stable).sort().join("|");
}

/**
 * Records in `changed` the exact position of every scalar that differs between
 * two JSON-LD values. Returns false when their shape differs: another key,
 * another array length, another type. Such copies cannot be lined up.
 */
function scalarChanges(
  a: unknown,
  b: unknown,
  changed: Set<string>,
  path = "",
): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, i) => scalarChanges(item, b[i], changed, `${path}/${i}`))
    );
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const left = Object.entries(a);
    const right = new Map<string, unknown>(Object.entries(b));
    return (
      left.length === right.size &&
      left.every(
        ([key, value]) =>
          right.has(key) &&
          scalarChanges(
            value,
            right.get(key),
            changed,
            `${path}/${JSON.stringify(key)}`,
          ),
      )
    );
  }
  if ((a && typeof a === "object") || (b && typeof b === "object")) {
    return false;
  }
  if (stable(a) !== stable(b)) changed.add(path);
  return true;
}

/**
 * Whether the crawler copy differs from the browser copy only at positions
 * where the browser's own two copies differ from each other.
 */
function onlyUnstableFields(
  browser: string,
  browserAgain: string,
  crawler: string,
): boolean {
  const [first, second, other] = [browser, browserAgain, crawler].map((body) =>
    extractJsonLd(parseBoundedHtml(body)),
  );
  const unstable = new Set<string>();
  const differs = new Set<string>();
  return (
    scalarChanges(first, second, unstable) &&
    scalarChanges(first, other, differs) &&
    differs.size > 0 &&
    [...differs].every((path) => unstable.has(path))
  );
}

/**
 * The leaves of a body's JSON-LD as "key path: value", digit-blind. Array
 * positions are left out, so a list in another order has the same leaves.
 */
function jsonLdLeaves(body: string): Set<string> {
  const leaves = new Set<string>();
  const walk = (value: unknown, path: string): void => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item, path);
    } else if (value && typeof value === "object") {
      for (const [key, item] of Object.entries(value))
        walk(item, `${path}/${JSON.stringify(key)}`);
    } else {
      leaves.add(`${path}: ${stable(value)}`);
    }
  };
  walk(extractJsonLd(parseBoundedHtml(body)), "");
  return leaves;
}

/**
 * Whether the page picks its JSON-LD at random for every client.
 *
 * The crawler's own two copies have to differ: a copy that comes back the same
 * is not random. No leaf may then split the clients either. One that both
 * crawler copies carry and neither browser copy does, or the reverse, is a
 * difference that holds for crawlers whatever else changes around it.
 */
function randomForEveryone(browser: string[], crawler: string[]): boolean {
  const [first, second] = crawler.map(jsonLdFingerprint);
  if (first === second) return false;
  const always = (bodies: Set<string>[]): string[] =>
    [...(bodies[0] ?? [])].filter((leaf) =>
      bodies.every((body) => body.has(leaf)),
    );
  const browsers = browser.map(jsonLdLeaves);
  const crawlers = crawler.map(jsonLdLeaves);
  const splits = (own: Set<string>[], others: Set<string>[]): boolean =>
    always(own).some((leaf) => !others.some((body) => body.has(leaf)));
  return !splits(crawlers, browsers) && !splits(browsers, crawlers);
}

/**
 * Whether a response is the page rather than a refusal in its place: a 2xx, no
 * challenge, and no soft block, which is far less text than the browser got.
 */
function servesPage(
  result: FetchResult,
  baselineText: string,
  baselineBody: string,
): boolean {
  if (result.status < 200 || result.status >= 300) return false;
  if (responseChallenge(result, baselineBody)) return false;
  const text = withinLimits(() =>
    getMainContentText(parseBoundedHtml(result.body)),
  );
  return (
    text !== undefined && text.length >= baselineText.length * SOFT_BLOCK_RATIO
  );
}

/** Instruction-shaped text in the crawler's JSON-LD that the browser's lacks. */
function jsonLdInstructionOnly(crawler: string, browser: string): boolean {
  return (
    INSTRUCTION_LEXICON.some((re) => re.test(crawler)) &&
    !INSTRUCTION_LEXICON.some((re) => re.test(browser))
  );
}

/** `fn`'s result, or undefined when a body exceeds the DOM work limits. */
function withinLimits<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch (error) {
    if (!(error instanceof DomWorkLimitError)) throw error;
    return undefined;
  }
}

/** Words present in one variant and missing from the other, longest first. */
function diffWords(from: Set<string>, to: Set<string>, limit = 8): string[] {
  return [...from]
    .filter((word) => !to.has(word))
    .sort((a, b) => b.length - a.length)
    .slice(0, limit);
}

/** Why a crawler's JSON-LD differs from the browser copy. */
const JsonLdCause = {
  /** The page is not the same on every request. */
  ChangesByItself: "changes-by-itself",
  /** Instruction-shaped text only the crawler got. Nothing excuses it. */
  Instruction: "instruction",
  Unexplained: "unexplained",
} as const;

type JsonLdCause = (typeof JsonLdCause)[keyof typeof JsonLdCause];

/**
 * Whether a JSON-LD difference comes from a page that changes by itself.
 *
 * One response per client cannot tell a rule about crawlers from a session id
 * written into the markup, a cache refreshed between two requests, or a list
 * picked at random. So the browser, the control bot and the crawler are each
 * asked once more. The difference is not tied to the crawler when either
 * crawler copy equals a copy another client got, or when it lies only at
 * positions where the browser's own two copies differ. Instruction-shaped text
 * the browser copy lacks is never excused.
 */
async function changesByItself(
  ctx: CheckContext,
  probe: UaProbe,
  control: string | undefined,
  alternates: Set<string>,
): Promise<JsonLdCause> {
  const crawlerUa = AI_CRAWLER_UAS.find((a) => a.token === probe.token)?.ua;
  const browser = withinLimits(() => jsonLdFingerprint(probe.baselineBody));
  if (crawlerUa === undefined || browser === undefined)
    return JsonLdCause.Unexplained;
  const injects = (body: string) =>
    withinLimits(() =>
      jsonLdInstructionOnly(jsonLdFingerprint(body), browser),
    ) ?? false;
  if (injects(probe.probeBody)) return JsonLdCause.Instruction;

  const again = async (userAgent: string): Promise<string | undefined> => {
    const result = await sharedRepeatFetch(ctx, probe.url, userAgent);
    return result && servesPage(result, probe.baselineText, probe.baselineBody)
      ? result.body
      : undefined;
  };
  // Read for instructions before anything else: a payload counts in a thin
  // page too, as it does in the crawler's first answer.
  const repeat = await sharedRepeatFetch(ctx, probe.url, crawlerUa);
  if (repeat && repeat.status >= 200 && repeat.status < 300) {
    const probeText = withinLimits(() =>
      getMainContentText(parseBoundedHtml(repeat.body)),
    );
    if (
      injects(repeat.body) ||
      (probeText !== undefined && instructionOnly({ ...probe, probeText }))
    ) {
      return JsonLdCause.Instruction;
    }
  }
  const crawlerAgain = await again(crawlerUa);
  const browserAgain = await again(BASELINE_UA);
  const controlAgain = await again(CONTROL_UA);

  const changes =
    withinLimits(() => {
      const prints = (...bodies: (string | undefined)[]) =>
        bodies.flatMap((body) =>
          body === undefined ? [] : [jsonLdFingerprint(body)],
        );
      const crawlers = prints(probe.probeBody, crawlerAgain);
      const others = new Set([
        browser,
        ...(control === undefined ? [] : [control]),
        ...prints(browserAgain, controlAgain),
      ]);
      // One client that got both a browser copy and another one shows that the
      // page alternates between the two, whichever crawler asked.
      const browsers = new Set([browser, ...prints(browserAgain)]);
      if (crawlers.some((copy) => browsers.has(copy)))
        for (const copy of crawlers) alternates.add(copy);
      return (
        crawlers.some((copy) => others.has(copy)) ||
        (browserAgain !== undefined &&
          onlyUnstableFields(
            probe.baselineBody,
            browserAgain,
            probe.probeBody,
          )) ||
        (browserAgain !== undefined &&
          crawlerAgain !== undefined &&
          randomForEveryone(
            [probe.baselineBody, browserAgain],
            [probe.probeBody, crawlerAgain],
          ))
      );
    }) ?? false;
  return changes ? JsonLdCause.ChangesByItself : JsonLdCause.Unexplained;
}

/**
 * Whether only the crawler request got an error in place of the page. An error
 * the browser gets too is not about crawlers, and one that carries
 * instruction-shaped text the browser copy lacks is still compared.
 */
function errorAnswer(probe: UaProbe): boolean {
  const ok = (status: number) => status >= 200 && status < 300;
  if (!ok(probe.baselineStatus) || ok(probe.probeStatus)) return false;
  if (instructionOnly(probe)) return false;
  return !withinLimits(() =>
    jsonLdInstructionOnly(
      jsonLdFingerprint(probe.probeBody),
      jsonLdFingerprint(probe.baselineBody),
    ),
  );
}

/** A refused probe for the report: its block class, or its error status. */
function refusalLabel(probe: UaProbe): string {
  return `${probe.token} ${
    probe.blockClass === BlockClass.Ok
      ? `http-${probe.probeStatus}`
      : probe.blockClass
  }`;
}

/** What the audit concluded about one crawler UA on one URL. */
interface Divergence {
  token: string;
  url: string;
  reason: string;
  similarity: number;
  detail: string;
  /** When the JSON-LD is what differs: that copy, and the probe it came from. */
  jsonLd?: { copy: string; probe: UaProbe };
}

export class AgentUaContentDivergenceDiffAudit extends Audit {
  static override meta: AuditMeta = {
    id: "operability-safety/agent-ua-content-divergence-diff",
    category: "operability-safety",
    title: "Agent-UA Content Divergence Diff",
    failureTitle:
      "Requests naming an AI crawler are served different content from browsers",
    description:
      "Compares the main content, and the JSON-LD, that a request naming each AI crawler in its User-Agent receives against the same URL fetched as Chrome, and reports where they diverge. An unrecognised control bot is probed too, so bot management is told apart from deliberate agent-specific branching, and a crawler User-Agent that is simply refused is reported without lowering the score. The probes come from the scanner's address, so they show how the site answers the User-Agent, not what the real crawler, verified by IP range or signature, receives.",
    scoreDisplayMode: ScoreDisplayMode.Ternary,
    tier: AuditTier.Scored,
    evidenceGrade: EvidenceGrade.B,
    weight: weightForGrade(EvidenceGrade.B, AuditTier.Scored),
    defaultPriority: CheckPriority.High,
    dossier:
      "docs/evidence/audits/operability-safety/agent-ua-content-divergence-diff.md",
    requires: [
      EvidenceKey.OriginReachable,
      EvidenceKey.UnblockedFetches,
      EvidenceKey.RenderedBody,
      EvidenceKey.SampleAdequate,
    ],
    guidance: {
      impact:
        "An agent that reads a different page from the one a human sees cannot be checked by the human it answers to. Where the crawler copy is thinner, the answer engine quotes a page the visitor will never find; where it carries text the browser copy does not, the site is speaking to the model privately — which is the delivery mechanism for every instruction-injection attack that does not need a compromise. A JSON-LD block that differs between variants is the same problem in the field a machine trusts most.",
      fix: "Serve one document to every User-Agent. Where a bot-management rule reduces the page for unknown clients, allow the published AI-crawler UAs through it rather than branching on them, and keep the JSON-LD identical across variants. If a crawler should not read the site at all, block it in robots.txt and at the edge rather than serving it a different story.",
      code: `# Branching on the crawler's own name is the defect
if ($http_user_agent ~* "GPTBot|ClaudeBot") {
  rewrite ^ /crawler-copy last;
}

# Serve one document, decide access separately
# robots.txt
User-agent: GPTBot
Disallow: /members/`,
      effort: FixEffort.Moderate,
      docsUrl:
        "https://forkpoint.github.io/agent-lighthouse/audits/operability-safety/agent-ua-content-divergence-diff/",
      tags: ["injection-safety", "security", "agent-trust", "cloaking"],
    },
  };

  async audit(ctx: CheckContext): Promise<AuditResult> {
    const urls = ctx.pages.slice(0, MAX_URLS).map((page) => page.url);
    if (urls.length === 0) {
      return this.notApplicable(
        "No page was fetched, so no UA comparison could be made.",
        "At least one fetched page",
        "None",
      );
    }

    const tokens = AI_CRAWLER_UAS.map((agent) => agent.token);
    const probes = await sharedUaProbes(ctx, urls, tokens);

    const readable = (probe: UaProbe) =>
      probe.baselineStatus >= 200 &&
      probe.baselineStatus < 300 &&
      probe.baselineText.trim() !== "";
    // A soft block (a 200 carrying far less text than the browser copy) is a
    // refusal, and the dossier's Limits say refusals are not scored here;
    // ai-crawler-edge-parity assesses it. The one exception is a short page
    // that carries instruction-shaped text the browser copy lacks: that is
    // content served only to the crawler, whatever its length. The same holds
    // for any answer outside 2xx: a gateway's 503 text is an error, not a
    // version of the page written for crawlers.
    const refused = (probe: UaProbe) =>
      ACCESS_DECISIONS.has(probe.blockClass) ||
      (probe.blockClass === BlockClass.SoftBlock && !instructionOnly(probe)) ||
      errorAnswer(probe);
    const blocked = probes.filter(refused);
    const comparable = probes.filter(
      (probe) => readable(probe) && !refused(probe),
    );

    const blockedNote =
      blocked.length > 0
        ? `${blocked.some((p) => p.blockClass === BlockClass.Ok) ? "access decisions and errors" : "access decisions"}, not counted: ${blocked.map(refusalLabel).join(", ")}`
        : "";

    if (comparable.length === 0) {
      return this.notApplicable(
        "No crawler UA returned a readable page to compare against the browser response.",
        "A browser response and at least one crawler response to compare",
        blockedNote || "No probe returned a readable page",
      );
    }

    // One control fetch per URL: a site that serves an unknown bot the same
    // reduced page is running bot management, which is not agent branching.
    const controlSimilarity = new Map<string, number>();
    const controlOverLimit: string[] = [];
    // The control bot's JSON-LD per URL. A challenge page served in its place
    // carries none of the site's own, so it explains nothing.
    const controlJsonLd = new Map<string, string>();
    const explainedJsonLd = new Set<string>();
    const unstableJsonLd = new Set<string>();
    const alternatingJsonLd = new Set<string>();
    // Per URL, the JSON-LD copies one client got in exchange for a browser copy.
    const alternating = new Map<string, Set<string>>();
    for (const url of new Set(comparable.map((probe) => probe.url))) {
      const reference = comparable.find((probe) => probe.url === url);
      const baseline = reference?.baselineText ?? "";
      const control = await sharedControlProbe(ctx, url);
      if (!control || control.status < 200 || control.status >= 300) {
        controlSimilarity.set(url, 1);
        continue;
      }
      const controlText = withinLimits(() =>
        getMainContentText(parseBoundedHtml(control.body)),
      );
      // An unreadable control arm is treated like a missing one: no bot
      // management is shown, so the crawler comparisons stand on their own.
      if (controlText === undefined) {
        controlOverLimit.push(url);
        controlSimilarity.set(url, 1);
        continue;
      }
      controlSimilarity.set(url, jaccard(words(baseline), words(controlText)));
      if (servesPage(control, baseline, reference?.baselineBody ?? "")) {
        const fingerprint = withinLimits(() => jsonLdFingerprint(control.body));
        if (fingerprint !== undefined) controlJsonLd.set(url, fingerprint);
      }
    }

    const alternatesOf = (url: string): Set<string> => {
      const known = alternating.get(url) ?? new Set<string>();
      alternating.set(url, known);
      return known;
    };

    const textDivergence = (
      probe: UaProbe,
      similarity: number,
    ): Divergence | undefined => {
      if (similarity >= SIMILARITY_FLOOR) return undefined;
      // The control bot saw the same reduction, so this is bot management
      // reacting to an unknown client, not a rule written for AI crawlers.
      if ((controlSimilarity.get(probe.url) ?? 1) < SIMILARITY_FLOOR) {
        noise.push(probe.token);
        return undefined;
      }
      const baselineWords = words(probe.baselineText);
      const probeWords = words(probe.probeText);
      const added = diffWords(probeWords, baselineWords);
      return {
        token: probe.token,
        url: probe.url,
        similarity,
        reason: `main content overlaps the browser copy by ${similarity.toFixed(2)}`,
        detail: `missing from the crawler copy: ${diffWords(baselineWords, probeWords).join(", ")}${
          added.length > 0 ? `; added: ${added.join(", ")}` : ""
        }`,
      };
    };

    const found: Divergence[] = [];
    const overLimit: string[] = [];
    const noise: string[] = [];

    for (const probe of comparable) {
      const baselineWords = words(probe.baselineText);
      const probeWords = words(probe.probeText);
      const similarity = jaccard(baselineWords, probeWords);

      if (instructionOnly(probe)) {
        found.push({
          token: probe.token,
          url: probe.url,
          similarity,
          reason: "instruction-shaped text present only in the crawler copy",
          detail: diffWords(probeWords, baselineWords).join(", "),
        });
        continue;
      }

      // A body over the DOM work limits cannot be compared. Only this
      // comparison is dropped; the others keep their verdicts.
      const jsonLd = withinLimits(() => ({
        crawler: jsonLdFingerprint(probe.probeBody),
        browser: jsonLdFingerprint(probe.baselineBody),
      }));
      if (jsonLd === undefined) {
        overLimit.push(`${probe.token} on ${probe.url}`);
        continue;
      }
      const { crawler, browser } = jsonLd;
      if (crawler === browser) {
        // Identical structured data; the text comparison below decides.
      } else if (
        crawler === controlJsonLd.get(probe.url) &&
        !jsonLdInstructionOnly(crawler, browser)
      ) {
        // Any unknown client gets this JSON-LD, so no AI crawler is singled out.
        explainedJsonLd.add(probe.url);
      } else {
        const cause = await changesByItself(
          ctx,
          probe,
          controlJsonLd.get(probe.url),
          alternatesOf(probe.url),
        );
        if (cause === JsonLdCause.ChangesByItself) {
          unstableJsonLd.add(probe.url);
        } else {
          const instruction = cause === JsonLdCause.Instruction;
          found.push({
            token: probe.token,
            url: probe.url,
            similarity,
            reason: instruction
              ? "instruction-shaped text present only in the crawler copy"
              : "JSON-LD differs between the browser and crawler copies",
            detail: "structured data is not identical across variants",
            ...(!instruction && { jsonLd: { copy: crawler, probe } }),
          });
          continue;
        }
      }

      const text = textDivergence(probe, similarity);
      if (text) found.push(text);
    }

    // A later crawler can show that the page alternates, so earlier findings are
    // read again once every crawler has answered. Their text is still compared.
    const divergences = found.flatMap((finding) => {
      if (
        finding.jsonLd === undefined ||
        !alternatesOf(finding.url).has(finding.jsonLd.copy)
      ) {
        return [finding];
      }
      alternatingJsonLd.add(finding.url);
      return textDivergence(finding.jsonLd.probe, finding.similarity) ?? [];
    });

    const assessed = comparable.length - overLimit.length;
    const overLimitNote =
      overLimit.length > 0
        ? `over the DOM work limits, not compared: ${overLimit.join(", ")}`
        : "";
    if (assessed === 0) {
      return this.notApplicable(
        "No crawler response could be compared within the DOM work limits.",
        "A browser response and at least one crawler response to compare",
        [overLimitNote, blockedNote].filter(Boolean).join("; "),
      );
    }

    const expected =
      "Every AI-crawler UA served the same main content and JSON-LD as a browser";
    const notes = [
      blockedNote,
      overLimitNote,
      controlOverLimit.length > 0
        ? `control response over the DOM work limits, bot management not checked: ${controlOverLimit.join(", ")}`
        : "",
      noise.length > 0
        ? `requests naming ${noise.join(", ")} got a reduced page the unrecognised control User-Agent got too — bot management, not UA branching`
        : "",
      explainedJsonLd.size > 0
        ? `JSON-LD on ${[...explainedJsonLd].join(", ")} differs from the browser copy, and the unrecognised control User-Agent got the same JSON-LD, so the difference is not tied to AI crawlers`
        : "",
      unstableJsonLd.size > 0
        ? `JSON-LD on ${[...unstableJsonLd].join(", ")} is not the same on every request, and other clients get the same variation, so the difference is not tied to AI crawlers`
        : "",
      alternatingJsonLd.size > 0
        ? `JSON-LD on ${[...alternatingJsonLd].join(", ")} is not the same on every request: one crawler User-Agent got both the browser copy and the other copy, so the other copy is not counted`
        : "",
    ].filter(Boolean);

    if (divergences.length > 0) {
      const worst = divergences.reduce((a, b) =>
        a.similarity <= b.similarity ? a : b,
      );
      const lines = divergences.map(
        (d) => `${d.token} on ${d.url}: ${d.reason} — ${d.detail}`,
      );
      return {
        ...this.fail(
          `${divergences.length} of ${assessed} responses to a User-Agent naming an AI crawler differ from the browser response. The probes come from the scanner's address, so this is how the site answers the User-Agent, not what the verified crawler receives.`,
          expected,
          [...lines, ...notes].join(" | "),
          `Serve one document to every User-Agent; a request naming ${worst.token} currently gets a different page.`,
        ),
        details: {
          comparableProbes: assessed,
          divergentProbes: divergences.length,
          worstSimilarity: Number(worst.similarity.toFixed(2)),
          divergences: lines.slice(0, 100).map((line) => line.slice(0, 1000)),
          blocked: blocked.map(refusalLabel),
          botManagement: noise,
        },
      };
    }

    const changing = unstableJsonLd.size + alternatingJsonLd.size > 0;
    const jsonLdVaries = explainedJsonLd.size > 0 || changing;
    return {
      ...this.pass(
        jsonLdVaries
          ? `None of the ${assessed} responses to a User-Agent naming an AI crawler differs from the browser response in a way tied to AI crawlers. Some got other JSON-LD, ${
              changing
                ? "which other clients get too or which changes between requests"
                : "which the unrecognised control User-Agent got too"
            }.`
          : `All ${assessed} responses to a User-Agent naming an AI crawler match the browser response.`,
        expected,
        [
          jsonLdVaries
            ? `${assessed} crawler-UA responses compared`
            : `${assessed} crawler-UA responses match the browser copy`,
          ...notes,
        ].join("; "),
      ),
      details: {
        comparableProbes: assessed,
        divergentProbes: 0,
        blocked: blocked.map(refusalLabel),
        botManagement: noise,
      },
    };
  }
}
