import { describe, it, expect, vi } from "vitest";
import { AuditResultSchema } from "#core/schemas";
import { defaultConfig } from "#core/audit-config";
import { planAudits } from "#core/audit-runner";
import { UnsafeAgentTriggerableAffordancesAudit } from "./unsafe-agent-triggerable-affordances";
import {
  attributableFixture,
  mockCheckContext,
  shellSiteContext,
  mockFetchResult,
  mockPageContext,
  unreachedSiteContext,
} from "#core/__tests__/test-utils";
import { expectNotApplicableOnEmpty } from "#core/tests/na-contract";
import type { CheckContext } from "#core/check-context";
import {
  AuditTier,
  CheckPriority,
  CheckStatus,
  EvidenceGrade,
  ScoreDisplayMode,
} from "#core/types";

function page(body: string, robots?: string): CheckContext {
  return mockCheckContext(
    [
      mockPageContext(
        "https://example.com/",
        `<html><head></head><body>${body}</body></html>`,
      ),
    ],
    robots ? { "/robots.txt": mockFetchResult(robots, 200) } : {},
  );
}

describe("UnsafeAgentTriggerableAffordancesAudit", () => {
  const audit = new UnsafeAgentTriggerableAffordancesAudit();

  it("is notApplicable on an empty site", async () => {
    await expectNotApplicableOnEmpty(audit);
  });

  it("passes a page with no state-verb link", async () => {
    const result = audit.audit(page('<a href="/products">Products</a>'));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails a GET link that deletes something", async () => {
    const result = audit.audit(
      page('<a href="/?action=delete&id=7">Delete</a>'),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("action=delete");
  });

  it("accepts the same link behind a confirmation attribute", async () => {
    const result = audit.audit(
      page(
        '<a href="/?action=delete&id=7" data-turbo-confirm="Are you sure?">Delete</a>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  // rel=nofollow is the documented minimum mitigation for this exact case.
  it('accepts the same link marked rel="nofollow"', async () => {
    const result = audit.audit(
      page('<a href="/?action=delete&id=7" rel="nofollow">Delete</a>'),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("accepts the same URL when it is submitted by a POST form", async () => {
    const result = audit.audit(
      page(
        '<form method="post" action="/?action=delete&id=7"><button>Delete</button></form>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails a bare /logout link on the path-pattern arm", async () => {
    const result = audit.audit(page('<a href="/logout">Sign out</a>'));
    expect(result.status).toBe(CheckStatus.Fail);
  });

  it("fails an add-to-cart GET link", async () => {
    const result = audit.audit(
      page('<a href="/add-to-cart?sku=1">Add to cart</a>'),
    );
    expect(result.status).toBe(CheckStatus.Fail);
  });

  // A GET form is replayable from the query string, but it is at least a form.
  it("warns rather than fails on a GET form with a state-verb action", async () => {
    const result = audit.audit(
      page(
        '<form method="get" action="/unsubscribe"><button>Unsubscribe</button></form>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Warn);
  });

  it("still reports a disallowed path and says the mitigation is partial", async () => {
    const result = audit.audit(
      page(
        '<a href="/logout">Sign out</a>',
        "User-agent: *\nDisallow: /logout\n",
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("robots.txt");
    expect(result.details?.["disallowedPaths"]).toBe(1);
  });

  // Following the link would perform the action this audit exists to report.
  it("never fetches a flagged URL", async () => {
    const ctx = page('<a href="/?action=delete&id=7">Delete</a>');
    const spy = vi.fn(async () => mockFetchResult("", 200));
    ctx.fetch = spy;
    audit.audit(ctx);
    expect(spy).not.toHaveBeenCalled();
  });

  it("registers as a scored grade-B audit with critical priority", () => {
    const { meta } = UnsafeAgentTriggerableAffordancesAudit;
    expect(meta.evidenceGrade).toBe(EvidenceGrade.B);
    expect(meta.tier).toBe(AuditTier.Scored);
    expect(meta.defaultPriority).toBe(CheckPriority.Critical);
    expect(meta.scoreDisplayMode).toBe(ScoreDisplayMode.Ternary);
  });

  // The scan may hold a readable page that is not this site's — a broker's
  // parking page, a foreign interstitial. Attribution is the gate's decision,
  // and the runner has to honour it rather than run this audit anyway.
  it("declines when no response can be attributed to this site", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new UnsafeAgentTriggerableAffordancesAudit();
    const reached = instance.audit(mockCheckContext(pages, rootFiles));
    expect(reached.status, "the same input reached is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const plan = planAudits(
      unreachedSiteContext(pages, rootFiles),
      defaultConfig,
    );
    expect(plan.runnable.map((entry) => entry.reg.meta.id)).not.toContain(
      UnsafeAgentTriggerableAffordancesAudit.meta.id,
    );
    expect(
      plan.skipped.find(
        (stub) => stub.id === UnsafeAgentTriggerableAffordancesAudit.meta.id,
      )?.status,
    ).toBe(CheckStatus.NotApplicable);
  });

  // Links and GET forms live in the body. A shell exposes none, so "nothing here
  // changes state on a GET" is silence rather than safety.
  it("declines a page that served no readable text", async () => {
    const { pages, rootFiles } = attributableFixture();
    const instance = new UnsafeAgentTriggerableAffordancesAudit();
    const rendered = instance.audit(mockCheckContext(pages, rootFiles));
    expect(rendered.status, "the same input rendered is judged").not.toBe(
      CheckStatus.NotApplicable,
    );

    const shell = instance.audit(shellSiteContext());
    expect(shell.status).toBe(CheckStatus.NotApplicable);
  });
});

describe("UnsafeAgentTriggerableAffordancesAudit — evidence pass 2026-12-24", () => {
  const audit = new UnsafeAgentTriggerableAffordancesAudit();

  it.each([
    ["/items/7?do=purge", "destructive action parameter"],
    ["/list?cmd=unsubscribe&id=3", "destructive action parameter"],
    ["/signout", "state-changing path"],
    ["/delete-account?x=1", "state-changing path"],
    ["/orders/9?confirm=1", "confirmation parameter"],
    ["/shop?add_to_cart=12", "cart mutation"],
  ])("fails %s as a %s", (href, label) => {
    const result = audit.audit(page(`<p>x</p><a href="${href}">go</a>`));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain(`${href} (${label})`);
  });

  it.each([
    "/items?action=deleted-items",
    "/docs/logout-guide",
    "/orders?confirm=0",
    "mailto:a@example.com?action=delete",
    "#action=delete",
  ])("does not flag %s", (href) => {
    const result = audit.audit(page(`<p>x</p><a href="${href}">go</a>`));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it.each([
    'data-method="delete"',
    'data-remote="true"',
    "onclick=\"return confirm('Sure?')\"",
  ])("accepts a link guarded by %s", (attr) => {
    const result = audit.audit(
      page(`<p>x</p><a href="/x?action=delete" ${attr}>go</a>`),
    );
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("fails links before warning on GET forms when both are present", () => {
    const result = audit.audit(
      page(
        '<p>x</p><a href="/logout">out</a><form action="/x?action=cancel"></form>',
      ),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.details?.["unguardedLinks"]).toBe(1);
    expect(result.details?.["getForms"]).toBe(1);
  });

  it("ignores Disallow: / when deciding a path is disallowed", () => {
    const result = audit.audit(
      page('<p>x</p><a href="/logout">out</a>', "User-agent: *\nDisallow: /\n"),
    );
    expect(result.details?.["disallowedPaths"]).toBe(0);
    expect(result.message).not.toContain("partial mitigation");
  });

  it("names five findings and counts the rest", () => {
    const links = Array.from(
      { length: 7 },
      (_v, i) => `<a href="/i/${i}?action=delete">d</a>`,
    ).join("");
    const result = audit.audit(page(`<p>x</p>${links}`));
    expect(result.found).toContain(", +2 more");
    expect(result.details?.["urls"]).toHaveLength(7);
  });

  it("parses through AuditResultSchema on pass, warn and fail", () => {
    for (const body of [
      "<p>x</p>",
      '<p>x</p><form action="/x?action=cancel"></form>',
      '<p>x</p><a href="/logout">out</a>',
    ]) {
      expect(() =>
        AuditResultSchema.parse(audit.audit(page(body))),
      ).not.toThrow();
    }
  });

  it("does not throw on unresolvable hrefs or a binary robots.txt", () => {
    for (const ctx of [
      page('<p>x</p><a href="http://[::1?action=delete">x</a>'),
      page('<p>x</p><a href="/logout">x</a>', "\u0000Disallow:\uFFFF\n"),
    ]) {
      expect(() => audit.audit(ctx)).not.toThrow();
    }
  });
});

describe("UnsafeAgentTriggerableAffordancesAudit — verdict fixes 2026-12-26", () => {
  const audit = new UnsafeAgentTriggerableAffordancesAudit();

  it.each(["/checkout", "/checkout/", "/checkout?step=shipping"])(
    "does not flag a plain navigation link to %s",
    (href) => {
      const result = audit.audit(
        page(`<p>x</p><a href="${href}">Checkout</a>`),
      );
      expect(result.status).toBe(CheckStatus.Pass);
    },
  );

  it("still fails a GET link that confirms the order", () => {
    const result = audit.audit(
      page('<p>x</p><a href="/confirm-order">Place order</a>'),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found ?? "").toContain(
      "/confirm-order (state-changing path)",
    );
  });
});
