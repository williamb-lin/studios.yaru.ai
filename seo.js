// SEO for the public site: the home page is rendered on the server with its copy already in place
// (crawlers and AI bots that don't run JavaScript see real headings, text and FAQ), plus per-language
// <title>/description, canonical + hreflang, Open Graph/Twitter, LocalBusiness JSON-LD,
// robots.txt and sitemap.xml.
//
// Only the canonical host (studios.yaru.ai) may be indexed. Any other host (the temporary
// *.replit.app address, previews) gets noindex + "Disallow: /" so Google never lists it.

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const hhmm = (h) => String(h).padStart(2, "0") + ":00"; // 24 h: Thai copy and schema.org
const ampm = (h) => (h % 12 || 12) + (h < 12 ? " am" : " pm"); // English copy
const fmt = (s, vars) => String(s).replace(/\{(\w+)\}/g, (_, k) => (vars && k in vars ? vars[k] : ""));
const thb = (n) => "฿" + Number(n).toLocaleString("en-US");

const META = {
  th: {
    title: "เช่าสตูดิโอพอดแคสต์ รายชั่วโมง กรุงเทพฯ | Yaru Studio",
    description: (from, c) => `เช่าสตูดิโอพอดแคสต์และคอนเทนต์ 4 ห้อง ถนนพระราม 4 ใกล้ One Bangkok เช่ารายชั่วโมง เริ่ม ${from}/ชม. นำอุปกรณ์มาเองหรือเช่าเพิ่มได้ เปิดทุกวัน ${hhmm(c.openHour)}–${hhmm(c.closeHour)} จองและจ่ายออนไลน์ได้ทันที`,
    locale: "th_TH",
  },
  en: {
    title: "Podcast & Content Studio Hire by the Hour, Bangkok | Yaru Studio",
    description: (from, c) => `Hire one of 4 podcast and content studios by the hour on Rama 4 Road near One Bangkok. Bring your own kit or rent ours. From ${from}/hr, open daily ${ampm(c.openHour)}–${ampm(c.closeHour)}. Book and pay online.`,
    locale: "en_US",
  },
};

function createSeo({ CFG, publicDir, siteUrl }) {
  const SITE = siteUrl.replace(/\/+$/, "");
  const CANON_HOST = new URL(SITE).hostname;
  const template = fs.readFileSync(path.join(publicDir, "index.html"), "utf8");
  // i18n.js is browser code (window.I18N = …); run it in a sandbox to reuse the exact same copy.
  const sandbox = { window: {}, localStorage: { getItem() {}, setItem() {} }, location: { search: "" }, URLSearchParams };
  vm.runInNewContext(fs.readFileSync(path.join(publicDir, "i18n.js"), "utf8"), sandbox);
  const I18N = sandbox.window.I18N;
  const fromRate = thb(Math.min(...CFG.studios.map((s) => s.rate)));
  const maxRate = thb(Math.max(...CFG.studios.map((s) => s.rate)));

  // English is the main language at "/", Thai at "/?lang=th".
  const urlFor = (lang) => (lang === "th" ? `${SITE}/?lang=th` : `${SITE}/`);
  const indexable = (req) => req.hostname === CANON_HOST;

  function jsonLd(lang) {
    const t = I18N[lang];
    const data = {
      "@context": "https://schema.org",
      "@type": "LocalBusiness",
      "@id": `${SITE}/#business`,
      name: "Yaru Studio",
      description: META[lang].description(fromRate, CFG),
      url: urlFor(lang),
      image: `${SITE}/media/hero-poster.jpg`,
      priceRange: `${fromRate}–${maxRate} / hour`,
      currenciesAccepted: "THB",
      address: {
        "@type": "PostalAddress",
        streetAddress: lang === "th" ? "ชั้น 17 อาคาร WorkLab ถนนพระราม 4" : "17th floor, WorkLab building, Rama 4 Road",
        addressLocality: lang === "th" ? "กรุงเทพมหานคร" : "Bangkok",
        addressCountry: "TH",
      },
      openingHoursSpecification: [{
        "@type": "OpeningHoursSpecification",
        dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
        opens: hhmm(CFG.openHour), closes: hhmm(CFG.closeHour),
      }],
      makesOffer: CFG.studios.map((s) => ({
        "@type": "Offer",
        name: s.name[lang],
        description: s.summary?.[lang],
        priceSpecification: { "@type": "UnitPriceSpecification", price: s.rate, priceCurrency: "THB", unitCode: "HUR" },
      })),
    };
    const faq = (t.faq || []).map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } }));
    const graph = [data, ...(faq.length ? [{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq }] : [])];
    return graph.map((g) => `<script type="application/ld+json">${JSON.stringify(g).replace(/</g, "\\u003c")}</script>`).join("\n");
  }

  const cache = new Map();
  function renderHome(lang, canIndex) {
    const key = lang + canIndex;
    if (cache.has(key)) return cache.get(key);
    const t = I18N[lang];
    const m = META[lang];
    const desc = m.description(fromRate, CFG);
    const tm = lang === "th" ? hhmm : ampm;
    const vars = { open: tm(CFG.openHour), close: tm(CFG.closeHour) };
    let html = template
      .replace(/<html lang="[^"]*">/, `<html lang="${lang}">`)
      .replace(/<title>[^<]*<\/title>/, `<title>${esc(m.title)}</title>`)
      .replace(/<meta name="description"[^>]*>\s*/, "")
      .replace(/<meta property="og:[^>]*>\s*/g, "")
      .replace("</title>", `</title>
<meta name="description" content="${esc(desc)}">
${canIndex ? "" : '<meta name="robots" content="noindex, nofollow">\n'}<link rel="canonical" href="${urlFor(lang)}">
<link rel="alternate" hreflang="th" href="${urlFor("th")}">
<link rel="alternate" hreflang="en" href="${urlFor("en")}">
<link rel="alternate" hreflang="x-default" href="${urlFor("en")}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Yaru Studio">
<meta property="og:title" content="${esc(m.title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${urlFor(lang)}">
<meta property="og:image" content="${SITE}/media/hero-poster.jpg">
<meta property="og:image:alt" content="${esc(t["hero.lead"])}">
<meta property="og:locale" content="${m.locale}">
<meta property="og:locale:alternate" content="${lang === "th" ? META.en.locale : META.th.locale}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(m.title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${SITE}/media/hero-poster.jpg">
${jsonLd(lang)}`)
      // Fill every empty data-i18n element with its copy (app.js overwrites it the same way).
      .replace(/(<([a-z0-9]+)\b[^>]*\bdata-i18n="([^"]+)"[^>]*>)(<\/\2>)/gi, (all, open, _tag, k, close) =>
        k in t && typeof t[k] === "string" ? open + esc(fmt(t[k], vars)) + close : all)
      // FAQ as real HTML (it is the content AI answers quote).
      .replace(/(<[^>]*\bid="faq-list"[^>]*>)(<\/[a-z]+>)/i, (all, open, close) =>
        open + (t.faq || []).map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("") + close);
    cache.set(key, html);
    return html;
  }

  function mount(app) {
    app.get("/robots.txt", (req, res) => {
      res.type("text/plain").set("Cache-Control", "public, max-age=3600");
      if (!indexable(req)) return res.send("User-agent: *\nDisallow: /\n");
      res.send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nDisallow: /booking\nDisallow: /calendar/\nDisallow: /tablet\n\nSitemap: ${SITE}/sitemap.xml\n`);
    });
    app.get("/sitemap.xml", (req, res) => {
      res.type("application/xml").set("Cache-Control", "public, max-age=3600");
      const alt = `<xhtml:link rel="alternate" hreflang="th" href="${esc(urlFor("th"))}"/><xhtml:link rel="alternate" hreflang="en" href="${urlFor("en")}"/><xhtml:link rel="alternate" hreflang="x-default" href="${urlFor("en")}"/>`;
      res.send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
<url><loc>${urlFor("en")}</loc>${alt}</url>
<url><loc>${esc(urlFor("th"))}</loc>${alt}</url>
</urlset>
`);
    });
    // Non-canonical hosts: tell crawlers not to index anything (pages, images, files).
    app.use((req, res, next) => {
      if (!indexable(req)) res.set("X-Robots-Tag", "noindex, nofollow");
      next();
    });
    const home = (req, res) => {
      const lang = req.query.lang === "th" ? "th" : "en";
      res.set("Cache-Control", "no-cache").type("html").send(renderHome(lang, indexable(req)));
    };
    app.get(["/", "/index.html"], home);
    return { home };
  }

  return { mount, renderHome };
}

module.exports = { createSeo };
