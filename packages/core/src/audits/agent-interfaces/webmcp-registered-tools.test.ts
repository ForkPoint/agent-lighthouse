import { describe, it, expect } from "vitest";
import { WebmcpRegisteredToolsAudit } from "./webmcp-registered-tools";
import {
  mockCheckContext,
  mockPageContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import {
  AuditTier,
  CheckPriority,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
} from "#core/types";

const page = (body: string, url = "https://example.com/") =>
  mockPageContext(url, `<html lang="en"><body>${body}</body></html>`);

const script = (js: string) => `<script>${js}</script>`;

describe("WebmcpRegisteredToolsAudit", () => {
  const audit = new WebmcpRegisteredToolsAudit();
  it("attributes a pass to the page with a named registration", () => {
    const registrationUrl = "https://example.com/shop";
    const result = audit.audit(
      mockCheckContext([
        page(script("if (document.modelContext) init();")),
        page(
          script('document.modelContext.registerTool({ name: "search" });'),
          registrationUrl,
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.pageUrl).toBe(registrationUrl);
  });

  it("returns na on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  describe.each(["document", "navigator"])(
    "imperative registration through %s",
    (receiver) => {
      it("passes on a registerTool call and names the tool", () => {
        const result = audit.audit(
          mockCheckContext([
            page(
              script(`${receiver}.modelContext.registerTool({
              name: "search_products",
              description: "Search the catalog",
              inputSchema: { type: "object" },
            });`),
            ),
          ]),
        );
        expect(result.status).toBe(CheckStatus.Pass);
        expect(result.found).toContain("search_products");
      });

      it("warns when a registerTool call lacks a descriptor", () => {
        const result = audit.audit(
          mockCheckContext([
            page(
              script(`${receiver}.modelContext.registerTool("get_status", fn)`),
            ),
          ]),
        );
        expect(result.status).toBe(CheckStatus.Warn);
      });

      it("deduplicates a tool registered on more than one page", () => {
        const js = script(
          `${receiver}.modelContext.registerTool({ name: "search" });`,
        );
        const result = audit.audit(
          mockCheckContext([page(js), page(js, "https://example.com/shop")]),
        );
        expect(result.status).toBe(CheckStatus.Pass);
        expect(result.found).toContain("1 tool");
      });

      it("warns when the API is referenced but no tool name is observable", () => {
        const result = audit.audit(
          mockCheckContext([
            page(script(`if (${receiver}.modelContext) { init(); }`)),
          ]),
        );
        expect(result.status).toBe(CheckStatus.Warn);
        expect(result.message).toContain("modelContext");
      });

      it("ignores a script that never touches the WebMCP context", () => {
        const result = audit.audit(
          mockCheckContext([
            page(script('window.registerTool({ name: "not_webmcp" });')),
          ]),
        );
        expect(result.status).toBe(CheckStatus.NotApplicable);
      });

      it("does not read external script bodies it never fetched", () => {
        const result = audit.audit(
          mockCheckContext([page('<script src="/bundle.js"></script>')]),
        );
        expect(result.status).toBe(CheckStatus.NotApplicable);
        expect(result.message).toContain("cannot execute");
      });
    },
  );

  it("reads direct descriptors from legacy navigator.modelContext.provideContext", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          script(`navigator.modelContext.provideContext({
            "tools": [
              { "name": 'add_to_cart', description: 'Add an item' },
              { name: 'checkout', description: 'Check out' },
              { inputSchema: { name: "schema_only" } },
              dynamicTool,
            ],
            other: { name: "not_a_tool" }
          });`),
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe(
      "2 tools named in inline WebMCP registrations: add_to_cart, checkout",
    );
  });

  it.each([
    'document.modelContext.provideContext({tools:[{name:"legacy_only"}]})',
    'document.modelContext.registerTools([{name:"unknown_method"}])',
    'navigator.modelContext.registerTools([{name:"unknown_method"}])',
  ])(
    "warns on a registration form outside the documented API (%s)",
    (source) => {
      const result = audit.audit(mockCheckContext([page(script(source))]));
      expect(result.status).toBe(CheckStatus.Warn);
    },
  );

  it.each([
    "mydocument.modelContext",
    "$document.modelContext",
    "примерdocument.modelContext",
    "application. document.modelContext",
    "application.window.document.modelContext",
    "document.modelContextFactory",
  ])("ignores an unrelated receiver: %s", (receiver) => {
    const result = audit.audit(
      mockCheckContext([
        page(script(`${receiver}.registerTool({ name: "other" });`)),
      ]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("does not credit unrelated registration calls alongside a feature probe", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          script(`
            if (document.modelContext) {
              registry.registerTool({ name: "unrelated_object" });
              registerTool("unrelated_string", handler);
            }
          `),
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("reads a global-qualified, optional-chained registration", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          script(
            'globalThis.document?.modelContext?.registerTool?.({ name: "owned" });',
          ),
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("owned");
  });

  it.each([
    '// document.modelContext.registerTool({name: "comment"})',
    '/* document.modelContext.registerTool({name: "comment"}) */',
    "const example = 'document.modelContext.registerTool({name:\"quoted\"})';",
    'const template = `document.modelContext.registerTool({name:"template"})`;',
    'const pattern = /document.modelContext.registerTool({name:"regex"})/;',
    'document.modelContext.registerTool({name: "unfinished"',
    'document.modelContext.registerTool({name: "closed"}); const broken =',
  ])("ignores examples and malformed JavaScript (%s)", (source) => {
    const result = audit.audit(mockCheckContext([page(script(source))]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it.each([
    "application/json",
    "application/ld+json",
    "importmap",
    "text/plain",
  ])("ignores modelContext source in %s data blocks", (type) => {
    const result = audit.audit(
      mockCheckContext([
        page(
          `<script type="${type}">document.modelContext.registerTool({name:"inert"})</script>`,
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("observes quoted descriptor keys without reading callbacks or schema properties", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          script(`document.modelContext.registerTool({
            description: "Search the catalog )",
            "name": "tool_search",
            inputSchema: { name: "schema_only" },
            execute() { return { name: "callback_only" }; },
          }, { name: "options_only" });`),
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe(
      "1 tool named in inline WebMCP registrations: tool_search",
    );
  });

  it("warns when only a nested callback or schema names a tool", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          script(`document.modelContext.registerTool({
            inputSchema: { name: "schema_only" },
            execute() { return { name: "callback_only" }; },
          });`),
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("reads minified module scripts with optional calls and comments", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          '<script type="module">import "/module.js";self?.document?.modelContext/*feature*/?.registerTool?.({"name":"module_tool"});</script>',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("module_tool");
  });

  it("reads a grouped optional member called with a descriptor", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          script(
            '(document.modelContext?.registerTool)?.({name:"grouped_call"});',
          ),
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("grouped_call");
  });

  it("ignores an inline script in an inert template", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          '<template><script>document.modelContext.registerTool({name:"inert"});</script></template>',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("reads literal bracket notation and decodes string escapes", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          script(
            String.raw`window["document"]["modelContext"]["registerTool"]({["name"]:` +
              "`static\\u005fbrackets`});",
          ),
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("static_brackets");
  });

  it.each([
    '{name: "old", name: dynamic}',
    '{name: "old", ...override}',
    '{name: "old", [computed]: "maybe"}',
    "{name: `dynamic_${suffix}`}",
  ])(
    "warns when the final descriptor name cannot be read statically (%s)",
    (descriptor) => {
      const result = audit.audit(
        mockCheckContext([
          page(script(`document.modelContext.registerTool(${descriptor});`)),
        ]),
      );
      expect(result.status).toBe(CheckStatus.Warn);
    },
  );

  it("reads the final name after a spread or an earlier name", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          script(
            'document.modelContext.registerTool({name: "old", ...shared, "name": "new"});',
          ),
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe(
      "1 tool named in inline WebMCP registrations: new",
    );
  });

  it("skips oversized and excessively nested scripts without hiding later evidence", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          script(
            `/*${"x".repeat(128 * 1024)}*/ document.modelContext.registerTool({name:"oversized"});`,
          ) +
            script(
              `${"(".repeat(10_000)}document.modelContext.registerTool({name:"nested"})${")".repeat(10_000)}`,
            ) +
            script('document.modelContext.registerTool({name:"observed"});'),
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe(
      "1 tool named in inline WebMCP registrations: observed",
    );
  });

  it("keeps warning attribution on the first real reference", () => {
    const referencePageUrl = "https://example.com/feature";
    const result = audit.audit(
      mockCheckContext([
        page(script('// document.modelContext.registerTool({name:"example"})')),
        page(script("if (document.modelContext) init();"), referencePageUrl),
        page(
          script("document.modelContext.getTools();"),
          "https://example.com/other",
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.pageUrl).toBe(referencePageUrl);
  });

  it("deduplicates a tool observed through current and legacy contexts", () => {
    const result = audit.audit(
      mockCheckContext([
        page(script('document.modelContext.registerTool({ name: "search" });')),
        page(
          script('navigator.modelContext.registerTool({ name: "search" });'),
          "https://example.com/shop",
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("1 tool");
  });

  describe("non-double-counting with webmcp-declarative-forms", () => {
    it("defers to the declarative audit when only declarative forms exist", () => {
      const result = audit.audit(
        mockCheckContext([
          page(
            '<form toolname="search" tooldescription="Search"><input name="q"></form>',
          ),
        ]),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.message).toContain("webmcp-declarative-forms");
    });

    it("still reports imperative tools when declarative forms are also present", () => {
      const result = audit.audit(
        mockCheckContext([
          page(
            '<form toolname="search" tooldescription="Search"><input name="q"></form>' +
              script(
                'navigator.modelContext.registerTool({ name: "checkout" });',
              ),
          ),
        ]),
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("checkout");
    });
  });

  describe("the invented manifest is gone", () => {
    // The whole point of the redeem: /.well-known/webmcp is a private,
    // vendor-versioned format with no spec and no consumer. A site that
    // publishes one must not be credited, and a site that does not must not
    // be failed.
    it("does not pass on a /.well-known/webmcp manifest", () => {
      const result = audit.audit(
        mockCheckContext([page("<p>store</p>")], {
          "/.well-known/webmcp": mockFetchResult(
            JSON.stringify({ tools: [{ name: "searchProducts" }] }),
            200,
            "application/json",
          ),
        }),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
    });

    it("never fails a site for the absence of the manifest", () => {
      const result = audit.audit(
        mockCheckContext([page("<p>store</p>")], {
          "/.well-known/webmcp": mockFetchResult("", 404),
        }),
      );
      expect(result.status).not.toBe(CheckStatus.Fail);
    });

    it("mentions neither the well-known path nor webmcp.link in its guidance", () => {
      const meta = WebmcpRegisteredToolsAudit.meta;
      const copy = JSON.stringify(meta).toLowerCase();
      expect(copy).not.toContain(".well-known/webmcp");
      expect(copy).not.toContain("webmcp.link");
    });
  });

  describe("meta contract", () => {
    const meta = WebmcpRegisteredToolsAudit.meta;

    it("is grade B, experimental, weight 0, informative", () => {
      expect(meta.id).toBe("agent-interfaces/webmcp-registered-tools");
      expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
      expect(meta.tier).toBe(AuditTier.Experimental);
      expect(meta.weight).toBe(0);
      expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
    });

    it("drops the high priority it carried as a hard fail", () => {
      expect(meta.defaultPriority).toBe(CheckPriority.Low);
    });
  });

  // ── evidence and test pass 2026-12-24 ──

  /** A registration padded with a leading comment to exactly `length` chars. */
  const paddedRegistration = (name: string, length: number) => {
    const call = `document.modelContext.registerTool({name:"${name}"});`;
    const pad = length - call.length - 4;
    return `/*${"x".repeat(pad)}*/${call}`;
  };

  it("reads a script of exactly 128 Ki chars and skips one a char longer", () => {
    const at = paddedRegistration("at_limit", 128 * 1024);
    const over = paddedRegistration("over_limit", 128 * 1024 + 1);
    expect(at.length).toBe(128 * 1024);
    const result = audit.audit(
      mockCheckContext([page(script(at) + script(over))]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe(
      "1 tool named in inline WebMCP registrations: at_limit",
    );
  });

  it("stops reading a page after 512 Ki chars of candidate scripts, and resets per page", () => {
    const full = ["a", "b", "c", "d"]
      .map((name) => script(paddedRegistration(name, 128 * 1024)))
      .join("");
    const result = audit.audit(
      mockCheckContext([
        page(full + script('document.modelContext.registerTool({name:"e"});')),
        page(
          script('document.modelContext.registerTool({name:"f"});'),
          "https://example.com/next",
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe(
      "5 tools named in inline WebMCP registrations: a, b, c, d, f",
    );
  });

  it("does not spend the page budget on scripts that never mention modelContext", () => {
    const filler = script(`/*${"x".repeat(128 * 1024 - 4)}*/`).repeat(5);
    const result = audit.audit(
      mockCheckContext([
        page(
          filler + script('document.modelContext.registerTool({name:"late"});'),
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("late");
  });

  it.each([
    ["application/json", CheckStatus.NotApplicable],
    ["text/babel", CheckStatus.NotApplicable],
    ["importmap", CheckStatus.NotApplicable],
    ["TEXT/JAVASCRIPT", CheckStatus.Pass],
    ["module", CheckStatus.Pass],
  ])("treats a script of type %s as %s", (type, want) => {
    const result = audit.audit(
      mockCheckContext([
        page(
          `<script type="${type}">document.modelContext.registerTool({name:"typed"});</script>`,
        ),
      ]),
    );
    expect(result.status).toBe(want);
  });

  it("reads a script identified only by language=javascript", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          '<script language="javascript">document.modelContext.registerTool({name:"lang"});</script>',
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("ignores a registration inside noscript", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          '<noscript><script>document.modelContext.registerTool({name:"inert"});</script></noscript>',
        ),
      ]),
    );
    expect(result.status).not.toBe(CheckStatus.Pass);
  });

  it("is not applicable, without throwing, on a script that does not parse", () => {
    const result = audit.audit(
      mockCheckContext([
        page(script('document.modelContext.registerTool({name:"broken"')),
      ]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("warns on a whitespace-only or non-string tool name", () => {
    for (const name of ['"   "', "42", "null"]) {
      const result = audit.audit(
        mockCheckContext([
          page(script(`document.modelContext.registerTool({name: ${name}});`)),
        ]),
      );
      expect(result.status).toBe(CheckStatus.Warn);
      expect(result.found).toBe(
        "WebMCP modelContext referenced, no tool name observable",
      );
    }
  });

  it("ignores modelContext on a receiver other than document or navigator", () => {
    const result = audit.audit(
      mockCheckContext([
        page(script('app.modelContext.registerTool({name:"other"});')),
      ]),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("does not read provideContext on the current document surface", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          script(
            'document.modelContext.provideContext({tools:[{name:"current"}]});',
          ),
        ),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("reports several tools in plural and keeps first-seen order", () => {
    const result = audit.audit(
      mockCheckContext([
        page(
          script(
            'navigator.modelContext.provideContext({tools:[{name:"b"},{name:"a"}]}); document.modelContext.registerTool({name:"b"});',
          ),
        ),
      ]),
    );
    expect(result.found).toBe(
      "2 tools named in inline WebMCP registrations: b, a",
    );
  });
});
