import { readFileSync, readdirSync } from "node:fs";
import { Scanner } from "@tailwindcss/oxide";
import { compile } from "tailwindcss";
import { optimize } from "@tailwindcss/node";
import { defineConfig } from "tsup";

const packageVersion = process.env.npm_package_version ?? "unknown";

// Compile utility classes once. Opening a saved report requires no network.
async function reportCss() {
  const scanner = new Scanner({ sources: [] });
  const candidates = scanner.scanFiles(
    readdirSync("src")
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
      .map((name) => ({
        content: readFileSync(`src/${name}`, "utf8"),
        extension: "ts",
      })),
  );
  const base = readFileSync(
    new URL(import.meta.resolve("tailwindcss/index.css")),
    "utf8",
  );
  const compiler = await compile(`${base}
    @custom-variant dark (&:where(.dark, .dark *));
    @theme {
      --color-brand-500: #6366f1;
      --color-brand-600: #4f46e5;
      --font-sans: "Avenir Next", "Segoe UI", system-ui, sans-serif;
      --font-mono: "JetBrains Mono", Menlo, monospace;
    }`);
  return optimize(compiler.build(candidates), { minify: true }).code;
}

export default defineConfig(async () => ({
  entry: ["src/index.ts"],
  format: ["cjs", "esm"],
  define: {
    __REPORT_CSS__: JSON.stringify(await reportCss()),
    __PACKAGE_VERSION__: JSON.stringify(packageVersion),
  },
  // TypeScript 7 emits declarations after the JavaScript bundle.
  dts: false,
  clean: true,
  sourcemap: true,
  splitting: false,
}));
