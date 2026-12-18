// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import {
  mountReportViewer,
  MAX_CATEGORIES,
  MAX_REPORT_BYTES,
} from "./report-viewer";
import {
  AttemptOutcome,
  CheckStatus,
  PageType,
  PageTypeSource,
  ScoreTier,
} from "@forkpoint/agent-lighthouse-core";

/**
 * The interaction layer, against a fixture that mirrors what `pages/index.astro`
 * renders: a drop target wrapping a real file input, a live status line, and a
 * hidden output panel.
 *
 * The file is the whole threat model here — it is chosen by the visitor and can
 * hold anything — so most of these are about what a hostile or broken file
 * does to the page. jsdom is confined to this file; `summarize` is pure and is
 * tested without a DOM in `report-viewer.test.ts`.
 */
const fixture = `
  <section>
    <div id="report-dropzone" class="border-dashed border-border-subtle">
      <label for="report-file">Report JSON</label>
      <input id="report-file" type="file" accept="application/json,.json,application/gzip,application/x-gzip,.gz" />
    </div>
    <p id="report-status" aria-live="polite"></p>
    <div id="report-output" hidden></div>
  </section>
`;

// The caller names the element type, as with querySelector<T>.
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters
const el = <T extends HTMLElement>(selector: string): T =>
  document.querySelector<T>(selector) as T;

const status = () => el("#report-status").textContent ?? "";
const output = () => el("#report-output");

/** A `File` the input will hand back, since jsdom has no file picker. */
function jsonFile(body: string, name = "agent-lighthouse-report.json"): File {
  return new File([body], name, { type: "application/json" });
}

/** Choose a file, the way a keyboard user does: through the input itself. */
async function choose(file: File): Promise<void> {
  const input = el<HTMLInputElement>("#report-file");
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  input.dispatchEvent(new Event("change"));
  // One tick for `File.text()` and one for the `readReport` continuation.
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Drop a file on the zone. jsdom has no `DataTransfer`, so this stands in. */
async function drop(file: File): Promise<Event> {
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: { files: [file] } });
  el("#report-dropzone").dispatchEvent(event);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return event;
}

const REPORT = {
  url: "https://example.com/",
  overallScore: 74,
  scoreTier: ScoreTier.PartiallyReady,
  categories: [{ name: "AI Discovery", score: 91, checks: [{ id: "a" }] }],
  pagesScanned: [{ url: "https://example.com/", pageType: "home" }],
  durationMs: 4200,
};

beforeEach(() => {
  document.body.innerHTML = fixture;
  mountReportViewer();
});

describe("mountReportViewer", () => {
  it("renders a chosen report and announces what it is showing", async () => {
    await choose(jsonFile(JSON.stringify(REPORT)));

    expect(output().hidden).toBe(false);
    expect(output().textContent).toContain("https://example.com/");
    expect(output().textContent).toContain("74/100");
    expect(output().textContent).toContain("AI Discovery");
    expect(output().textContent).toContain("91/100");
    expect(output().textContent).toContain("1 check in report");
    expect(output().textContent).toContain("1 page scanned in 4.2s");
    expect(status()).toContain("scored 74 out of 100");
  });

  it("accepts the same file dropped on the zone", async () => {
    const event = await drop(jsonFile(JSON.stringify(REPORT)));

    expect(
      event.defaultPrevented,
      "the browser would navigate away otherwise",
    ).toBe(true);
    expect(output().hidden).toBe(false);
    expect(output().textContent).toContain("74/100");
  });

  it("never lets report text become markup", async () => {
    await choose(
      jsonFile(
        JSON.stringify({
          overallScore: 80,
          url: '<img src=x onerror="alert(1)">',
          categories: [{ name: "<script>alert(1)</script>", score: 10 }],
        }),
      ),
    );

    expect(
      output().querySelector("img"),
      "the report opened an element",
    ).toBeNull();
    expect(output().querySelector("script")).toBeNull();
    // The word is in the serialized markup, but only inside an escaped text
    // node — `&lt;img …&gt;` — never as a tag or an attribute. Asserting the
    // escaped form is the assertion that matters; asserting the substring is
    // absent would pass just as well for a page that dropped the value entirely.
    expect(output().innerHTML).toContain(
      '&lt;img src=x onerror="alert(1)"&gt;',
    );
    expect(output().innerHTML).not.toMatch(/<[a-z]+[^>]*\bonerror=/i);
    // Present, but as characters: the values are shown to the reader verbatim.
    expect(output().textContent).toContain('<img src=x onerror="alert(1)">');
    expect(output().textContent).toContain("<script>alert(1)</script>");
  });

  it("explains a file that is not JSON instead of failing silently", async () => {
    await choose(jsonFile("<html>not a report</html>", "report.html"));

    expect(status()).toContain("not valid JSON");
    expect(output().hidden).toBe(true);
  });

  it("explains JSON that is not a report", async () => {
    await choose(jsonFile('{"hello":"world"}'));

    expect(status()).toContain("overallScore");
    expect(output().hidden).toBe(true);
  });

  it("explains an empty file", async () => {
    await choose(jsonFile(""));

    expect(status()).toContain("not valid JSON");
    expect(output().hidden).toBe(true);
  });

  it("refuses a file far too large to be a report, without reading it", async () => {
    const huge = jsonFile("{}");
    Object.defineProperty(huge, "size", { value: MAX_REPORT_BYTES + 1 });
    await choose(huge);

    expect(status()).toMatch(/MB/);
    expect(output().hidden).toBe(true);
  });

  it("clears a rendered report when the next file is bad", async () => {
    await choose(jsonFile(JSON.stringify(REPORT)));
    expect(output().textContent).toContain("74/100");

    await choose(jsonFile("nonsense"));
    expect(output().hidden).toBe(true);
    expect(output().textContent).toBe("");
  });

  it("prints an unassessed category as not assessed, not 0/100", async () => {
    await choose(
      jsonFile(
        JSON.stringify({
          overallScore: 60,
          categories: [
            { name: "Agentic Commerce", score: 0, checks: [], assessedMass: 0 },
          ],
        }),
      ),
    );

    expect(output().textContent).toContain("Not assessed");
    expect(output().textContent).not.toMatch(/(^|[^0-9])0\/100/);
  });

  it("says so when a report carries no categories", async () => {
    await choose(jsonFile('{"overallScore":100}'));

    expect(output().hidden).toBe(false);
    expect(output().textContent).toContain("no category scores");
  });

  it("never hides the live region, so an announcement cannot be lost", async () => {
    const region = el("#report-status");
    // `display:none` takes the region out of the accessibility tree; a message
    // written in the same block that reveals it is the announcement WAI warns
    // is missed, because assistive tech was not observing the region yet.
    expect(region.hidden).toBe(false);

    await choose(jsonFile(JSON.stringify(REPORT)));
    expect(region.hidden).toBe(false);

    await choose(jsonFile("nonsense"));
    expect(region.hidden).toBe(false);
    expect(region.textContent).toContain("not valid JSON");
  });

  it("swaps the border colour while a file is over the zone", () => {
    const zone = el("#report-dropzone");
    const over = new Event("dragover", { bubbles: true, cancelable: true });
    zone.dispatchEvent(over);

    expect(
      over.defaultPrevented,
      "the browser would open the file instead",
    ).toBe(true);
    // One border colour at a time: with both classes present, which one paints
    // would come down to the order Tailwind emitted them in.
    expect(zone.classList.contains("border-brand")).toBe(true);
    expect(zone.classList.contains("border-border-subtle")).toBe(false);

    zone.dispatchEvent(new Event("dragleave"));
    expect(zone.classList.contains("border-brand")).toBe(false);
    expect(zone.classList.contains("border-border-subtle")).toBe(true);
  });

  it("says how many categories it left out past the render cap", async () => {
    const categories = Array.from({ length: MAX_CATEGORIES + 3 }, (_, i) => ({
      name: `Category ${i}.`,
      score: 50,
      checks: [],
    }));
    await choose(jsonFile(JSON.stringify({ overallScore: 50, categories })));

    expect(output().textContent).toContain(
      "…and 3 more categories this view does not render.",
    );
    expect(output().textContent).toContain(`Category ${MAX_CATEGORIES - 1}.`);
    expect(output().textContent).not.toContain(`Category ${MAX_CATEGORIES}.`);
  });

  it("ignores a drop that carries no file", async () => {
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: { files: [] } });
    el("#report-dropzone").dispatchEvent(event);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(status()).toBe("");
    expect(output().hidden).toBe(true);
  });

  // Only the module's own sentences reach the reader; anything else thrown
  // while reading becomes the generic one.
  it("shows the generic sentence for an error the viewer did not raise", async () => {
    const broken = jsonFile("{}");
    Object.defineProperty(broken, "size", {
      get() {
        throw new TypeError("internal detail");
      },
    });
    await choose(broken);

    expect(status()).toBe("That file could not be read as a scan report.");
    expect(status()).not.toContain("internal detail");
    expect(output().hidden).toBe(true);
  });

  it("does nothing at all on a page without the panel", () => {
    document.body.innerHTML = "<p>No viewer here.</p>";
    expect(() => mountReportViewer()).not.toThrow();
  });
});

it("renders uploaded scope text as text, never markup", async () => {
  const { summarize, renderSummary } = await import("./report-viewer.js");
  const summary = summarize({
    overallScore: 100,
    pageAttempts: [
      {
        url: '<img src=x onerror="alert(1)">',
        outcome: AttemptOutcome.Unread,
        status: 503,
        pageType: PageType.General,
        source: PageTypeSource.Detected,
      },
    ],
  });
  const root = document.createElement("div");
  root.append(renderSummary(summary));
  expect(root.querySelector("img")).toBeNull();
  expect(root.querySelector("pre")?.textContent).toContain(
    '<img src=x onerror="alert(1)">',
  );
  expect(root.querySelector("summary")?.textContent).toBe(
    "Page scope and coverage",
  );
});

describe("latest report selection", () => {
  it.each([false, true])(
    "ignores a late read (failure: %s)",
    async (failure) => {
      let resolve!: (value: string) => void;
      let reject!: (error: Error) => void;
      const pending = new Promise<string>((ok, bad) => {
        resolve = ok;
        reject = bad;
      });
      const old = jsonFile("", "old.json");
      Object.defineProperty(old, "text", { value: () => pending });
      await choose(old);
      await choose(jsonFile(JSON.stringify(REPORT), "new.json"));
      if (failure) reject(new Error("late failure"));
      else resolve(JSON.stringify({ ...REPORT, url: "https://old.example" }));
      await new Promise((ok) => setTimeout(ok, 0));
      expect(status()).toContain("Showing new.json");
      expect(output().hidden).toBe(false);
      expect(output().textContent).not.toContain("https://old.example");
    },
  );
  it("announces an unscored report", async () => {
    await choose(jsonFile(JSON.stringify({ ...REPORT, overallScore: null })));
    expect(status()).toContain("not scored");
    expect(status()).not.toContain("null");
    expect(output().textContent).toContain("too little evidence");
    expect(output().textContent).not.toContain(ScoreTier.PartiallyReady);
  });

  it("explains missing evidence and counts only verdicts, including measured failures", async () => {
    const na = { status: CheckStatus.NotApplicable };
    await choose(
      jsonFile(
        JSON.stringify({
          ...REPORT,
          overallScore: null,
          scanValidity: { unscoredReason: "No page returned <b>HTML</b>." },
          categories: [
            { name: "Access", checks: [na, na], assessedMass: 0 },
            {
              name: "Content",
              checks: [na, { status: CheckStatus.Fail }],
              score: 0,
              assessedMass: 1,
            },
          ],
        }),
      ),
    );
    expect(output().textContent).toContain("No page returned <b>HTML</b>.");
    expect(output().querySelector("b")).toBeNull();
    expect(output().textContent).toContain("2 checks in report");
    expect(output().textContent).not.toContain("0 of 2 with a verdict");
    expect(output().textContent).toContain("1 of 2 with a verdict");
    expect(output().textContent).toContain("Not assessed");
    expect(output().textContent).toContain("0/100");
  });

  it("shows the recorded refusal and keeps any measured results sample only", async () => {
    const reason = "The homepage answered HTTP 403. <img src=x>";
    await choose(
      jsonFile(
        JSON.stringify({
          overallScore: null,
          scanValidity: { unscoredReason: reason },
          categories: [
            { name: "Agentic Commerce", score: 0, assessedMass: 0 },
            { name: "AI Discovery", score: 0, assessedMass: 1 },
            { name: "Unavailable score", assessedMass: 1 },
          ],
        }),
      ),
    );
    const view = output();
    expect(view.textContent).toContain(reason);
    expect(view.querySelector("img")).toBeNull();
    expect(view.textContent?.match(/0\/100/g)).toHaveLength(1);
    expect(view.textContent).toContain("0/100 · Sample only");
    expect(view.textContent?.match(/Not assessed/g)).toHaveLength(2);
  });
});
