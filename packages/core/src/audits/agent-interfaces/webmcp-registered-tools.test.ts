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

      it("reads tools out of a provideContext call", () => {
        const result = audit.audit(
          mockCheckContext([
            page(
              script(`${receiver}.modelContext.provideContext({
              tools: [
                { name: 'add_to_cart', description: 'Add an item' },
                { name: 'checkout', description: 'Check out' },
              ],
            });`),
            ),
          ]),
        );
        expect(result.status).toBe(CheckStatus.Pass);
        expect(result.found).toContain("add_to_cart");
        expect(result.found).toContain("checkout");
      });

      it("accepts a bare string first argument to registerTool", () => {
        const result = audit.audit(
          mockCheckContext([
            page(
              script(`${receiver}.modelContext.registerTool("get_status", fn)`),
            ),
          ]),
        );
        expect(result.status).toBe(CheckStatus.Pass);
        expect(result.found).toContain("get_status");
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
});
