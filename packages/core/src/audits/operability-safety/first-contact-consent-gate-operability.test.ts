import { describe, it, expect } from "vitest";
import { FirstContactConsentGateOperabilityAudit } from "./first-contact-consent-gate-operability";
import { AuditResultSchema } from "#core/schemas";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { CheckContext } from "#core/check-context";
import {
  AuditTier,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
} from "#core/types";

/** The OneTrust loader, one of the CMP signatures the audit looks for. */
const CMP =
  '<script src="https://cdn.cookielaw.org/scripttemplates/otSDKStub.js"></script>';

/** An article whose body is what an agent came for. */
const ARTICLE = `
  <main><article><h1>How resoling works</h1><p>${"Body text. ".repeat(40)}</p></article></main>
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"Article","headline":"How resoling works"}</script>`;

/** A consent dialog whose controls are named buttons in the top document. */
const DIALOG = `
  <div id="onetrust-banner-sdk" role="dialog" aria-label="Cookie preferences">
    <button id="onetrust-accept-btn-handler">Accept all cookies</button>
    <button id="onetrust-reject-all-handler">Reject all cookies</button>
  </div>`;

function page(body: string, head = CMP): CheckContext {
  return mockCheckContext([
    mockPageContext(
      "https://example.com/",
      `<html><head>${head}</head><body>${body}</body></html>`,
    ),
  ]);
}

describe("FirstContactConsentGateOperabilityAudit", () => {
  const audit = new FirstContactConsentGateOperabilityAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("is notApplicable when no consent manager is detected", async () => {
    const result = audit.audit(page(ARTICLE, ""));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("reports an action cost when the content is behind a well-built gate", async () => {
    const result = audit.audit(page(`${DIALOG}${ARTICLE}`));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.details?.["actionCost"]).toBe(1);
    expect(result.found).toContain("OneTrust");
  });

  it("names the missing main entity when an interstitial replaces the content", async () => {
    const result = audit.audit(page(DIALOG));
    expect(result.message).toContain("main");
    expect(result.details?.["contentBehindGate"]).toBe(false);
  });

  it("reports a dialog whose root is a cross-origin iframe as unreachable", async () => {
    const result = audit.audit(
      page(
        `<iframe id="onetrust-banner-sdk" src="https://consent.example.net/gate"></iframe>${ARTICLE}`,
      ),
    );
    expect(result.details?.["crossOriginDialog"]).toBe(true);
    expect(result.message).toContain("iframe");
  });

  it("reports main content hidden from the accessibility tree while the gate is open", async () => {
    const result = audit.audit(
      page(
        `${DIALOG}<main aria-hidden="true"><article><p>Body</p></article></main>`,
      ),
    );
    expect(result.details?.["mainHidden"]).toBe(true);
  });

  // One click to reject is the cheapest gate; a preferences journey costs two.
  it("counts one click to reject, and two when reject hides behind preferences", async () => {
    const cheap = audit.audit(page(`${DIALOG}${ARTICLE}`));
    const costly = audit.audit(
      page(
        `<div id="onetrust-banner-sdk" role="dialog" aria-label="Cookie preferences">
           <button id="onetrust-accept-btn-handler">Accept all cookies</button>
           <button id="onetrust-pc-btn-handler">Manage preferences</button>
         </div>${ARTICLE}`,
      ),
    );
    expect(cheap.details?.["actionCost"]).toBe(1);
    expect(costly.details?.["actionCost"]).toBe(2);
  });

  // Grade C cannot sit in the scored tier: sunset.test.ts rejects it, and the
  // weight law ties a non-scored tier to weight 0.
  it("is registered as informative with weight 0", () => {
    const { meta } = FirstContactConsentGateOperabilityAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.C);
    expect(meta.tier).toBe(AuditTier.Informative);
    expect(meta.weight).toBe(0);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Informative);
  });
});

describe("FirstContactConsentGateOperabilityAudit branches and edge input", () => {
  const audit = new FirstContactConsentGateOperabilityAudit();
  const body = (n: number) => `<main><p>${"x".repeat(n)}</p></main>`;

  it.each([
    [
      "Cookiebot",
      '<script src="https://consent.cookiebot.com/uc.js"></script>',
    ],
    ["Didomi", "<script>window.didomiConfig = {};</script>"],
    ["IAB TCF", "<script>window.__tcfapi = function () {};</script>"],
  ])("detects %s from the served HTML", (name, head) => {
    const generic =
      '<div class="cookie-banner"><button>Accept</button><button>Reject</button></div>';
    const result = audit.audit(page(`${generic}${ARTICLE}`, head));
    expect(result.details?.["platform"]).toBe(name);
  });

  it("needs 200 characters of main text, or a JSON-LD entity beside shorter text", () => {
    expect(
      audit.audit(page(`${DIALOG}${body(199)}`)).details?.["contentBehindGate"],
    ).toBe(false);
    expect(
      audit.audit(page(`${DIALOG}${body(200)}`)).details?.["contentBehindGate"],
    ).toBe(true);
    const short = `${DIALOG}${body(10)}<script type="application/ld+json">{"@type":"Article"}</script>`;
    expect(audit.audit(page(short)).details?.["contentBehindGate"]).toBe(true);
  });

  it("counts unnamed controls in the layer and warns", () => {
    const result = audit.audit(
      page(
        `<div class="cookie-banner"><button></button><div role="button"></div><button>Reject all</button></div>${ARTICLE}`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.details?.["unnamedControls"]).toBe(2);
    expect(result.message).toContain(
      "2 control(s) in the layer carry no accessible name",
    );
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("warns on a two-click refusal path", () => {
    const result = audit.audit(
      page(
        `<div id="cookie-consent"><button>Accept</button><button>Cookie settings</button></div>${ARTICLE}`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.message).toContain("more than one click");
  });

  it("recognises 'Only necessary' and 'Continue without accepting' as direct refusal", () => {
    for (const label of ["Only necessary", "Continue without accepting"]) {
      const result = audit.audit(
        page(`<div class="consent"><button>${label}</button></div>${ARTICLE}`),
      );
      expect(result.details?.["actionCost"]).toBe(1);
    }
  });

  it("does not count a same-origin consent iframe as cross-origin", () => {
    const result = audit.audit(
      page(
        `${DIALOG}<iframe id="consent-frame" src="/consent"></iframe>${ARTICLE}`,
      ),
    );
    expect(result.details?.["crossOriginDialog"]).toBe(false);
  });

  it("does not throw on a consent iframe with an unparseable src", () => {
    const result = audit.audit(
      page(
        `${DIALOG}<iframe class="consent" src="http://[bad"></iframe>${ARTICLE}`,
      ),
    );
    expect(result.details?.["crossOriginDialog"]).toBe(false);
  });

  it("reads inert on the main landmark as hidden", () => {
    const result = audit.audit(
      page(`${DIALOG}<div role="main" inert><p>${"y".repeat(300)}</p></div>`),
    );
    expect(result.details?.["mainHidden"]).toBe(true);
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("reports only the first gated page", () => {
    const ctx = mockCheckContext([
      mockPageContext(
        "https://example.com/",
        `<html><head>${CMP}</head><body>${DIALOG}${ARTICLE}</body></html>`,
      ),
      mockPageContext(
        "https://example.com/b",
        `<html><head>${CMP}</head><body>${DIALOG}</body></html>`,
        1,
      ),
    ]);
    const result = audit.audit(ctx);
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.pageUrl).toBe("https://example.com/");
  });

  // A loader with no layer markup in the served HTML is not assessable.
  it("does not throw on an empty body", () => {
    const result = audit.audit(page(""));
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });
});

describe("FirstContactConsentGateOperabilityAudit — verdict fixes 2026-12-26", () => {
  const audit = new FirstContactConsentGateOperabilityAudit();

  // The usual deployment: the loader script is served and the banner is
  // injected by it after load. The served HTML has no layer to measure, so
  // no action cost can be given.
  it("is notApplicable when the platform loader is served but no layer markup is", () => {
    const result = audit.audit(page(ARTICLE));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message ?? "").not.toContain("0 click");
    expect(result.found ?? "").toContain("OneTrust");
    expect(AuditResultSchema.safeParse(result).success).toBe(true);
  });

  it("warns on a layer in the top document with no refusal control", () => {
    const result = audit.audit(
      page(
        `<div class="cookie-banner"><button>Accept all</button></div>${ARTICLE}`,
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
    expect(result.details?.["actionCost"]).toBe(0);
    expect(result.message ?? "").not.toContain("0 click");
    expect(result.message ?? "").toContain("no refusal control");
  });

  // A platform is named by its loader, config or markup, not by prose.
  it.each([
    "<p>Osano and OneTrust are consent platforms.</p>",
    "<p>The variable _sp_ shows up in some configs.</p>",
  ])("does not detect a platform from body text: %s", (text) => {
    const result = audit.audit(
      page(
        `<div class="cookie-banner"><button>Reject all</button></div><main><p>${"x".repeat(250)}</p>${text}</main>`,
        "",
      ),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });

  it("still detects a platform from an inline config script", () => {
    const result = audit.audit(
      page(
        `<div class="cookie-banner"><button>Reject all</button></div>${ARTICLE}`,
        "<script>window._sp_ = { config: {} };</script>",
      ),
    );
    expect(result.details?.["platform"]).toBe("Sourcepoint");
  });
});

describe("FirstContactConsentGateOperabilityAudit layer detection", () => {
  const audit = new FirstContactConsentGateOperabilityAudit();

  // The frame's src names the consent service; no element id or class does.
  it("reports a consent iframe named only by its src as a cross-origin layer", () => {
    const result = audit.audit(
      page(
        `<iframe src="https://consent.example.net/gate"></iframe>${ARTICLE}`,
      ),
    );
    expect(result.status).not.toBe(CheckStatus.NotApplicable);
    expect(result.details?.["crossOriginDialog"]).toBe(true);
  });

  // A newsletter consent checkbox is not a consent layer.
  it("does not read a newsletter consent checkbox as the layer", () => {
    const result = audit.audit(
      page(
        `<form class="newsletter"><label class="consent"><input type="checkbox" class="consent-check"> I agree</label></form>${ARTICLE}`,
      ),
    );
    expect(result.status).toBe(CheckStatus.NotApplicable);
  });
});
