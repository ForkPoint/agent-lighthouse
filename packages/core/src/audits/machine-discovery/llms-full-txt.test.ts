import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { LlmsFullTxtAudit } from "./llms-full-txt";
import {
  attributableFixture,
  mockCheckContext,
  mockFetchResult,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { CheckStatus, NoticeKind } from "#core/types";

describe("LlmsFullTxtAudit", () => {
  const audit = new LlmsFullTxtAudit();

  it("passes when llms-full.txt returns 200", () => {
    const ctx = mockCheckContext([], {
      "/llms-full.txt": mockFetchResult("# Site\n\nFull content", 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("llms-full.txt exists");
    expect(result.message).toContain(
      "No AI vendor documents reading llms-full.txt",
    );
  });

  it("is not applicable when llms-full.txt returns 404", () => {
    const ctx = mockCheckContext([], {
      "/llms-full.txt": mockFetchResult("", 404),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("HTTP 404");
  });

  it("is not applicable when llms-full.txt was not fetched at all", () => {
    const ctx = mockCheckContext([], {});
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No llms-full.txt at the site root");
  });

  it("is not applicable when /llms-full.txt answers with an HTML page", () => {
    const ctx = mockCheckContext([], {
      "/llms-full.txt": mockFetchResult(
        "<!DOCTYPE html><html><body>Home</body></html>",
        200,
        "text/html",
      ),
    });
    expect(audit.audit(ctx).status).toBe(CheckStatus.NotApplicable);
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new LlmsFullTxtAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      LlmsFullTxtAudit.meta.id,
    );
    expect(
      plan.skipped.find((stub) => stub.id === LlmsFullTxtAudit.meta.id)?.status,
    ).toBe(CheckStatus.NotApplicable);
  });
  it("is not applicable on a server error", () => {
    const ctx = mockCheckContext([], {
      "/llms-full.txt": mockFetchResult("oops", 500),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("HTTP 500");
  });

  it("names the network error when the fetch never completed", () => {
    const ctx = mockCheckContext([], {
      "/llms-full.txt": {
        ...mockFetchResult("", 0),
        error: "ECONNRESET",
      },
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toBe("ECONNRESET");
  });

  it("names the redirect when the file path lands on an HTML page", () => {
    const ctx = mockCheckContext([], {
      "/llms-full.txt": {
        ...mockFetchResult("<!doctype html><html></html>", 200, "text/html"),
        url: "https://example.test/llms-full.txt",
        finalUrl: "https://example.test/",
      },
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.found).toContain("redirected to https://example.test/");
  });

  it("passes on an empty 200 body: presence is all it checks", () => {
    const ctx = mockCheckContext([], {
      "/llms-full.txt": mockFetchResult("", 200),
    });
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toBe("HTTP 200");
  });

  it("does not throw on a very large body", () => {
    const ctx = mockCheckContext([], {
      "/llms-full.txt": mockFetchResult("# Big\n" + "x".repeat(5_000_000), 200),
    });
    expect(audit.audit(ctx).status).toBe(CheckStatus.Pass);
  });

  it("carries the unconsumed notice and weight 0", () => {
    expect(LlmsFullTxtAudit.meta.weight).toBe(0);
    expect(LlmsFullTxtAudit.meta.deprecated?.kind).toBe(NoticeKind.Unconsumed);
  });
});
