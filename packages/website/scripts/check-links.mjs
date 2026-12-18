import { readdirSync, readFileSync } from "node:fs";
import { sep } from "node:path";
import { JSDOM } from "jsdom";

// Inspect the final public slices, including links inside collapsed sections.
const root = new URL("../dist/", import.meta.url);
const base = new URL("https://forkpoint.github.io/agent-lighthouse/");
const files = readdirSync(root, { recursive: true, withFileTypes: false }).map(
  (file) => file.split(sep).join("/"),
);
const pages = new Map();
const targets = new Set(files.filter((file) => !file.endsWith(".html")));
for (const file of files.filter((name) => name.endsWith(".html"))) {
  const doc = JSDOM.fragment(readFileSync(new URL(file, root), "utf8"));
  pages.set(file, {
    ids: new Set([...doc.querySelectorAll("[id]")].map((node) => node.id)),
    links: new Set(
      [...doc.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")),
    ),
  });
}

const failures = [];
let checked = 0;
for (const [file, { links }] of pages) {
  for (const href of links) {
    const url = new URL(href, new URL(file.replace(/index\.html$/, ""), base));
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname))
      continue;
    checked++;
    const path = decodeURIComponent(url.pathname.slice(base.pathname.length));
    const page =
      pages.get(path) ??
      pages.get(path.replace(/\/?$/, "/index.html").replace(/^\//, ""));
    if (!page && targets.has(path)) continue;
    if (
      !page ||
      (url.hash && !page.ids.has(decodeURIComponent(url.hash.slice(1))))
    ) {
      failures.push(`${file} → ${href}`);
    }
  }
}
if (failures.length)
  throw new Error("Unresolved site links\n" + failures.join("\n"));
// A base that drifts from astro.config.mjs would skip every link as external.
if (checked === 0)
  throw new Error(
    `No internal links matched ${base.href}; check the site base.`,
  );
console.log(
  `${checked} internal links checked across ${pages.size} HTML files.`,
);
