import { describe, expect, it } from "vitest";
import {
  graphNodesByType,
  declaredTypes,
  matchesType,
  matchesAnyType,
} from "./schema-fields";

describe("schema field readers", () => {
  it("preserves graph order, ignores embedded records and returns each matching node once", () => {
    const member = { "@type": ["Article", "BlogPosting", null] };
    const root = {
      "@type": "article",
      "@graph": [[member]],
      author: { "@type": "Article" },
    };
    const nodes = graphNodesByType([root], ["Article", "BlogPosting"]);
    expect(nodes).toEqual([root, member]);
    expect(nodes[0]).toBe(root);
  });

  it("keeps literal matches separate from vocabulary normalization", () => {
    const node = { "@type": [false, "https://schema.org/Product", "Thing"] };
    expect(declaredTypes(node)).toEqual([
      "https://schema.org/Product",
      "Thing",
    ]);
    expect(matchesType(node, "Product")).toBe(false);
    expect(matchesAnyType(node, ["Thing", "Product"])).toBe(true);
    expect(matchesType({ "@type": "product" }, "Product")).toBe(false);
  });
});
