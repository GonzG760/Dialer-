import { z } from "zod";

export const scrapeRequestSchema = z.object({
  url: z.string().min(1, "URL is required").refine((val) => {
    const trimmed = val.trim();
    const withScheme = trimmed.startsWith("http://") || trimmed.startsWith("https://")
      ? trimmed
      : "https://" + trimmed;
    try {
      const u = new URL(withScheme);
      if (!["http:", "https:"].includes(u.protocol)) return false;
      const host = u.hostname.toLowerCase();
      if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host === "::1") return false;
      if (/^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|169\.254\.)/.test(host)) return false;
      if (!host.includes(".") && !host.includes(":")) return false;
      return true;
    } catch {
      return false;
    }
  }, "Please enter a valid public website URL"),
});

export type ScrapeRequest = z.infer<typeof scrapeRequestSchema>;

export interface ScrapeResult {
  business_name: string;
  industry: string;
  phone_number: string;
  source_url: string;
}

export interface ScrapeHistoryItem {
  id: string;
  url: string;
  result: ScrapeResult;
  scrapedAt: string;
}
