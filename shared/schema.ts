import { sql } from "drizzle-orm";
import { pgTable, text, varchar, real, serial, timestamp, integer, uniqueIndex } from "drizzle-orm/pg-core";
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

export const LIST_STATUSES = ["draft", "scraping", "ready", "archived"] as const;
export type ListStatus = typeof LIST_STATUSES[number];

export const scrapeLists = pgTable("scrape_lists", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  source: text("source").default("directory"),
  source_url: text("source_url").notNull(),
  pages_planned: integer("pages_planned").default(1),
  pages_scraped: integer("pages_scraped").default(0),
  scrape_limit: integer("scrape_limit"),
  status: text("status").default("draft"),
  created_at: timestamp("created_at").defaultNow(),
  updated_at: timestamp("updated_at").defaultNow(),
});

export const insertScrapeListSchema = createInsertSchema(scrapeLists).omit({
  id: true,
  created_at: true,
  updated_at: true,
  pages_scraped: true,
  status: true,
});

export type InsertScrapeList = z.infer<typeof insertScrapeListSchema>;
export type ScrapeList = typeof scrapeLists.$inferSelect;

export const ENRICHMENT_STATUSES = ["none", "partial", "enriched", "failed"] as const;
export type EnrichmentStatusType = typeof ENRICHMENT_STATUSES[number];

export const LEAD_STATUSES = [
  "new", "queued", "dialing", "calling", "connected", "no_answer",
  "left_voicemail", "voicemail", "busy", "failed", "callback",
  "follow_up", "booked_meeting", "not_interested", "do_not_call",
  "disqualified", "wrong_number", "invalid_phone"
] as const;
export type LeadStatus = typeof LEAD_STATUSES[number];

export const PIPELINE_STAGES = [
  "new", "contacted", "interested", "demo_booked", "follow_up",
  "not_interested", "dnc", "closed_won", "closed_lost"
] as const;
export type PipelineStage = typeof PIPELINE_STAGES[number];

export const crmLeads = pgTable("crm_leads", {
  id: serial("id").primaryKey(),
  list_id: integer("list_id").notNull(),
  business_name: text("business_name").default(""),
  phone_e164: text("phone_e164").default(""),
  phone_raw: text("phone_raw").default(""),
  phone_secondary: text("phone_secondary"),
  listing_url: text("listing_url").default(""),
  website: text("website"),
  address: text("address"),
  city: text("city"),
  state: text("state"),
  zip: text("zip"),
  county: text("county"),
  category: text("category"),
  industry_normalized: text("industry_normalized"),
  tags: text("tags").default("[]"),
  raw_source_url: text("raw_source_url"),
  raw_source_payload: text("raw_source_payload"),
  fingerprint: text("fingerprint"),
  enrichment_status: text("enrichment_status").default("none"),
  lead_status: text("lead_status").default("new"),
  pipeline_stage: text("pipeline_stage").default("new"),
  territory: text("territory"),
  city_group: text("city_group"),
  zip_group: text("zip_group"),
  label_source: text("label_source"),
  label_confidence: real("label_confidence"),
  owner: text("owner"),
  last_call_at: timestamp("last_call_at"),
  call_attempts: integer("call_attempts").default(0),
  next_followup_at: timestamp("next_followup_at"),
  meeting_booked_at: timestamp("meeting_booked_at"),
  meeting_link: text("meeting_link"),
  meeting_notes: text("meeting_notes"),
  notes: text("notes"),
  created_at: timestamp("created_at").defaultNow(),
  updated_at: timestamp("updated_at").defaultNow(),
}, (table) => [
  uniqueIndex("crm_leads_phone_list_idx").on(table.phone_e164, table.list_id),
]);

export const insertCrmLeadSchema = createInsertSchema(crmLeads).omit({
  id: true,
  created_at: true,
  updated_at: true,
  last_call_at: true,
  call_attempts: true,
});

export type InsertCrmLead = z.infer<typeof insertCrmLeadSchema>;
export type CrmLead = typeof crmLeads.$inferSelect;

export const BATCH_STATUSES = ["draft", "running", "paused", "completed", "cancelled"] as const;
export type BatchStatus = typeof BATCH_STATUSES[number];

export const callBatches = pgTable("call_batches", {
  id: serial("id").primaryKey(),
  list_id: integer("list_id").notNull(),
  name: text("name").default(""),
  status: text("status").default("draft"),
  batch_size: integer("batch_size").default(10),
  concurrency: integer("concurrency").default(1),
  cooldown_hours: integer("cooldown_hours").default(72),
  total_leads: integer("total_leads").default(0),
  attempted: integer("attempted").default(0),
  connected: integer("connected").default(0),
  created_at: timestamp("created_at").defaultNow(),
  updated_at: timestamp("updated_at").defaultNow(),
});

export const insertCallBatchSchema = createInsertSchema(callBatches).omit({
  id: true,
  created_at: true,
  updated_at: true,
  status: true,
  total_leads: true,
  attempted: true,
  connected: true,
});

export type InsertCallBatch = z.infer<typeof insertCallBatchSchema>;
export type CallBatch = typeof callBatches.$inferSelect;

export const CALL_STATUSES = [
  "initiated", "new", "queued", "dialing", "calling", "connected", "no_answer",
  "left_voicemail", "voicemail", "busy", "failed", "callback", "follow_up",
  "booked_meeting", "not_interested", "do_not_call", "disqualified",
  "wrong_number", "invalid_phone"
] as const;

export const callAttempts = pgTable("call_attempts", {
  id: serial("id").primaryKey(),
  batch_id: integer("batch_id").notNull(),
  lead_id: integer("lead_id").notNull(),
  vapi_call_id: text("vapi_call_id"),
  provider: text("provider").default("vapi"),
  status: text("status").default("initiated"),
  disposition: text("disposition"),
  started_at: timestamp("started_at").defaultNow(),
  ended_at: timestamp("ended_at"),
  duration_sec: integer("duration_sec"),
  outcome_code: text("outcome_code"),
  transcript: text("transcript"),
  recording_url: text("recording_url"),
  notes: text("notes"),
  analysis_json: text("analysis_json"),
  metadata: text("metadata"),
});

export const insertCallAttemptSchema = createInsertSchema(callAttempts).omit({
  id: true,
  started_at: true,
  ended_at: true,
});

export type InsertCallAttempt = z.infer<typeof insertCallAttemptSchema>;
export type CallAttempt = typeof callAttempts.$inferSelect;

export const dncList = pgTable("dnc_list", {
  id: serial("id").primaryKey(),
  phone_e164: text("phone_e164").notNull(),
  reason: text("reason").default(""),
  source: text("source").default("manual"),
  created_at: timestamp("created_at").defaultNow(),
}, (table) => [
  uniqueIndex("dnc_phone_idx").on(table.phone_e164),
]);

export const insertDncSchema = createInsertSchema(dncList).omit({
  id: true,
  created_at: true,
});

export type InsertDnc = z.infer<typeof insertDncSchema>;
export type DncEntry = typeof dncList.$inferSelect;

export const CAMPAIGN_STATUSES = ["draft", "ready", "calling", "complete"] as const;
export type CampaignStatus = typeof CAMPAIGN_STATUSES[number];

export const campaigns = pgTable("campaigns", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  industry: text("industry").notNull(),
  location: text("location").notNull(),
  lead_target: integer("lead_target").default(50),
  status: text("status").default("draft"),
  calls_today: integer("calls_today").default(0),
  conversations: integer("conversations").default(0),
  appointments: integer("appointments").default(0),
  list_id: integer("list_id"),
  batch_id: integer("batch_id"),
  created_at: timestamp("created_at").defaultNow(),
  updated_at: timestamp("updated_at").defaultNow(),
});

export const insertCampaignSchema = createInsertSchema(campaigns).omit({
  id: true,
  created_at: true,
  updated_at: true,
  status: true,
  calls_today: true,
  conversations: true,
  appointments: true,
  list_id: true,
  batch_id: true,
});

export type InsertCampaign = z.infer<typeof insertCampaignSchema>;
export type Campaign = typeof campaigns.$inferSelect;

export interface AnalyticsData {
  total_lists: number;
  total_leads: number;
  leads_mvl_ready: number;
  queued: number;
  connected: number;
  booked_meeting: number;
  dnc: number;
  follow_up: number;
  connect_rate: number;
  meeting_rate: number;
}
