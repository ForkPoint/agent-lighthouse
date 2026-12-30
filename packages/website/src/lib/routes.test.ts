import { describe, expect, it } from "vitest";
import { docPath, withBase } from "./routes";

describe("withBase", () => {
  it("keeps a generated path and its fragment under a single base", () => {
    const path = docPath("cli") + "#options";
    expect(withBase(path)).toBe(path);
    expect(withBase("/agent-lighthouse-extra/")).toBe(
      "/agent-lighthouse/agent-lighthouse-extra/",
    );
  });
});
