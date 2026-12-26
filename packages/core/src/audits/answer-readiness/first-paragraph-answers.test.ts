import { describe, it, expect } from "vitest";
import { FirstParagraphAnswersAudit } from "./first-paragraph-answers";
import { mockCheckContext, mockPageContext } from "#core/__tests__/test-utils";
import { CheckStatus } from "#core/types";

describe("FirstParagraphAnswersAudit", () => {
  const audit = new FirstParagraphAnswersAudit();

  it("is not-applicable when no article page is scanned", () => {
    const result = audit.audit(mockCheckContext([]));
    expect(result.status).toBe(CheckStatus.NotApplicable);
    expect(result.message).toContain("No article pages");
  });

  it("passes when the first substantive paragraph is a declarative answer", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main>
        <p>Unified content preparation optimizes your site for AI agents by structuring content with semantic HTML and machine-readable metadata.</p>
      </main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.message).toContain("direct, declarative answer");
  });

  it("fails when the first paragraph starts with a weak opener", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main>
        <p>In this article we explore how to prepare content for AI agents using semantic markup and structured data today.</p>
      </main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("weak opener");
  });

  it("fails when there is no substantive opening paragraph", () => {
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main>
        <p>Home</p>
        <p>Search</p>
      </main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No substantive opening paragraph");
  });

  it("falls back to <body> when no <main> element exists", () => {
    // No <main> element — the audit must use $('body') as the container.
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body>
        <p>Unified content preparation optimizes your site for AI agents by structuring content with semantic HTML, JSON-LD, and machine-readable metadata for better visibility.</p>
      </body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("includes the full text in found when the first paragraph is 120 chars or fewer", () => {
    // Short declarative paragraph (≤120 chars) → firstP.length > 120 is false → found = firstP (no truncation).
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main>
        <p>Unified content preparation structures your site for AI agents using semantic HTML and clear markup.</p>
      </main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).not.toContain("...");
  });

  it("truncates a long declarative first paragraph in the found field", () => {
    // Paragraph > 120 chars, strong opener — exercises the firstP.length > 120 ternary in the pass branch.
    const longPara =
      "Unified content preparation optimizes your site for AI agents by structuring content with semantic HTML, JSON-LD, and machine-readable metadata for better search engine visibility and AI answer results.";
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main><p>${longPara}</p></main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Pass);
    expect(result.found).toContain("...");
  });

  it("truncates a long weak-opener paragraph in the found field", () => {
    // Paragraph > 120 chars, weak opener — exercises the firstP.length > 120 ternary in the fail branch.
    const longPara =
      "In this article we explore how to prepare content for AI agents using semantic markup, structured data, and machine-readable metadata to improve visibility in search engines and AI answer results.";
    const page = mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main><p>${longPara}</p></main></body></html>`,
    );
    const result = audit.audit(mockCheckContext([page]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.found).toContain("...");
  });
  const post = (p: string) =>
    mockPageContext(
      "https://example.com/blog/post",
      `<html><body><main><p>${p}</p></main></body></html>`,
    );
  const sentence = (n: number) =>
    `${Array.from({ length: n - 1 }, (_, i) => `word${i}`).join(" ")} end.`;

  it("skips a 14-word paragraph and takes a 15-word one", () => {
    const short = audit.audit(mockCheckContext([post(sentence(14))]));
    expect(short.status).toBe(CheckStatus.Fail);
    expect(short.found).toBe("No substantive <p> found");
    const enough = audit.audit(mockCheckContext([post(sentence(15))]));
    expect(enough.status).toBe(CheckStatus.Pass);
  });

  it.each([
    "Welcome to our deep dive into the many ways a kettle can be descaled at home today.",
    "How do you descale a copper kettle at home without damaging the riveted handle or lid?",
    "Have you ever wondered why a copper kettle boils faster than a steel one on gas hobs.",
    "Did you know that a copper kettle boils faster than a steel one on most gas hobs.",
    "In this guide we look at the many ways a copper kettle can be descaled at home.",
  ])("treats %s as a weak opener", (text) => {
    const result = audit.audit(mockCheckContext([post(text)]));
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("weak opener");
  });

  it.each([
    // Cyrillic: the old sentence-end test needed an ASCII lowercase letter.
    "Медната кана се почиства лесно у дома с лимонена киселина и вода, като разтворът се вари около десет минути, а след това каната се изплаква обилно с чиста студена вода.",
    // Japanese: no spaces between words, and a full-width full stop.
    "銅製のやかんは、内側に付いた白い水垢をクエン酸と水で煮立てることで、家庭でも安全に落とすことができます。持ち手や蓋を傷めないよう、研磨剤は使わないでください。",
    // A sentence that ends on a number.
    "The average copper kettle boils one litre of water on a standard gas hob in about 240 seconds, compared with 300 for steel at 2024.",
  ])("takes %s as a substantive declarative opening", (text) => {
    const result = audit.audit(mockCheckContext([post(text)]));
    expect(result.status).toBe(CheckStatus.Pass);
  });

  it("skips a long paragraph with no sentence terminator", () => {
    const result = audit.audit(
      mockCheckContext([
        post(Array.from({ length: 30 }, () => "menu").join(" ")),
      ]),
    );
    expect(result.status).toBe(CheckStatus.Fail);
    expect(result.message).toContain("No substantive opening paragraph");
  });
});
