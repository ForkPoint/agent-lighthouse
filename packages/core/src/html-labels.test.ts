import { expect, it } from "vitest";
import * as cheerio from "cheerio";
import { createExplicitLabelLookup } from "./html-labels";
import { escapeAttrValue, extractForms } from "./parser";

it("matches quoted selector results for ordinary and unusual IDs", () => {
  const $ = cheerio.load("<form><input></form>");
  const ids = [
    "field",
    ":r0:",
    "dots.name",
    "1-field",
    'quote"and\\slash',
    "Име",
    "bracket]id",
    "white\nspace",
    "emoji-🛍️",
    "nul\0id",
  ];
  for (const id of ids) {
    for (let i = 0; i < 2; i++)
      $("body").append($("<label>").attr("for", id).text(`${id}:${i}`));
  }
  const lookup = createExplicitLabelLookup($);
  for (const id of ids) {
    const expected = $(`label[for="${escapeAttrValue(id)}"]`);
    expect(lookup.first(id)?.get(0)).toBe(expected.get(0));
    expect(lookup.text(id)).toBe(expected.text().trim());
  }
  expect(lookup.first(undefined)).toBeUndefined();
  expect(lookup.text("")).toBeUndefined();
  expect(lookup.text("missing")).toBeUndefined();
});

it("scans once for distinct Unicode IDs and reuses their full text", () => {
  const $ = cheerio.load(
    Array.from(
      { length: 100 },
      (_, i) =>
        `<label for="поле-${i}"> Label ${i} </label><label for="поле-${i}">✦</label>`,
    ).join(""),
  );
  const selectors: string[] = [];
  let groupsRead = 0;
  const observed = new Proxy($, {
    apply(target, receiver, args) {
      if (typeof args[0] === "string") selectors.push(args[0]);
      if (Array.isArray(args[0])) groupsRead++;
      return Reflect.apply(target, receiver, args);
    },
  });
  const lookup = createExplicitLabelLookup(observed);
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < 100; i++)
      expect(lookup.text(`поле-${i}`)).toBe(`Label ${i} ✦`);
  }
  expect(groupsRead).toBe(100);
  expect(
    selectors.filter((selector) => selector === "label[for]"),
  ).toHaveLength(1);
  expect(
    selectors.filter((selector) => selector.startsWith('label[for="')),
  ).toHaveLength(0);
});

it("keeps all-label parser text and document-wide label scope", () => {
  const $ = cheerio.load(
    '<label for="field">First</label><form><input id="field" name="field"></form><label for="field">Second</label>',
  );
  expect(extractForms($)[0]?.inputs[0]?.label).toBe("FirstSecond");
  expect(createExplicitLabelLookup($).first("field")?.text()).toBe("First");
});

it("refreshes lookups across later passes over an edited DOM", () => {
  const $ = cheerio.load(
    '<label for="x">Before</label><form><input id="x" name="field"></form>',
  );
  expect(extractForms($)[0]?.inputs[0]?.label).toBe("Before");
  $("label").attr("for", "y").text("After");
  expect(extractForms($)[0]?.inputs[0]?.label).toBeUndefined();
  expect(createExplicitLabelLookup($).text("y")).toBe("After");
});
