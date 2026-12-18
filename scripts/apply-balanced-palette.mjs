// Apply the Balanced palette after all static pages have been published.
// Keep the checked release and its original versioned assets intact.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

const root = process.argv[2] || "dist";
const palette = {
  "4b3e3d":"383838", "5d4c49":"484848", "463635":"333333", "38261f":"181818", "302019":"181818",
  f8d0d0:"f3d5c5", fce8e8:"fae4d6", fceaea:"fbe9dc", f1dfdf:"f3d5c5",
  f1e4e9:"f8e3d5", f3e4df:"f3d5c5", f7f3ec:"fff9f1", fbf8f1:"fff9f1",
  fcfaf9:"fff9f1", f8ece9:"fae4d6", f4d6d2:"f3d5c5", f6deda:"f3d5c5",
  f9f2f1:"fff1e6", ead0cb:"efcbb3", ecd5da:"f3d5c5", d8bfc5:"dfbd99",
  "865b6c":"181818", "805869":"76442c", "805364":"784221", "8c5c68":"85511d",
  "9a6573":"84521e", "955e65":"86412e", "9c6a63":"965a18", "7a4a45":"784621",
  "594950":"484848", "40373b":"181818", "332a2d":"181818", "171515":"181818",
  "211e1c":"181818", "1b1918":"181818", "5e5357":"484848", "68565c":"484848",
  d7a29b:"d9a441", b8956a:"895821", e3b9b3:"efc471", e6b9b3:"efc471",
  f6dcd5:"f7d899", f5e7e4:"fff1d7", c79bab:"e9ac95", efebe4:"f3d5c5"
};
function warm(css) {
  return css.replace(/(?<!\\)#([\da-f]{6})(?=[\da-f]{2}\b|\b)/gi,
    (hex, code) => palette[code.toLowerCase()] ? "#" + palette[code.toLowerCase()] : hex);
}
const accents = [
  ":root{--background:34 100% 97%;--foreground:0 0% 9.41%;--secondary:21 66% 91%;--blush:18 66% 75%;--blush-ink:14 45% 34%;--gold:39 67% 55%;--gold-ink:32 70% 29%;--champagne:38 75% 73%;--ring:32 70% 29%}",
  'aside[aria-label="Head Spa in Jonesborough"]{background:#fff0e3!important;color:#181818!important;border-color:#dfbd99!important}',
  'aside[aria-label="Holiday offers"]{background:#181818!important;color:#fff9f1!important}',
  ".bw-hero-rule{background:#b67b21}",
  ".bw-site-header .bw-header-book{background:#d9a441;color:#181818;border-color:#ac731b}",
  ".bw-site-header .bw-header-book:hover{background:#181818;color:#fff9f1}",
  ".bw-hero .bw-button,.bw-final-cta .bw-button{box-shadow:inset 0 -3px #d9a441}",
  ".bw-treatment-section .bw-text-link{color:#f7d899}"
].join("\n");
const original = readFileSync(join(root,"index.html"),"utf8").match(/\/assets\/index-[\w-]+\.css/)?.[0];
if (original) {
  const css = warm(readFileSync(join(root, original),"utf8")) + "\n" + accents;
  const asset = "/assets/balanced-" + createHash("sha256").update(css).digest("hex").slice(0,12) + ".css";
  writeFileSync(join(root, asset),css);
  function update(dir) {
    for (const entry of readdirSync(dir,{withFileTypes:true})) {
      const path = join(dir,entry.name);
      if (entry.isDirectory()) update(path);
      else if (path.endsWith(".html")) {
        const html = readFileSync(path,"utf8");
        const next = html.replaceAll(original,asset).replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,warm);
        if (html !== next) writeFileSync(path,next);
      }
    }
  }
  update(root);
  console.log("Applied Balanced nude blush and gold palette",asset);
} else {
  console.warn("No original Balanced stylesheet found");
}
