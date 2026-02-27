import * as cheerio from "cheerio";
import { parsePhoneNumber, isValidPhoneNumber } from "libphonenumber-js";
import type { DirectoryListingResult, DirectoryScrapeResponse } from "@shared/schema";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const PHONE_REGEX = /(\+?\d[\d\-\s\(\)\.]{7,}\d)/g;

const LISTING_CLASS_PATTERNS = [
  "result", "listing", "card", "business", "srp-listing",
  "organic", "search-result", "biz", "info-primary",
  "v-card", "vcard", "merchant", "company",
];

const NEXT_LINK_TEXTS = ["next", "next page", "next »", "»", "›", "▶", "→"];

interface RobotsCache {
  [domain: string]: { allowed: boolean; checkedAt: number };
}

const robotsCache: RobotsCache = {};

async function checkRobotsTxt(url: string): Promise<{ allowed: boolean; reason?: string }> {
  try {
    const u = new URL(url);
    const domain = u.hostname;

    if (robotsCache[domain] && Date.now() - robotsCache[domain].checkedAt < 300000) {
      return { allowed: robotsCache[domain].allowed, reason: robotsCache[domain].allowed ? undefined : "Blocked by robots.txt (cached)" };
    }

    const robotsUrl = `${u.protocol}//${u.host}/robots.txt`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const res = await fetch(robotsUrl, {
        headers: { "User-Agent": UA },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!res.ok) {
        robotsCache[domain] = { allowed: true, checkedAt: Date.now() };
        return { allowed: true };
      }

      const text = await res.text();
      const lines = text.split("\n");
      let inUserAgentBlock = false;
      let inAllBlock = false;
      const path = u.pathname + u.search;

      for (const rawLine of lines) {
        const line = rawLine.trim().split("#")[0].trim();
        if (!line) continue;

        if (line.toLowerCase().startsWith("user-agent:")) {
          const agent = line.slice(11).trim().toLowerCase();
          inUserAgentBlock = true;
          inAllBlock = agent === "*";
        } else if (inUserAgentBlock && inAllBlock && line.toLowerCase().startsWith("disallow:")) {
          const disallowed = line.slice(9).trim();
          if (disallowed && path.startsWith(disallowed)) {
            robotsCache[domain] = { allowed: false, checkedAt: Date.now() };
            return { allowed: false, reason: `Blocked by robots.txt: Disallow ${disallowed}` };
          }
        }
      }

      robotsCache[domain] = { allowed: true, checkedAt: Date.now() };
      return { allowed: true };
    } catch {
      clearTimeout(timeout);
      robotsCache[domain] = { allowed: true, checkedAt: Date.now() };
      return { allowed: true };
    }
  } catch {
    return { allowed: true };
  }
}

async function fetchWithRetry(url: string, retries = 3, backoff = 1000): Promise<{ html: string; finalUrl: string }> {
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 20000);
      const res = await fetch(url, {
        headers: {
          "User-Agent": UA,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.5",
        },
        redirect: "follow",
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (!ct.includes("text/html")) {
        return { html: "", finalUrl: res.url };
      }
      const text = await res.text();
      return { html: text.slice(0, 500000), finalUrl: res.url };
    } catch (err) {
      if (attempt === retries - 1) throw err;
      await sleep(backoff * Math.pow(2, attempt));
    }
  }
  return { html: "", finalUrl: url };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function validatePhone(raw: string): string {
  try {
    const cleaned = raw.replace(/[^\d+]/g, "");
    if (cleaned.length < 10) return "";
    const withPlus = cleaned.startsWith("+") ? cleaned : "+1" + cleaned;
    if (isValidPhoneNumber(withPlus)) {
      const parsed = parsePhoneNumber(withPlus);
      return parsed.formatNational();
    }
    if (isValidPhoneNumber(cleaned, "US")) {
      const parsed = parsePhoneNumber(cleaned, "US");
      return parsed.formatNational();
    }
    return "";
  } catch {
    return "";
  }
}

function extractDomain(url: string): string {
  try {
    const u = new URL(url);
    const parts = u.hostname.split(".");
    if (parts.length >= 2) return parts.slice(-2).join(".");
    return u.hostname;
  } catch {
    return "";
  }
}

function makeAbsoluteUrl(href: string, baseUrl: string): string {
  try {
    return new URL(href, baseUrl).href;
  } catch {
    return "";
  }
}

function extractIndustryFromPage($: cheerio.CheerioAPI, pageUrl: string): string {
  const breadcrumbs = $(".breadcrumb, .breadcrumbs, [class*='breadcrumb']").text().trim();
  if (breadcrumbs) {
    const parts = breadcrumbs.split(/[›>\/|]/).map((p) => p.trim()).filter(Boolean);
    if (parts.length > 1) return parts[parts.length - 1].slice(0, 80);
  }

  const category = $("[class*='category'], [class*='categ'], [data-category]").first().text().trim();
  if (category && category.length < 80) return category;

  try {
    const u = new URL(pageUrl);
    const pathParts = u.pathname.split("/").filter(Boolean);
    for (const part of pathParts) {
      const decoded = decodeURIComponent(part).replace(/[-_+]/g, " ");
      if (decoded.length > 2 && decoded.length < 50 && !/^\d+$/.test(decoded) && !decoded.match(/^p\d/)) {
        return decoded.charAt(0).toUpperCase() + decoded.slice(1);
      }
    }
  } catch {}

  const pageTitle = $("title").text().trim();
  if (pageTitle) {
    const parts = pageTitle.split(/[|\-–—]/).map((p) => p.trim()).filter(Boolean);
    if (parts.length > 1) return parts[0].slice(0, 80);
  }

  return "";
}

function strategy1CardPattern($: cheerio.CheerioAPI, pageUrl: string): DirectoryListingResult[] {
  const results: DirectoryListingResult[] = [];
  const pageIndustry = extractIndustryFromPage($, pageUrl);

  const containers: cheerio.Cheerio<any>[] = [];

  for (const pattern of LISTING_CLASS_PATTERNS) {
    const selector = `[class*='${pattern}']`;
    const matched = $(selector);
    if (matched.length >= 2) {
      matched.each((_, el) => {
        containers.push($(el));
      });
      break;
    }
  }

  if (containers.length === 0) {
    const listItems = $("li, article, .row > div, section > div").filter((_, el) => {
      const text = $(el).text();
      const hasName = $(el).find("h2, h3, h4, a[href]").length > 0;
      const hasPhone = PHONE_REGEX.test(text);
      PHONE_REGEX.lastIndex = 0;
      return hasName && hasPhone && text.length > 30 && text.length < 3000;
    });

    listItems.each((_, el) => containers.push($(el)));
  }

  for (const container of containers) {
    const nameEl = container.find("h2 a, h3 a, h4 a, h2, h3, h4, a.business-name, a[class*='name'], a[class*='title']").first();
    let business_name = nameEl.text().trim();
    if (!business_name) {
      business_name = container.find("a").first().text().trim();
    }
    if (!business_name || business_name.length < 2 || business_name.length > 200) continue;

    let phone = "";
    const telLink = container.find("a[href^='tel:']").first();
    if (telLink.length) {
      const telHref = telLink.attr("href") || "";
      phone = validatePhone(telHref.replace("tel:", ""));
    }
    if (!phone) {
      const containerText = container.text();
      const phoneMatches = containerText.match(PHONE_REGEX) || [];
      for (const pm of phoneMatches) {
        const validated = validatePhone(pm);
        if (validated) {
          phone = validated;
          break;
        }
      }
    }

    let listing_url = "";
    const link = nameEl.is("a") ? nameEl : nameEl.find("a").first();
    if (link.length && link.attr("href")) {
      listing_url = makeAbsoluteUrl(link.attr("href")!, pageUrl);
    }

    let industry = "";
    const catEl = container.find("[class*='category'], [class*='categ'], [class*='industry'], [class*='type'], .tags, .tag").first();
    if (catEl.length) {
      industry = catEl.text().trim().slice(0, 80);
    }
    if (!industry) industry = pageIndustry;

    let confidence = 0.3;
    if (phone) confidence += 0.3;
    if (business_name.length > 3) confidence += 0.1;
    if (industry) confidence += 0.1;
    if (listing_url) confidence += 0.1;
    confidence = Math.min(1, confidence);

    results.push({
      business_name,
      phone,
      industry,
      listing_url,
      source_page_url: pageUrl,
      domain: "",
      confidence: parseFloat(confidence.toFixed(2)),
      notes: "strategy:card-pattern",
    });
  }

  return results;
}

function strategy2JsonLd($: cheerio.CheerioAPI, pageUrl: string): DirectoryListingResult[] {
  const results: DirectoryListingResult[] = [];

  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const text = $(el).html();
      if (!text) return;
      const data = JSON.parse(text);
      const items: any[] = [];

      if (Array.isArray(data)) {
        items.push(...data);
      } else if (data["@graph"] && Array.isArray(data["@graph"])) {
        items.push(...data["@graph"]);
      } else {
        items.push(data);
      }

      for (const item of items) {
        const type = (item["@type"] || "").toString().toLowerCase();
        if (!type.includes("business") && !type.includes("organization") && !type.includes("store") &&
            !type.includes("restaurant") && !type.includes("service") && !type.includes("place")) continue;

        const name = (item.name || "").trim();
        if (!name || name.length < 2) continue;

        let phone = "";
        if (item.telephone) phone = validatePhone(String(item.telephone));

        const url = item.url || "";
        const category = item.category || item["@type"] || "";

        let confidence = 0.5;
        if (phone) confidence += 0.25;
        if (url) confidence += 0.1;
        if (category) confidence += 0.1;

        results.push({
          business_name: name,
          phone,
          industry: typeof category === "string" ? category.slice(0, 80) : "",
          listing_url: typeof url === "string" ? makeAbsoluteUrl(url, pageUrl) : "",
          source_page_url: pageUrl,
          domain: "",
          confidence: parseFloat(Math.min(1, confidence).toFixed(2)),
          notes: "strategy:json-ld",
        });
      }
    } catch {}
  });

  return results;
}

function strategy3Heuristic($: cheerio.CheerioAPI, pageUrl: string): DirectoryListingResult[] {
  const results: DirectoryListingResult[] = [];
  const pageIndustry = extractIndustryFromPage($, pageUrl);
  const body = $("body");
  if (!body.length) return results;

  const phoneElements: { phone: string; el: cheerio.Cheerio<any> }[] = [];

  body.find("a[href^='tel:']").each((_, el) => {
    const href = $(el).attr("href") || "";
    const phone = validatePhone(href.replace("tel:", ""));
    if (phone) phoneElements.push({ phone, el: $(el) });
  });

  body.find("*").each((_, el) => {
    const $el = $(el);
    if ($el.children().length > 2) return;
    const text = $el.text().trim();
    if (text.length > 30) return;
    const matches = text.match(PHONE_REGEX) || [];
    for (const m of matches) {
      const phone = validatePhone(m);
      if (phone && !phoneElements.some((pe) => pe.phone === phone)) {
        phoneElements.push({ phone, el: $el });
      }
    }
  });

  for (const { phone, el } of phoneElements) {
    let nameEl: cheerio.Cheerio<any> | null = null;
    let parent = el.parent();

    for (let depth = 0; depth < 6; depth++) {
      if (!parent.length) break;
      const heading = parent.find("h1, h2, h3, h4, h5, a[class*='name'], a[class*='title']").first();
      if (heading.length) {
        nameEl = heading;
        break;
      }
      parent = parent.parent();
    }

    if (!nameEl || !nameEl.length) continue;
    const business_name = nameEl.text().trim();
    if (!business_name || business_name.length < 2 || business_name.length > 200) continue;

    let listing_url = "";
    if (nameEl.is("a") && nameEl.attr("href")) {
      listing_url = makeAbsoluteUrl(nameEl.attr("href")!, pageUrl);
    }

    let confidence = 0.25;
    if (phone) confidence += 0.2;
    if (business_name.length > 3) confidence += 0.1;
    if (listing_url) confidence += 0.1;

    results.push({
      business_name,
      phone,
      industry: pageIndustry,
      listing_url,
      source_page_url: pageUrl,
      domain: "",
      confidence: parseFloat(Math.min(1, confidence).toFixed(2)),
      notes: "strategy:heuristic",
    });
  }

  return results;
}

function findNextPageUrl($: cheerio.CheerioAPI, currentUrl: string): string | null {
  const relNext = $("a[rel='next'], link[rel='next']").first();
  if (relNext.length && relNext.attr("href")) {
    return makeAbsoluteUrl(relNext.attr("href")!, currentUrl);
  }

  const paginationContainers = $("nav, .pagination, [class*='paginat'], [class*='pager'], [role='navigation']");
  let nextUrl: string | null = null;

  const checkAnchors = (scope: cheerio.Cheerio<any>) => {
    scope.find("a").each((_, el) => {
      if (nextUrl) return;
      const $a = $(el);
      const text = $a.text().trim().toLowerCase();
      const ariaLabel = ($a.attr("aria-label") || "").toLowerCase();
      const title = ($a.attr("title") || "").toLowerCase();
      const className = ($a.attr("class") || "").toLowerCase();

      const isNext = NEXT_LINK_TEXTS.some((t) => text === t || ariaLabel.includes("next") || title.includes("next") || className.includes("next"));
      if (isNext && $a.attr("href")) {
        nextUrl = makeAbsoluteUrl($a.attr("href")!, currentUrl);
      }
    });
  };

  if (paginationContainers.length) {
    checkAnchors(paginationContainers);
  }

  if (!nextUrl) {
    checkAnchors($("body"));
  }

  return nextUrl;
}

function deduplicateListings(listings: DirectoryListingResult[]): DirectoryListingResult[] {
  const seen = new Map<string, DirectoryListingResult>();

  for (const listing of listings) {
    let key: string;
    if (listing.phone) {
      key = `phone:${listing.phone}`;
    } else {
      key = `name_url:${listing.business_name.toLowerCase()}|${listing.listing_url}`;
    }

    const existing = seen.get(key);
    if (!existing || listing.confidence > existing.confidence) {
      seen.set(key, listing);
    }
  }

  return Array.from(seen.values());
}

export async function scrapeDirectory(
  url: string,
  maxPages: number = 10,
  maxListings: number = 500,
  delaySeconds: number = 1.0,
): Promise<DirectoryScrapeResponse> {
  const errors: string[] = [];
  let allListings: DirectoryListingResult[] = [];
  const visitedUrls = new Set<string>();
  let currentUrl: string | null = url;
  let pagesScraped = 0;

  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    url = "https://" + url;
    currentUrl = url;
  }

  const robotsCheck = await checkRobotsTxt(url);
  if (!robotsCheck.allowed) {
    return {
      count: 0,
      pages_scraped: 0,
      saved: false,
      results: [],
      errors: [robotsCheck.reason || "Blocked by robots.txt"],
    };
  }

  const sourceDomain = extractDomain(url);

  while (currentUrl && pagesScraped < maxPages && allListings.length < maxListings) {
    if (visitedUrls.has(currentUrl)) {
      errors.push(`Stopped: detected loop at ${currentUrl}`);
      break;
    }
    visitedUrls.add(currentUrl);

    try {
      const { html, finalUrl } = await fetchWithRetry(currentUrl);
      if (!html) {
        errors.push(`Empty response from ${currentUrl}`);
        break;
      }

      if (finalUrl !== currentUrl && visitedUrls.has(finalUrl)) {
        errors.push(`Stopped: redirect loop to ${finalUrl}`);
        break;
      }
      visitedUrls.add(finalUrl);

      const $ = cheerio.load(html);
      pagesScraped++;

      let pageListings: DirectoryListingResult[] = [];

      const s1 = strategy1CardPattern($, finalUrl);
      if (s1.length >= 2) {
        pageListings = s1;
      }

      const s2 = strategy2JsonLd($, finalUrl);
      if (s2.length > 0) {
        pageListings = [...pageListings, ...s2];
      }

      if (pageListings.length < 3) {
        const s3 = strategy3Heuristic($, finalUrl);
        pageListings = [...pageListings, ...s3];
      }

      for (const listing of pageListings) {
        listing.notes += ` page:${pagesScraped}`;
        if (!listing.industry) {
          listing.industry = extractIndustryFromPage($, finalUrl);
        }
        listing.domain = sourceDomain;
      }

      const prevCount = allListings.length;
      allListings = deduplicateListings([...allListings, ...pageListings]);

      if (pagesScraped > 1 && allListings.length === prevCount) {
        errors.push(`Stopped: stagnation at page ${pagesScraped} (no new listings)`);
        break;
      }

      if (allListings.length >= maxListings) {
        allListings = allListings.slice(0, maxListings);
        break;
      }

      const nextUrl = findNextPageUrl($, finalUrl);
      if (!nextUrl) {
        break;
      }

      currentUrl = nextUrl;

      if (delaySeconds > 0) {
        await sleep(delaySeconds * 1000);
      }
    } catch (err: any) {
      errors.push(`Error on page ${pagesScraped + 1}: ${err.message}`);
      break;
    }
  }

  return {
    count: allListings.length,
    pages_scraped: pagesScraped,
    saved: false,
    results: allListings,
    errors,
  };
}
