import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { ContentDepthAudit } from "./content-depth";
import {
  attributableFixture,
  mockCheckContext,
  mockPageContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

const manyWords = Array.from({ length: 350 }, (_, i) => `word${i}`).join(" ");

describe("ContentDepthAudit", () => {
  const audit = new ContentDepthAudit();

  it("passes when all pages exceed 300 words", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body><p>${manyWords}</p></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("1/1");
  });

  it("warns when the homepage is deep but a secondary page is thin", () => {
    const home = mockPageContext(
      "https://example.com",
      `<html><body><p>${manyWords}</p></body></html>`,
    );
    const thin = mockPageContext(
      "https://example.com/x",
      "<html><body><p>Too short here.</p></body></html>",
    );
    const result = audit.audit(mockCheckContext([home, thin]));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Lowest:");
  });

  it("fails when the only page is thin", () => {
    const page = mockPageContext(
      "https://example.com",
      "<html><body><p>Just a few words.</p></body></html>",
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("0/1");
  });

  it("passes when there are no pages (empty ctx.pages)", () => {
    const ctx = mockCheckContext([]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
  });

  const words = (n: number, seed = "word") =>
    Array.from({ length: n }, (_, i) => `${seed}${i}`).join(" ");
  const pageOf = (url: string, n: number) =>
    mockPageContext(url, `<html><body><p>${words(n)}</p></body></html>`);

  // The rule is "more than 300", so 300 itself is thin.
  it("fails at exactly 300 words and passes at 301", () => {
    const at300 = audit.audit(
      mockCheckContext([pageOf("https://example.com", 300)]),
    );
    expect(at300.status).toBe(CheckStatus.Fail);
    expect(at300.message).toContain("Lowest: 300 words");
    const at301 = audit.audit(
      mockCheckContext([pageOf("https://example.com", 301)]),
    );
    expect(at301.status).toBe(CheckStatus.Pass);
  });

  it("warns when a majority is deep even though the homepage is thin", () => {
    const result = audit.audit(
      mockCheckContext([
        pageOf("https://example.com", 20),
        pageOf("https://example.com/a", 350),
        pageOf("https://example.com/b", 350),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.found).toBe("2/3 pages above threshold");
  });

  // Half is not a majority.
  it("fails when exactly half the pages are deep and the homepage is thin", () => {
    const result = audit.audit(
      mockCheckContext([
        pageOf("https://example.com", 20),
        pageOf("https://example.com/a", 350),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toBe("1/2 pages above threshold");
  });

  it("warns on a deep homepage even when every other page is thin", () => {
    const result = audit.audit(
      mockCheckContext([
        pageOf("https://example.com", 350),
        pageOf("https://example.com/a", 10),
        pageOf("https://example.com/b", 12),
        pageOf("https://example.com/c", 14),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Lowest: 10 words");
  });

  it("counts the main content, not the page chrome around it", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body><nav>${words(400, "nav")}</nav><main><p>${words(50)}</p></main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Lowest: 50 words");
  });

  it("counts the fullest main when the first one is an empty stub", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body><main></main><nav>${words(10, "nav")}</nav><main><p>${words(350)}</p></main></body></html>`,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Pass);
  });

  it("ignores a main inside a template", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body><template><main><p>${words(400)}</p></main></template><main><p>${words(30)}</p></main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Lowest: 30 words");
  });

  it("falls back to the whole body when no main holds text", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body><main> </main><div>${words(350)}</div></body></html>`,
    );
    expect(audit.audit(mockCheckContext([page])).status).toBe(CheckStatus.Pass);
  });

  it("does not count script or style text as words", () => {
    const page = mockPageContext(
      "https://example.com",
      `<html><body><script>${words(400, "js")}</script><style>${words(400, "css")}</style><p>${words(20)}</p></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Lowest: 20 words");
  });

  it("fails an empty body without throwing", () => {
    const page = mockPageContext("https://example.com", "");
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("Lowest: 0 words");
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new ContentDepthAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      ContentDepthAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === ContentDepthAudit.meta.id)
        ?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
});
