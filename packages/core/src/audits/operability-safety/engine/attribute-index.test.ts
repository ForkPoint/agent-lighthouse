import { afterEach, expect, it, vi } from "vitest";
import { JSDOM } from "jsdom";
import { checks, CheckBuilder, setDocument } from "./checks";
import { escapeSelector, toVNode } from "./core";
import { runRule, runRules, RuleStatus } from "./rules";
import { CheckStatus } from "#core/types";

afterEach(() => vi.restoreAllMocks());

function evaluate(check: string, node: Element) {
  const builder = new CheckBuilder();
  const value = checks[check]!.evaluate.call(builder, node, {}, toVNode(node));
  return { builder, value };
}

it("bounds document-wide ID and label searches for a complete fixed-DOM pass", () => {
  const doc = new JSDOM(
    Array.from(
      { length: 60 },
      (_, i) =>
        `<label for="поле-${i}">Field ${i}</label><input id="поле-${i}">`,
    ).join(""),
  ).window.document;
  setDocument(doc);
  const query = vi.spyOn(doc, "querySelectorAll");
  for (const node of doc.querySelectorAll("input")) {
    expect(evaluate("duplicate-id-aria", node).value).toBe(true);
    expect(evaluate("explicit-label", node).value).toBe(true);
    expect(evaluate("hidden-explicit-label", node).value).toBe(false);
  }
  expect(
    query.mock.calls.filter(([selector]) => selector === "[id]"),
  ).toHaveLength(1);
  expect(
    query.mock.calls.filter(([selector]) => selector === "label[for]"),
  ).toHaveLength(1);
  expect(
    query.mock.calls.filter(
      ([selector]) =>
        selector.startsWith('[id="') || selector.startsWith('label[for="'),
    ),
  ).toHaveLength(0);
});

it("preserves duplicate-ID matching for exact, trimmed and unusual IDs", () => {
  const doc = new JSDOM("").window.document;
  const ids = [
    "target",
    "target",
    ":r0:",
    "dots.name",
    'quoted"id',
    'quoted"id',
    "line\nbreak",
    "line\nbreak",
    "Име",
    "Име",
    " target ",
    "",
    "1field",
    "emoji-🛍️",
    "emoji-🛍️",
    "nul\0id",
    "nul\uFFFDid",
  ];
  const nodes = ids.map((id) => {
    const node = doc.createElement("span");
    node.id = id;
    doc.body.append(node);
    return node;
  });
  setDocument(doc);
  const query = vi.spyOn(doc, "querySelectorAll");
  for (const node of nodes) {
    const id = node.id.trim();
    const expected = id
      ? Array.from(doc.querySelectorAll(`[id="${escapeSelector(id)}"]`)).filter(
          (other) => other !== node,
        )
      : [];
    const { value, builder } = evaluate("duplicate-id-aria", node);
    expect(value).toBe(expected.length === 0);
    expect(builder._related).toEqual(expected);
  }
  expect(query).not.toHaveBeenCalledWith("label[for]");
});

it("preserves label order and unusual attribute values", () => {
  const doc = new JSDOM("").window.document;
  const controls = ["field", ":r0:", 'quote"id', "line\nbreak", "Име"].map(
    (id) => {
      const input = doc.createElement("input");
      input.id = id;
      for (let i = 0; i < 2; i++) {
        const label = doc.createElement("label");
        label.setAttribute("for", id);
        label.textContent = `Label ${i}`;
        doc.body.append(label);
      }
      doc.body.append(input);
      return input;
    },
  );
  setDocument(doc);
  const query = vi.spyOn(doc, "querySelectorAll");
  for (const input of controls) {
    const expected = Array.from(
      doc.querySelectorAll(`label[for="${escapeSelector(input.id)}"]`),
    );
    const { builder } = evaluate("explicit-label", input);
    expect(builder._related).toEqual(expected);
  }
  expect(query).not.toHaveBeenCalledWith("[id]");
});

it("rebuilds the index between runs on the same edited document", () => {
  const doc = new JSDOM(
    '<span id="x">a</span><span id="x">b</span><button aria-labelledby="x">Go</button><button aria-labelledby="x">Stop</button>',
  ).window.document;
  expect(
    runRules(doc, ["duplicate-id-aria"])["duplicate-id-aria"]?.status,
  ).toBe(CheckStatus.Fail);
  doc.querySelectorAll("span")[1]!.id = "y";
  expect(
    runRules(doc, ["duplicate-id-aria"])["duplicate-id-aria"]?.status,
  ).toBe(CheckStatus.Pass);
  doc.querySelectorAll("span")[1]!.id = "x";
  expect(
    runRules(doc, ["duplicate-id-aria"])["duplicate-id-aria"]?.status,
  ).toBe(CheckStatus.Fail);
});

it("detects repeated IDs without building unused related-node lists", () => {
  const doc = new JSDOM(
    '<span id="shared"></span>'.repeat(250) +
      '<button aria-labelledby="shared">Details</button>',
  ).window.document;
  const relatedNodes = vi.spyOn(CheckBuilder.prototype, "relatedNodes");
  expect(
    runRules(doc, ["duplicate-id-aria"])["duplicate-id-aria"]?.status,
  ).toBe(RuleStatus.Incomplete);
  expect(relatedNodes).not.toHaveBeenCalled();
});

it("rebuilds ID reference eligibility between runs on the same edited document", () => {
  const doc = new JSDOM(
    '<span id="x"></span><span id="x"></span><button aria-labelledby="y">Go</button>',
  ).window.document;
  expect(
    runRules(doc, ["duplicate-id-aria"])["duplicate-id-aria"]?.status,
  ).toBe(RuleStatus.Inapplicable);
  doc.querySelector("button")!.setAttribute("aria-labelledby", "x");
  expect(
    runRules(doc, ["duplicate-id-aria"])["duplicate-id-aria"]?.status,
  ).toBe(RuleStatus.Incomplete);
});

it("rebuilds label associations for separate calls to runRule", () => {
  const doc = new JSDOM('<label for="x">Label</label><input id="x">').window
    .document;
  const rule = {
    id: "label-for-fixture",
    selector: "input",
    excludeHidden: true,
    all: ["explicit-label"],
    any: [],
    none: [],
  };
  expect(runRule(rule, doc).status).toBe(CheckStatus.Pass);
  doc.querySelector("label")!.htmlFor = "y";
  expect(runRule(rule, doc).status).toBe(CheckStatus.Fail);
});

it("rebuilds ARIA ownership across edited document passes", () => {
  const doc = new JSDOM(
    '<div role="listbox" aria-owns="x"></div><div role="option" id="x">Choice</div>',
  ).window.document;
  const id = "aria-required-parent";
  expect(runRules(doc, [id])[id]?.status).toBe(CheckStatus.Pass);
  doc.querySelector('[role="listbox"]')!.removeAttribute("aria-owns");
  expect(runRules(doc, [id])[id]?.status).toBe(CheckStatus.Fail);
});

it("scopes labels and duplicate IDs to their separate fragment roots", () => {
  const doc = new JSDOM("").window.document;
  const first = doc.createDocumentFragment();
  const second = doc.createDocumentFragment();
  const firstLabel = doc.createElement("label");
  firstLabel.htmlFor = "x";
  firstLabel.textContent = "First";
  const secondLabel = doc.createElement("label");
  secondLabel.htmlFor = "x";
  secondLabel.textContent = "Second";
  const firstInput = doc.createElement("input");
  firstInput.id = "x";
  const secondInput = doc.createElement("input");
  secondInput.id = "x";
  first.append(firstLabel, firstInput);
  second.append(secondLabel, secondInput);
  setDocument(doc);
  expect(evaluate("duplicate-id-aria", firstInput).value).toBe(true);
  expect(evaluate("duplicate-id-aria", secondInput).value).toBe(true);
  expect(evaluate("explicit-label", firstInput).builder._related).toEqual([
    firstLabel,
  ]);
  expect(evaluate("explicit-label", secondInput).builder._related).toEqual([
    secondLabel,
  ]);
});

it("retains first-label behavior after document order changes between runs", () => {
  const doc = new JSDOM(
    '<label for="x" hidden></label><label for="x"></label><input id="x">',
  ).window.document;
  const input = doc.querySelector("input")!;
  setDocument(doc);
  expect(evaluate("hidden-explicit-label", input).value).toBe(true);
  doc.body.prepend(doc.querySelectorAll("label")[1]!);
  setDocument(doc);
  expect(evaluate("hidden-explicit-label", input).value).toBe(false);
});
