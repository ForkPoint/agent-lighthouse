import type { Cheerio, CheerioAPI } from "cheerio";
import type { Element } from "domhandler";

interface LabelGroup {
  elements: Element[];
  text?: string;
}

/**
 * Resolve all explicit labels in document order for one fixed-DOM pass.
 * Labels may sit outside their form. Callers choose whether to read the first
 * label or their combined text. No result survives a later parsing pass.
 */
export function createExplicitLabelLookup($: CheerioAPI): {
  first: (id: string | undefined) => Cheerio<Element> | undefined;
  text: (id: string | undefined) => string | undefined;
} {
  let byId: Map<string, LabelGroup> | undefined;
  function groupFor(id: string | undefined): LabelGroup | undefined {
    if (!id) return undefined;
    if (!byId) {
      const groups = new Map<string, LabelGroup>();
      $("label[for]").each((_i, label) => {
        const key = label.attribs["for"]!;
        const group = groups.get(key);
        if (group) group.elements.push(label);
        else groups.set(key, { elements: [label] });
      });
      byId = groups;
    }
    return byId.get(id);
  }
  return {
    first(id) {
      const first = groupFor(id)?.elements[0];
      return first ? $(first) : undefined;
    },
    text(id) {
      const group = groupFor(id);
      if (!group) return undefined;
      // Repeated field IDs share the same label text. Keep the same aggregate
      // text and trim it only once for this pass.
      group.text ??= $(group.elements).text().trim();
      return group.text;
    },
  };
}
