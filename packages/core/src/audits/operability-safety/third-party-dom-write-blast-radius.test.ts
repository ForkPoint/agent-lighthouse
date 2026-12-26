import { describe, it, expect } from "vitest";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { ThirdPartyDomWriteBlastRadiusAudit } from "./third-party-dom-write-blast-radius";
import { AuditResultSchema } from "#core/schemas";
import {
  attributableFixture,
  mockCheckContext,
  mockPageContext,
  shellSiteContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { CheckContext } from "#core/check-context";
import {
  AuditTier,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
} from "#core/types";

/** A page whose CSP arrives in the response header, as most sites deliver it. */
function page(body: string, csp?: string, head = ""): CheckContext {
  const ctx = mockCheckContext([
    mockPageContext(
      "https://example.com/",
      `<html><head>${head}</head><body>${body}</body></html>`,
    ),
  ]);
  if (csp)
    ctx.pages[0]!.fetchResult.headers = { "content-security-policy": csp };
  return ctx;
}

/** N third-party script tags, each on its own registrable domain. */
const vendors = (n: number) =>
  Array.from(
    { length: n },
    (_v, i) =>
      `<script src="https://vendor${i}.example${i}.com/t.js"></script>`,
  ).join("");

describe("ThirdPartyDomWriteBlastRadiusAudit", () => {
  const audit = new ThirdPartyDomWriteBlastRadiusAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("passes a page that loads no third-party script", async () => {
    const result = audit.audit(page('<script src="/app.js"></script>'));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["origins"]).toBe(0);
  });

  it("passes one third-party script under a nonce-based script-src", async () => {
    const result = audit.audit(
      page(
        '<script src="https://cdn.vendor.com/t.js"></script>',
        "script-src 'self' 'nonce-abc'",
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails one third-party script with no CSP and no integrity", async () => {
    const result = audit.audit(
      page('<script src="https://cdn.vendor.com/t.js"></script>'),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("vendor.com");
  });

  // A registrable domain is a separate host, not proof of a separate owner: a
  // brand's own asset CDN on another domain is counted, and the message must
  // not claim it belongs to another company.
  it("names each origin a separate host, not a separate company", async () => {
    const result = audit.audit(
      page(
        '<script src="https://static.brand-assets.example/app.js"></script>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("separate host");
    expect(result.message).not.toContain("company");
  });

  it("does not call a pinned origin a company either", async () => {
    const result = audit.audit(
      page(
        '<script src="https://static.brand-assets.example/app.js" integrity="sha384-abc" crossorigin="anonymous"></script>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("separate host");
    expect(result.message).not.toContain("company");
  });

  // A scheme-wide source allows every host on the internet that speaks https.
  it("fails a script-src whose only sources are unsafe-inline and a scheme", async () => {
    const result = audit.audit(
      page(
        '<script src="https://cdn.vendor.com/t.js"></script>',
        "script-src 'unsafe-inline' https:",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("reads a CSP delivered by meta http-equiv as well as by header", async () => {
    const result = audit.audit(
      page(
        '<script src="https://cdn.vendor.com/t.js"></script>',
        undefined,
        `<meta http-equiv="Content-Security-Policy" content="script-src 'self' 'nonce-abc'">`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("tiers the warning by the count of uncontrolled origins", async () => {
    const csp = "script-src 'self' https://vendor0.example0.com";
    const three = audit.audit(page(vendors(3), csp));
    const nine = audit.audit(page(vendors(9), csp));
    const eleven = audit.audit(page(vendors(11), csp));
    expect(three.details?.["tier"]).toBe("1-3");
    expect(nine.details?.["tier"]).toBe("4-9");
    expect(eleven.details?.["tier"]).toBe("10+");
  });

  it("names every registrable domain in found", async () => {
    const result = audit.audit(
      page(
        '<script src="https://cdn.vendor.com/t.js"></script><script src="https://tags.other.com/t.js"></script>',
      ),
    );
    expect(result.found).toContain("vendor.com");
    expect(result.found).toContain("other.com");
  });

  // Two hosts under one company is one company that can write to the page.
  it("groups two hosts under one registrable domain as a single origin", async () => {
    const result = audit.audit(
      page(
        '<script src="https://cdn.vendor.com/a.js"></script><script src="https://static.vendor.com/b.js"></script>',
      ),
    );
    expect(result.details?.["origins"]).toBe(1);
  });

  it("reports a cross-origin iframe with no sandbox and its dimensions", async () => {
    const result = audit.audit(
      page(
        '<iframe src="https://widget.other.com/w" width="600" height="400"></iframe>',
      ),
    );
    expect(result.details?.["unsandboxedFrames"]).toBe(1);
    expect(result.found).toContain("600");
  });

  // The runtime count is usually larger. Saying so keeps the number honest.
  it("says in found that runtime-injected tags are not counted", async () => {
    const result = audit.audit(
      page('<script src="https://cdn.vendor.com/t.js"></script>'),
    );
    expect(result.found).toContain("runtime");
    expect(ThirdPartyDomWriteBlastRadiusAudit.meta.description).not.toContain(
      "tag manager",
    );
  });

  it("registers as an informative grade-C audit", () => {
    const { meta } = ThirdPartyDomWriteBlastRadiusAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.C);
    expect(meta.tier).toBe(AuditTier.Informative);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
    expect(meta.weight).toBe(0);
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new ThirdPartyDomWriteBlastRadiusAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      ThirdPartyDomWriteBlastRadiusAudit.meta.id,
    );
    expect(
      plan.skipped.find(
        (stub) => stub.id === ThirdPartyDomWriteBlastRadiusAudit.meta.id,
      )?.status,
    ).toBe(CheckStatus.NotApplicable);
  });

  // `requires` deliberately omits `rendered-body`: an origin named in the
  // served HTML is counted whether or not the body renders. An empty census is
  // the half a shell cannot support — same-origin bundles are discarded, and
  // the vendors an agent meets are injected by that bundle at runtime — so
  // that branch declines instead of certifying the page.
  it("counts the origins a shell names, and declines when it names none", async () => {
    const vendor =
      '<html lang="en"><head><title>Shop</title>' +
      '<script src="https://cdn.vendor.test/tag.js"></script></head>' +
      '<body><div id="root"></div><script src="/app.js"></script></body></html>';
    const audit = new ThirdPartyDomWriteBlastRadiusAudit();

    const named = audit.audit(shellSiteContext(vendor));
    expect(
      named.status,
      "an origin in the served HTML is still judged",
    ).not.toBe(CheckStatus.NotApplicable);
    expect(named.found).toContain("vendor.test");

    const empty = audit.audit(shellSiteContext());
    expect(empty.status).toBe(CheckStatus.NotApplicable);
  });
});

describe("ThirdPartyDomWriteBlastRadiusAudit — evidence pass 2026-12-24", () => {
  const audit = new ThirdPartyDomWriteBlastRadiusAudit();
  const pinned = (host: string) =>
    `<script src="https://${host}/t.js" integrity="sha384-abc" crossorigin="anonymous"></script>`;

  it("warns, not fails, when every origin is pinned and no CSP constrains", () => {
    const result = audit.audit(page(pinned("cdn.vendor.test")));
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("Every resource is pinned");
    expect(result.details?.["unpinnedOrigins"]).toBe(0);
  });

  it("counts an origin as unpinned when any one of its resources lacks integrity", () => {
    const result = audit.audit(
      page(
        `${pinned("a.vendor.test")}<script src="https://b.vendor.test/x.js"></script>`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["origins"]).toBe(1);
    expect(result.details?.["unpinnedOrigins"]).toBe(1);
  });

  it("warns when the CSP constrains but an unsandboxed frame is present", () => {
    const result = audit.audit(
      page(
        `${vendors(1)}<iframe src="https://widget.example.net/w" width="300" height="200"></iframe>`,
        "script-src 'nonce-r4nd0m'",
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("The policy constrains what runs");
  });

  it("warns on an unsandboxed frame alone and ignores a sandboxed or pixel frame", () => {
    const frames = audit.audit(
      page('<p>x</p><iframe src="https://maps.example.net/e"></iframe>'),
    );
    expect(frames.status).toBe(CheckStatus.Warn);
    expect(frames.found).toContain("first example.net at unset×unset");
    const quiet = audit.audit(
      page(
        '<p>x</p><iframe sandbox src="https://maps.example.net/e"></iframe><iframe src="https://px.example.net/p" width="1" height="1"></iframe>',
      ),
    );
    expect(quiet.status).toBe(CheckStatus.Pass);
  });

  it("reports a 49-pixel frame as a beacon and a 50-pixel frame as a surface", () => {
    const at = (h: number) =>
      audit.audit(
        page(
          `<p>x</p><iframe src="https://w.example.net/" height="${h}"></iframe>`,
        ),
      );
    expect(at(49).details?.["unsandboxedFrames"]).toBe(0);
    expect(at(50).details?.["unsandboxedFrames"]).toBe(1);
  });

  it.each([
    ["script-src 'self' 'strict-dynamic' 'nonce-x'", true],
    ["default-src 'self'", true],
    ["script-src 'self' https:", false],
    ["script-src *", false],
    ["script-src 'unsafe-inline' 'sha256-abc'", true],
    ["img-src 'self'", false],
  ])("judges %s as constraining=%s", (csp, constrains) => {
    const result = audit.audit(page(vendors(1), csp));
    expect(result.details?.["cspConstrains"]).toBe(constrains);
  });

  it("groups hosts under a two-label public suffix", () => {
    const result = audit.audit(
      page(
        '<script src="https://a.vendor.co.uk/x.js"></script><script src="https://b.vendor.co.uk/y.js"></script>',
      ),
    );
    expect(result.details?.["origins"]).toBe(1);
    expect(result.found).toContain("vendor.co.uk");
  });

  it("names twelve origins and counts the rest", () => {
    const result = audit.audit(page(vendors(14)));
    expect(result.found).toContain(", +2 more");
    expect(result.details?.["domains"]).toHaveLength(12);
  });

  it("parses through AuditResultSchema on pass, warn and fail", () => {
    for (const ctx of [
      page("<p>x</p>"),
      page(pinned("cdn.vendor.test")),
      page(vendors(3)),
    ]) {
      expect(() => AuditResultSchema.parse(audit.audit(ctx))).not.toThrow();
    }
  });

  it("does not throw on unparseable URLs or a malformed policy", () => {
    for (const ctx of [
      page(
        '<p>x</p><script src="http://[::1"></script><iframe src="http://%%"></iframe>',
      ),
      page(vendors(2), ";;; script-src ;;"),
      page(vendors(2), "\u0000\uFFFF"),
      page('<p>x</p><script src=""></script>'),
    ]) {
      expect(() => audit.audit(ctx)).not.toThrow();
    }
  });
});
