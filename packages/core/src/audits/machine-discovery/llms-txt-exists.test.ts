import { describe, it, expect } from "vitest";
import { LlmsTxtExistsAudit } from "./llms-txt-exists";
import {
  mockCheckContext,
  mockPageContext,
  mockFetchResult,
} from "#core/__tests__/test-utils";
import { CheckStatus, NoticeKind } from "#core/types";

const pageWithHead = (head: string) =>
  mockPageContext(
    "https://example.com/",
    `<html><head>${head}</head><body>Home</body></html>`,
  );

describe("LlmsTxtExistsAudit", () => {
  const audit = new LlmsTxtExistsAudit();

  it("passes when llms.txt exists and starts with #", () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult("# My Site\n\n> Intro", 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // The file is an optional community convention with no documented agent
  // consumer, so a site that never claimed to have one has done nothing wrong.
  // Chrome Lighthouse, the only shipping checker of llms.txt, scores a 404
  // `notApplicable` for the same reason.
  it("is not applicable when llms.txt is missing (404)", () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult("", 404),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No llms.txt at the site root");
  });

  // A site that redirects unknown paths to its homepage answers /llms.txt
  // with HTML and HTTP 200. That is no llms.txt, not a malformed one.
  it("is not applicable when /llms.txt answers with an HTML page", () => {
    const home = mockFetchResult(
      '<!DOCTYPE html>\n<html lang="fr"><head><title>Home</title></head><body>Shop</body></html>',
      200,
      "text/html",
    );
    home.url = "https://example.com/llms.txt";
    home.finalUrl = "https://example.com/";
    const result = audit.audit(mockCheckContext([], { "/llms.txt": home }));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain(
      "HTTP 200 with an HTML page, redirected to https://example.com/",
    );
  });

  it("reports, without warning, an llms.txt that lacks an H1 heading", () => {
    const ctx = mockCheckContext([], {
      "/llms.txt": mockFetchResult(
        "Welcome to my site\n\nNo heading here",
        200,
      ),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("does not start with a # heading");
    expect(result.message).toContain("Chrome Lighthouse");
  });

  it("is not applicable when fetch result is completely missing", () => {
    const ctx = mockCheckContext([], {});
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  describe("discovery <link> (absorbed from llms-txt-link, v1 4.11)", () => {
    // The well-known path is the spec's discovery mechanism and the head link
    // has no documented consumer, so its absence never costs a passing site.
    it("still passes when the file exists but no head link points at it", () => {
      const ctx = mockCheckContext([pageWithHead("")], {
        "/llms.txt": mockFetchResult("# My Site", 200),
      });
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("no discovery <link>");
    });

    it("reports the discovery link when one points at llms.txt", () => {
      const ctx = mockCheckContext(
        [
          pageWithHead(
            '<link rel="alternate" type="text/plain" href="/llms.txt" title="LLMs.txt">',
          ),
        ],
        { "/llms.txt": mockFetchResult("# My Site", 200) },
      );
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("discovery <link>");
      expect(result.found).not.toContain("no discovery <link>");
    });

    // Review finding (4.11): the title attribute is optional, so the minimal
    // correct markup failed the v1 audit at priority high.
    it("accepts a link with no title attribute", () => {
      const ctx = mockCheckContext(
        [
          pageWithHead(
            '<link rel="alternate" type="text/plain" href="/llms.txt">',
          ),
        ],
        { "/llms.txt": mockFetchResult("# My Site", 200) },
      );
      expect(audit.audit(ctx).found).toContain("discovery <link>");
    });

    // Review finding (4.11): llms.txt is Markdown; real sites emit
    // text/markdown, a charset parameter, or no type at all.
    it("accepts any content type on the link", () => {
      for (const type of ["text/markdown", "text/plain; charset=utf-8", ""]) {
        const ctx = mockCheckContext(
          [
            pageWithHead(
              `<link rel="alternate" type="${type}" href="/llms.txt">`,
            ),
          ],
          { "/llms.txt": mockFetchResult("# My Site", 200) },
        );
        expect(audit.audit(ctx).found, `type="${type}"`).toContain(
          "discovery <link>",
        );
      }
    });

    // Review finding (4.11): rel === 'alternate' was an exact, case-sensitive
    // compare, and the v2 spec also defines rel="describedby" for llms.txt.
    it('accepts an uppercase or multi-token rel, and rel="describedby"', () => {
      for (const rel of ["Alternate", "alternate stylesheet", "describedby"]) {
        const ctx = mockCheckContext(
          [pageWithHead(`<link rel="${rel}" href="/llms.txt">`)],
          {
            "/llms.txt": mockFetchResult("# My Site", 200),
          },
        );
        expect(audit.audit(ctx).found, `rel="${rel}"`).toContain(
          "discovery <link>",
        );
      }
    });

    // Review finding (4.11): title.includes('llms') matched "LLMs-full.txt", so
    // a site publishing only llms-full.txt passed the llms.txt link audit.
    it("does not accept an llms-full.txt link as the llms.txt link", () => {
      const ctx = mockCheckContext(
        [
          pageWithHead(
            '<link rel="alternate" type="text/plain" href="/llms-full.txt" title="LLMs-full.txt">',
          ),
        ],
        { "/llms.txt": mockFetchResult("# My Site", 200) },
      );
      expect(audit.audit(ctx).found).toContain("no discovery <link>");
    });

    // A site that advertises the file and does not serve it broke a promise it
    // made itself. The dead link is present, so it is a defect to name, not an
    // absence: the check passes with the defect in the message, as every other
    // unconsumed llms.txt defect does, because nothing reads the file.
    it("names a link that points at an llms.txt which is not there", () => {
      const ctx = mockCheckContext(
        [pageWithHead('<link rel="alternate" href="/llms.txt">')],
        {
          "/llms.txt": mockFetchResult("", 404),
        },
      );
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.message).toContain("links to llms.txt");
      expect(result.message).toMatch(/no AI vendor documents reading/i);
    });
  });
  describe("edge cases", () => {
    it("is not applicable on a 500 with no link, naming the status", () => {
      const ctx = mockCheckContext([], {
        "/llms.txt": mockFetchResult("err", 500),
      });
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.found).toContain("HTTP 500");
      expect(result.found).toContain("no discovery <link>");
    });

    it("accepts a heading after leading whitespace and a byte-order mark", () => {
      const ctx = mockCheckContext([], {
        "/llms.txt": mockFetchResult("\uFEFF\n\n  # Site\n", 200),
      });
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.message).toContain("starts with a # heading");
    });

    it("names the missing heading on an empty 200 body", () => {
      const ctx = mockCheckContext([], {
        "/llms.txt": mockFetchResult("", 200),
      });
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.message).toContain("does not start with a # heading");
    });

    it("quotes at most 40 characters of a body without a heading", () => {
      const ctx = mockCheckContext([], {
        "/llms.txt": mockFetchResult("y".repeat(2_000_000), 200),
      });
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain(`"${"y".repeat(40)}..."`);
      expect(result.found).not.toContain("y".repeat(41));
    });

    it("ignores a link whose rel is not a discovery relation", () => {
      const ctx = mockCheckContext(
        [pageWithHead('<link rel="stylesheet" href="/llms.txt">')],
        { "/llms.txt": mockFetchResult("", 404) },
      );
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.NotApplicable);
      expect(result.found).toContain("no discovery <link>");
    });

    it("skips an unparseable href without throwing", () => {
      const ctx = mockCheckContext(
        [pageWithHead('<link rel="alternate" href="http://[::1">')],
        { "/llms.txt": mockFetchResult("# Site", 200) },
      );
      const result = audit.audit(ctx);
      expect(result.status).toBe(CheckStatus.Pass);
      expect(result.found).toContain("no discovery <link>");
    });

    it("matches a cross-origin absolute link by its pathname", () => {
      const ctx = mockCheckContext(
        [
          pageWithHead(
            '<link rel="alternate" href="https://cdn.example.test/LLMS.TXT">',
          ),
        ],
        { "/llms.txt": mockFetchResult("# Site", 200) },
      );
      expect(audit.audit(ctx).found).toContain(
        "discovery <link> → https://cdn.example.test/LLMS.TXT",
      );
    });

    it("carries the unconsumed notice and weight 0", () => {
      expect(LlmsTxtExistsAudit.meta.weight).toBe(0);
      expect(LlmsTxtExistsAudit.meta.deprecated?.kind).toBe(
        NoticeKind.Unconsumed,
      );
    });
  });
});
