import { describe, it, expect, vi } from "vitest";
import { MarkdownAlternateAudit } from "./markdown-alternate";
import {
  mockCheckContext,
  mockPageContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import type { CheckContext } from "#core/check-context";
import { AuditResultSchema } from "#core/schemas";
import type { FetchOptions, FetchResult } from "#core/fetcher";
import {
  AuditTier,
  CheckPriority,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
  HttpMethod,
} from "#core/types";

vi.mock("#core/fetcher", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#core/fetcher")>();
  return {
    ...actual,
    isSafeUrl: async (url: string) => {
      try {
        const { protocol, hostname } = new URL(url);
        if (protocol !== "http:" && protocol !== "https:") return false;
        return !/^(localhost$|127\.|\[?::1\]?$|10\.|192\.168\.)/.test(hostname);
      } catch {
        return false;
      }
    },
  };
});

const SECTIONS = [
  [
    "Boiling time",
    "The copper kettle reaches a rolling boil in about three minutes on gas.",
  ],
  [
    "Descaling",
    "Fill the kettle with equal parts water and white vinegar, then leave it overnight.",
  ],
  [
    "Warranty",
    "Every kettle carries a two year warranty covering the element and the handle.",
  ],
] as const;

const HTML = `<html><head><title>Kettles</title></head><body><main><h1>Kettles</h1>${SECTIONS.map(
  ([heading, prose]) => `<h2>${heading}</h2><p>${prose} ${prose}</p>`,
).join("")}</main></body></html>`;

const FAITHFUL_MD = `# Kettles\n\n${SECTIONS.map(
  ([heading, prose]) => `## ${heading}\n\n${prose} ${prose}\n`,
).join("\n")}`;

/** A site whose markdown alternate answers on `url + '.md'`. */
function site(
  markdown: string | null,
  opts: {
    contentType?: string;
    head?: string;
    headers?: Record<string, string>;
  } = {},
): { ctx: CheckContext; calls: () => FetchOptions[] } {
  const calls: FetchOptions[] = [];
  const html = opts.head
    ? HTML.replace("</head>", `${opts.head}</head>`)
    : HTML;
  const ctx = mockCheckContext([
    mockPageContext("https://example.com/kettles", html, 1),
  ]);
  if (opts.headers)
    Object.assign(ctx.pages[0]!.fetchResult.headers, opts.headers);
  ctx.fetch = async (options: FetchOptions): Promise<FetchResult> => {
    calls.push(options);
    const wantsMarkdown =
      options.url.endsWith(".md") ||
      (options.acceptHeader ?? "").includes("text/markdown");
    if (markdown !== null && wantsMarkdown) {
      return mockFetchResult(
        markdown,
        200,
        opts.contentType ?? "text/markdown",
      );
    }
    return mockFetchResult("", 404);
  };
  return { ctx, calls: () => calls };
}

describe("MarkdownAlternateAudit", () => {
  const audit = new MarkdownAlternateAudit();

  // The contradiction sweep reversed this. The grade-A evidence documents
  // consumption when an alternate is served; no cited source measures a cost to
  // a site that serves none, so absence leaves the scored population.
  it("reports na when the site serves no markdown alternate", async () => {
    const { ctx } = site(null);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("interactive coding agents");
    expect(result.details?.["route"]).toBe("none");
    expect(result.details?.["declared"]).toBeUndefined();
  });

  it("reports na when no page was fetched", async () => {
    expect((await audit.audit(mockCheckContext([]))).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("ignores a 200 response that carries no markdown", async () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/kettles", HTML, 1),
    ]);
    ctx.fetch = async () => mockFetchResult("Not Found", 200, "text/plain");
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.details?.["route"]).toBe("none");
  });

  it("ignores the HTML page answering on the .md URL", async () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/kettles", HTML, 1),
    ]);
    ctx.fetch = async () => mockFetchResult(HTML, 200, "text/markdown");
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.NotApplicable);
  });

  it("passes on a declared link whose document resolves as markdown", async () => {
    const { ctx } = site(FAITHFUL_MD, {
      head: '<link rel="alternate" type="text/markdown" href="/kettles.md">',
    });
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("declared link");
  });

  it("passes a faithful alternate served as text/markdown", async () => {
    const { ctx } = site(FAITHFUL_MD);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("accepts a charset parameter on the content type", async () => {
    const { ctx } = site(FAITHFUL_MD, {
      contentType: "text/markdown; charset=utf-8",
    });
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
  });

  it("fails an alternate served as text/plain or text/html", async () => {
    for (const contentType of ["text/plain", "text/html"]) {
      const { ctx } = site(FAITHFUL_MD, { contentType });
      const result = await audit.audit(ctx);
      expect(result.status, contentType).toBe(CheckStatus.Fail);
      expect(result.found).toContain("text/markdown");
    }
  });

  it("fails an alternate that is missing half the headings, and names them", async () => {
    const { ctx } = site(`# Kettles\n\n## Boiling time\n\n${SECTIONS[0][1]}\n`);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("Descaling");
  });

  it("reports the token saving in absolute and relative terms", async () => {
    const { ctx } = site(FAITHFUL_MD);
    const result = await audit.audit(ctx);
    expect(Number(result.details?.["htmlTokens"])).toBeGreaterThan(
      Number(result.details?.["markdownTokens"]),
    );
    expect(result.found).toMatch(/\d+% fewer tokens/);
  });

  it("reports MDX component tags separately without breaking fidelity", async () => {
    const { ctx } = site(`${FAITHFUL_MD}\n<KettleCard sku="A1" />\n`);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.score).toBe(0.5);
    expect(result.found).toContain("KettleCard");
  });

  // The audit used to read raw markdown, so a page documenting its own JSX was
  // reported as having unresolved components — the alternate was faithful and
  // the quoted tag was the content.
  it("does not read a component tag out of a code fence or an inline span", async () => {
    const { ctx } = site(
      `${FAITHFUL_MD}\nUse \`<KettleCard />\` here.\n\n\`\`\`jsx\n<Boiler sku="A1" />\n\`\`\`\n`,
    );
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).not.toContain("KettleCard");
    expect(result.found).not.toContain("Boiler");
  });

  it("finds an alternate declared by a link element", async () => {
    const { ctx, calls } = site(FAITHFUL_MD, {
      head: '<link rel="alternate" type="text/markdown" href="/kettles.md">',
    });
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
    expect(calls()[0]?.url).toBe("https://example.com/kettles.md");
  });

  it("finds an alternate declared by a Link response header", async () => {
    const { ctx } = site(FAITHFUL_MD, {
      headers: { link: '</kettles.md>; rel="alternate"; type="text/markdown"' },
    });
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
  });

  it("sends at most three probes, all GET and all same-origin", async () => {
    const { ctx, calls } = site(null);
    await audit.audit(ctx);
    expect(calls().length).toBeLessThanOrEqual(3);
    for (const call of calls()) {
      expect(call.method ?? HttpMethod.Get).toBe("GET");
      expect(new URL(call.url).origin).toBe("https://example.com");
    }
  });

  // The grade survives the population gate: the scored set is now only sites
  // that actually serve an alternate, which is the set the grade-A evidence
  // covers. The ternary display mode carries the unresolved-component warn band.
  it("keeps the grade-A registration of the audit it extended", () => {
    const { meta } = MarkdownAlternateAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.A);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.weight).toBeCloseTo(1);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Ternary);
    expect(meta.defaultPriority).toBe(CheckPriority.Medium);
  });
  // The link relation is a grade-C signal with one single-sourced consumer, so
  // it may never decide a scored outcome on its own — in either direction.
  it("reports na when a declared alternate does not resolve, and names it", async () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/kettles",
        HTML.replace(
          "</head>",
          '<link rel="alternate" type="text/markdown" href="/kettles.md"></head>',
        ),
        1,
      ),
    ]);
    ctx.fetch = async () => mockFetchResult("", 404);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("404");
    expect(result.details?.["declared"]).toBe("https://example.com/kettles.md");
    expect(result.details?.["verified"]).toBe(false);
  });

  it("never passes on the strength of a declaration alone", async () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/kettles",
        HTML.replace(
          "</head>",
          '<link rel="alternate" type="text/markdown" href="/kettles.md"></head>',
        ),
        1,
      ),
    ]);
    ctx.fetch = async () => mockFetchResult("", 200, "text/html");
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.details?.["route"]).toBe("none");
    expect(result.details?.["verified"]).toBe(false);
  });

  // developers.cloudflare.com declares one site-wide index.md from every page.
  // Scoring that document against the page being scanned would fail a site for
  // the alternate it actually serves.
  it("prefers the .md URL over a stale site-wide declared link", async () => {
    const calls: FetchOptions[] = [];
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/kettles",
        HTML.replace(
          "</head>",
          '<link rel="alternate" type="text/markdown" href="/docs/index.md"></head>',
        ),
        1,
      ),
    ]);
    ctx.fetch = async (options: FetchOptions) => {
      calls.push(options);
      if (options.url === "https://example.com/docs/index.md") {
        return mockFetchResult(
          "# Documentation\n\nStart here.\n",
          200,
          "text/markdown",
        );
      }
      if (options.url === "https://example.com/kettles.md") {
        return mockFetchResult(FAITHFUL_MD, 200, "text/markdown");
      }
      return mockFetchResult("", 404);
    };
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["route"]).toBe('url + ".md"');
    expect(calls.map((call) => call.url)).toContain(
      "https://example.com/docs/index.md",
    );
  });

  it("probes the page that declares an alternate, not the first page", async () => {
    const calls: FetchOptions[] = [];
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", HTML, 0),
      mockPageContext(
        "https://example.com/kettles",
        HTML.replace(
          "</head>",
          '<link rel="alternate" type="text/markdown" href="/kettles.md"></head>',
        ),
        1,
      ),
    ]);
    ctx.fetch = async (options: FetchOptions) => {
      calls.push(options);
      return options.url === "https://example.com/kettles.md"
        ? mockFetchResult(FAITHFUL_MD, 200, "text/markdown")
        : mockFetchResult("", 404);
    };
    expect((await audit.audit(ctx)).status).toBe(CheckStatus.Pass);
    expect(calls[0]?.url).toBe("https://example.com/kettles.md");
  });

  it("prefers a non-homepage when no page declares an alternate", async () => {
    const calls: FetchOptions[] = [];
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/", HTML, 0),
      mockPageContext("https://example.com/kettles", HTML, 1),
    ]);
    ctx.fetch = async (options: FetchOptions) => {
      calls.push(options);
      return mockFetchResult("", 404);
    };
    await audit.audit(ctx);
    expect(calls[0]?.url).toBe("https://example.com/kettles.md");
  });

  it("passes an alternate that is served but not declared", async () => {
    const { ctx } = site(FAITHFUL_MD);
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["route"]).toBe('url + ".md"');
  });
});

describe("MarkdownAlternateAudit boundaries and hostile responses", () => {
  const audit = new MarkdownAlternateAudit();
  const TOPICS = Array.from({ length: 10 }, (_, i) => `Topic number ${i}`);
  const sentence = (i: number) =>
    `Section ${i} explains the kettle behaviour in plain words for every reader here.`;
  const PAGE = `<html><head><title>Kettles</title></head><body><main>${TOPICS.map(
    (t, i) => `<h2>${t}</h2><p>${sentence(i)}</p>`,
  ).join("")}</main></body></html>`;
  const markdownKeeping = (headings: number) =>
    TOPICS.map(
      (t, i) => `${i < headings ? `## ${t}` : `**${t}**`}\n\n${sentence(i)}\n`,
    ).join("\n");

  function respond(
    responder: (options: FetchOptions) => FetchResult,
    html = PAGE,
    head = "",
  ): { ctx: CheckContext; calls: FetchOptions[] } {
    const calls: FetchOptions[] = [];
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.test/kettles",
        head ? html.replace("</head>", `${head}</head>`) : html,
        1,
      ),
    ]);
    ctx.fetch = async (options: FetchOptions) => {
      calls.push(options);
      return responder(options);
    };
    return { ctx, calls };
  }
  const onMd = (body: string, status = 200, type = "text/markdown") =>
    respond((o) =>
      o.url.endsWith(".md")
        ? mockFetchResult(body, status, type)
        : mockFetchResult("", 404),
    );

  it("keeps a document at exactly 90% heading recall and fails one at 80%", async () => {
    const at90 = await audit.audit(onMd(markdownKeeping(9)).ctx);
    expect(at90.status).toBe(CheckStatus.Pass);
    expect(at90.details?.["headingRecall"]).toBe(0.9);
    const at80 = await audit.audit(onMd(markdownKeeping(8)).ctx);
    expect(at80.status).toBe(CheckStatus.Fail);
    expect(at80.message).toContain("drifted");
    expect(at80.message).toContain("80% of its headings");
    expect(AuditResultSchema.safeParse(at90).success).toBe(true);
    expect(AuditResultSchema.safeParse(at80).success).toBe(true);
  });

  it("fails on prose recall below 90% even with every heading kept", async () => {
    const md = TOPICS.map(
      (t, i) => `## ${t}\n\n${i < 5 ? sentence(i) : "Different words."}\n`,
    ).join("\n");
    const result = await audit.audit(onMd(md).ctx);
    expect(result.status).toBe(CheckStatus.Fail);
    expect(Number(result.details?.["shingleRecall"])).toBeLessThan(0.9);
  });

  it("still passes a faithful alternate that costs more tokens than the HTML", async () => {
    const padded = `${markdownKeeping(10)}\n${"extra padding words ".repeat(3000)}`;
    const result = await audit.audit(onMd(padded).ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(Number(result.details?.["tokenSaving"])).toBeLessThan(0);
  });

  // The saving is reported, never scored. A costlier alternate must not be
  // reported as "-N% fewer tokens".
  it("reports a costlier alternate as more tokens, not negative fewer", async () => {
    const padded = `${markdownKeeping(10)}\n${"extra padding words ".repeat(3000)}`;
    const result = await audit.audit(onMd(padded).ctx);
    const text = `${result.message ?? ""} ${result.found ?? ""} ${result.displayValue ?? ""}`;
    expect(text).not.toMatch(/-\d+% fewer/);
    expect(text).toMatch(/\d+% more tokens/);
    expect(result.message ?? "").not.toContain("costs");
  });

  it("does not promise a cheaper alternate in its title or description", () => {
    const { meta } = MarkdownAlternateAudit;
    expect(meta.title).not.toMatch(/cheaper/i);
    expect(meta.description).not.toContain("costs fewer tokens");
  });

  it("warns on unresolved component tags and parses through the schema", async () => {
    const result = await audit.audit(
      onMd(`${markdownKeeping(10)}\n<Callout type="info" />\n<Tabs>x</Tabs>\n`)
        .ctx,
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("2 unresolved component tag(s)");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it.each([
    [500, "text/markdown"],
    [301, "text/markdown"],
    [403, "text/markdown"],
  ])("ignores a %i response", async (status, type) => {
    const result = await audit.audit(
      onMd(markdownKeeping(10), status, type).ctx,
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("ignores an empty or whitespace-only 200", async () => {
    expect((await audit.audit(onMd("   \n ").ctx)).status).toBe(
      CheckStatus.NotApplicable,
    );
  });

  it("does not probe a declared link to a private address", async () => {
    const { ctx, calls } = respond(
      () => mockFetchResult("", 404),
      PAGE,
      '<link rel="alternate" type="text/markdown" href="http://127.0.0.1/secret.md">',
    );
    const result = await audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(calls.some((c) => c.url.includes("127.0.0.1"))).toBe(false);
    expect(result.details?.["declared"]).toBe("http://127.0.0.1/secret.md");
  });

  it("does not throw on a fetch that rejects", async () => {
    const { ctx } = respond(() => {
      throw new Error("socket hang up");
    });
    await expect(audit.audit(ctx)).resolves.toBeDefined();
  });

  it("does not throw on huge or binary-looking markdown", async () => {
    const huge = `# Kettles\n\n${"word ".repeat(200000)}`;
    await expect(audit.audit(onMd(huge).ctx)).resolves.toBeDefined();
    const junk = "# \u0000\uFFFD\uD800 heading\n\n```\nunclosed fence";
    await expect(audit.audit(onMd(junk).ctx)).resolves.toBeDefined();
  });
});

describe("an HTML page behind a preamble", () => {
  it("is not a mistyped Markdown alternate", async () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/kettles", HTML, 1),
    ]);
    ctx.fetch = async () =>
      mockFetchResult(
        `<!-- rendered -->\n<!DOCTYPE html>${HTML}\n# not a heading`,
        200,
        "text/html; charset=utf-8",
      );
    const result = await new MarkdownAlternateAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("still reports a mistyped Markdown file that quotes an HTML page", async () => {
    const ctx = mockCheckContext([
      mockPageContext("https://example.com/kettles", HTML, 1),
    ]);
    ctx.fetch = async () =>
      mockFetchResult(
        `${FAITHFUL_MD}\n\n\`\`\`html\n<!DOCTYPE html><html><body></body></html>\n\`\`\``,
        200,
        "text/html",
      );
    const result = await new MarkdownAlternateAudit().audit(ctx);
    expect(result.status).toBe(CheckStatus.Fail);
  });
});
