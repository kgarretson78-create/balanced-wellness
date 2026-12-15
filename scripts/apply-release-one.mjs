import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

// Release one of the Balanced website plan (approved by Kelli on 2026-12-15):
// direct booking on location pages, a real /book page, +1 phone links,
// both locations in the static schema, new titles, merged duplicate location
// pages, and compliance wording. Runs last, on the final bundle and HTML.
// Every replacement is guarded by an exact count so a changed release fails the build.

const root = resolve(process.argv[2] || "dist");
const origin = "https://www.balancedmedicalspa.com";
const kingsportBooking = "https://booking.podium.com/medspa/01930831-564b-7342-98d8-620e43a707e7";
const jonesboroughBooking = "https://booking.podium.com/medspa/019c25c3-bfb8-7652-9b53-3b7f41adc505";

function replaceExactly(text, before, after, expected = 1, where = "") {
  const actual = text.split(before).length - 1;
  if (actual !== expected) throw new Error(`${where}: expected ${expected} matches, found ${actual}: ${before.slice(0, 100)}`);
  return text.split(before).join(after);
}
function replaceAtLeast(text, before, after, minimum, where = "") {
  const actual = text.split(before).length - 1;
  if (actual < minimum) throw new Error(`${where}: expected at least ${minimum} matches, found ${actual}: ${before.slice(0, 100)}`);
  return text.split(before).join(after);
}
function htmlFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? htmlFiles(path) : entry.name.endsWith(".html") ? [path] : [];
  });
}
const escapeHtml = (s) => s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const routeOf = (path) => "/" + relative(root, path).replaceAll("\\", "/").replace(/\/?index\.html$/, "");

// Wording shared by the bundle and the prerendered pages.
const sharedWording = [
  // Phone links in the +1 form so every phone and click-to-call tool dials correctly.
  ['tel:"423-765-1393"', 'tel:"+14237651393"'],
  ['tel:"423-646-2169"', 'tel:"+14236462169"'],
  ['tel:423-765-1393"', 'tel:+14237651393"'],
  ['tel:423-646-2169"', 'tel:+14236462169"'],
  ['tel:4237651393"', 'tel:+14237651393"'],
  ['tel:4236462169"', 'tel:+14236462169"'],
  ['tel:4239462075"', 'tel:+14239462075"'],
  // Provider credentials: say licensed unless each provider holds a named board certification.
  ["licensed medical professionals including nurse practitioners and board-certified physicians", "licensed medical professionals"],
  ["board-certified medical professionals", "licensed medical professionals"],
  ["Board-certified and licensed medical providers", "Licensed medical providers"],
  ["Board-certified providers", "Licensed medical providers"],
  ["board-certified providers", "licensed medical providers"],
  // Botox claims.
  ["Starting Botox in your late 20s or 30s can prevent wrinkles from forming in the first place.", "Regular treatment can soften lines from expressions before they deepen. Results vary."],
  ["is the world's most popular cosmetic treatment — and for good reason.", "is FDA-approved to temporarily improve the look of moderate to severe frown lines, forehead lines and crow's feet in adults."],
  ["is the world&#39;s most popular cosmetic treatment — and for good reason.", "is FDA-approved to temporarily improve the look of moderate to severe frown lines, forehead lines and crow&#39;s feet in adults."],
  ["6+ months", "6 months"],
  // Duplicate location pages now redirect to one page each.
  ['path:"/kingsport-med-spa",desc:', 'path:"/medical-spa-kingsport-tn",desc:'],
  ['path:"/jonesborough-med-spa",desc:', 'path:"/medical-spa-jonesborough-tn",desc:'],
  ['href="/kingsport-med-spa"', 'href="/medical-spa-kingsport-tn"'],
  ['href="/jonesborough-med-spa"', 'href="/medical-spa-jonesborough-tn"'],
];
function applyShared(text) {
  for (const [before, after] of sharedWording) text = text.split(before).join(after);
  return text;
}

// New titles and descriptions. Old values are guarded in the bundle.
const metadata = {
  "/": {
    oldTitle: "Balanced Wellness Medical Spa | Kingsport & Jonesborough TN | Book a Free Consultation",
    oldDescription: "Medical spa in Kingsport TN and Jonesborough TN offering Botox, dermal fillers, RF microneedling, CO2 laser, medical weight loss, and hormone optimization. Explore services and book a consultation.",
    title: "Med Spa in Kingsport & Jonesborough TN | Balanced Wellness",
    description: "Botox, filler, laser, RF microneedling, weight loss and IV therapy at two Tri-Cities locations. Free consultations and evening hours in Kingsport. Book online.",
  },
  "/medical-spa-kingsport-tn": {
    oldTitle: "Medical Spa Kingsport TN | Balanced Wellness Medical Spa",
    oldDescription: "Kingsport TN's premier medical spa — Balanced Wellness Medical Spa offers Botox, fillers, laser treatments, medical weight loss, hormone therapy, and IV therapy. Board-certified providers. Book a free consultation.",
    title: "Med Spa Kingsport TN | Balanced Wellness Medical Spa",
    description: "Balanced Wellness on S John B Dennis Hwy: Botox, filler, laser and wellness care, open until 7 PM Monday to Thursday. Book online or call (423) 765-1393.",
  },
  "/medical-spa-jonesborough-tn": {
    oldTitle: "Medical Spa Jonesborough TN | Balanced Wellness Medical Spa",
    oldDescription: "Medical spa in Jonesborough TN — Balanced Wellness offers Botox, fillers, laser treatments, medical weight loss, and hormone therapy. Located at 120 South Cherokee St. Free consultations.",
    title: "Med Spa Jonesborough TN | Balanced Wellness Medical Spa",
    description: "Balanced Wellness on S Cherokee St, near Johnson City: Botox, fillers, Head Spa, IV therapy and medical weight loss. Book online or call (423) 646-2169.",
  },
  "/botox-kingsport-tn": {
    oldTitle: "Botox in Kingsport TN | Pricing, Units & Free Consult | Balanced Wellness",
    oldDescription: "Botox in Kingsport TN at Balanced Wellness Medical Spa. Conservative, natural-looking results from experienced medical injectors. 10–15 minute treatments, no downtime, results in 3–7 days. Free consultation — call (423) 765-1393.",
    title: "Botox in Kingsport TN | Balanced Wellness Medical Spa",
    description: "Natural-looking Botox, Dysport and Daxxify from licensed medical providers. Free consultation. Book online or call (423) 765-1393.",
  },
};

// Both locations, with street address, phone and hours, in the static schema too.
const locations = [
  {
    "@type": "MedicalBusiness",
    "@id": `${origin}/medical-spa-kingsport-tn#location`,
    name: "Balanced Wellness Medical Spa - Kingsport",
    url: `${origin}/medical-spa-kingsport-tn`,
    telephone: "+1-423-765-1393",
    address: { "@type": "PostalAddress", streetAddress: "1309 S John B Dennis Hwy, Ste 104", addressLocality: "Kingsport", addressRegion: "TN", postalCode: "37660", addressCountry: "US" },
    geo: { "@type": "GeoCoordinates", latitude: 36.5484, longitude: -82.5618 },
    hasMap: "https://maps.google.com/?q=1309+S+John+B+Dennis+Hwy,+Ste+104,+Kingsport,+TN+37660",
    openingHoursSpecification: [
      { "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday"], opens: "10:00", closes: "19:00" },
      { "@type": "OpeningHoursSpecification", dayOfWeek: ["Friday"], opens: "09:00", closes: "13:00" },
    ],
  },
  {
    "@type": "MedicalBusiness",
    "@id": `${origin}/medical-spa-jonesborough-tn#location`,
    name: "Balanced Wellness Medical Spa - Jonesborough",
    url: `${origin}/medical-spa-jonesborough-tn`,
    telephone: "+1-423-646-2169",
    address: { "@type": "PostalAddress", streetAddress: "120 South Cherokee St", addressLocality: "Jonesborough", addressRegion: "TN", postalCode: "37659", addressCountry: "US" },
    geo: { "@type": "GeoCoordinates", latitude: 36.2948, longitude: -82.4732 },
    hasMap: "https://maps.google.com/?q=120+South+Cherokee+St,+Jonesborough,+TN+37659",
    openingHoursSpecification: [
      { "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday"], opens: "10:00", closes: "18:00" },
      { "@type": "OpeningHoursSpecification", dayOfWeek: ["Friday"], opens: "09:00", closes: "13:00" },
    ],
  },
];

// A real booking page that works before any script loads.
const bookContent = `<div id="prerender-content" data-prerender>
      <main style="max-width:640px;margin:0 auto;padding:32px 20px;font-family:'Open Sans',Arial,sans-serif;color:#40373b">
        <h1 style="font-family:Georgia,serif;font-size:32px;margin:0 0 8px">Book your visit</h1>
        <p style="margin:0 0 24px">Pick your location to choose a time online, or call us.</p>
        <section aria-label="Kingsport" style="border:1px solid #eadbd8;border-radius:12px;padding:20px;margin-bottom:16px">
          <h2 style="font-family:Georgia,serif;margin:0 0 6px">Kingsport</h2>
          <p style="margin:0 0 6px">1309 S John B Dennis Hwy, Suite 104, Kingsport, TN 37660</p>
          <p style="margin:0 0 14px">Monday to Thursday 10 AM to 7 PM · Friday 9 AM to 1 PM</p>
          <p style="margin:0"><a href="${kingsportBooking}" rel="noopener" style="display:inline-block;background:#40373b;color:#fbf8f1;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:600">Book in Kingsport</a> &nbsp; <a href="tel:+14237651393">Call (423) 765-1393</a></p>
        </section>
        <section aria-label="Jonesborough" style="border:1px solid #eadbd8;border-radius:12px;padding:20px;margin-bottom:16px">
          <h2 style="font-family:Georgia,serif;margin:0 0 6px">Jonesborough</h2>
          <p style="margin:0 0 6px">120 South Cherokee St, Jonesborough, TN 37659</p>
          <p style="margin:0 0 14px">Monday to Thursday 10 AM to 6 PM · Friday 9 AM to 1 PM</p>
          <p style="margin:0"><a href="${jonesboroughBooking}" rel="noopener" style="display:inline-block;background:#40373b;color:#fbf8f1;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:600">Book in Jonesborough</a> &nbsp; <a href="tel:+14236462169">Call (423) 646-2169</a></p>
        </section>
        <p><a href="/memberships-and-gift-cards">Memberships &amp; gift cards</a> · <a href="/">Balanced Wellness Medical Spa home</a></p>
      </main>
    </div>
  </div>`;

// ---------- Bundle ----------
const homeHtml = readFileSync(join(root, "index.html"), "utf8");
const bundleMatch = homeHtml.match(/\/assets\/(index-[A-Za-z0-9-]+\.js)/);
if (!bundleMatch) throw new Error("Homepage bundle not found");
const bundle = bundleMatch[1];
let js = readFileSync(join(root, "assets", bundle), "utf8");
const B = (before, after, expected = 1) => { js = replaceExactly(js, before, after, expected, "bundle"); };

// Book buttons on a location page or a location's service page open that
// location's calendar directly; the location chooser stays everywhere else.
B("p=v.useCallback(x=>{l(x==null?void 0:x.service),u((x==null?void 0:x.remember)??!0),s(!0)},[])",
  'p=v.useCallback(x=>{const h=typeof window<"u"?window.location.pathname.replace(/\\/+$/,""):"",k=/^\\/(kingsport-med-spa|[a-z0-9-]+-kingsport-tn)$/.test(h)?Yt.kingsport:/^\\/(jonesborough-med-spa|[a-z0-9-]+-jonesborough-tn)$/.test(h)?Yt.jonesborough:null;if(k&&k.bookingUrl){yi(k.id),window.open(k.bookingUrl,"_blank","noopener,noreferrer");return}l(x==null?void 0:x.service),u((x==null?void 0:x.remember)??!0),s(!0)},[])');
B('Yt={kingsport:{id:"kingsport"', 'Yt={kingsport:{id:"kingsport"');
B("bookingUrl:kT", "bookingUrl:kT");
B("bookingUrl:NT", "bookingUrl:NT");

// Kelli works for the management company, not the medical practice.
B('founder:{"@type":"Person",name:"Kelli Griffey",jobTitle:"COO"},', "");
B('title:"COO · Founder of KelliAI · Healthcare Consultant"', 'title:"COO, Griffey Holdings · Founder of KelliAI · Healthcare Consultant"');
B("Kelli Garretson Griffey serves as COO of Balanced Wellness Medical Spa and is the founder of KelliAI,",
  "Kelli Garretson Griffey is COO of Griffey Holdings, the management company that supports Balanced Wellness Medical Spa's business operations, and the founder of KelliAI,");
B("She helps lead operations, growth, technology, and patient experience across the practice while supporting the team's mission to deliver personalized, high-quality aesthetic and wellness care.",
  "Through Griffey Holdings, she supports business operations, growth, technology, and the patient experience, while all clinical decisions stay with the practice's licensed medical providers.");
B('alt:"Kelli Garretson Griffey, MBA, COO and Founder of KelliAI at Balanced Wellness Medical Spa."',
  'alt:"Kelli Garretson Griffey, MBA, COO of Griffey Holdings and founder of KelliAI."');

// Stephanie Childress no longer works at Balanced; her review comes off the homepage.
B(',{name:"Stephanie Childress",reviewUrl:"https://share.google/WyGF532q3XYyu9P04",location:"Jonesborough",date:"2026-06-05",stars:5,text:"Providers are wonderful! fast service for IV therapy, great estheticians. Location/clinic is gorgeous. Highly recommend",sourceUrl:Ol[0].url}', "");

// The chat assistant's Daxxify line.
B("Daxxify lasts up to 6 months!", "Daxxify may last longer for some patients.");

for (const meta of Object.values(metadata)) {
  B(`title:${JSON.stringify(meta.oldTitle)},description:${JSON.stringify(meta.oldDescription)}`,
    `title:${JSON.stringify(meta.title)},description:${JSON.stringify(meta.description)}`);
}
js = applyShared(js);
for (const banned of ["board-certified", "Board-certified", "Stephanie", "world's most popular", "6+ months", 'tel:"423', "tel:423", "founder:{"]) {
  if (js.includes(banned)) throw new Error(`bundle still contains: ${banned}`);
}
const hash = createHash("sha256").update(js).digest("hex").slice(0, 12);
const newBundle = `index-release1-${hash}.js`;
writeFileSync(join(root, "assets", newBundle), js);

// ---------- Prerendered pages ----------
const writes = [];
for (const path of htmlFiles(root)) {
  const route = routeOf(path);
  let html = readFileSync(path, "utf8");
  if (html.includes(`/assets/${bundle}`)) html = html.replaceAll(`/assets/${bundle}`, `/assets/${newBundle}`);
  html = applyShared(html);

  // Add both locations to the organization schema served before scripts load.
  html = html.replace(/(<script id="local-business-schema" type="application\/ld\+json">)([\s\S]*?)(<\/script>)/, (_m, open, body, close) => {
    const schema = JSON.parse(body);
    delete schema.founder;
    schema.department = locations;
    return open + JSON.stringify(schema).replaceAll("<", "\\u003c") + close;
  });

  const meta = metadata[route];
  if (meta) {
    const set = (regex, value, label) => {
      if (!regex.test(html)) throw new Error(`${route}: missing ${label}`);
      html = html.replace(regex, () => value);
    };
    set(/<title>[^<]*<\/title>/, `<title>${escapeHtml(meta.title)}</title>`, "title");
    set(/<meta name="description" content="[^"]*"\s*\/>/, `<meta name="description" content="${escapeHtml(meta.description)}" />`, "description");
    for (const [kind, name, value] of [["property", "og:title", meta.title], ["property", "og:description", meta.description], ["name", "twitter:title", meta.title], ["name", "twitter:description", meta.description]]) {
      const regex = new RegExp(`<meta ${kind}="${name}" content="[^"]*"\\s*/>`);
      if (regex.test(html)) html = html.replace(regex, () => `<meta ${kind}="${name}" content="${escapeHtml(value)}" />`);
    }
  }

  if (["/book", "/book-now", "/social-booking"].includes(route)) {
    const start = html.indexOf('<div id="prerender-content" data-prerender>');
    const end = html.lastIndexOf("</div>\n  </div>");
    if (start < 0 || end < start) throw new Error(`${route}: booking page body not found`);
    html = html.slice(0, start) + bookContent + html.slice(end + "</div>\n  </div>".length);
  }
  writes.push([path, html]);
}
if (!writes.some(([, html]) => html.includes(`/assets/${newBundle}`))) throw new Error("No page uses the release bundle");
for (const [path, html] of writes) {
  for (const banned of ["board-certified providers", "Board-certified providers", "board-certified medical professionals", "tel:423", "tel:\"423"]) {
    if (html.includes(banned)) throw new Error(`${path} still contains: ${banned}`);
  }
  writeFileSync(path, html);
}

// ---------- Sitemap ----------
const sitemapPath = join(root, "sitemap.xml");
let sitemap = readFileSync(sitemapPath, "utf8");
for (const slug of ["kingsport-med-spa", "jonesborough-med-spa"]) {
  const block = new RegExp(`\\s*<url>\\s*<loc>${origin.replaceAll(".", "\\.")}/${slug}</loc>[\\s\\S]*?</url>`);
  if (!block.test(sitemap)) throw new Error(`Sitemap entry missing: ${slug}`);
  sitemap = sitemap.replace(block, "");
}
writeFileSync(sitemapPath, sitemap);

console.log(`Applied release one to ${writes.length} pages with ${newBundle}`);
