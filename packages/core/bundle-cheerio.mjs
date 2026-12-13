// npm consumers do not inherit workspace overrides. Ship only Cheerio's
// document loader, resolved against the same selector parser we test.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { build } from "esbuild";
import { rollup } from "rollup";
import { dts } from "rollup-plugin-dts";

const { metafile } = await build({
  stdin: {
    contents: 'export { load } from "cheerio"',
    resolveDir: process.cwd(),
  },
  conditions: ["browser"],
  platform: "node",
  format: "cjs",
  bundle: true,
  external: ["domhandler"],
  outfile: "dist/cheerio.js",
  metafile: true,
});

// Preserve the licenses of the exact transitive modules esbuild selected.
const licenses = new Map();
for (const input of Object.keys(metafile.inputs)) {
  const match = input.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//);
  if (!match) continue;
  const dir = match[1];
  if (licenses.has(dir)) continue;
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const text =
    pkg.name === "boolbase" && pkg.license === "ISC"
      ? `ISC License — ${pkg.author}

Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`
      : readFileSync(join(dir, "LICENSE"), "utf8");
  licenses.set(dir, `${pkg.name}@${pkg.version}\n${text}`);
}
writeFileSync("dist/cheerio.LICENSE.txt", [...licenses.values()].join("\n\n"));

// Preserve CheerioAPI in the public type surface without requiring the
// consumer to install an additional copy of the old selector dependency.
const types = await rollup({
  input: "cheerio-types.d.ts",
  external: ["domhandler", "undici", "encoding-sniffer", /^node:/],
  plugins: [dts({ respectExternal: true })],
});
await types.write({ file: "dist/cheerio.d.ts", format: "es" });
await types.close();
for (const name of readdirSync("dist", { recursive: true })) {
  if (!name.endsWith(".d.ts")) continue;
  const file = join("dist", name);
  const original = readFileSync(file, "utf8");
  const path = relative(dirname(file), resolve("dist/cheerio.js"))
    .split(sep)
    .join("/");
  const updated = original.replaceAll(
    'from "cheerio"',
    `from "${path.startsWith(".") ? path : "./" + path}"`,
  );
  if (updated !== original) writeFileSync(file, updated);
}
