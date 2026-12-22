export const REPO_URL = "https://github.com/ForkPoint/agent-lighthouse";

export interface StarPromptContext {
  /** Whether the terminal report was printed. */
  terminalReport: boolean;
  silent: boolean;
  progressJson: boolean;
  /** Whether both stdout and stderr are attached to a terminal. */
  interactive: boolean;
  env: NodeJS.ProcessEnv;
}

/**
 * The one-line request for a GitHub star, or null where it would be noise:
 * a non-interactive run, CI, machine-readable progress, --silent, or a run
 * that printed no terminal report. AGENT_LIGHTHOUSE_NO_STAR=1 turns it off.
 */
export function starPrompt(ctx: StarPromptContext): string | null {
  if (!ctx.terminalReport || ctx.silent || ctx.progressJson) return null;
  if (!ctx.interactive) return null;
  if (isSet(ctx.env["CI"]) || isSet(ctx.env["AGENT_LIGHTHOUSE_NO_STAR"]))
    return null;
  return `\x1b[90mFound this useful? A star helps others find it: ${REPO_URL}\x1b[0m`;
}

function isSet(value: string | undefined): boolean {
  return (
    value !== undefined &&
    value !== "" &&
    value !== "0" &&
    value.toLowerCase() !== "false"
  );
}
