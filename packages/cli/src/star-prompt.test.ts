import { describe, expect, it } from "vitest";
import { REPO_URL, starPrompt, type StarPromptContext } from "./star-prompt";

const base: StarPromptContext = {
  terminalReport: true,
  silent: false,
  progressJson: false,
  interactive: true,
  env: {},
};

describe("starPrompt", () => {
  it("asks once in an interactive terminal run", () => {
    expect(starPrompt(base)).toContain(REPO_URL);
  });

  it.each<[string, Partial<StarPromptContext>]>([
    ["no terminal report", { terminalReport: false }],
    ["--silent", { silent: true }],
    ["--progress-json", { progressJson: true }],
    ["a non-interactive run", { interactive: false }],
    ["CI", { env: { CI: "true" } }],
    ["the opt-out variable", { env: { AGENT_LIGHTHOUSE_NO_STAR: "1" } }],
  ])("stays quiet for %s", (_, override) => {
    expect(starPrompt({ ...base, ...override })).toBeNull();
  });

  it.each(["", "0", "false", "FALSE"])("treats CI=%j as unset", (value) => {
    expect(starPrompt({ ...base, env: { CI: value } })).toContain(REPO_URL);
  });
});
