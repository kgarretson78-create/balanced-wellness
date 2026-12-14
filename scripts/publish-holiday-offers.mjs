import {cpSync, existsSync, readFileSync, writeFileSync} from "node:fs";
// Publish the standalone holiday offers page beside the approved release.
// The server's prerendered-route handler serves dist/holiday-offers/index.html at /holiday-offers.
cpSync("public/holiday-offers", "dist/holiday-offers", { recursive: true });
const sitemap = "dist/sitemap.xml";
const loc = "<url><loc>https://www.balancedmedicalspa.com/holiday-offers</loc></url>";
if (existsSync(sitemap)) {
  const xml = readFileSync(sitemap, "utf8");
  if (!xml.includes("/holiday-offers<")) writeFileSync(sitemap, xml.replace("</urlset>", loc + "\n</urlset>"));
}
console.log("Published /holiday-offers");
