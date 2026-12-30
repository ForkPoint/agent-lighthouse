import { describe, it, expect } from "vitest";
import { encode } from "gpt-tokenizer/encoding/o200k_base";
import { countTokens, tokenBudget } from "./tokens";

describe("tokens", () => {
  it.each([
    "<main>Цена €9 📦</main>",
    "let x=0;".repeat(300),
    "e\u0301\r\n東京",
  ])(
    "matches encoded token length for mixed web content (case %#)",
    (input) => {
      expect(countTokens(input)).toBe(encode(input).length);
    },
  );
  it.each(["<|endoftext|>", "<|im_start|>", "<|endofprompt|>"])(
    "counts %s in page text as ordinary characters",
    (marker) => {
      const count = countTokens(`The ${marker} marker ends a document.`);
      expect(count).toBeGreaterThan(
        countTokens("The marker ends a document.") + 1,
      );
    },
  );
  it("counts empty text as nothing", () => {
    expect(countTokens("")).toBe(0);
  });

  it("counts ordinary prose as a small positive number", () => {
    const count = countTokens("hello world");
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(10);
  });

  // The claim the data-URI audit makes, measured rather than asserted.
  it("costs far more for a base64 run than for the URL that would replace it", () => {
    const base64 =
      "A".repeat(50) + "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo=".repeat(6);
    const url = "/img/logo.png";
    expect(countTokens(base64)).toBeGreaterThan(countTokens(url) * 5);
  });

  it("keeps every own part name even when it matches an object property", () => {
    const budget = tokenBudget({
      ["__proto__"]: "hello",
      constructor: "world",
    });
    expect(Object.keys(budget)).toEqual(["__proto__", "constructor"]);
    expect(budget["__proto__"]).toBe(countTokens("hello"));
    expect(Object.getPrototypeOf(budget)).toBe(Object.prototype);
  });

  it("reports a budget per named part", () => {
    const budget = tokenBudget({
      script: "const a = 1;",
      text: "Hello there, reader.",
    });
    expect(budget["script"]).toBeGreaterThan(0);
    expect(budget["text"]).toBeGreaterThan(0);
    expect(Object.keys(budget)).toEqual(["script", "text"]);
  });
});
