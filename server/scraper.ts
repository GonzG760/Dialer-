import * as cheerio from "cheerio";
import { parsePhoneNumber, isValidPhoneNumber } from "libphonenumber-js";
import type { ScrapeResult } from "@shared/schema";

const UA = "ContactScraper/1.0";

const PHONE_REGEX = /(\+?\d[\d\-\s\(\)\.]{7,}\d)/g;
const TEL_REGEX = /tel:\s*([^\s"'>]+)/gi;

const CONTACT_PATHS = [
  "/contact",
  "/contact-us",
  "/about",
  "/about-us",
  "/locations",
  "/location",
];

const TYPE_MAP: Record<string, string> = {
  Dentist: "Dental",
  Physician: "Medical",
  Chiropractor: "Chiropractic",
  Plumber: "Home Services - Plumbing",
  Electrician: "Home Services - Electrical",
  RoofingContractor: "Home Services - Roofing",
  RealEstateAgent: "Real Estate",
  LegalService: "Legal",
  AccountingService: "Accounting",
  Restaurant: "Restaurant",
  LocalBusiness: "Local Business",
  ProfessionalService: "Professional Services",
  Organization: "Organization",
};

function normalizeUrl(url: string): string {
  url = url.trim();
  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    url = "https://" + url;
  }
  return url;
}

function rootDomain(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`;
  } catch {
    return url;
  }
}

function parseJsonLd(html: string, $: cheerio.CheerioAPI): any[] {
  const objs: any[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const text = $(el).html();
      if (!text) return;
      const data = JSON.parse(text);
      if (
        typeof data === "object" &&
        data !== null &&
        "@graph" in data &&
        Array.isArray(data["@graph"])
      ) {
        objs.push(
          ...data["@graph"].filter(
            (x: any) => typeof x === "object" && x !== null,
          ),
        );
      } else if (typeof data === "object" && data !== null && !Array.isArray(data)) {
        objs.push(data);
      } else if (Array.isArray(data)) {
        objs.push(
          ...data.filter((x: any) => typeof x === "object" && x !== null),
        );
      }
    } catch {
      // skip invalid JSON-LD
    }
  });
  return objs;
}

function pickBestName($: cheerio.CheerioAPI, jsonldObjs: any[]): string {
  for (const obj of jsonldObjs) {
    const name = obj.name;
    if (typeof name === "string" && name.trim().length > 1) {
      return name.trim();
    }
  }

  const og = $('meta[property="og:site_name"]').attr("content");
  if (og && og.trim()) return og.trim();

  const title = $("title").text();
  if (title && title.trim()) {
    const t = title.trim();
    return t.split("|")[0].split("—")[0].split("-")[0].trim();
  }

  const h1 = $("h1").first().text();
  if (h1 && h1.trim()) return h1.trim();

  return "";
}

function pickIndustry($: cheerio.CheerioAPI, jsonldObjs: any[]): string {
  for (const obj of jsonldObjs) {
    let t = obj["@type"];
    if (Array.isArray(t)) {
      const nonOrg = t.filter((x: string) => x !== "Organization");
      t = nonOrg.length > 0 ? nonOrg[0] : t[0];
    }
    if (typeof t === "string" && t) {
      if (TYPE_MAP[t]) return TYPE_MAP[t];
      if (t !== "WebSite" && t !== "WebPage") return t;
    }

    const cat = obj.category;
    if (typeof cat === "string" && cat.trim()) return cat.trim();
  }

  const desc = $('meta[name="description"]').attr("content");
  if (desc) {
    const d = desc.toLowerCase();
    const hints: [string, string][] = [
      ["roof", "Home Services - Roofing"],
      ["plumb", "Home Services - Plumbing"],
      ["electric", "Home Services - Electrical"],
      ["dent", "Dental"],
      ["chiropr", "Chiropractic"],
      ["law", "Legal"],
      ["attorney", "Legal"],
      ["account", "Accounting"],
      ["restaurant", "Restaurant"],
      ["real estate", "Real Estate"],
    ];
    for (const [k, v] of hints) {
      if (d.includes(k)) return v;
    }
  }

  return "";
}

function extractPhoneCandidates(html: string): string[] {
  const cands: string[] = [];

  let m;
  const telRegex = new RegExp(TEL_REGEX.source, TEL_REGEX.flags);
  while ((m = telRegex.exec(html)) !== null) {
    cands.push(m[1]);
  }

  const phoneRegex = new RegExp(PHONE_REGEX.source, PHONE_REGEX.flags);
  while ((m = phoneRegex.exec(html)) !== null) {
    cands.push(m[1]);
  }

  const cleaned: string[] = [];
  const seen = new Set<string>();
  for (const c of cands) {
    const clean = c.trim().replace(/\s/g, "").replace(/\./g, "-");
    if (!seen.has(clean)) {
      seen.add(clean);
      cleaned.push(clean);
    }
  }
  return cleaned;
}

function validatePhone(cands: string[]): string {
  for (const c of cands) {
    let c2 = c.replace(/^tel:/i, "");
    c2 = c2.replace(/[^\d+]/g, "");

    try {
      if (isValidPhoneNumber(c2, "US")) {
        const num = parsePhoneNumber(c2, "US");
        return num.formatNational();
      }
    } catch {
      continue;
    }
  }
  return "";
}

async function fetchHtml(url: string): Promise<string> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    const res = await fetch(url, {
      headers: { "User-Agent": UA },
      redirect: "follow",
      signal: controller.signal,
    });

    clearTimeout(timeout);

    const ct = res.headers.get("content-type") || "";
    if (!ct.toLowerCase().includes("text/html")) return "";

    const text = await res.text();
    return text.slice(0, 250000);
  } catch {
    return "";
  }
}

export async function scrapeUrl(url: string): Promise<ScrapeResult> {
  url = normalizeUrl(url);
  const base = rootDomain(url);

  const htmlHome = await fetchHtml(url);

  const pages: [string, string][] = [[url, htmlHome]];

  for (const p of CONTACT_PATHS) {
    const fullUrl = new URL(p, base).toString();
    if (fullUrl !== url) {
      pages.push([fullUrl, ""]);
    }
  }

  for (let i = 0; i < pages.length; i++) {
    if (!pages[i][1]) {
      pages[i][1] = await fetchHtml(pages[i][0]);
    }
  }

  const best: ScrapeResult = {
    business_name: "",
    industry: "",
    phone_number: "",
    source_url: url,
  };

  for (const [pageUrl, html] of pages) {
    if (!html) continue;

    const $ = cheerio.load(html);
    const jsonld = parseJsonLd(html, $);

    if (!best.business_name) {
      best.business_name = pickBestName($, jsonld);
    }

    if (!best.industry) {
      best.industry = pickIndustry($, jsonld);
    }

    if (!best.phone_number) {
      const cands = extractPhoneCandidates(html);
      best.phone_number = validatePhone(cands);
    }

    if (best.business_name && best.industry && best.phone_number) {
      best.source_url = pageUrl;
      break;
    }
  }

  return best;
}
