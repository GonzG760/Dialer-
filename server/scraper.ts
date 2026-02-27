import * as cheerio from "cheerio";
import { parsePhoneNumber, isValidPhoneNumber } from "libphonenumber-js";
import type { EnrichResult } from "@shared/schema";

const UA = "LeadEnricher/1.0";

const PHONE_REGEX = /(\+?\d[\d\-\s\(\)\.]{7,}\d)/g;
const TEL_REGEX = /tel:\s*([^\s"'>]+)/gi;
const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

const COMMON_PATHS = [
  "/contact", "/contact-us", "/about", "/about-us",
  "/locations", "/location", "/team", "/our-team", "/services", "/service",
];

const SOCIAL_DOMAINS: Record<string, string> = {
  "facebook.com": "facebook",
  "instagram.com": "instagram",
  "linkedin.com": "linkedin",
  "twitter.com": "twitter",
  "x.com": "twitter",
  "tiktok.com": "tiktok",
  "youtube.com": "youtube",
};

const TYPE_MAP: Record<string, string> = {
  Dentist: "Dental",
  Physician: "Medical",
  Chiropractor: "Chiropractic",
  Plumber: "Home Services - Plumbing",
  Electrician: "Home Services - Electrical",
  RoofingContractor: "Home Services - Roofing",
  HVACBusiness: "Home Services - HVAC",
  GeneralContractor: "Home Services - General Contractor",
  RealEstateAgent: "Real Estate",
  Attorney: "Legal",
  LegalService: "Legal",
  AccountingService: "Accounting",
  Restaurant: "Restaurant",
  AutoRepair: "Automotive",
  LocalBusiness: "Local Business",
  ProfessionalService: "Professional Services",
  Organization: "Organization",
};

const INDUSTRY_HINTS: [string, string][] = [
  ["roof", "Home Services - Roofing"],
  ["plumb", "Home Services - Plumbing"],
  ["hvac", "Home Services - HVAC"],
  ["air conditioning", "Home Services - HVAC"],
  ["electric", "Home Services - Electrical"],
  ["dent", "Dental"],
  ["orthodont", "Dental"],
  ["chiropr", "Chiropractic"],
  ["physical therapy", "Medical"],
  ["attorney", "Legal"],
  ["law firm", "Legal"],
  ["account", "Accounting"],
  ["restaurant", "Restaurant"],
  ["real estate", "Real Estate"],
  ["property management", "Real Estate - Property Management"],
  ["med spa", "Medical - Med Spa"],
  ["spa", "Wellness"],
  ["salon", "Beauty"],
];

const ADDRESS_KEYS = ["streetAddress", "addressLocality", "addressRegion", "postalCode"];

function normalizeUrl(url: string): string {
  url = (url || "").trim();
  if (!url) return "";
  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    url = "https://" + url;
  }
  return url;
}

function rootOrigin(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`;
  } catch {
    return url;
  }
}

function getRegisteredDomain(url: string): string {
  try {
    const u = new URL(url);
    const parts = u.hostname.split(".");
    if (parts.length >= 2) {
      return parts.slice(-2).join(".");
    }
    return u.hostname;
  } catch {
    return "";
  }
}

function parseJsonLd($: cheerio.CheerioAPI): any[] {
  const objs: any[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const text = $(el).html();
      if (!text) return;
      const data = JSON.parse(text);
      if (typeof data === "object" && data !== null && "@graph" in data && Array.isArray(data["@graph"])) {
        objs.push(...data["@graph"].filter((x: any) => typeof x === "object" && x !== null));
      } else if (typeof data === "object" && data !== null && !Array.isArray(data)) {
        objs.push(data);
      } else if (Array.isArray(data)) {
        objs.push(...data.filter((x: any) => typeof x === "object" && x !== null));
      }
    } catch { }
  });
  return objs;
}

function bestName($: cheerio.CheerioAPI, jsonld: any[]): { value: string; conf: number } {
  for (const obj of jsonld) {
    const name = obj.name;
    if (typeof name === "string" && name.trim().length > 1) {
      return { value: name.trim(), conf: 0.95 };
    }
  }

  const og = $('meta[property="og:site_name"]').attr("content");
  if (og && og.trim()) return { value: og.trim(), conf: 0.75 };

  const title = $("title").text();
  if (title && title.trim()) {
    const base = title.trim().split("|")[0].split("\u2014")[0].split("-")[0].trim();
    if (base) return { value: base, conf: 0.6 };
  }

  const h1 = $("h1").first().text();
  if (h1 && h1.trim()) return { value: h1.trim(), conf: 0.55 };

  return { value: "", conf: 0 };
}

function bestPhone(html: string, jsonld: any[]): { value: string; conf: number } {
  for (const obj of jsonld) {
    const tel = obj.telephone || obj.phone;
    if (typeof tel === "string" && tel.trim()) {
      const p = validatePhone([tel]);
      if (p) return { value: p, conf: 0.95 };
    }
  }

  const cands = phoneCandidates(html);
  const p = validatePhone(cands);
  if (p) {
    const conf = html.toLowerCase().includes("tel:") ? 0.85 : 0.75;
    return { value: p, conf };
  }
  return { value: "", conf: 0 };
}

function bestAddress(jsonld: any[]): { value: string; conf: number } {
  for (const obj of jsonld) {
    const addr = obj.address;
    if (typeof addr === "object" && addr !== null) {
      const parts: string[] = [];
      for (const k of ADDRESS_KEYS) {
        const v = addr[k];
        if (typeof v === "string" && v.trim()) parts.push(v.trim());
      }
      if (parts.length > 0) return { value: parts.join(", "), conf: 0.9 };
    }
    if (typeof addr === "string" && addr.trim()) {
      return { value: addr.trim(), conf: 0.7 };
    }
  }
  return { value: "", conf: 0 };
}

function bestIndustry($: cheerio.CheerioAPI, jsonld: any[]): { value: string; conf: number } {
  for (const obj of jsonld) {
    let t = obj["@type"];
    if (Array.isArray(t)) {
      const specific = t.filter((x: string) => !["Organization", "LocalBusiness", "ProfessionalService"].includes(x));
      t = specific.length > 0 ? specific[0] : (t[0] || null);
    }
    if (typeof t === "string" && t) {
      if (TYPE_MAP[t]) return { value: TYPE_MAP[t], conf: 0.9 };
      if (t !== "WebSite" && t !== "WebPage") return { value: t, conf: 0.75 };
    }
    const cat = obj.category;
    if (typeof cat === "string" && cat.trim()) return { value: cat.trim(), conf: 0.7 };
  }

  const desc = $('meta[name="description"]').attr("content") || "";
  const descL = desc.toLowerCase();
  for (const [k, v] of INDUSTRY_HINTS) {
    if (descL.includes(k)) return { value: v, conf: 0.55 };
  }

  const pageText = $.root().text().toLowerCase().slice(0, 6000);
  for (const [k, v] of INDUSTRY_HINTS) {
    if (pageText.includes(k)) return { value: v, conf: 0.45 };
  }

  return { value: "", conf: 0 };
}

function extractEmails(text: string): string[] {
  const matches = (text || "").match(EMAIL_REGEX) || [];
  const unique = [...new Set(matches)];
  return unique.slice(0, 10);
}

function phoneCandidates(text: string): string[] {
  if (!text) return [];
  const cands: string[] = [];

  let m;
  const telR = new RegExp(TEL_REGEX.source, TEL_REGEX.flags);
  while ((m = telR.exec(text)) !== null) cands.push(m[1].trim());

  const phoneR = new RegExp(PHONE_REGEX.source, PHONE_REGEX.flags);
  while ((m = phoneR.exec(text)) !== null) cands.push(m[1].trim());

  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const c of cands) {
    const cl = c.replace(/^tel:/i, "").replace(/\u200b/g, "").trim();
    if (!seen.has(cl)) { seen.add(cl); cleaned.push(cl); }
  }
  return cleaned.slice(0, 30);
}

function validatePhone(cands: string[]): string {
  for (const c of cands) {
    const raw = c.replace(/[^\d+]/g, "");
    if (raw.length < 7) continue;
    try {
      if (isValidPhoneNumber(raw, "US")) {
        const num = parsePhoneNumber(raw, "US");
        return num.formatNational();
      }
    } catch { continue; }
  }
  return "";
}

function extractSocialLinks(links: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const href of links) {
    if (!href) continue;
    const hrefL = href.toLowerCase();
    for (const [dom, key] of Object.entries(SOCIAL_DOMAINS)) {
      if (hrefL.includes(dom) && !out[key]) {
        out[key] = href;
      }
    }
  }
  return out;
}

function extractLinks($: cheerio.CheerioAPI, base: string): string[] {
  const links: string[] = [];
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href")?.trim();
    if (!href) return;
    if (href.startsWith("/")) {
      try { links.push(new URL(href, base).toString()); } catch { }
    } else {
      links.push(href);
    }
  });
  return [...new Set(links)];
}

function discoverExtraPages(links: string[], origin: string): string[] {
  const patterns = [
    "contact", "about", "team", "location", "locations", "services",
    "support", "get-in-touch", "book", "appointment", "schedule",
  ];
  const wanted: string[] = [];
  for (const href of links) {
    try {
      const u = new URL(href);
      if (`${u.protocol}//${u.host}` !== origin) continue;
      const path = (u.pathname || "").toLowerCase();
      if (patterns.some((p) => path.includes(p))) {
        wanted.push(href);
      }
    } catch { continue; }
  }
  return [...new Set(wanted)].slice(0, 10);
}

function scoreConfidence(parts: Record<string, number>): number {
  return Math.min(1, parseFloat((
    (parts.name || 0) * 0.35 +
    (parts.phone || 0) * 0.35 +
    (parts.industry || 0) * 0.20 +
    (parts.address || 0) * 0.10
  ).toFixed(3)));
}

async function fetchHtml(url: string): Promise<{ finalUrl: string; html: string }> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18000);
    const res = await fetch(url, {
      headers: { "User-Agent": UA },
      redirect: "follow",
      signal: controller.signal,
    });
    clearTimeout(timeout);
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (!ct.includes("text/html")) return { finalUrl: res.url, html: "" };
    const text = await res.text();
    return { finalUrl: res.url, html: text.slice(0, 300000) };
  } catch {
    return { finalUrl: url, html: "" };
  }
}

export async function enrichOne(inputUrl: string): Promise<EnrichResult> {
  inputUrl = normalizeUrl(inputUrl);
  const origin = rootOrigin(inputUrl);
  const domain = getRegisteredDomain(inputUrl);
  const notes: string[] = [];

  const { finalUrl: finalHomeUrl, html: homeHtml } = await fetchHtml(inputUrl);

  if (!homeHtml) {
    return {
      input_url: inputUrl, final_url: finalHomeUrl, domain,
      business_name: "", industry: "", phone: "", emails: "", address: "",
      socials: "", confidence: 0, notes: "Failed to fetch HTML",
    };
  }

  const $ = cheerio.load(homeHtml);
  const jsonld = parseJsonLd($);
  const allLinks = extractLinks($, origin);
  const socials = extractSocialLinks(allLinks);

  let { value: name, conf: nConf } = bestName($, jsonld);
  let { value: phone, conf: pConf } = bestPhone(homeHtml, jsonld);
  let { value: industry, conf: iConf } = bestIndustry($, jsonld);
  let { value: address, conf: aConf } = bestAddress(jsonld);
  let emails = extractEmails(homeHtml);

  const extraPages: string[] = [];
  for (const p of COMMON_PATHS) {
    try { extraPages.push(new URL(p, origin).toString()); } catch { }
  }
  extraPages.push(...discoverExtraPages(allLinks, origin));
  const uniquePages = [...new Set(extraPages)].filter((u) => u !== finalHomeUrl).slice(0, 12);

  const fetched = await Promise.all(uniquePages.map((u) => fetchHtml(u)));

  for (const { finalUrl: fu, html } of fetched) {
    if (!html) continue;
    const s2 = cheerio.load(html);
    const j2 = parseJsonLd(s2);

    if (!name) {
      const r = bestName(s2, j2);
      if (r.value) { name = r.value; nConf = Math.max(nConf, r.conf); notes.push(`name from ${fu}`); }
    }
    if (!phone) {
      const r = bestPhone(html, j2);
      if (r.value) { phone = r.value; pConf = Math.max(pConf, r.conf); notes.push(`phone from ${fu}`); }
    }
    if (!industry) {
      const r = bestIndustry(s2, j2);
      if (r.value) { industry = r.value; iConf = Math.max(iConf, r.conf); notes.push(`industry from ${fu}`); }
    }
    if (!address) {
      const r = bestAddress(j2);
      if (r.value) { address = r.value; aConf = Math.max(aConf, r.conf); }
    }
    if (emails.length < 3) {
      emails = [...new Set([...emails, ...extractEmails(html)])];
    }
    if (name && phone && industry) break;
  }

  if (!industry && name) {
    const titleText = $("title").text() || "";
    const blob = (titleText + " " + $.root().text()).slice(0, 6000).toLowerCase();
    for (const [k, v] of INDUSTRY_HINTS) {
      if (blob.includes(k)) {
        industry = v;
        iConf = Math.max(iConf, 0.35);
        notes.push("industry inferred from page text");
        break;
      }
    }
  }

  if (name && name.toLowerCase() === "home") name = "";

  const confidence = scoreConfidence({ name: nConf, phone: pConf, industry: iConf, address: aConf });

  return {
    input_url: inputUrl,
    final_url: finalHomeUrl,
    domain,
    business_name: name,
    industry,
    phone,
    emails: emails.slice(0, 10).join(", "),
    address,
    socials: JSON.stringify(socials),
    confidence,
    notes: notes.join("; ").slice(0, 500),
  };
}

export async function enrichMany(urls: string[], concurrency = 5): Promise<EnrichResult[]> {
  const queue = urls.filter((u) => u.trim());
  const results: EnrichResult[] = new Array(queue.length);
  let completed = 0;
  let idx = 0;

  return new Promise((resolve) => {
    function next() {
      if (completed === queue.length) {
        resolve(results);
        return;
      }
      while (idx < queue.length && (idx - completed) < concurrency) {
        const i = idx++;
        enrichOne(queue[i]).then((r) => {
          results[i] = r;
          completed++;
          next();
        }).catch(() => {
          results[i] = {
            input_url: queue[i], final_url: "", domain: "",
            business_name: "", industry: "", phone: "", emails: "", address: "",
            socials: "{}", confidence: 0, notes: "Error during enrichment",
          };
          completed++;
          next();
        });
      }
    }
    next();
  });
}
