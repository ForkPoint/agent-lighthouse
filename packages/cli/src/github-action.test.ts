import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, it } from "vitest";

const action = readFileSync(resolve(__dirname, "../../../action.yml"), "utf8");
const script = action.match(/run: \|\n((?: {8}[^\n]*\n|\n)+)/)?.[1];
const url = "https://example.test/shop?country=bg&lang=en";
const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function run(version: string) {
  if (!script) throw new Error("Missing audit step");
  const root = mkdtempSync(join(tmpdir(), "al-action-"));
  temps.push(root);
  const argsFile = join(root, "npx-args");
  const outputFile = join(root, "github-output");
  writeFileSync(outputFile, "");
  // Record argument boundaries and write a stub report set without
  // installing or scanning anything.
  const stub = `npx() {
  printf '%s\\n' "$@" > "$ARGS_FILE"
  for arg in "$@"; do
    case "$arg" in --output-dir=*) dir="\${arg#--output-dir=}" ;; esac
  done
  for ext in json html md; do echo report > "$dir/agent-lighthouse-report.$ext"; done
}`;
  const result = spawnSync("bash", ["-eu", "-c", `${stub}\n${script}`], {
    encoding: "utf8",
    env: {
      ...process.env,
      ARGS_FILE: argsFile,
      RUNNER_TEMP: root,
      GITHUB_OUTPUT: outputFile,
      AL_CLI_VERSION: version,
      AL_URL: url,
      AL_OUTPUT_DIR: join(root, "scan results"),
      AL_MIN_SCORE: "80",
      AL_ASSERT_CATEGORY: "structured-data:85",
    },
  });
  const args = (() => {
    try {
      return readFileSync(argsFile, "utf8").trim().split("\n");
    } catch {
      return [];
    }
  })();
  return { ...result, args };
}

it.each(["latest", "12.0.0"])(
  "runs requested CLI %s with intact arguments",
  (version) => {
    const result = run(version);

    expect(result.status).toBe(0);
    expect(result.args.slice(0, 4)).toEqual([
      "-y",
      `@forkpoint/agent-lighthouse@${version}`,
      url,
      "--output=terminal,html,json,md",
    ]);
    expect(result.args[4]).toMatch(/^--output-dir=.*agent-lighthouse\./);
    expect(result.args.slice(5)).toEqual([
      "--min-score=80",
      "--assert-category=structured-data:85",
    ]);
  },
);

it("explains unsupported version ranges before running the CLI", () => {
  const result = run("^10");

  expect(result.status).toBe(1);
  expect(result.stderr).toContain("exact published version");
  expect(result.args).toEqual([]);
});
