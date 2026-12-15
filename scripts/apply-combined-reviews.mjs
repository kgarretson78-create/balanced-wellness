import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

// One combined set of featured Google reviews from both locations
// (asked for by Kelli on 2026-12-15). Review wording is copied exactly from
// each location's public Google listing, read on 2026-12-15. Google shows
// only relative dates to signed-out visitors, so the cards show the location
// and no date. Runs after apply-release-one, on the final bundle and HTML.

const root = resolve(process.argv[2] || "dist");
const kingsport = "https://search.google.com/local/reviews?placeid=ChIJKQoWMrqNWogRGX59rZHt7-s";
const jonesborough = "https://search.google.com/local/reviews?placeid=ChIJV6CfqZ9jWogRj-QjFeenjIM";

const reviews = [
  { name: "Kellie Redmond", location: "Kingsport", sourceUrl: kingsport,
    text: "I had the BEST experience at this med spa today!!! From the moment I walked in, Maddie at the front desk was so incredibly kind, friendly, and welcoming—it instantly set the tone for such a great visit! Shelly, the PA, truly went above and beyond during my appointment and made me feel so cared for and comfortable every step of the way. Everything went absolutely fabulous, and I couldn’t be happier with how it all turned out!!! I left feeling amazing and will 1000% be coming back—highly recommend!!!" },
  { name: "kathleen osowski", location: "Jonesborough", sourceUrl: jonesborough,
    text: "I only worked with Victoria Led for a natural exfoliating facial- it was a long relaxing therapeutic facial using many natural products. She was fabulous- great massage on head and face- great knowledge and technique. Strongly recommend a facial with Victoria. Environment is beautiful and relaxing in Jonesborough. Facial area is upstairs away from the front desk so very tranquil. Loved it!" },
  { name: "Donna Pratt-Weills", location: "Kingsport", sourceUrl: kingsport,
    text: "The ladies here are so incredibly sweet! I’ve had Botox done years ago. So, I had an idea how much I would need. They were right on point. They did not try to say I needed an excessive amount like some places will do. They gave me an honest opinion and I really appreciated that! I highly recommend you pay them a visit soon! Their deals are the best on top of everything else!!!" },
  { name: "Monica Redden", location: "Jonesborough", sourceUrl: jonesborough,
    text: "I just love Shelly and everyone at the establishment! Shelly really listens to what the client would like to see and then she explains the options very well. I’ve been a client for about 2 years and she is amazing. I’ve had facials ,IV therapy, Daxxify, and filler done at her office. She has memberships that are available and she also uses Alle as well as Cherry and other options. Specials on facials also every month. Victoria did my facial and I felt amazing and looked hydrated after. Very happy." },
  { name: "Jessica Bowen", location: "Kingsport", sourceUrl: kingsport,
    text: "I cannot say enough wonderful things about this medical spa! From the moment you walk through the door, you’re greeted with genuine warmth and kindness. The ladies here are not only incredibly skilled at what they do, but they also make you feel like you’re part of their family. I’ve been coming here for different services and every time has been such a positive experience. They take the time to listen to your goals, explain the process thoroughly, and make sure you’re comfortable every step of the way. Their attention to detail is unmatched, and the results are always natural, beautiful, and exactly what I hoped for. Beyond the amazing results, it’s the atmosphere and the people that make this place so special. They truly care about their clients, and it shows in every interaction. I always leave feeling confident, cared for, and excited for my next visit. If you’re looking for a place where you’ll be treated with skill, professionalism, and genuine care, this is it. Highly recommend!" },
  { name: "Elizabeth Carver", location: "Jonesborough", sourceUrl: jonesborough, reviewUrl: "https://share.google/VJdLxVrHFlBLKV5Wq",
    text: "Excellent customer service and support. Very uplifting and informative. Shelly was kind and honest. Justin was also super approachable and supportive. Thanks again." },
].map((r) => ({ ...r, stars: 5 }));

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
const match = indexHtml.match(/\/assets\/(index-release1-[a-f0-9]+\.js)/);
if (!match) throw new Error("Release bundle not found in index.html");
const oldBundle = match[1];
let js = readFileSync(join(root, "assets", oldBundle), "utf8");

// Sources: both locations, Kingsport first.
js = replaceExactly(js,
  `Ol=[{location:"Jonesborough",url:"${jonesborough}"}]`,
  `Ol=[{location:"Kingsport",url:"${kingsport}"},{location:"Jonesborough",url:"${jonesborough}"}]`,
  "review sources");

// Reviews: replace the whole array.
const start = js.indexOf('xv=[{name:"Wendy Finney"');
const end = js.indexOf("];function pE(){", start);
if (start < 0 || end < 0 || js.indexOf('xv=[{name:"Wendy Finney"', start + 1) >= 0) throw new Error("Reviews array not found exactly once");
js = js.slice(0, start) + "xv=" + JSON.stringify(reviews) + js.slice(end + 1);

// Card footer: location and source, no date.
js = replaceExactly(js,
  'children:[e.location," · ",n.jsx("time",{dateTime:e.date,children:new Date(`${e.date}T12:00:00Z`).toLocaleDateString("en-US",{year:"numeric",month:"long",day:"numeric",timeZone:"UTC"})})]',
  'children:[e.location," · Google review"]',
  "card footer");
js = replaceExactly(js, "},`${e.name}-${e.date}`))", "},e.name))", "card key");

// Intro line.
js = replaceExactly(js,
  'children:"A selection of five-star reviews. These are not all reviews or an overall rating."',
  'children:"Five-star reviews from our Kingsport and Jonesborough patients. A selection, not every review. Individual experiences vary."',
  "intro line");

const hash = createHash("sha256").update(js).digest("hex").slice(0, 12);
const newBundle = `index-reviews-${hash}.js`;
writeFileSync(join(root, "assets", newBundle), js);

let pages = 0;
for (const path of htmlFiles(root)) {
  const html = readFileSync(path, "utf8");
  if (!html.includes(`/assets/${oldBundle}`)) continue;
  writeFileSync(path, html.split(`/assets/${oldBundle}`).join(`/assets/${newBundle}`));
  pages++;
}
if (!pages) throw new Error("No page uses the release bundle");
console.log(`Combined ${reviews.length} reviews from both locations into ${newBundle} on ${pages} pages`);
