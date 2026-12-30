import { defineConfig } from "vitest/config";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = import.meta.dirname;

const coreVersion = (
  JSON.parse(readFileSync("packages/core/package.json", "utf8")) as {
    version: string;
  }
).version;

export default defineConfig({
  // As tsup defines it for the bundle; see packages/core/src/registry-summary.ts.
  define: { __AGENT_LIGHTHOUSE_CORE_VERSION__: JSON.stringify(coreVersion) },
  test: {
    globals: true,
    environment: "node",
    include: [
      "packages/**/*.{test,spec}.ts",
      "scripts/**/*.test.ts",
      "tests/**/*.test.ts",
    ],
    // Allow bounded DOM and orchestrator checks time on small CI runners.
    testTimeout: 30_000,
    // Tests exercise failure paths on purpose; the fetcher's warn lines about
    // them are noise in a green run. `LOG_LEVEL=debug pnpm test` brings
    // everything back.
    env: { LOG_LEVEL: process.env["LOG_LEVEL"] ?? "error" },
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "json-summary", "html"],
      reportsDirectory: "coverage",
      // Source only. Tests, build output, fixtures and the Astro pages (which
      // vitest never renders) would otherwise dilute the figure.
      include: ["packages/*/src/**/*.ts"],
      exclude: [
        "**/*.test.ts",
        "**/*.d.ts",
        "**/__tests__/**",
        "**/__fixtures__/**",
        "**/test-utils.ts",
        "**/_test-utils.ts",
        "packages/core/src/tests/**",
        "packages/core/src/audits/proposed/**",
        "packages/website/src/pages/**",
        // Entry points: each connects a transport or reads process.argv at
        // module scope and runs on import, so a test can never reach one.
        // Their logic lives in options.ts and tool.ts, which are covered; what
        // is left is console printing and process.exit.
        "packages/cli/src/main.ts",
        "packages/mcp/src/server.ts",
        // Astro build-time config, never evaluated by vitest.
        "packages/website/src/content.config.ts",
      ],
    },
    alias: {
      // Before the root key: an alias matches by prefix, so the root entry
      // would otherwise turn the subpath into `src/index.ts/contracts`.
      "@forkpoint/agent-lighthouse-core/schemas": resolve(
        root,
        "packages/core/src/schemas.ts",
      ),
      "@forkpoint/agent-lighthouse-core/contracts": resolve(
        root,
        "packages/core/src/contracts.ts",
      ),
      "@forkpoint/agent-lighthouse-core": resolve(
        root,
        "packages/core/src/index.ts",
      ),
      "@forkpoint/agent-lighthouse-report": resolve(
        root,
        "packages/report/src/index.ts",
      ),
      "@forkpoint/agent-lighthouse-mcp": resolve(
        root,
        "packages/mcp/src/index.ts",
      ),
      "@forkpoint/agent-lighthouse-server": resolve(
        root,
        "packages/server/src/index.ts",
      ),
    },
  },
});
