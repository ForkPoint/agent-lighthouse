import { describe, it, expect } from "vitest";
import { LlmsTxtLinkDescriptionsAudit } from "./llms-txt-link-descriptions";
import { mockCheckContext, mockFetchResult } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

describe("LlmsTxtLinkDescriptionsAudit", () => {
  const audit = new LlmsTxtLinkDescriptionsAudit();

  it("passes when all links include descriptions", () => {
    const body =
      "# Site\n\n## Pages\n" +
      "- [Home](https://example.com/): Main landing page\n" +
      "- [About](https://example.com/about): Company information";
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(body, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("include descriptions");
  });

  it("reports when only some links have descriptions", () => {
    const body =
      "# Site\n\n## Pages\n" +
      "- [Home](https://example.com/): Main landing page\n" +
      "- [About](https://example.com/about)";
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(body, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("1/2 links have descriptions");
  });

  it("reports, without failing, when fewer than half the links have descriptions", () => {
    const body =
      "# Site\n\n## Pages\n" +
      "- [A](https://example.com/a): Described page\n" +
      "- [B](https://example.com/b)\n" +
      "- [C](https://example.com/c)";
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(body, 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("1/3 links have descriptions");
  });

  it("reports an llms.txt with no markdown links", () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult("# Site\n\n> Summary only, no links.", 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("no markdown links");
  });

  it("is not applicable when llms.txt is missing", () => {
    const ctx = mockCheckContext([], {});
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No llms.txt");
  });

  it("is not applicable when /llms.txt redirects to the homepage", () => {
    const home = mockFetchResult(
      '<!DOCTYPE html>\n<html lang="fr"><body><a href="/a">A</a></body></html>',
      200,
      "text/html",
    );
    home.url = "https://example.com/llms.txt";
    home.finalUrl = "https://example.com/";
    const result = audit.audit(mockCheckContext([], { "/llms.txt": home }));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe(
      "HTTP 200 with an HTML page, redirected to https://example.com/, not the file",
    );
  });
  describe("edge cases", () => {
    const ctxWith = (body: string, status = 200) =>
      mockCheckContext([], { "/llms.txt": mockFetchResult(body, status) });

    it("is not applicable on a non-200 status", () => {
      const result = audit.audit(
        ctxWith("- [A](https://example.test/a): x", 500),
      );
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.found).toBe("HTTP 500");
    });

    it("reports no links on an empty 200 body", () => {
      const result = audit.audit(ctxWith(""));
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toBe("No links found");
    });

    it("counts a repeated URL once", () => {
      const result = audit.audit(
        ctxWith(
          "# S\n- [A](https://example.test/a): one\n- [A again](https://example.test/a)",
        ),
      );
      expect(result.found).toBe("1/1 have descriptions");
    });

    it("does not read a note on the next line as the description", () => {
      const result = audit.audit(
        ctxWith("# S\n- [A](https://example.test/a):\n  described below"),
      );
      expect(result.found).toBe("0/1 have descriptions");
    });

    it("counts a bare-URL bullet with a separator-led description", () => {
      const result = audit.audit(
        ctxWith("# S\n- **Docs**: https://example.test/docs — the guides"),
      );
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toBe("1/1 have descriptions");
    });

    it("does not throw on a large hostile body of unclosed brackets", () => {
      const body = "[".repeat(200_000) + "](" + "(".repeat(200_000);
      expect(() => audit.audit(ctxWith(body))).not.toThrow();
    });

    it("names the count of a large described list", () => {
      const body = Array.from(
        { length: 5000 },
        (_, i) => `- [P${i}](https://example.test/p${i}): page ${i}`,
      ).join("\n");
      const result = audit.audit(ctxWith(`# S\n${body}`));
      expect(result.message).toBe("All 5000 links include descriptions.");
    });
  });
});

describe("LlmsTxtLinkDescriptionsAudit — relative links", () => {
  const audit = new LlmsTxtLinkDescriptionsAudit();
  const run = (body: string) =>
    audit.audit(
      mockCheckContext([], { "/llms.txt": mockFetchResult(body, 200) }),
    );

  it("counts relative links and their descriptions", () => {
    const result = run(
      "# Site\n\n## Pages\n- [Home](/): Main page\n- [Docs](/docs.md): Guides",
    );
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toBe("All 2 links include descriptions.");
  });

  it("counts a relative link without a description", () => {
    const result = run(
      "# Site\n\n- [Home](/): Main page\n- [Docs](docs/index.md)",
    );
    expect(result.found).toBe("1/2 have descriptions");
  });
});
