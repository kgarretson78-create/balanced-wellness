import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

// Branded booking page (asked for by Kelli on 2026-12-17: her own page, styled
// like Skindulgence's Pabau booking flow, that links into Podium).
// public/book/index.html is a standalone page. It replaces the prerendered
// /book, /book-now and /social-booking pages, and the SPA's routes for those
// paths load it with a full page load. Runs after apply-combined-reviews.

const root = resolve(process.argv[2] || "dist");
const page = readFileSync("public/book/index.html", "utf8");
for (const route of ["book", "book-now", "social-booking"]) {
  mkdirSync(join(root, route), { recursive: true });
  writeFileSync(join(root, route, "index.html"), page);
}

function replaceExactly(text, before, after, where) {
  const n = text.split(before).length - 1;
  if (n !== 1) throw new Error(`${where}: expected 1 match, found ${n}: ${before.slice(0, 100)}`);
  return text.replace(before, () => after);
}
function htmlFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? htmlFiles(p) : e.name.endsWith(".html") ? [p] : [];
  });
}

const indexHtml = readFileSync(join(root, "index.html"), "utf8");
const match = indexHtml.match(/\/assets\/(index-reviews-[a-f0-9]+\.js)/);
if (!match) throw new Error("publish-booking-page: index-reviews bundle not found in dist/index.html");
const oldBundle = match[1];
let js = readFileSync(join(root, "assets", oldBundle), "utf8");

// A client-side link to /book loads the standalone page from the server.
js = replaceExactly(js, "function tp(){",
  'function bwBook(){if(typeof window<"u"&&!window.__bwBook){window.__bwBook=1;window.location.replace(window.location.pathname+window.location.search+window.location.hash)}return null}function tp(){',
  "booking component");
for (const route of ["/book", "/book-now", "/social-booking"]) {
  js = replaceExactly(js, `n.jsx(fe,{path:"${route}",component:tp})`, `n.jsx(fe,{path:"${route}",component:bwBook})`, `route ${route}`);
}

const hash = createHash("sha256").update(js).digest("hex").slice(0, 12);
const newBundle = `index-booking-${hash}.js`;
writeFileSync(join(root, "assets", newBundle), js);
for (const path of htmlFiles(root)) {
  const html = readFileSync(path, "utf8");
  if (html.includes(`/assets/${oldBundle}`)) writeFileSync(path, html.split(`/assets/${oldBundle}`).join(`/assets/${newBundle}`));
}
console.log(`Published booking page; bundle ${oldBundle} -> ${newBundle}`);
