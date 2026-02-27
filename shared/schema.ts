import { sql } from "drizzle-orm";
import { pgTable, text, varchar, real, serial, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const leads = pgTable("leads", {
  id: serial("id").primaryKey(),
  input_url: text("input_url").notNull(),
  final_url: text("final_url").default(""),
  domain: text("domain").default(""),
  business_name: text("business_name").default(""),
  industry: text("industry").default(""),
  phone: text("phone").default(""),
  emails: text("emails").default(""),
  address: text("address").default(""),
  socials: text("socials").default(""),
  confidence: real("confidence").default(0),
  notes: text("notes").default(""),
  created_at: timestamp("created_at").defaultNow(),
});

export const insertLeadSchema = createInsertSchema(leads).omit({
  id: true,
  created_at: true,
});

export type InsertLead = z.infer<typeof insertLeadSchema>;
export type Lead = typeof leads.$inferSelect;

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

export const bulkScrapeRequestSchema = z.object({
  urls: z.array(z.string().min(1)).min(1, "At least one URL is required").max(50, "Maximum 50 URLs at a time"),
  concurrency: z.number().min(1).max(12).default(5),
});

export type ScrapeRequest = z.infer<typeof scrapeRequestSchema>;
export type BulkScrapeRequest = z.infer<typeof bulkScrapeRequestSchema>;

export interface EnrichResult {
  input_url: string;
  final_url: string;
  domain: string;
  business_name: string;
  industry: string;
  phone: string;
  emails: string;
  address: string;
  socials: string;
  confidence: number;
  notes: string;
}

export const directoryLeads = pgTable("directory_leads", {
  id: serial("id").primaryKey(),
  business_name: text("business_name").default(""),
  phone: text("phone").default(""),
  industry: text("industry").default(""),
  address: text("address").default(""),
  website: text("website").default(""),
  listing_url: text("listing_url").default(""),
  source_page_url: text("source_page_url").default(""),
  domain: text("domain").default(""),
  confidence: real("confidence").default(0),
  notes: text("notes").default(""),
  created_at: timestamp("created_at").defaultNow(),
});

export const insertDirectoryLeadSchema = createInsertSchema(directoryLeads).omit({
  id: true,
  created_at: true,
});

export type InsertDirectoryLead = z.infer<typeof insertDirectoryLeadSchema>;
export type DirectoryLead = typeof directoryLeads.$inferSelect;

export const directoryScrapeRequestSchema = z.object({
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
  }, "Please enter a valid public URL"),
  max_pages: z.number().min(1).max(100).default(10),
  max_listings: z.number().min(1).max(2000).default(500),
  delay_seconds: z.number().min(0.5).max(10).default(1.0),
  save: z.boolean().default(true),
});

export type DirectoryScrapeRequest = z.infer<typeof directoryScrapeRequestSchema>;

export interface DirectoryListingResult {
  business_name: string;
  phone: string;
  industry: string;
  address: string;
  website: string;
  listing_url: string;
  source_page_url: string;
  domain: string;
  confidence: number;
  notes: string;
}

export interface PageVerification {
  pageIndex: number;
  pageUrl: string;
  domCardCount: number;
  extractedCount: number;
  validPhonesCount: number;
  newRecordsAdded: number;
  strategy: string;
}

export interface VerificationReport {
  perPage: PageVerification[];
  totals: {
    pagesScraped: number;
    totalCardsSeen: number;
    totalExtracted: number;
    totalValidPhones: number;
    totalAfterDedupe: number;
  };
}

export interface DirectoryScrapeResponse {
  count: number;
  pages_scraped: number;
  saved: boolean;
  results: DirectoryListingResult[];
  errors: string[];
  verification: VerificationReport;
}
