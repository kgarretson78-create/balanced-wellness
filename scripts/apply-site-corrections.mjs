import { readFileSync, writeFileSync, readdirSync, cpSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = resolve(fileURLToPath(new URL('..', import.meta.url)));
const payment = JSON.parse(readFileSync(join(repository, 'src/lib/payment-options.json'), 'utf8'));
const origin = 'https://www.balancedmedicalspa.com';
const oldDescription = 'Pay in full or split into monthly payments. Balanced Wellness Medical Spa accepts Podium Payments, Affirm, Klarna, Afterpay, and credit/debit cards for treatments in Kingsport & Jonesborough TN.';
const oldFaq = 'Yes. We offer CareCredit and Ally financing options to make your treatments more accessible. Our membership plans also provide significant savings on ongoing treatments.';
const oldInsurance = 'Most aesthetic treatments are not covered by insurance. However, we offer competitive pricing, CareCredit and Ally financing, and VIP membership plans that provide significant savings on ongoing treatments.';
const insurance = 'Most aesthetic treatments are not covered by insurance. ' + payment.availability;
const escapeHtml = (s) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const safeJson = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');

function replaceExactly(text, before, after, expected = 1) {
  const actual = text.split(before).length - 1;
  if (actual !== expected) throw new Error(`Expected ${expected} matches, found ${actual}: ${before.slice(0, 100)}`);
  return text.split(before).join(after);
}
function htmlFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? htmlFiles(path) : entry.name.endsWith('.html') ? [path] : [];
  });
}
function existingDescription(js, title) {
  const start = js.indexOf(`title:${JSON.stringify(title)},description:`);
  if (start < 0) throw new Error(`Approved route metadata missing: ${title}`);
  const tail = js.slice(start + `title:${JSON.stringify(title)},description:`.length);
  const match = tail.match(/^"(?:[^"\\]|\\.)*"/);
  if (!match) throw new Error(`Cannot read approved description: ${title}`);
  return JSON.parse(match[0]);
}

export function applySiteCorrections(root = 'dist') {
  // Clean chat-header mark (the old official logo was a phone screenshot).
  cpSync(resolve('public/images/balanced-chat-mark.png'), resolve(root, 'images/balanced-chat-mark.png'));
  // Run before the existing house/hours patches and PR #44, preserving their guarded markers.
  const assetPath = join(root, 'assets/index-B-dTmdU7.js');
  let js = readFileSync(assetPath, 'utf8');
  const providersBefore = 'XE=[{name:"Podium Payments",desc:"Secure checkout link through our patient portal."},{name:"Affirm",desc:"Monthly payment plans with quick eligibility check."},{name:"Klarna",desc:"Pay in 4 interest-free installments on eligible treatments."},{name:"Afterpay",desc:"Split your purchase into smaller payments over time."},{name:"Credit / Debit Card",desc:"Visa, Mastercard, Discover, American Express."}]';
  const providers = [
    { name: 'Podium Payments', desc: 'Secure checkout link through our patient portal.' },
    ...payment.providers.map((name) => ({ name, desc: payment.providerDescription })),
    { name: 'Credit / Debit Card', desc: 'Visa, Mastercard, Discover, American Express.' },
  ];
  js = replaceExactly(js, providersBefore, `XE=${JSON.stringify(providers)}`);
  js = replaceExactly(js, oldDescription, payment.description);
  js = replaceExactly(js, oldFaq, payment.availability);
  js = replaceExactly(js, oldInsurance, insurance);
  js = replaceExactly(js, 'paymentAccepted:"Cash, Credit Card, Debit Card, CareCredit, Cherry Financing"', `paymentAccepted:${JSON.stringify(payment.paymentAccepted)}`);
  js = replaceExactly(js, 'founder:{"@type":"Person",name:"Kelli Griffey",jobTitle:"Founder & CEO"}', 'founder:{"@type":"Person",name:"Kelli Griffey",jobTitle:"COO"}');
  const introBefore = '["At Balanced Wellness Medical Spa, we believe confidence should feel accessible. Patients may choose to pay in full or explore flexible payment options through available providers including ",n.jsx("strong",{children:"Podium Payments"}),", ",n.jsx("strong",{children:"Affirm"}),","," ",n.jsx("strong",{children:"Klarna"}),", ",n.jsx("strong",{children:"Afterpay"}),", and card checkout."]';
  js = replaceExactly(js, introBefore, JSON.stringify(payment.availability + ' Card checkout and Podium Payments are also available.'));

  // Organization data is shared across all routes. Do not remove the reused static
  // node when navigating to a page that does not mount LocalBusinessSchema.
  js = replaceExactly(js, 'return()=>{const s=document.getElementById("local-business-schema");s&&s.remove()}', '');
  // The shared SEO effect also runs on Home -> payments/client-side navigation.
  // Remove only the anonymous homepage FAQ; preserve organization and route FAQs.
  js = replaceExactly(js, 'return d4("canonical",m),Pt(\'meta[property="og:url"]\',m,{property:"og:url"}),', 'if(m!==F0+"/")for(const f of document.querySelectorAll(\'script[type="application/ld+json"]:not([id])\'))try{const a=JSON.parse(f.textContent||"null");a&&a["@type"]==="FAQPage"&&a.url===F0+"/"&&f.remove()}catch{}return d4("canonical",m),Pt(\'meta[property="og:url"]\',m,{property:"og:url"}),');
  // Podium business hours, confirmed by the owner on 2026-10-29: both
  // locations are closed on weekends. Preserve every weekday/Friday hour.
  js = replaceExactly(js, '{days:"Saturday",time:"By Appointment Only"}', '{days:"Saturday",time:"Closed"}');
  js = replaceExactly(js, '(Saturday by appointment)', '(closed Saturday and Sunday)');
  js = replaceExactly(js, 'with Saturdays by appointment', 'and is closed on Saturdays and Sundays');
  // Mirror the owner-authorized Jonesborough announcement in the approved client.
  // Keep the release snapshot immutable and guard the shared layout anchor.
  const layoutBefore = 'className:"flex-grow flex flex-col pt-[102px] min-[901px]:pt-[116px]",children:e';
  const announcement = 'n.jsxs("aside",{"aria-label":"Head Spa in Jonesborough",style:{background:"#faeeec",color:"#201b1a",textAlign:"center",padding:"22px 24px",borderBottom:"1px solid #eadbd8"},children:[n.jsx("p",{style:{margin:"0 0 7px",fontSize:"11px",letterSpacing:".18em",textTransform:"uppercase"},children:"Jonesborough · Now booking"}),n.jsx("p",{style:{margin:"0 0 5px",fontFamily:"Georgia, serif",fontSize:"30px",lineHeight:1.2},children:"New Head Spa"}),n.jsx("p",{style:{margin:0,fontSize:"14px",lineHeight:1.5},children:n.jsx("a",{className:"underline underline-offset-4",href:"tel:+14236462169",children:"Call (423) 646-2169 to book your Head Spa appointment"})})]})';
  js = replaceExactly(js, layoutBefore, 'className:"flex-grow flex flex-col pt-[102px] min-[901px]:pt-[116px]",children:[(t==="/"||t==="/medical-spa-jonesborough-tn")&&' + announcement + ',e]');
  const navContact = 'n.jsx(Y,{href:"/contact",children:"Contact"})';
  const shopLink = 'n.jsx("a",{href:"/memberships-and-gift-cards",children:"Memberships & Gift Cards"})';
  js = replaceExactly(js, 'n.jsx(Y,{href:"/gallery",children:"Gallery"}),' + navContact,
    'n.jsx(Y,{href:"/gallery",children:"Gallery"}),' + shopLink + ',' + navContact, 2);
  // Clinic-local dates so a visitor's time zone cannot change which schedule applies.
  const dateParts = 'new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).filter(p=>p.type!=="literal").reduce((a,p)=>(a[p.type]=p.value,a),{})';
  const easternDate = '(d=>d.year+d.month+d.day)(' + dateParts + ')';
  const holiday = 'Thanksgiving hours: Kingsport and Jonesborough are closed Thursday, November 26 and Friday, November 27.';
  const regularChange = 'Starting Friday, December 4, Kingsport’s regular Friday office hours are 9 AM–1 PM. Special events have separate hours.';
  const makeNotice = (label, copy) => 'n.jsx("aside",{"aria-label":' + JSON.stringify(label) + ',style:{background:"#f8e9e7",color:"#201b1a",textAlign:"center",padding:"12px 22px",borderBottom:"1px solid #eadbd8",fontSize:"14px",lineHeight:1.45},children:' + JSON.stringify(copy) + '})';
  js = replaceExactly(js, 'children:[(t==="/"||t==="/medical-spa-jonesborough-tn")&&' + announcement + ',e]',
    'children:[(' + easternDate + '<"20261128")&&' + makeNotice("Thanksgiving hours", holiday) + ',(' + easternDate + '<"20261204")&&' + makeNotice("Kingsport Friday office hours", regularChange) + ',(t==="/"||t==="/medical-spa-jonesborough-tn")&&' + announcement + ',e]');
  // Holiday offers link on the homepage, approved by Kelli on 2026-12-15. It shows
  // through December 24 in clinic time and then disappears on its own.
  const holidayLink = 'n.jsx("aside",{"aria-label":"Holiday offers",style:{background:"#40373b",color:"#fbf8f1",textAlign:"center",padding:"12px 22px",fontSize:"15px",lineHeight:1.45},children:n.jsxs("a",{href:"/holiday-offers",style:{color:"#fbf8f1",textDecoration:"underline",textUnderlineOffset:"4px"},children:["Holiday gift cards are 25% off through December 24. ",n.jsx("strong",{children:"See holiday offers"})]})})';
  js = replaceExactly(js, ',(t==="/"||t==="/medical-spa-jonesborough-tn")&&' + announcement + ',e]',
    ',(t==="/"&&' + easternDate + '<"20261225")&&' + holidayLink + ',(t==="/"||t==="/medical-spa-jonesborough-tn")&&' + announcement + ',e]');
  const fridayTime = '(' + easternDate + '<"20261204"?"9:00 AM - 5:00 PM (through November; December 4 onward: 9:00 AM - 1:00 PM)":"9:00 AM - 1:00 PM")';
  js = replaceExactly(js, '{days:"Friday",time:"9:00 AM - 5:00 PM"}', '{days:"Friday",time:' + fridayTime + '}');
  js = replaceExactly(js, 'dayOfWeek:["Friday"],opens:"09:00",closes:"17:00"', 'dayOfWeek:["Friday"],opens:"09:00",closes:(' + easternDate + '<"20261204"?"17:00":"13:00")');
  js = replaceExactly(js, 'Friday 9 AM–5 PM', 'regular Friday office hours 9 AM–5 PM through November (closed November 27); starting December 4, 9 AM–1 PM', 2);
  // Apply the clinic wordmark to the public concierge without changing its backend.
  js = replaceExactly(js, "\"aria-label\":\"KelliAI assistant\"", "\"aria-label\":\"Balanced Wellness concierge\"");
  js = replaceExactly(js, "t?\"Close KelliAI chat\":\"Ask KelliAI\"", "t?\"Close Balanced chat\":\"Chat with Balanced\"");
  js = replaceExactly(js, "children:t?\"Close chat\":\"Ask KelliAI\"", "children:t?\"Close chat\":\"Chat with Balanced\"");
  js = replaceExactly(js, "\"aria-label\":\"Close KelliAI chat\"", "\"aria-label\":\"Close Balanced chat\"");
  js = replaceExactly(js, "\"aria-label\":\"Message KelliAI\"", "\"aria-label\":\"Message Balanced Wellness\"");
  js = replaceExactly(js, "\"aria-label\":\"Send message to KelliAI\"", "\"aria-label\":\"Send message to Balanced Wellness\"");
  js = replaceExactly(js, "Hey love! 💗 I'm KelliAI, your personal wellness coach at Balanced Wellness.", "Welcome to Balanced Wellness Medical Spa. How can we help today?");
  js = replaceExactly(js, "n.jsx(\"p\",{className:\"font-semibold text-sm\",children:\"KelliAI\"})", "n.jsx(\"p\",{style:{margin:0,fontFamily:\"Georgia, serif\",fontSize:\"16px\",lineHeight:1.2,color:\"#30262b\"},children:\"Balanced Wellness\"})");
  js = replaceExactly(js, "bg-gradient-to-r from-primary via-primary to-accent p-4 flex items-center justify-between text-white shrink-0", "p-4 flex items-center justify-between shrink-0\",style:{background:\"#faf4f1\",color:\"#30262b\"},\"data-balanced-concierge\":\"header");
  js = replaceExactly(js, "className:\"text-xs text-white/80\",children:\"AI assistant · not medical advice\"", "className:\"text-xs\",children:\"Virtual concierge · not medical advice\"");
  js = replaceExactly(js, "className:\"text-white/80 hover:text-white hover:bg-white/10 rounded-lg p-1 transition-colors\",children:n.jsx(Wr", "className:\"rounded-lg p-1 transition-colors\",children:n.jsx(Wr");
  js = replaceExactly(js, "n.jsx(\"div\",{className:\"w-10 h-10 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center ring-2 ring-white/30\",children:n.jsx(RN,{className:\"w-5 h-5\"})}),", "n.jsx(\"img\",{src:\"/images/balanced-chat-mark.png\",alt:\"\",width:40,height:40,style:{width:\"40px\",height:\"40px\",borderRadius:\"50%\",background:\"#ffffff\",border:\"1px solid #eadbd8\",padding:\"4px\",objectFit:\"contain\",flexShrink:0}}),");
  const cacheKey = createHash('sha256').update(js).digest('hex').slice(0, 16);

  const routes = {
    '/about': 'About Us | Balanced Wellness Medical Spa Kingsport & Jonesborough TN',
    '/contact': 'Contact Us | Balanced Wellness Medical Spa Kingsport & Jonesborough TN',
    '/book': 'Book Now | Balanced Wellness Medical Spa Kingsport & Jonesborough TN',
    '/book-now': 'Book Now | Balanced Wellness Medical Spa Kingsport & Jonesborough TN',
    '/social-booking': 'Book Now | Balanced Wellness Medical Spa Kingsport & Jonesborough TN',
    '/flexible-payments': 'Flexible Payment Options | Balanced Wellness Medical Spa',
    '/gallery': 'Before & After Gallery | Balanced Wellness Medical Spa Kingsport TN',
  };
  const writes = [[assetPath, js]];
  for (const path of htmlFiles(root)) {
    let html = readFileSync(path, 'utf8');
    // The Express server caches assets as immutable. Change the URL cache key while
    // retaining the filename markers used by the house/hours patches and PR #44.
    html = replaceExactly(html, 'src="/assets/index-B-dTmdU7.js"', `src="/assets/index-B-dTmdU7.js?v=${cacheKey}"`);
    html = html.replaceAll(oldFaq, payment.availability).replaceAll(oldInsurance, insurance);
    const route = '/' + relative(root, path).replaceAll('\\', '/').replace(/\/index\.html$/, '').replace(/^index\.html$/, '');
    // These existing static footers/IV FAQ copies are also served before JS.
    // Guard their exact counts so a changed snapshot cannot be partly patched.
    const saturdayCopies = {
      '/privacy-policy': [1, 0],
      '/terms-and-conditions': [1, 0],
      '/iv-lounge-kingsport-tn': [1, 2],
    }[route] || [0, 0];
    html = replaceExactly(html, 'Saturday: By Appointment Only', 'Saturday: Closed', saturdayCopies[0]);
    html = replaceExactly(html, 'with Saturdays by appointment', 'and is closed on Saturdays and Sundays', saturdayCopies[1]);
    // Carry the future regular Friday schedule into existing prerendered copy and JSON-LD.
    html = html
      .replaceAll('"dayOfWeek":["Friday"],"opens":"09:00","closes":"17:00"}', '"dayOfWeek":["Friday"],"opens":"09:00","closes":"17:00","validThrough":"2026-12-03"},{"@type":"OpeningHoursSpecification","dayOfWeek":["Friday"],"opens":"09:00","closes":"13:00","validFrom":"2026-12-04"}')
      .replaceAll('Friday 9 AM–5 PM', 'regular Friday office hours 9 AM–5 PM through November (closed November 27); starting December 4, 9 AM–1 PM')
      .replaceAll('Friday: 9:00 AM - 5:00 PM', 'Friday: 9:00 AM - 5:00 PM through November (closed November 27); starting December 4, 9:00 AM - 1:00 PM');
    let businessCount = 0;
    html = html.replace(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g, (script, body) => {
      const schema = JSON.parse(body);
      if (schema['@type'] === 'MedicalBusiness' && schema['@id'] === `${origin}/#organization`) {
        businessCount++;
        schema.paymentAccepted = payment.paymentAccepted;
        // The client already looks up this ID and will update it instead of adding a duplicate.
        return `<script id="local-business-schema" type="application/ld+json">${safeJson(schema)}</script>`;
      }
      // Copied homepage FAQ is not a FAQ about this destination page.
      if (routes[route] && schema['@type'] === 'FAQPage' && schema.url === `${origin}/`) return '';
      return script;
    });
    if (businessCount > 1) throw new Error(`Duplicate prerendered organization: ${path}`);
    if (routes[route]) {
      if (businessCount !== 1) throw new Error(`Missing organization schema: ${path}`);
      const title = routes[route];
      const description = existingDescription(js, title);
      const canonical = `${origin}${['/book', '/social-booking'].includes(route) ? '/book-now' : route}`;
      html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`);
      for (const [kind, name, content] of [
        ['name', 'description', description], ['property', 'og:title', title],
        ['property', 'og:description', description], ['property', 'og:url', canonical],
        ['name', 'twitter:title', title], ['name', 'twitter:description', description],
      ]) {
        const regex = new RegExp(`<meta ${kind}="${name}" content="[^"]*"\\s*/>`);
        if (!regex.test(html)) throw new Error(`Missing ${name}: ${path}`);
        html = html.replace(regex, () => `<meta ${kind}="${name}" content="${escapeHtml(content)}" />`);
      }
      html = html.replace(/<link rel="canonical" href="[^"]*"\s*\/>/, () => `<link rel="canonical" href="${canonical}" />`);
    }
    writes.push([path, html]);
  }
  // Validate every guard before changing any build output. Never edit the immutable release.
  for (const [path, content] of writes) writeFileSync(path, content);
  console.log(`Applied confirmed payment options and schema/metadata corrections to ${writes.length - 1} pages`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  applySiteCorrections(process.argv[2] || 'dist');
}
