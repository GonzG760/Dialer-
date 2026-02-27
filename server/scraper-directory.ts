import * as cheerio from "cheerio";
import { parsePhoneNumber, isValidPhoneNumber } from "libphonenumber-js";
import type { DirectoryListingResult, DirectoryScrapeResponse, PageVerification, VerificationReport } from "@shared/schema";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const PHONE_REGEX = /(\+?\d[\d\-\s\(\)\.]{7,}\d)/g;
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
      const res = await fetch(robotsUrl, { headers: { "User-Agent": UA }, signal: controller.signal });
      clearTimeout(timeout);
      if (!res.ok) { robotsCache[domain] = { allowed: true, checkedAt: Date.now() }; return { allowed: true }; }
      const text = await res.text();
      const lines = text.split("\n");
      let inAllBlock = false;
      const path = u.pathname + u.search;
      for (const rawLine of lines) {
        const line = rawLine.trim().split("#")[0].trim();
        if (!line) continue;
        if (line.toLowerCase().startsWith("user-agent:")) {
          inAllBlock = line.slice(11).trim().toLowerCase() === "*";
        } else if (inAllBlock && line.toLowerCase().startsWith("disallow:")) {
          const disallowed = line.slice(9).trim();
          if (disallowed && path.startsWith(disallowed)) {
            robotsCache[domain] = { allowed: false, checkedAt: Date.now() };
            return { allowed: false, reason: `Blocked by robots.txt: Disallow ${disallowed}` };
          }
        }
      }
      robotsCache[domain] = { allowed: true, checkedAt: Date.now() };
      return { allowed: true };
    } catch { clearTimeout(timeout); robotsCache[domain] = { allowed: true, checkedAt: Date.now() }; return { allowed: true }; }
  } catch { return { allowed: true }; }
}

async function fetchWithRetry(url: string, retries = 3, backoff = 1000): Promise<{ html: string; finalUrl: string }> {
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 25000);
      const res = await fetch(url, {
        headers: {
          "User-Agent": UA,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.5",
          "Accept-Encoding": "gzip, deflate",
        },
        redirect: "follow",
        signal: controller.signal,
      });
      clearTimeout(timeout);
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (!ct.includes("text/html")) return { html: "", finalUrl: res.url };
      const text = await res.text();
      return { html: text.slice(0, 800000), finalUrl: res.url };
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

function randomDelay(baseMs: number): number {
  return baseMs + Math.floor(Math.random() * 700);
}

function validatePhone(raw: string): string {
  try {
    const cleaned = raw.replace(/[^\d+]/g, "");
    if (cleaned.length < 10) return "";
    const withPlus = cleaned.startsWith("+") ? cleaned : "+1" + cleaned;
    if (isValidPhoneNumber(withPlus)) return parsePhoneNumber(withPlus).formatNational();
    if (isValidPhoneNumber(cleaned, "US")) return parsePhoneNumber(cleaned, "US").formatNational();
    return "";
  } catch { return ""; }
}

function phoneToE164(raw: string): string {
  try {
    const cleaned = raw.replace(/[^\d+]/g, "");
    if (cleaned.length < 10) return "";
    const withPlus = cleaned.startsWith("+") ? cleaned : "+1" + cleaned;
    if (isValidPhoneNumber(withPlus)) return parsePhoneNumber(withPlus).format("E.164");
    if (isValidPhoneNumber(cleaned, "US")) return parsePhoneNumber(cleaned, "US").format("E.164");
    return "";
  } catch { return ""; }
}

function extractDomain(url: string): string {
  try { const u = new URL(url); const p = u.hostname.split("."); return p.length >= 2 ? p.slice(-2).join(".") : u.hostname; } catch { return ""; }
}

function makeAbsoluteUrl(href: string, baseUrl: string): string {
  try { return new URL(href, baseUrl).href; } catch { return ""; }
}

function detectSiteType(url: string): string {
  const host = extractDomain(url).toLowerCase();
  if (host.includes("yellowpages") || host.includes("yp.com")) return "yellowpages";
  if (host.includes("yelp")) return "yelp";
  if (host.includes("bbb.org")) return "bbb";
  if (host.includes("angi") || host.includes("angieslist") || host.includes("homeadvisor")) return "angi";
  if (host.includes("google") && url.includes("/maps")) return "googlemaps";
  return "generic";
}

interface ExtractedCard {
  business_name: string;
  phone: string;
  address: string;
  website: string;
  industry: string;
  listing_url: string;
}

function parseYellowPages($: cheerio.CheerioAPI, pageUrl: string): { cards: ExtractedCard[]; domCardCount: number } {
  const cards: ExtractedCard[] = [];

  const resultCards = $(".result, .srp-listing, .organic, .v-card, .search-results .info");
  const domCardCount = resultCards.length;

  if (domCardCount === 0) {
    const altCards = $("[class*='result'], [class*='listing'], [class*='organic']").filter((_, el) => {
      const text = $(el).text();
      return text.length > 40 && text.length < 5000;
    });
    if (altCards.length >= 2) {
      altCards.each((_, el) => {
        const card = extractFromGenericCard($, $(el), pageUrl);
        if (card) cards.push(card);
      });
      return { cards, domCardCount: altCards.length };
    }
  }

  resultCards.each((_, el) => {
    const $card = $(el);
    let business_name = "";
    const nameEl = $card.find(".business-name a, a.business-name, h2 a, .n a, a[class*='business-name'], .info-section h2 a, h3 a").first();
    if (nameEl.length) {
      business_name = nameEl.text().trim();
    } else {
      const h2 = $card.find("h2, h3").first();
      if (h2.length) business_name = h2.text().trim();
    }
    if (!business_name || business_name.length < 2) return;

    let phone = "";
    const phoneEl = $card.find(".phones, .phone, [class*='phone'], a[href^='tel:'], .primary-phone").first();
    if (phoneEl.length) {
      if (phoneEl.is("a[href^='tel:']")) {
        phone = validatePhone((phoneEl.attr("href") || "").replace("tel:", ""));
      } else {
        phone = validatePhone(phoneEl.text().trim());
      }
    }
    if (!phone) {
      const telLinks = $card.find("a[href^='tel:']");
      telLinks.each((_, tel) => {
        if (phone) return;
        phone = validatePhone(($(tel).attr("href") || "").replace("tel:", ""));
      });
    }
    if (!phone) {
      const cardText = $card.text();
      const phoneMatches = cardText.match(PHONE_REGEX) || [];
      for (const pm of phoneMatches) {
        const v = validatePhone(pm);
        if (v) { phone = v; break; }
      }
    }

    let address = "";
    const addrEl = $card.find(".adr, .address, [class*='address'], .locality, .street-address").first();
    if (addrEl.length) {
      address = addrEl.text().replace(/\s+/g, " ").trim();
    }

    let website = "";
    const webEl = $card.find("a.track-visit-website, a[class*='website'], a[href*='website'], a[data-analytics*='website']").first();
    if (webEl.length && webEl.attr("href")) {
      website = webEl.attr("href")!;
    }

    let industry = "";
    const catEl = $card.find(".categories a, [class*='category'], [class*='categor'], .tags a").first();
    if (catEl.length) {
      industry = catEl.text().trim().slice(0, 80);
    }
    if (!industry) {
      const allCats = $card.find(".categories, [class*='categories']").first();
      if (allCats.length) industry = allCats.text().replace(/\s+/g, " ").trim().slice(0, 120);
    }

    let listing_url = "";
    if (nameEl.length && nameEl.attr("href")) {
      listing_url = makeAbsoluteUrl(nameEl.attr("href")!, pageUrl);
    }

    cards.push({ business_name, phone, address, website, industry, listing_url });
  });

  return { cards, domCardCount: Math.max(domCardCount, cards.length) };
}

function extractFromGenericCard($: cheerio.CheerioAPI, $card: cheerio.Cheerio<any>, pageUrl: string): ExtractedCard | null {
  const nameEl = $card.find("h2 a, h3 a, h4 a, a[class*='name'], a[class*='title'], h2, h3, h4").first();
  let business_name = nameEl.text().trim();
  if (!business_name) business_name = $card.find("a").first().text().trim();
  if (!business_name || business_name.length < 2 || business_name.length > 200) return null;

  let phone = "";
  const telLink = $card.find("a[href^='tel:']").first();
  if (telLink.length) phone = validatePhone((telLink.attr("href") || "").replace("tel:", ""));
  if (!phone) {
    const matches = $card.text().match(PHONE_REGEX) || [];
    for (const m of matches) { const v = validatePhone(m); if (v) { phone = v; break; } }
  }

  let address = "";
  const addrEl = $card.find("[class*='address'], .adr, .locality").first();
  if (addrEl.length) address = addrEl.text().replace(/\s+/g, " ").trim();

  let website = "";
  const webEl = $card.find("a[class*='website'], a[data-analytics*='website']").first();
  if (webEl.length && webEl.attr("href")) website = webEl.attr("href")!;

  let industry = "";
  const catEl = $card.find("[class*='category'], [class*='categ'], .tags, .tag").first();
  if (catEl.length) industry = catEl.text().trim().slice(0, 80);

  let listing_url = "";
  const link = nameEl.is("a") ? nameEl : nameEl.find("a").first();
  if (link.length && link.attr("href")) listing_url = makeAbsoluteUrl(link.attr("href")!, pageUrl);

  return { business_name, phone, address, website, industry, listing_url };
}

function parseGenericDirectory($: cheerio.CheerioAPI, pageUrl: string): { cards: ExtractedCard[]; domCardCount: number; strategy: string } {
  const cards: ExtractedCard[] = [];

  const selectors = [
    ".result", ".listing", ".search-result", ".card", ".biz-listing",
    ".srp-listing", ".organic", ".v-card", ".vcard", ".merchant",
    "article", "[class*='result']", "[class*='listing']", "[class*='card']",
    "[class*='business']", "li",
  ];

  let bestSelector = "";
  let bestCount = 0;
  let bestEls: cheerio.Cheerio<any> | null = null;

  for (const selector of selectors) {
    const els = $(selector).filter((_, el) => {
      const text = $(el).text();
      const hasName = $(el).find("h2, h3, h4, h5, a").length > 0;
      const looksLikeListing = text.length > 30 && text.length < 5000 && hasName;
      return looksLikeListing;
    });
    if (els.length > bestCount && els.length >= 2) {
      bestCount = els.length;
      bestSelector = selector;
      bestEls = els;
    }
  }

  if (bestEls && bestCount >= 2) {
    bestEls.each((_, el) => {
      const card = extractFromGenericCard($, $(el), pageUrl);
      if (card) cards.push(card);
    });
    return { cards, domCardCount: bestCount, strategy: `generic:${bestSelector}(${bestCount})` };
  }

  return { cards, domCardCount: 0, strategy: "generic:none" };
}

function parseJsonLdListings($: cheerio.CheerioAPI, pageUrl: string): ExtractedCard[] {
  const cards: ExtractedCard[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const text = $(el).html();
      if (!text) return;
      const data = JSON.parse(text);
      const items: any[] = [];
      if (Array.isArray(data)) items.push(...data);
      else if (data["@graph"] && Array.isArray(data["@graph"])) items.push(...data["@graph"]);
      else items.push(data);

      for (const item of items) {
        const type = (item["@type"] || "").toString().toLowerCase();
        if (!type.includes("business") && !type.includes("organization") && !type.includes("store") &&
            !type.includes("restaurant") && !type.includes("service") && !type.includes("place")) continue;
        const name = (item.name || "").trim();
        if (!name || name.length < 2) continue;
        let phone = "";
        if (item.telephone) phone = validatePhone(String(item.telephone));
        let address = "";
        if (item.address) {
          if (typeof item.address === "string") address = item.address;
          else if (typeof item.address === "object") {
            const a = item.address;
            address = [a.streetAddress, a.addressLocality, a.addressRegion, a.postalCode].filter(Boolean).join(", ");
          }
        }
        cards.push({
          business_name: name,
          phone,
          address,
          website: typeof item.url === "string" ? item.url : "",
          industry: typeof item.category === "string" ? item.category.slice(0, 80) : (typeof item["@type"] === "string" ? item["@type"] : ""),
          listing_url: typeof item.url === "string" ? makeAbsoluteUrl(item.url, pageUrl) : "",
        });
      }
    } catch {}
  });
  return cards;
}

function parseHeuristic($: cheerio.CheerioAPI, pageUrl: string): { cards: ExtractedCard[]; domCardCount: number } {
  const cards: ExtractedCard[] = [];
  const body = $("body");
  if (!body.length) return { cards, domCardCount: 0 };

  const phoneElements: { phone: string; el: cheerio.Cheerio<any> }[] = [];
  body.find("a[href^='tel:']").each((_, el) => {
    const phone = validatePhone(($(el).attr("href") || "").replace("tel:", ""));
    if (phone && !phoneElements.some(p => p.phone === phone)) phoneElements.push({ phone, el: $(el) });
  });
  body.find("*").each((_, el) => {
    const $el = $(el);
    if ($el.children().length > 2) return;
    const text = $el.text().trim();
    if (text.length > 30) return;
    const matches = text.match(PHONE_REGEX) || [];
    for (const m of matches) {
      const phone = validatePhone(m);
      if (phone && !phoneElements.some(p => p.phone === phone)) phoneElements.push({ phone, el: $el });
    }
  });

  for (const { phone, el } of phoneElements) {
    let nameEl: cheerio.Cheerio<any> | null = null;
    let parent = el.parent();
    for (let depth = 0; depth < 6; depth++) {
      if (!parent.length) break;
      const heading = parent.find("h1, h2, h3, h4, h5, a[class*='name'], a[class*='title']").first();
      if (heading.length) { nameEl = heading; break; }
      parent = parent.parent();
    }
    if (!nameEl || !nameEl.length) continue;
    const business_name = nameEl.text().trim();
    if (!business_name || business_name.length < 2 || business_name.length > 200) continue;

    let listing_url = "";
    if (nameEl.is("a") && nameEl.attr("href")) listing_url = makeAbsoluteUrl(nameEl.attr("href")!, pageUrl);

    cards.push({ business_name, phone, address: "", website: "", industry: "", listing_url });
  }

  return { cards, domCardCount: phoneElements.length };
}

function extractIndustryFromPage($: cheerio.CheerioAPI, pageUrl: string): string {
  const breadcrumbs = $(".breadcrumb, .breadcrumbs, [class*='breadcrumb']").text().trim();
  if (breadcrumbs) {
    const parts = breadcrumbs.split(/[›>\/|]/).map(p => p.trim()).filter(Boolean);
    if (parts.length > 1) return parts[parts.length - 1].slice(0, 80);
  }
  try {
    const u = new URL(pageUrl);
    const searchTerms = u.searchParams.get("search_terms") || u.searchParams.get("q") || u.searchParams.get("query") || "";
    if (searchTerms) return searchTerms.charAt(0).toUpperCase() + searchTerms.slice(1);
    const pathParts = u.pathname.split("/").filter(Boolean);
    for (const part of pathParts) {
      const decoded = decodeURIComponent(part).replace(/[-_+]/g, " ");
      if (decoded.length > 2 && decoded.length < 50 && !/^\d+$/.test(decoded) && !decoded.match(/^p\d/)) {
        return decoded.charAt(0).toUpperCase() + decoded.slice(1);
      }
    }
  } catch {}
  return "";
}

function findNextPageUrl($: cheerio.CheerioAPI, currentUrl: string): string | null {
  const relNext = $("a[rel='next'], link[rel='next']").first();
  if (relNext.length && relNext.attr("href")) return makeAbsoluteUrl(relNext.attr("href")!, currentUrl);

  const paginationContainers = $("nav, .pagination, [class*='paginat'], [class*='pager'], [role='navigation'], .page-navigation");
  let nextUrl: string | null = null;

  const checkAnchors = (scope: cheerio.Cheerio<any>) => {
    scope.find("a").each((_, el) => {
      if (nextUrl) return;
      const $a = $(el);
      const text = $a.text().trim().toLowerCase();
      const ariaLabel = ($a.attr("aria-label") || "").toLowerCase();
      const title = ($a.attr("title") || "").toLowerCase();
      const className = ($a.attr("class") || "").toLowerCase();
      const isNext = NEXT_LINK_TEXTS.some(t => text === t) || ariaLabel.includes("next") || title.includes("next") || className.includes("next");
      if (isNext && $a.attr("href")) nextUrl = makeAbsoluteUrl($a.attr("href")!, currentUrl);
    });
  };

  if (paginationContainers.length) checkAnchors(paginationContainers);
  if (!nextUrl) checkAnchors($("body"));
  return nextUrl;
}

function deduplicateListings(listings: DirectoryListingResult[]): DirectoryListingResult[] {
  const seen = new Map<string, DirectoryListingResult>();
  for (const listing of listings) {
    let key: string;
    if (listing.phone) key = `phone:${listing.phone}`;
    else key = `name_url:${listing.business_name.toLowerCase()}|${listing.listing_url}`;
    const existing = seen.get(key);
    if (!existing || listing.confidence > existing.confidence) seen.set(key, listing);
  }
  return Array.from(seen.values());
}

function cardsToListings(cards: ExtractedCard[], pageUrl: string, pageIndex: number, domain: string, pageIndustry: string, strategy: string): DirectoryListingResult[] {
  return cards.map(card => {
    let confidence = 0.3;
    if (card.phone) confidence += 0.3;
    if (card.business_name.length > 3) confidence += 0.1;
    if (card.industry || pageIndustry) confidence += 0.1;
    if (card.listing_url) confidence += 0.1;
    if (card.address) confidence += 0.05;
    if (card.website) confidence += 0.05;
    confidence = Math.min(1, confidence);

    return {
      business_name: card.business_name,
      phone: card.phone,
      industry: card.industry || pageIndustry,
      address: card.address,
      website: card.website,
      listing_url: card.listing_url,
      source_page_url: pageUrl,
      domain,
      confidence: parseFloat(confidence.toFixed(2)),
      notes: `strategy:${strategy} page:${pageIndex}`,
    };
  });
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
  const verification: VerificationReport = {
    perPage: [],
    totals: { pagesScraped: 0, totalCardsSeen: 0, totalExtracted: 0, totalValidPhones: 0, totalAfterDedupe: 0 },
  };

  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    url = "https://" + url;
    currentUrl = url;
  }

  const robotsCheck = await checkRobotsTxt(url);
  if (!robotsCheck.allowed) {
    return { count: 0, pages_scraped: 0, saved: false, results: [], errors: [robotsCheck.reason || "Blocked by robots.txt"], verification };
  }

  const sourceDomain = extractDomain(url);
  const siteType = detectSiteType(url);
  console.log(`[directory-scraper] Site type: ${siteType}, domain: ${sourceDomain}`);

  while (currentUrl && pagesScraped < maxPages && allListings.length < maxListings) {
    if (visitedUrls.has(currentUrl)) {
      errors.push(`Stopped: detected loop at ${currentUrl}`);
      break;
    }
    visitedUrls.add(currentUrl);

    try {
      const { html, finalUrl } = await fetchWithRetry(currentUrl);
      if (!html) { errors.push(`Empty response from ${currentUrl}`); break; }

      if (finalUrl !== currentUrl && visitedUrls.has(finalUrl)) {
        errors.push(`Stopped: redirect loop to ${finalUrl}`);
        break;
      }
      visitedUrls.add(finalUrl);

      const $ = cheerio.load(html);
      pagesScraped++;
      const pageIndustry = extractIndustryFromPage($, finalUrl);

      let cards: ExtractedCard[] = [];
      let domCardCount = 0;
      let strategyUsed = "";

      if (siteType === "yellowpages") {
        const yp = parseYellowPages($, finalUrl);
        cards = yp.cards;
        domCardCount = yp.domCardCount;
        strategyUsed = `yp(${domCardCount}dom/${cards.length}ext)`;
        console.log(`[directory-scraper] Page ${pagesScraped}: YP parser found ${domCardCount} DOM cards, extracted ${cards.length}`);
      }

      if (cards.length < 3) {
        const generic = parseGenericDirectory($, finalUrl);
        if (generic.cards.length > cards.length) {
          cards = generic.cards;
          domCardCount = generic.domCardCount;
          strategyUsed = generic.strategy;
          console.log(`[directory-scraper] Page ${pagesScraped}: Generic parser found ${domCardCount} DOM cards, extracted ${cards.length}`);
        }
      }

      const jsonLdCards = parseJsonLdListings($, finalUrl);
      if (jsonLdCards.length > 0) {
        const existingNames = new Set(cards.map(c => c.business_name.toLowerCase()));
        for (const jc of jsonLdCards) {
          if (!existingNames.has(jc.business_name.toLowerCase())) {
            cards.push(jc);
          } else {
            const idx = cards.findIndex(c => c.business_name.toLowerCase() === jc.business_name.toLowerCase());
            if (idx >= 0) {
              if (!cards[idx].phone && jc.phone) cards[idx].phone = jc.phone;
              if (!cards[idx].address && jc.address) cards[idx].address = jc.address;
              if (!cards[idx].website && jc.website) cards[idx].website = jc.website;
            }
          }
        }
        strategyUsed += `+jsonld(${jsonLdCards.length})`;
      }

      if (cards.length < 3) {
        const heuristic = parseHeuristic($, finalUrl);
        if (heuristic.cards.length > cards.length) {
          cards = heuristic.cards;
          domCardCount = Math.max(domCardCount, heuristic.domCardCount);
          strategyUsed = `heuristic(${heuristic.domCardCount})`;
          console.log(`[directory-scraper] Page ${pagesScraped}: Heuristic found ${heuristic.cards.length} cards`);
        }
      }

      if (domCardCount > 0 && cards.length === 1 && domCardCount > 5) {
        errors.push(`WARNING: Page ${pagesScraped} has ${domCardCount} DOM cards but only extracted ${cards.length}. Possible extraction bug.`);
      }

      const pageListings = cardsToListings(cards, finalUrl, pagesScraped, sourceDomain, pageIndustry, strategyUsed);
      const validPhones = pageListings.filter(l => l.phone && l.phone.length >= 10).length;

      const prevCount = allListings.length;
      allListings = deduplicateListings([...allListings, ...pageListings]);
      const newAdded = allListings.length - prevCount;

      const pageVerif: PageVerification = {
        pageIndex: pagesScraped,
        pageUrl: finalUrl,
        domCardCount,
        extractedCount: cards.length,
        validPhonesCount: validPhones,
        newRecordsAdded: newAdded,
        strategy: strategyUsed,
      };
      verification.perPage.push(pageVerif);
      console.log(`[directory-scraper] Page ${pagesScraped}: ${cards.length} extracted, ${validPhones} phones, ${newAdded} new (total: ${allListings.length})`);

      if (pagesScraped > 1 && newAdded === 0) {
        errors.push(`Stopped: stagnation at page ${pagesScraped} (no new listings)`);
        break;
      }

      if (allListings.length >= maxListings) {
        allListings = allListings.slice(0, maxListings);
        break;
      }

      const nextUrl = findNextPageUrl($, finalUrl);
      if (!nextUrl) break;
      currentUrl = nextUrl;

      if (delaySeconds > 0) await sleep(randomDelay(delaySeconds * 1000));
    } catch (err: any) {
      errors.push(`Error on page ${pagesScraped + 1}: ${err.message}`);
      break;
    }
  }

  verification.totals = {
    pagesScraped,
    totalCardsSeen: verification.perPage.reduce((s, p) => s + p.domCardCount, 0),
    totalExtracted: verification.perPage.reduce((s, p) => s + p.extractedCount, 0),
    totalValidPhones: verification.perPage.reduce((s, p) => s + p.validPhonesCount, 0),
    totalAfterDedupe: allListings.length,
  };

  console.log(`[directory-scraper] DONE: ${pagesScraped} pages, ${allListings.length} listings after dedupe, ${verification.totals.totalValidPhones} valid phones`);

  return { count: allListings.length, pages_scraped: pagesScraped, saved: false, results: allListings, errors, verification };
}
