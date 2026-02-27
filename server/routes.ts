import type { Express } from "express";
import { type Server } from "http";
import { storage, makeFingerprint } from "./storage";
import { enrichOne, enrichMany } from "./scraper";
import { scrapeDirectory } from "./scraper-directory";
import { scrapeRequestSchema, bulkScrapeRequestSchema, directoryScrapeRequestSchema, PIPELINE_STAGES } from "@shared/schema";
import type { EnrichResult, InsertDirectoryLead, InsertCrmLead, CrmLead } from "@shared/schema";
import { callAttempts, crmLeads } from "@shared/schema";
import { db } from "./db";
import { desc, eq, ilike, or, sql } from "drizzle-orm";
import { parsePhoneNumber, isValidPhoneNumber } from "libphonenumber-js";
import {
  makeCall, isDemoMode, startBatchRunner, pauseBatch, resumeBatch, stopBatch,
  getBatchRunner, handleVapiWebhook, simulateDemoOutcome, getVapiDiagnostics,
} from "./vapi";
import { labelLead, applyLabels } from "./labeler";
import { nextBestAction, searchRankedLeads, segmentStats } from "./ai-engine";
import { normalizeIndustry } from "./industry-normalizer";

function normalizePhone(raw: string): { e164: string; valid: boolean } {
  if (!raw || raw.trim().length < 7) return { e164: "", valid: false };
  try {
    if (isValidPhoneNumber(raw, "US")) {
      const parsed = parsePhoneNumber(raw, "US");
      return { e164: parsed.format("E.164"), valid: true };
    }
    if (isValidPhoneNumber(raw)) {
      const parsed = parsePhoneNumber(raw);
      return { e164: parsed.format("E.164"), valid: true };
    }
    return { e164: "", valid: false };
  } catch {
    return { e164: "", valid: false };
  }
}

export async function registerRoutes(
  httpServer: Server,
  app: Express,
): Promise<Server> {
  app.use("/api", (req, res, next) => {
    res.header("Access-Control-Allow-Origin", "*");
    res.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-API-Key");
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });

  app.get("/api/health", async (_req, res) => {
    try {
      const count = await storage.getLeadCount();
      return res.json({ ok: true, db: true, lead_count: count, demo_mode: isDemoMode() });
    } catch (err: any) {
      return res.json({ ok: true, db: false, error: err.message });
    }
  });

  app.get("/api/filters", async (req, res) => {
    try {
      const minCount = parseInt((req.query.min_count as string) || "1", 10);
      const limit = parseInt((req.query.limit as string) || "150", 10);

      async function topValues(column: any): Promise<{ value: string; count: number }[]> {
        const rows = await db
          .select({ value: column, count: sql<number>`count(*)` })
          .from(crmLeads)
          .where(sql`${column} IS NOT NULL AND ${column} != ''`)
          .groupBy(column)
          .having(sql`count(*) >= ${minCount}`)
          .orderBy(sql`count(*) DESC, ${column} ASC`)
          .limit(limit);
        return rows.map(r => ({ value: r.value as string, count: Number(r.count) }));
      }

      const [industries, territories, owners, cities, counties, states, zips, cityGroups, zipGroups] = await Promise.all([
        topValues(crmLeads.industry_normalized),
        topValues(crmLeads.territory),
        topValues(crmLeads.owner),
        topValues(crmLeads.city),
        topValues(crmLeads.county),
        topValues(crmLeads.state),
        topValues(crmLeads.zip),
        topValues(crmLeads.city_group),
        topValues(crmLeads.zip_group),
      ]);

      return res.json({
        ok: true,
        min_count: minCount,
        limit,
        filters: {
          industries,
          territories,
          owners,
          cities,
          counties,
          states,
          zips,
          city_groups: cityGroups,
          zip_groups: zipGroups,
        },
      });
    } catch (err: any) {
      console.error("Filters error:", err);
      return res.status(500).json({ ok: false, error: "Failed to load filters" });
    }
  });

  app.post("/api/normalize-industries", async (req, res) => {
    try {
      const allLeads = await db.select({ id: crmLeads.id, category: crmLeads.category }).from(crmLeads);
      let updated = 0;
      for (const lead of allLeads) {
        const normalized = normalizeIndustry(lead.category);
        await db.update(crmLeads).set({ industry_normalized: normalized }).where(eq(crmLeads.id, lead.id));
        updated++;
      }
      return res.json({ ok: true, updated });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Failed to normalize" });
    }
  });

  app.post("/api/enrich", async (req, res) => {
    try {
      const parsed = scrapeRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "A valid URL is required" });
      }
      const result = await enrichOne(parsed.data.url);
      const lead = await storage.upsertLead(result);
      return res.json(lead);
    } catch (err: any) {
      console.error("Enrich error:", err);
      return res.status(500).json({ message: "Failed to enrich. Please try again." });
    }
  });

  app.post("/api/enrich/bulk", async (req, res) => {
    try {
      const parsed = bulkScrapeRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request. Provide an array of URLs." });
      }
      const { urls, concurrency } = parsed.data;
      const results = await enrichMany(urls, concurrency);
      const savedLeads = [];
      for (const r of results) {
        const lead = await storage.upsertLead(r);
        savedLeads.push(lead);
      }
      return res.json({ count: savedLeads.length, leads: savedLeads });
    } catch (err: any) {
      console.error("Bulk enrich error:", err);
      return res.status(500).json({ message: "Bulk enrichment failed." });
    }
  });

  app.get("/api/leads", async (req, res) => {
    try {
      const q = (req.query.q as string) || undefined;
      const limit = parseInt((req.query.limit as string) || "200", 10);
      const leads = await storage.listLeads(q, limit);
      return res.json(leads);
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to load leads." });
    }
  });

  app.get("/api/leads/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const lead = await storage.getLead(id);
      if (!lead) return res.status(404).json({ message: "Lead not found" });
      return res.json(lead);
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to get lead." });
    }
  });

  app.delete("/api/leads/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      await storage.deleteLead(id);
      return res.json({ message: "Deleted" });
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to delete lead." });
    }
  });

  app.get("/api/export/json", async (_req, res) => {
    try {
      const allLeads = await storage.listLeads(undefined, 5000);
      res.setHeader("Content-Disposition", "attachment; filename=leads.json");
      return res.json(allLeads);
    } catch (err: any) {
      return res.status(500).json({ message: "Export failed." });
    }
  });

  app.get("/api/export/csv", async (_req, res) => {
    try {
      const allLeads = await storage.listLeads(undefined, 5000);
      const fields = [
        "business_name", "industry", "phone", "emails", "address",
        "domain", "final_url", "confidence", "socials", "notes", "created_at",
      ];
      const header = fields.join(",");
      const rows = allLeads.map((lead: any) =>
        fields.map((f) => {
          const val = String(lead[f] ?? "").replace(/"/g, '""');
          return `"${val}"`;
        }).join(","),
      );
      const csv = [header, ...rows].join("\n");
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", "attachment; filename=leads.csv");
      return res.send(csv);
    } catch (err: any) {
      return res.status(500).json({ message: "CSV export failed." });
    }
  });

  app.post("/api/scrape_directory", async (req, res) => {
    try {
      const parsed = directoryScrapeRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request", errors: parsed.error.errors });
      }
      const { url, max_pages, max_listings, delay_seconds, save } = parsed.data;
      const listName = (req.body.list_name || "").trim();
      const response = await scrapeDirectory(url, max_pages, max_listings, delay_seconds);

      if (save && response.results.length > 0) {
        const toInsert: InsertDirectoryLead[] = response.results.map((r) => ({
          business_name: r.business_name,
          phone: r.phone,
          industry: r.industry,
          address: r.address || "",
          website: r.website || "",
          listing_url: r.listing_url,
          source_page_url: r.source_page_url,
          domain: r.domain || "",
          confidence: r.confidence,
          notes: r.notes,
        }));
        await storage.bulkInsertDirectoryLeads(toInsert);
        response.saved = true;
      }

      let listId: number | null = null;
      let savedListName: string | null = null;

      if (listName && response.results.length > 0) {
        const list = await storage.createList({
          name: listName,
          source: "directory",
          source_url: url,
          pages_planned: max_pages,
        });
        listId = list.id;
        savedListName = list.name;

        const crmData: InsertCrmLead[] = response.results.map(r => {
          const normalized = normalizePhone(r.phone);
          return {
            list_id: list.id,
            business_name: r.business_name || "",
            phone_e164: normalized.e164,
            phone_raw: r.phone || "",
            listing_url: r.listing_url || "",
            website: r.website || null,
            address: r.address || null,
            category: r.industry || null,
            tags: "[]",
            lead_status: normalized.valid ? "new" : "invalid_phone",
            notes: null,
            raw_source_url: r.source_page_url || null,
          };
        });

        await storage.bulkUpsertCrmLeads(crmData);
        await storage.updateList(list.id, {
          status: "ready",
          pages_scraped: response.pages_scraped,
        });
      }

      return res.json({
        ...response,
        list_id: listId,
        list_name: savedListName,
      });
    } catch (err: any) {
      console.error("Directory scrape error:", err);
      return res.status(500).json({ message: "Directory scraping failed.", error: err.message });
    }
  });

  app.post("/api/scrape_directory/test", async (req, res) => {
    try {
      const parsed = directoryScrapeRequestSchema.safeParse({ ...req.body, save: false });
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid request", errors: parsed.error.errors });
      }
      const { url } = parsed.data;
      const response = await scrapeDirectory(url, 1, 100, 0.5);
      const firstThree = response.results.slice(0, 3).map(r => ({
        business_name: r.business_name,
        phone: r.phone,
        industry: r.industry,
        address: r.address,
        listing_url: r.listing_url,
      }));
      return res.json({
        test_mode: true,
        verification: response.verification,
        sample_records: firstThree,
        total_extracted: response.count,
        errors: response.errors,
      });
    } catch (err: any) {
      console.error("Test mode error:", err);
      return res.status(500).json({ message: "Test mode failed.", error: err.message });
    }
  });

  app.get("/api/directory_leads", async (req, res) => {
    try {
      const q = (req.query.q as string) || undefined;
      const limit = parseInt((req.query.limit as string) || "500", 10);
      const dirLeads = await storage.listDirectoryLeads(q, limit);
      return res.json(dirLeads);
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to load directory leads." });
    }
  });

  app.delete("/api/directory_leads/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      await storage.deleteDirectoryLead(id);
      return res.json({ message: "Deleted" });
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to delete." });
    }
  });

  app.delete("/api/directory_leads", async (_req, res) => {
    try {
      await storage.clearDirectoryLeads();
      return res.json({ message: "All directory leads cleared" });
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to clear." });
    }
  });

  app.get("/api/export/directory/csv", async (_req, res) => {
    try {
      const allLeads = await storage.listDirectoryLeads(undefined, 5000);
      const fields = ["business_name", "phone", "industry", "address", "website", "listing_url", "source_page_url", "domain", "confidence", "notes", "created_at"];
      const header = fields.join(",");
      const rows = allLeads.map((lead: any) =>
        fields.map((f) => {
          const val = String(lead[f] ?? "").replace(/"/g, '""');
          return `"${val}"`;
        }).join(","),
      );
      const csv = [header, ...rows].join("\n");
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", "attachment; filename=directory_leads.csv");
      return res.send(csv);
    } catch (err: any) {
      return res.status(500).json({ message: "CSV export failed." });
    }
  });

  app.get("/api/export/directory/json", async (_req, res) => {
    try {
      const allLeads = await storage.listDirectoryLeads(undefined, 5000);
      res.setHeader("Content-Disposition", "attachment; filename=directory_leads.json");
      return res.json(allLeads);
    } catch (err: any) {
      return res.status(500).json({ message: "JSON export failed." });
    }
  });

  // ==================== CRM LISTS ====================

  app.post("/api/lists", async (req, res) => {
    try {
      const { name, source, source_url, pages_planned, scrape_limit, pages_to_scrape } = req.body;
      if (!name) {
        return res.status(400).json({ message: "Name is required" });
      }
      const list = await storage.createList({
        name,
        source: source || "directory",
        source_url: source_url || "",
        pages_planned: pages_planned || pages_to_scrape || 1,
        scrape_limit: scrape_limit || null,
      });
      return res.json(list);
    } catch (err: any) {
      console.error("Create list error:", err);
      return res.status(500).json({ message: "Failed to create list." });
    }
  });

  app.get("/api/lists", async (_req, res) => {
    try {
      const lists = await storage.listLists();
      const enriched = await Promise.all(lists.map(async (list) => {
        const count = await storage.getListLeadCount(list.id);
        return { ...list, lead_count: count };
      }));
      return res.json(enriched);
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to load lists." });
    }
  });

  app.get("/api/lists/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const list = await storage.getList(id);
      if (!list) return res.status(404).json({ message: "List not found" });
      const count = await storage.getListLeadCount(id);
      return res.json({ ...list, lead_count: count });
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to get list." });
    }
  });

  app.delete("/api/lists/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      await storage.deleteList(id);
      return res.json({ message: "Deleted" });
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to delete list." });
    }
  });

  const activeScrapes = new Map<number, { cancel: boolean }>();

  app.post("/api/lists/:id/scrape/start", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const list = await storage.getList(id);
      if (!list) return res.status(404).json({ message: "List not found" });

      if (activeScrapes.has(id)) {
        return res.status(409).json({ message: "Scrape already in progress" });
      }

      const controller = { cancel: false };
      activeScrapes.set(id, controller);

      await storage.updateList(id, { status: "scraping", pages_scraped: 0 });

      res.json({ message: "Scrape started", list_id: id });

      (async () => {
        try {
          const maxPages = list.pages_planned || 1;
          const maxListings = list.scrape_limit || 500;
          const response = await scrapeDirectory(list.source_url, maxPages, maxListings, 1.0);

          if (controller.cancel) {
            await storage.updateList(id, { status: "ready" });
            activeScrapes.delete(id);
            return;
          }

          const crmData: InsertCrmLead[] = response.results.map(r => {
            const normalized = normalizePhone(r.phone);
            return {
              list_id: id,
              business_name: r.business_name || "",
              phone_e164: normalized.e164,
              phone_raw: r.phone || "",
              listing_url: r.listing_url || "",
              website: r.website || null,
              address: r.address || null,
              category: r.industry || null,
              tags: "[]",
              lead_status: normalized.valid ? "new" : "invalid_phone",
              notes: null,
              raw_source_url: r.source_page_url || null,
            };
          });

          if (crmData.length > 0) {
            await storage.bulkUpsertCrmLeads(crmData);
          }

          await storage.updateList(id, {
            status: "ready",
            pages_scraped: response.pages_scraped,
          });
        } catch (err) {
          console.error("Background scrape error for list", id, err);
          await storage.updateList(id, { status: "ready" });
        } finally {
          activeScrapes.delete(id);
        }
      })();
    } catch (err: any) {
      console.error("Start scrape error:", err);
      return res.status(500).json({ message: "Failed to start scrape." });
    }
  });

  app.post("/api/lists/:id/scrape/stop", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const controller = activeScrapes.get(id);
      if (controller) {
        controller.cancel = true;
      }
      await storage.updateList(id, { status: "ready" });
      return res.json({ message: "Scrape stop requested" });
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to stop scrape." });
    }
  });

  // ==================== INGEST (Blueprint handoff endpoint) ====================

  app.post("/api/ingest", async (req, res) => {
    try {
      const { list_id, list_name, source, source_url, pages_to_scrape, leads: ingestLeads } = req.body;

      if (!ingestLeads || ingestLeads.length === 0) {
        return res.json({ ok: true, created: 0, updated: 0, skipped: 0 });
      }

      let listId = list_id ? parseInt(list_id, 10) : null;
      let listRow = listId ? await storage.getList(listId) : null;

      if (!listRow) {
        if (!list_name) {
          return res.status(400).json({ message: "list_id not found; provide list_name to auto-create." });
        }
        listRow = await storage.createList({
          name: (list_name || "").trim(),
          source: source || "directory",
          source_url: source_url || "",
          pages_planned: pages_to_scrape || 1,
        });
        listId = listRow.id;
      }

      let created = 0;
      let updated = 0;
      let skipped = 0;

      for (const lead of ingestLeads) {
        const bn = (lead.business_name || "").trim();
        const ph = (lead.phone_primary || lead.phone || "").trim();

        if (!bn || !ph) {
          skipped++;
          continue;
        }

        const normalized = normalizePhone(ph);
        if (!normalized.valid) {
          skipped++;
          continue;
        }

        const fp = makeFingerprint(bn, normalized.e164);

        const hasEnrich = !!(lead.website || lead.address || lead.category || lead.city || lead.state || lead.zip);
        const enrichStatus = hasEnrich ? "partial" : "none";

        const ingestLabels = labelLead(lead.city || "", lead.zip || "", lead.state || "");

        const crmData: InsertCrmLead = {
          list_id: listId!,
          business_name: bn,
          phone_e164: normalized.e164,
          phone_raw: ph,
          phone_secondary: lead.phone_secondary || null,
          listing_url: lead.raw_source_url || "",
          website: lead.website || null,
          address: lead.address || null,
          city: lead.city || null,
          state: lead.state || ingestLabels.state || null,
          zip: lead.zip || null,
          county: lead.county || ingestLabels.county || null,
          category: lead.category || null,
          tags: "[]",
          lead_status: "new",
          pipeline_stage: "new",
          territory: lead.territory || ingestLabels.territory || null,
          city_group: ingestLabels.city_group || null,
          zip_group: ingestLabels.zip_group || null,
          label_source: ingestLabels.label_source || null,
          label_confidence: ingestLabels.label_confidence || null,
          notes: null,
          fingerprint: fp,
          enrichment_status: enrichStatus,
          owner: lead.owner || null,
          raw_source_url: lead.raw_source_url || null,
          raw_source_payload: lead.raw_source_payload ? JSON.stringify(lead.raw_source_payload) : null,
        };

        const beforeCount = await storage.getListLeadCount(listId!);
        await storage.upsertCrmLead(crmData);
        const afterCount = await storage.getListLeadCount(listId!);
        if (afterCount > beforeCount) {
          created++;
        } else {
          updated++;
        }
      }

      return res.json({ ok: true, created, updated, skipped, list_id: listId });
    } catch (err: any) {
      console.error("Ingest error:", err);
      return res.status(500).json({ message: "Ingest failed.", error: err.message });
    }
  });

  // ==================== DIAL QUEUE ====================

  app.get("/api/queue", async (req, res) => {
    try {
      const limit = parseInt((req.query.limit as string) || "50", 10);
      const owner = (req.query.owner as string) || undefined;
      const queue = await storage.getQueue(limit, owner);
      return res.json(queue);
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to load queue." });
    }
  });

  // ==================== ANALYTICS ====================

  app.get("/api/analytics", async (_req, res) => {
    try {
      const analytics = await storage.getAnalytics();
      return res.json(analytics);
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to load analytics." });
    }
  });

  app.get("/api/call_analytics", async (req, res) => {
    try {
      const {
        list_name, territory, owner, industry, city, county, zip,
        start, end, cadence
      } = req.query as Record<string, string | undefined>;

      const lists = await storage.listLists();
      const listNameToId = new Map(lists.map(l => [l.name, l.id]));

      let targetListIds: number[] | null = null;
      if (list_name) {
        const id = listNameToId.get(list_name);
        if (id !== undefined) {
          targetListIds = [id];
        } else {
          return res.json({
            filters: { list_name, territory, owner, industry, city, county, zip, start, end, cadence: cadence || "daily" },
            totals: { total_calls: 0, connected_calls: 0, qualified_calls: 0, dnc_signals: 0 },
            by_status: [], by_ended_reason: [], series: [],
            dropdowns: { lists: lists.map(l => l.name).sort(), owners: [], industries: [], cities: [], zips: [] },
          });
        }
      }

      const allLeads: CrmLead[] = [];
      const listsToQuery = targetListIds
        ? lists.filter(l => targetListIds!.includes(l.id))
        : lists;
      for (const list of listsToQuery) {
        let offset = 0;
        const pageSize = 1000;
        while (true) {
          const page = await storage.listCrmLeads(list.id, undefined, undefined, pageSize, offset);
          allLeads.push(...page);
          if (page.length < pageSize) break;
          offset += pageSize;
        }
      }

      let filteredLeads = allLeads;
      if (owner) filteredLeads = filteredLeads.filter(l => (l.owner || "") === owner);
      if (industry) filteredLeads = filteredLeads.filter(l => (l.category || "") === industry);
      if (city) filteredLeads = filteredLeads.filter(l => (l.city || "") === city);
      if (zip) filteredLeads = filteredLeads.filter(l => (l.zip || "") === zip);

      const matchingLeadIds = new Set(filteredLeads.map(l => l.id));
      const leadMap = new Map(allLeads.map(l => [l.id, l]));

      const hasLeadFilters = !!(list_name || owner || industry || city || county || zip);

      let allAttempts: typeof callAttempts.$inferSelect[] = [];
      let offset = 0;
      const pageSize = 1000;
      while (true) {
        const page = await db.select().from(callAttempts)
          .orderBy(desc(callAttempts.started_at))
          .limit(pageSize).offset(offset);
        allAttempts.push(...page);
        if (page.length < pageSize) break;
        offset += pageSize;
      }

      let filteredAttempts = allAttempts;

      if (hasLeadFilters) {
        filteredAttempts = filteredAttempts.filter(a => matchingLeadIds.has(a.lead_id));
      }

      if (start) {
        const startDate = new Date(start);
        filteredAttempts = filteredAttempts.filter(a => a.started_at && new Date(a.started_at) >= startDate);
      }
      if (end) {
        const endDate = new Date(end);
        endDate.setDate(endDate.getDate() + 1);
        filteredAttempts = filteredAttempts.filter(a => a.started_at && new Date(a.started_at) < endDate);
      }

      const totalCalls = filteredAttempts.length;
      const connectedCalls = filteredAttempts.filter(a =>
        a.status === "connected" || (a.duration_sec && a.duration_sec > 0)
      ).length;
      const qualifiedCalls = filteredAttempts.filter(a =>
        a.duration_sec && a.duration_sec >= 30
      ).length;
      const dncSignals = filteredAttempts.filter(a =>
        a.disposition?.toLowerCase().includes("dnc") || a.disposition === "do_not_call"
      ).length;

      const byStatus: Record<string, number> = {};
      filteredAttempts.forEach(a => {
        const s = a.status || "unknown";
        byStatus[s] = (byStatus[s] || 0) + 1;
      });

      const byEndedReason: Record<string, number> = {};
      filteredAttempts.forEach(a => {
        if (a.outcome_code) {
          byEndedReason[a.outcome_code] = (byEndedReason[a.outcome_code] || 0) + 1;
        }
      });

      const bucketFn = (d: Date): string => {
        const iso = d.toISOString().split("T")[0];
        if (cadence === "weekly") {
          const weekNum = Math.ceil((d.getDate()) / 7);
          return `${iso.slice(0, 4)}-W${String(weekNum).padStart(2, "0")}`;
        }
        if (cadence === "monthly") return iso.slice(0, 7);
        return iso;
      };

      const seriesMap: Record<string, { calls: number; connected: number; qualified: number }> = {};
      filteredAttempts.forEach(a => {
        if (!a.started_at) return;
        const bucket = bucketFn(new Date(a.started_at));
        if (!seriesMap[bucket]) seriesMap[bucket] = { calls: 0, connected: 0, qualified: 0 };
        seriesMap[bucket].calls++;
        if (a.status === "connected" || (a.duration_sec && a.duration_sec > 0)) seriesMap[bucket].connected++;
        if (a.duration_sec && a.duration_sec >= 30) seriesMap[bucket].qualified++;
      });

      const series = Object.entries(seriesMap)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([bucket, vals]) => ({ bucket, ...vals }));

      const distinctOwners = [...new Set(allLeads.map(l => l.owner).filter(Boolean))].sort();
      const distinctIndustries = [...new Set(allLeads.map(l => l.category).filter(Boolean))].sort();
      const distinctCities = [...new Set(allLeads.map(l => l.city).filter(Boolean))].sort();
      const distinctZips = [...new Set(allLeads.map(l => l.zip).filter(Boolean))].sort();
      const distinctLists = lists.map(l => l.name).sort();

      return res.json({
        filters: { list_name, territory, owner, industry, city, county, zip, start, end, cadence: cadence || "daily" },
        totals: { total_calls: totalCalls, connected_calls: connectedCalls, qualified_calls: qualifiedCalls, dnc_signals: dncSignals },
        by_status: Object.entries(byStatus).map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count),
        by_ended_reason: Object.entries(byEndedReason).map(([reason, count]) => ({ ended_reason: reason, count })).sort((a, b) => b.count - a.count).slice(0, 12),
        series,
        dropdowns: { lists: distinctLists, owners: distinctOwners, industries: distinctIndustries, cities: distinctCities, zips: distinctZips },
      });
    } catch (err: any) {
      console.error("Call analytics error:", err);
      return res.status(500).json({ message: "Failed to load call analytics." });
    }
  });

  // ==================== CRM LEADS ====================

  app.get("/api/lists/:id/leads", async (req, res) => {
    try {
      const listId = parseInt(req.params.id, 10);
      const q = (req.query.q as string) || undefined;
      const status = (req.query.status as string) || undefined;
      const limit = parseInt((req.query.limit as string) || "200", 10);
      const offset = parseInt((req.query.offset as string) || "0", 10);
      const leads = await storage.listCrmLeads(listId, q, status, limit, offset);
      return res.json(leads);
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to load leads." });
    }
  });

  app.get("/api/lists/:id/stats", async (req, res) => {
    try {
      const listId = parseInt(req.params.id, 10);
      const stats = await storage.getCrmLeadStats(listId);
      return res.json(stats);
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to load stats." });
    }
  });

  app.patch("/api/crm-leads/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const { lead_status, notes, tags, owner, next_followup_at } = req.body;
      const update: any = {};
      if (lead_status) update.lead_status = lead_status;
      if (notes !== undefined) update.notes = notes;
      if (tags !== undefined) update.tags = typeof tags === "string" ? tags : JSON.stringify(tags);
      if (owner !== undefined) update.owner = owner;
      if (next_followup_at !== undefined) update.next_followup_at = next_followup_at ? new Date(next_followup_at) : null;
      const lead = await storage.updateCrmLead(id, update);
      return res.json(lead);
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to update lead." });
    }
  });

  app.post("/api/crm-leads/:id/status", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const { dial_status, notes, next_followup_at, owner } = req.body;
      if (!dial_status) return res.status(400).json({ message: "dial_status required" });

      const lead = await storage.getCrmLead(id);
      if (!lead) return res.status(404).json({ message: "Lead not found" });

      const update: any = { lead_status: dial_status };
      if (owner !== undefined) update.owner = owner;
      if (next_followup_at) update.next_followup_at = new Date(next_followup_at);

      if (notes) {
        let existing: Record<string, any> = {};
        if (lead.raw_source_payload) {
          try { existing = JSON.parse(lead.raw_source_payload); } catch { existing = {}; }
        }
        existing._latest_note = notes;
        existing._latest_note_at = new Date().toISOString();
        update.raw_source_payload = JSON.stringify(existing);
        update.notes = notes;
      }

      const updated = await storage.updateCrmLead(id, update);
      return res.json({ ok: true, lead_id: id, dial_status: updated.lead_status });
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to update status." });
    }
  });

  app.post("/api/crm-leads/:id/dnc", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const lead = await storage.getCrmLead(id);
      if (!lead) return res.status(404).json({ message: "Lead not found" });
      if (!lead.phone_e164) return res.status(400).json({ message: "No phone number" });

      const reason = req.body.reason || "Manually marked DNC";
      await storage.addDnc({ phone_e164: lead.phone_e164, reason, source: "manual" });
      await storage.updateCrmLead(id, { lead_status: "do_not_call" });
      return res.json({ message: "Added to DNC" });
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to add to DNC." });
    }
  });

  app.get("/api/lists/:id/export.csv", async (req, res) => {
    try {
      const listId = parseInt(req.params.id, 10);
      const allLeads = await storage.listCrmLeads(listId, undefined, undefined, 5000, 0);
      const fields = ["business_name", "phone_e164", "phone_raw", "address", "city", "state", "zip", "website", "category", "lead_status", "enrichment_status", "owner", "call_attempts", "notes", "listing_url"];
      const header = fields.join(",");
      const rows = allLeads.map((lead: any) =>
        fields.map((f) => {
          const val = String(lead[f] ?? "").replace(/"/g, '""');
          return `"${val}"`;
        }).join(","),
      );
      const csv = [header, ...rows].join("\n");
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", `attachment; filename=list_${listId}_leads.csv`);
      return res.send(csv);
    } catch (err: any) {
      return res.status(500).json({ message: "CSV export failed." });
    }
  });

  // ==================== LEAD TIMELINE ====================

  app.get("/api/crm-leads/:id/timeline", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const lead = await storage.getCrmLead(id);
      if (!lead) return res.status(404).json({ ok: false, error: "Lead not found" });

      const calls = await storage.getCallAttemptsByLead(id);

      const nba = nextBestAction(lead);

      return res.json({
        ok: true,
        lead,
        calls,
        next_best_action: nba,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Failed to load timeline" });
    }
  });

  // ==================== PIPELINE STAGE ====================

  app.post("/api/crm-leads/:id/stage", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const { pipeline_stage, next_follow_up_at, meeting_booked_at, meeting_link, meeting_notes } = req.body;

      const stage = (pipeline_stage || "").trim();
      if (!PIPELINE_STAGES.includes(stage as any)) {
        return res.status(400).json({ ok: false, error: `Invalid stage. Must be one of: ${PIPELINE_STAGES.join(", ")}` });
      }

      const lead = await storage.getCrmLead(id);
      if (!lead) return res.status(404).json({ ok: false, error: "Lead not found" });

      const patch: any = { pipeline_stage: stage };

      if (next_follow_up_at) {
        patch.next_followup_at = new Date(next_follow_up_at);
      }

      if (stage === "demo_booked") {
        if (meeting_booked_at) patch.meeting_booked_at = new Date(meeting_booked_at);
        if (meeting_link) patch.meeting_link = meeting_link;
        if (meeting_notes) patch.meeting_notes = meeting_notes;
      }

      if (stage === "dnc") {
        patch.lead_status = "do_not_call";
        if (lead.phone_e164) {
          await storage.addDnc({ phone_e164: lead.phone_e164, reason: "Pipeline stage set to DNC", source: "pipeline" });
        }
      }

      if (stage === "contacted" && lead.pipeline_stage === "new") {
        patch.lead_status = lead.lead_status === "new" ? "connected" : lead.lead_status;
      }

      const updated = await storage.updateCrmLead(id, patch);
      return res.json({ ok: true, lead: updated });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Failed to update stage" });
    }
  });

  // ==================== LEAD NOTES ====================

  app.post("/api/crm-leads/:id/note", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const lead = await storage.getCrmLead(id);
      if (!lead) return res.status(404).json({ ok: false, error: "Lead not found" });

      const note = (req.body.note || "").trim();
      if (!note) return res.status(400).json({ ok: false, error: "Note required" });

      await storage.createCallAttempt({
        batch_id: 0,
        lead_id: id,
        vapi_call_id: req.body.call_id || null,
        provider: "manual",
        status: "note",
        disposition: "note",
        notes: note,
        duration_sec: null,
        transcript: null,
        recording_url: null,
        analysis_json: null,
        outcome_code: "note",
        metadata: null,
      });

      const updates: any = { notes: note };
      if (req.body.follow_up_at) {
        updates.next_followup_at = new Date(req.body.follow_up_at);
      }
      if (req.body.dnc && lead.phone_e164) {
        updates.lead_status = "do_not_call";
        updates.pipeline_stage = "dnc";
        await storage.addDnc({ phone_e164: lead.phone_e164, reason: `Note: ${note}`, source: "manual" });
      }

      await storage.updateCrmLead(id, updates);
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Failed to add note" });
    }
  });

  // ==================== TEAM CALL LOG ====================

  app.get("/api/calls", async (req, res) => {
    try {
      const { list_name, territory, owner, industry, city, zip: zipc, status, start, end, limit: limitStr } = req.query as Record<string, string | undefined>;
      const limit = parseInt(limitStr || "200", 10);

      let allAttempts = await db.select().from(callAttempts).orderBy(desc(callAttempts.started_at)).limit(5000);

      const hasLeadFilters = !!(list_name || territory || owner || industry || city || zipc || status);
      if (hasLeadFilters) {
        const allLeads = await db.select().from(crmLeads);
        const leadMap = new Map(allLeads.map(l => [l.id, l]));

        const lists = await storage.listLists();
        const listNameToId = new Map(lists.map(l => [l.name, l.id]));

        allAttempts = allAttempts.filter(a => {
          const lead = leadMap.get(a.lead_id);
          if (!lead) return false;
          if (list_name) {
            const targetListId = listNameToId.get(list_name);
            if (targetListId === undefined || lead.list_id !== targetListId) return false;
          }
          if (territory && (lead.territory || "") !== territory) return false;
          if (owner && (lead.owner || "") !== owner) return false;
          if (industry && (lead.category || "") !== industry) return false;
          if (city && (lead.city || "") !== city) return false;
          if (zipc && (lead.zip || "") !== zipc) return false;
          if (status && a.status !== status) return false;
          return true;
        });
      }

      if (start) {
        const startDate = new Date(start);
        allAttempts = allAttempts.filter(a => a.started_at && new Date(a.started_at) >= startDate);
      }
      if (end) {
        const endDate = new Date(end);
        endDate.setDate(endDate.getDate() + 1);
        allAttempts = allAttempts.filter(a => a.started_at && new Date(a.started_at) < endDate);
      }

      const allLeads = await db.select().from(crmLeads);
      const leadMap = new Map(allLeads.map(l => [l.id, l]));

      const calls = allAttempts.slice(0, limit).map(a => {
        const lead = leadMap.get(a.lead_id);
        return {
          ...a,
          lead_name: lead?.business_name || "",
          lead_phone: lead?.phone_e164 || "",
          lead_city: lead?.city || "",
          lead_state: lead?.state || "",
          lead_industry: lead?.category || "",
          lead_owner: lead?.owner || "",
          lead_territory: lead?.territory || "",
        };
      });

      return res.json({ ok: true, calls, total: allAttempts.length });
    } catch (err: any) {
      console.error("Calls log error:", err);
      return res.status(500).json({ ok: false, error: "Failed to load calls" });
    }
  });

  // ==================== PIPELINE ====================

  app.get("/api/pipeline", async (req, res) => {
    try {
      const { list_name, territory, owner, industry, city, zip: zipc } = req.query as Record<string, string | undefined>;

      let allLeads = await db.select().from(crmLeads);

      if (list_name) {
        const lists = await storage.listLists();
        const target = lists.find(l => l.name === list_name);
        if (target) {
          allLeads = allLeads.filter(l => l.list_id === target.id);
        }
      }
      if (territory) allLeads = allLeads.filter(l => (l.territory || "") === territory);
      if (owner) allLeads = allLeads.filter(l => (l.owner || "") === owner);
      if (industry) allLeads = allLeads.filter(l => (l.category || "") === industry);
      if (city) allLeads = allLeads.filter(l => (l.city || "") === city);
      if (zipc) allLeads = allLeads.filter(l => (l.zip || "") === zipc);

      const stageCounts: Record<string, number> = {};
      for (const lead of allLeads) {
        const stage = lead.pipeline_stage || "new";
        stageCounts[stage] = (stageCounts[stage] || 0) + 1;
      }

      const stages = Object.entries(stageCounts)
        .map(([stage, count]) => ({ stage, count }))
        .sort((a, b) => b.count - a.count);

      const demoBookedLeads = allLeads
        .filter(l => (l.pipeline_stage || "new") === "demo_booked")
        .slice(0, 200)
        .map(l => ({
          id: l.id,
          business_name: l.business_name,
          phone: l.phone_e164,
          city: l.city,
          state: l.state,
          zip: l.zip,
          owner: l.owner,
          territory: l.territory,
          meeting_booked_at: l.meeting_booked_at,
          meeting_link: l.meeting_link,
        }));

      const distinctTerritories = [...new Set(allLeads.map(l => l.territory).filter(Boolean))].sort();
      const distinctOwners = [...new Set(allLeads.map(l => l.owner).filter(Boolean))].sort();
      const distinctIndustries = [...new Set(allLeads.map(l => l.category).filter(Boolean))].sort();

      return res.json({
        ok: true,
        stages,
        demo_booked: demoBookedLeads,
        total_leads: allLeads.length,
        dropdowns: { territories: distinctTerritories, owners: distinctOwners, industries: distinctIndustries },
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Failed to load pipeline" });
    }
  });

  // ==================== AI ENDPOINTS ====================

  app.get("/api/ai/next_best_action", async (req, res) => {
    try {
      const leadId = parseInt(req.query.lead_id as string, 10);
      if (!leadId) return res.status(400).json({ ok: false, error: "lead_id required" });

      const lead = await storage.getCrmLead(leadId);
      if (!lead) return res.status(404).json({ ok: false, error: "Lead not found" });

      const recommendation = nextBestAction(lead);
      return res.json({ ok: true, lead_id: leadId, recommendation });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Failed to compute recommendation" });
    }
  });

  app.post("/api/ai/search", async (req, res) => {
    try {
      const query = req.body.query || "";
      const filters = req.body.filters || {};
      const limit = parseInt(req.body.limit || "50", 10);

      const results = await searchRankedLeads(query, filters, limit);
      return res.json({ ok: true, count: results.length, results });
    } catch (err: any) {
      console.error("AI search error:", err);
      return res.status(500).json({ ok: false, error: "Search failed" });
    }
  });

  app.get("/api/ai/segment_stats", async (req, res) => {
    try {
      const filters: Record<string, string> = {};
      for (const k of ["industry", "city", "zip", "territory", "county", "owner"]) {
        if (req.query[k]) filters[k] = req.query[k] as string;
      }
      const stats = await segmentStats(filters);
      return res.json({ ok: true, ...stats });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Failed to compute stats" });
    }
  });

  // ==================== TERRITORY LABELING ====================

  app.post("/api/label_lead", async (req, res) => {
    try {
      const { city, zip, state } = req.body;
      const labels = labelLead(city || "", zip || "", state || "");
      return res.json({ ok: true, labels });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Labeling failed" });
    }
  });

  // ==================== CALL LOGS (Blueprint pattern) ====================

  app.post("/api/calls", async (req, res) => {
    try {
      const { lead_id, provider, call_sid, started_at, ended_at, duration_sec,
        recording_url, transcript, disposition, notes, analysis_json } = req.body;

      if (!lead_id) return res.status(400).json({ message: "lead_id required" });

      const lead = await storage.getCrmLead(lead_id);
      if (!lead) return res.status(404).json({ message: "Lead not found" });

      const attempt = await storage.createCallAttempt({
        batch_id: 0,
        lead_id,
        vapi_call_id: call_sid || null,
        provider: provider || "vapi",
        status: disposition || "connected",
        disposition: disposition || null,
        notes: notes || null,
        duration_sec: duration_sec || null,
        transcript: transcript || null,
        recording_url: recording_url || null,
        analysis_json: analysis_json ? JSON.stringify(analysis_json) : null,
        outcome_code: disposition || null,
        metadata: null,
      });

      const update: any = {
        call_attempts: (lead.call_attempts || 0) + 1,
        last_call_at: new Date(),
      };

      if (disposition) {
        update.lead_status = disposition;
      }

      if (disposition === "connected" && !lead.next_followup_at) {
        update.next_followup_at = new Date();
      }

      await storage.updateCrmLead(lead_id, update);

      return res.json({ ok: true, call_id: attempt.id, lead_id: lead.id });
    } catch (err: any) {
      console.error("Call log error:", err);
      return res.status(500).json({ message: "Failed to create call log." });
    }
  });

  app.get("/api/crm-leads/:id/calls", async (req, res) => {
    try {
      const leadId = parseInt(req.params.id, 10);
      const calls = await storage.getCallAttemptsByLead(leadId);
      return res.json(calls);
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to load call history." });
    }
  });

  // ==================== CALL BATCHES ====================

  app.post("/api/batches", async (req, res) => {
    try {
      const { list_id, batch_size, concurrency, cooldown_hours, name } = req.body;
      if (!list_id) return res.status(400).json({ message: "list_id required" });
      const batch = await storage.createBatch({
        list_id,
        batch_size: batch_size || 10,
        concurrency: concurrency || 1,
        cooldown_hours: cooldown_hours || 72,
        name: name || undefined,
      });
      return res.json(batch);
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to create batch." });
    }
  });

  app.get("/api/batches/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const batch = await storage.getBatch(id);
      if (!batch) return res.status(404).json({ message: "Batch not found" });
      const runner = getBatchRunner(id);
      return res.json({
        ...batch,
        live: runner ? {
          status: runner.status,
          queueLength: runner.leadQueue.length,
          currentIndex: runner.currentIndex,
          inFlight: runner.inFlight.size,
          logs: runner.logs.slice(-20),
        } : null,
      });
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to get batch." });
    }
  });

  app.get("/api/batches", async (req, res) => {
    try {
      const listId = req.query.list_id ? parseInt(req.query.list_id as string, 10) : undefined;
      const batches = await storage.listBatches(listId);
      return res.json(batches);
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to list batches." });
    }
  });

  app.post("/api/batches/:id/start", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      await startBatchRunner(id);
      return res.json({ message: "Batch started" });
    } catch (err: any) {
      return res.status(500).json({ message: err.message || "Failed to start batch." });
    }
  });

  app.post("/api/batches/:id/pause", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      await pauseBatch(id);
      return res.json({ message: "Batch paused" });
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to pause batch." });
    }
  });

  app.post("/api/batches/:id/resume", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      await resumeBatch(id);
      return res.json({ message: "Batch resumed" });
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to resume batch." });
    }
  });

  app.post("/api/batches/:id/stop", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      await stopBatch(id);
      return res.json({ message: "Batch stopped" });
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to stop batch." });
    }
  });

  // ==================== VAPI ====================

  app.post("/api/vapi/call", async (req, res) => {
    try {
      if (!isDemoMode()) {
        if (!process.env.VAPI_ASSISTANT_ID?.trim()) {
          return res.status(400).json({ ok: false, message: "VAPI_ASSISTANT_ID not configured in Replit Secrets. Visit /api/vapi/list_ids to find your ID." });
        }
        if (!process.env.OUTBOUND_CALLER_ID?.trim()) {
          return res.status(400).json({ ok: false, message: "OUTBOUND_CALLER_ID (phone number ID) not configured in Replit Secrets. Visit /api/vapi/list_ids to find your ID." });
        }
      }

      const { lead_id, batch_id } = req.body;
      if (!lead_id) return res.status(400).json({ message: "lead_id required" });

      const lead = await storage.getCrmLead(lead_id);
      if (!lead) return res.status(404).json({ message: "Lead not found" });
      if (!lead.phone_e164) return res.status(400).json({ message: "No valid phone number" });

      const phoneToCall = lead.phone_e164.startsWith("+") ? lead.phone_e164 : normalizePhone(lead.phone_e164 || lead.phone_raw).e164;
      if (!phoneToCall) return res.status(400).json({ message: "Invalid phone. Provide E.164 like +16195551212 or a valid US number." });

      const isDnc = await storage.isDnc(phoneToCall);
      if (isDnc) return res.status(400).json({ message: "Phone is on DNC list" });

      await storage.updateCrmLead(lead_id, { lead_status: "calling" });

      const callResponse = await makeCall({
        phoneNumber: phoneToCall,
        metadata: { lead_id, batch_id, list_id: lead.list_id },
      });

      const attempt = await storage.createCallAttempt({
        batch_id: batch_id || 0,
        lead_id,
        vapi_call_id: callResponse.id,
        status: "initiated",
        provider: "vapi",
      });

      if (isDemoMode()) {
        setTimeout(async () => {
          try {
            const outcome = simulateDemoOutcome();
            await storage.updateCallAttempt(attempt.id, {
              status: outcome.status,
              ended_at: new Date(),
              transcript: outcome.transcript,
              outcome_code: outcome.status,
              duration_sec: outcome.duration,
              disposition: outcome.status,
            });
            await storage.updateCrmLead(lead_id, {
              lead_status: outcome.status as any,
              last_call_at: new Date(),
              call_attempts: (lead.call_attempts || 0) + 1,
            });
            if (outcome.status === "do_not_call") {
              await storage.addDnc({ phone_e164: lead.phone_e164, reason: "Demo call", source: "webhook" });
            }
          } catch (err) {
            console.error("Demo single call error:", err);
          }
        }, 2000 + Math.random() * 3000);
      }

      return res.json({ ok: true, call_id: callResponse.id, attempt_id: attempt.id, demo: isDemoMode(), status: "initiated" });
    } catch (err: any) {
      console.error("VAPI call error:", err);
      return res.status(500).json({ message: err.message || "Failed to initiate call.", error_detail: err.message });
    }
  });

  app.post("/api/vapi/webhook", async (req, res) => {
    try {
      console.log("VAPI webhook received:", JSON.stringify(req.body).slice(0, 500));
      await handleVapiWebhook(req.body);
      return res.json({ ok: true });
    } catch (err: any) {
      console.error("Webhook error:", err);
      return res.status(500).json({ message: "Webhook processing failed." });
    }
  });

  app.get("/api/vapi/call_status", async (req, res) => {
    try {
      const callId = req.query.call_id as string;
      const attemptId = req.query.attempt_id as string;
      if (!callId && !attemptId) return res.status(400).json({ ok: false, error: "call_id or attempt_id required" });

      let attempt;
      if (callId) {
        attempt = await storage.getCallAttemptByVapiId(callId);
      }
      if (!attempt && attemptId) {
        const attempts = await storage.getCallAttemptsByLead(Number(attemptId));
        attempt = attempts[0];
      }
      if (!attempt) return res.status(404).json({ ok: false, error: "Call not found" });

      const lead = await storage.getCrmLead(attempt.lead_id);

      return res.json({
        ok: true,
        call: {
          id: attempt.id,
          vapi_call_id: attempt.vapi_call_id,
          status: attempt.status,
          disposition: attempt.disposition,
          started_at: attempt.started_at,
          ended_at: attempt.ended_at,
          duration_sec: attempt.duration_sec,
          transcript: attempt.transcript,
          recording_url: attempt.recording_url,
          analysis_json: attempt.analysis_json,
          outcome_code: attempt.outcome_code,
          lead_name: lead?.business_name || "Unknown",
          lead_status: lead?.lead_status,
        },
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.get("/api/call_analytics", async (_req, res) => {
    try {
      const allBatches = await storage.listBatches();
      const recentBatches = allBatches.slice(0, 50);

      let totalCalls = 0;
      let connectedCalls = 0;
      let totalDuration = 0;
      const statusBreakdown: Record<string, number> = {};
      const outcomeBreakdown: Record<string, number> = {};

      for (const batch of recentBatches) {
        const attempts = await storage.getCallAttemptsByBatch(batch.id);
        totalCalls += attempts.length;

        for (const a of attempts) {
          const s = a.status || "unknown";
          statusBreakdown[s] = (statusBreakdown[s] || 0) + 1;

          if (a.outcome_code) {
            outcomeBreakdown[a.outcome_code] = (outcomeBreakdown[a.outcome_code] || 0) + 1;
          }

          if (["connected", "booked_meeting", "follow_up", "callback"].includes(s)) {
            connectedCalls++;
          }

          if (a.duration_sec) totalDuration += a.duration_sec;
        }
      }

      return res.json({
        total_calls: totalCalls,
        connected_calls: connectedCalls,
        connect_rate: totalCalls > 0 ? parseFloat((connectedCalls / totalCalls).toFixed(4)) : 0,
        total_duration_sec: totalDuration,
        avg_duration_sec: connectedCalls > 0 ? Math.round(totalDuration / connectedCalls) : 0,
        status_breakdown: statusBreakdown,
        outcome_breakdown: outcomeBreakdown,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.get("/api/vapi/config", async (_req, res) => {
    return res.json({
      demo_mode: isDemoMode(),
      has_api_key: !!process.env.VAPI_API_KEY,
      has_assistant_id: !!process.env.VAPI_ASSISTANT_ID,
      has_caller_id: !!process.env.OUTBOUND_CALLER_ID,
    });
  });

  app.get("/api/vapi/diagnostics", async (_req, res) => {
    try {
      const diag = await getVapiDiagnostics();
      return res.status(diag.ok ? 200 : 400).json(diag);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.get("/api/vapi/list_ids", async (_req, res) => {
    if (!process.env.VAPI_API_KEY) {
      return res.status(400).json({ ok: false, error: "Missing VAPI_API_KEY in env vars" });
    }
    try {
      const { vapiGet } = await import("./vapi");
      const assistants = await vapiGet("/assistant");
      const phoneNumbers = await vapiGet("/phone-number");

      const assistantList = Array.isArray(assistants)
        ? assistants.slice(0, 50).map((a: any) => ({ id: a.id, name: a.name }))
        : [];

      const phoneList = Array.isArray(phoneNumbers)
        ? phoneNumbers.slice(0, 50).map((p: any) => ({ id: p.id, number: p.number, name: p.name }))
        : [];

      return res.json({
        ok: true,
        assistants: assistantList,
        phoneNumbers: phoneList,
        note: "Copy an assistant id into VAPI_ASSISTANT_ID and a phone-number id into OUTBOUND_CALLER_ID in Replit Secrets.",
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ==================== CAMPAIGNS ====================

  app.get("/api/campaigns", async (_req, res) => {
    try {
      const list = await storage.listCampaigns();
      return res.json({ ok: true, campaigns: list });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Failed to load campaigns." });
    }
  });

  app.post("/api/campaigns", async (req, res) => {
    try {
      const { name, industry, location, leadTarget } = req.body || {};
      if (!name || !industry || !location || !leadTarget) {
        return res.status(400).json({ ok: false, error: "Missing fields: name, industry, location, leadTarget" });
      }
      const campaign = await storage.createCampaign({
        name,
        industry,
        location,
        lead_target: Number(leadTarget),
      });
      return res.json({ ok: true, campaign });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Failed to create campaign." });
    }
  });

  app.get("/api/campaigns/:id", async (req, res) => {
    try {
      const campaign = await storage.getCampaign(Number(req.params.id));
      if (!campaign) return res.status(404).json({ ok: false, error: "Not found" });

      let leads: any[] = [];
      if (campaign.list_id) {
        leads = await storage.listCrmLeads(campaign.list_id, undefined, undefined, 2000, 0);
      }
      return res.json({ ok: true, campaign, leads });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Failed to load campaign." });
    }
  });

  app.post("/api/campaigns/:id/build", async (req, res) => {
    try {
      const campaign = await storage.getCampaign(Number(req.params.id));
      if (!campaign) return res.status(404).json({ ok: false, error: "Not found" });

      const total = Math.min(Math.max(Number(campaign.lead_target) || 25, 5), 500);
      const sampleNames = [
        "Power Pro", "Ritz", "BlueWave", "Summit", "Atlas", "PrimeLine", "WestCo", "Canyon", "Coastal", "Apex"
      ];
      const industries: Record<string, string> = {
        Electricians: "Electric", Plumbers: "Plumbing", Roofers: "Roofing",
        HVAC: "HVAC", "General Contractors": "GC"
      };

      const list = await storage.createList({
        name: campaign.name,
        source: "campaign",
        source_url: `campaign:${campaign.id}`,
        pages_planned: 1,
      });

      const label = industries[campaign.industry] || campaign.industry;
      const crmData: InsertCrmLead[] = Array.from({ length: total }, (_, i) => {
        const base = sampleNames[i % sampleNames.length];
        const phone = `(${200 + (i % 50)}) 555-${String(1000 + (i % 9000)).slice(-4)}`;
        const normalized = normalizePhone(phone);
        return {
          list_id: list.id,
          business_name: `${base} ${label} #${i + 1}`,
          phone_e164: normalized.e164,
          phone_raw: phone,
          listing_url: "",
          website: `https://example.com/${encodeURIComponent(base.toLowerCase())}`,
          address: `${campaign.location}`,
          category: campaign.industry,
          tags: "[]",
          lead_status: "new" as const,
          notes: null,
        };
      });

      await storage.bulkUpsertCrmLeads(crmData);
      await storage.updateList(list.id, { status: "ready", pages_scraped: 1 });
      const updated = await storage.updateCampaign(campaign.id, { list_id: list.id, status: "ready" });

      const leads = await storage.listCrmLeads(list.id, undefined, undefined, 2000, 0);
      return res.json({ ok: true, campaign: updated, leads });
    } catch (err: any) {
      console.error("Campaign build error:", err);
      return res.status(500).json({ ok: false, error: "Build failed." });
    }
  });

  app.post("/api/campaigns/:id/leads/update", async (req, res) => {
    try {
      const { updates } = req.body || {};
      if (!Array.isArray(updates)) return res.status(400).json({ ok: false, error: "updates must be array" });

      const campaign = await storage.getCampaign(Number(req.params.id));
      if (!campaign || !campaign.list_id) return res.status(404).json({ ok: false, error: "Not found" });

      for (const u of updates) {
        if (u.remove === true) {
          await storage.updateCrmLead(u.id, { lead_status: "disqualified" });
        } else if (u.status) {
          await storage.updateCrmLead(u.id, { lead_status: u.status });
        }
      }

      const leads = await storage.listCrmLeads(campaign.list_id, undefined, undefined, 2000, 0);
      return res.json({ ok: true, campaign, leads });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Update failed." });
    }
  });

  const campaignCallState: Record<number, {
    running: boolean;
    startedAt: number;
    currentLead: any;
    transcript: Array<{ t: number; who: string; text: string }>;
    _lastLineAt: number;
    _lastAdvanceAt: number;
    batchId?: number;
  }> = {};

  app.post("/api/campaigns/:id/call/start", async (req, res) => {
    try {
      const campaign = await storage.getCampaign(Number(req.params.id));
      if (!campaign || !campaign.list_id) return res.status(404).json({ ok: false, error: "Not found" });

      const leads = await storage.listCrmLeads(campaign.list_id, undefined, undefined, 2000, 0);
      const queue = leads.filter(l => l.lead_status === "queued" || l.lead_status === "new");
      if (queue.length === 0) return res.status(400).json({ ok: false, error: "No leads to call" });

      const batch = await storage.createBatch({
        list_id: campaign.list_id,
        name: `${campaign.name} - Auto`,
        batch_size: queue.length,
        concurrency: 1,
        cooldown_hours: 72,
      });

      await storage.updateCampaign(campaign.id, { status: "calling", batch_id: batch.id });

      campaignCallState[campaign.id] = {
        running: true,
        startedAt: Date.now(),
        currentLead: queue[0],
        transcript: [{ t: Date.now(), who: "system", text: "Dialer started." }],
        _lastLineAt: 0,
        _lastAdvanceAt: 0,
        batchId: batch.id,
      };

      try {
        await startBatchRunner(batch.id);
      } catch (batchErr: any) {
        console.error("Batch runner start error:", batchErr);
      }

      return res.json({ ok: true, batch_id: batch.id });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Failed to start calling." });
    }
  });

  app.post("/api/campaigns/:id/call/stop", async (req, res) => {
    try {
      const campaignId = Number(req.params.id);
      const callState = campaignCallState[campaignId];
      if (callState) {
        callState.running = false;
        if (callState.batchId) {
          try { await stopBatch(callState.batchId); } catch {}
        }
      }

      const campaign = await storage.getCampaign(campaignId);
      if (campaign) await storage.updateCampaign(campaignId, { status: "ready" });

      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Failed to stop." });
    }
  });

  app.get("/api/campaigns/:id/call/status", async (req, res) => {
    try {
      const campaignId = Number(req.params.id);
      const callState = campaignCallState[campaignId];
      if (!callState) return res.json({ ok: true, running: false });

      const campaign = await storage.getCampaign(campaignId);

      if (callState.running && callState.batchId) {
        const runner = getBatchRunner(callState.batchId);

        if (runner) {
          const isRunning = runner.status === "running";
          const inFlightLeadIds = Array.from(runner.inFlight);

          if (inFlightLeadIds.length > 0) {
            const currentLead = await storage.getCrmLead(inFlightLeadIds[0]);
            if (currentLead) callState.currentLead = currentLead;
          }

          for (const log of runner.logs) {
            const alreadyLogged = callState.transcript.some(t => t.text.includes(log.leadName) && t.text.includes(log.status));
            if (!alreadyLogged) {
              callState.transcript.push({
                t: Date.now(),
                who: "system",
                text: `${log.leadName}: ${log.status}`,
              });
            }
          }

          if (!isRunning && runner.status === "completed") {
            callState.running = false;
            if (campaign) await storage.updateCampaign(campaignId, { status: "complete" });
            callState.transcript.push({ t: Date.now(), who: "system", text: "Queue finished." });
          }
        }

        if (campaign && campaign.list_id) {
          const leads = await storage.listCrmLeads(campaign.list_id, undefined, undefined, 2000, 0);
          const batch = callState.batchId ? await storage.getBatch(callState.batchId) : null;

          let callsToday = 0;
          let conversations = 0;
          let appointments = 0;
          for (const l of leads) {
            if (l.lead_status !== "new" && l.lead_status !== "queued") callsToday++;
            if (["connected", "follow_up", "callback", "booked_meeting"].includes(l.lead_status)) conversations++;
            if (l.lead_status === "booked_meeting") appointments++;
          }

          await storage.updateCampaign(campaignId, {
            calls_today: batch?.attempted || callsToday,
            conversations,
            appointments,
          });
        }
      }

      return res.json({
        ok: true,
        running: !!callState.running,
        currentLead: callState.currentLead || null,
        transcript: callState.transcript.slice(-50) || [],
        startedAt: callState.startedAt || null,
        batchId: callState.batchId,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Status check failed." });
    }
  });

  // ==================== QUICK DIAL ====================

  app.post("/api/dial", async (req, res) => {
    try {
      const {
        phone, business_name, name, list_name, territory, owner, industry,
        city, county, state, zip, notes, address
      } = req.body;

      const rawPhone = (phone || "").trim();
      if (!rawPhone) return res.status(400).json({ ok: false, error: "Phone required" });

      const normalized = normalizePhone(rawPhone);
      if (!normalized.valid || !normalized.e164) {
        return res.status(400).json({ ok: false, error: "Invalid phone number. Use E.164 (+16195551234) or a valid US number." });
      }

      const isDnc = await storage.isDnc(normalized.e164);
      if (isDnc) return res.status(400).json({ ok: false, error: "Phone is on DNC list" });

      const contactName = (business_name || name || "").trim() || `Quick Dial ${new Date().toLocaleTimeString()}`;
      const listLabel = (list_name || "Quick Dialer").trim();

      let listRow = (await storage.listLists()).find(l => l.name === listLabel);
      if (!listRow) {
        listRow = await storage.createList({ name: listLabel, source: "dialer", source_url: "", pages_planned: 1 });
      }

      const fp = makeFingerprint(contactName, normalized.e164);

      let parsedCity = (city || "").trim();
      let parsedState = (state || "").trim();
      let parsedZip = (zip || "").trim();
      if ((!parsedCity || !parsedState) && address) {
        const match = (address as string).match(/([^,]+),\s*([A-Z]{2})\s*(\d{5})/);
        if (match) {
          parsedCity = parsedCity || match[1].trim();
          parsedState = parsedState || match[2].trim();
          parsedZip = parsedZip || match[3].trim();
        }
      }

      const labels = labelLead(parsedCity, parsedZip, parsedState);

      const crmData: InsertCrmLead = {
        list_id: listRow.id,
        business_name: contactName,
        phone_e164: normalized.e164,
        phone_raw: rawPhone,
        listing_url: "",
        website: "",
        address: (address || "").trim(),
        city: parsedCity,
        state: parsedState || labels.state,
        zip: parsedZip,
        county: (county || "").trim() || labels.county,
        category: (industry || "").trim(),
        tags: "[]",
        fingerprint: fp,
        enrichment_status: "none",
        lead_status: "queued",
        pipeline_stage: "new",
        territory: (territory || "").trim() || labels.territory,
        city_group: labels.city_group,
        zip_group: labels.zip_group,
        label_source: labels.label_source,
        label_confidence: labels.label_confidence,
        owner: (owner || "").trim() || null,
        notes: (notes || "").trim() || null,
      };

      let lead;
      try {
        lead = await storage.upsertCrmLead(crmData);
      } catch {
        const existing = await storage.listCrmLeads(listRow.id, normalized.e164, undefined, 1, 0);
        if (existing.length > 0) {
          lead = existing[0];
        } else {
          throw new Error("Failed to create lead");
        }
      }

      if (!isDemoMode()) {
        if (!process.env.VAPI_ASSISTANT_ID?.trim()) {
          return res.status(400).json({ ok: false, error: "VAPI_ASSISTANT_ID not configured", lead_id: lead.id });
        }
        if (!process.env.OUTBOUND_CALLER_ID?.trim()) {
          return res.status(400).json({ ok: false, error: "OUTBOUND_CALLER_ID not configured", lead_id: lead.id });
        }
      }

      const callResponse = await makeCall({
        phoneNumber: normalized.e164,
        metadata: {
          lead_id: lead.id,
          business: contactName,
          industry: (industry || "").trim(),
          list: listLabel,
          territory: (territory || "").trim(),
          owner: (owner || "").trim(),
          city: parsedCity,
          county: (county || "").trim(),
          state: parsedState,
          zip: parsedZip,
        },
      });

      const attempt = await storage.createCallAttempt({
        batch_id: 0,
        lead_id: lead.id,
        vapi_call_id: callResponse.id,
        status: "initiated",
        provider: "vapi",
      });

      await storage.updateCrmLead(lead.id, { lead_status: "calling" });

      if (isDemoMode()) {
        setTimeout(async () => {
          try {
            const outcome = simulateDemoOutcome();
            await storage.updateCallAttempt(attempt.id, {
              status: outcome.status,
              ended_at: new Date(),
              transcript: outcome.transcript,
              outcome_code: outcome.status,
              duration_sec: outcome.duration,
              disposition: outcome.status,
            });
            await storage.updateCrmLead(lead.id, {
              lead_status: outcome.status as any,
              last_call_at: new Date(),
              call_attempts: (lead.call_attempts || 0) + 1,
            });
          } catch (err) {
            console.error("Demo dial error:", err);
          }
        }, 2000 + Math.random() * 3000);
      }

      return res.json({
        ok: true,
        lead_id: lead.id,
        call_id: callResponse.id,
        attempt_id: attempt.id,
        status: "initiated",
        demo: isDemoMode(),
      });
    } catch (err: any) {
      console.error("Dial error:", err);
      return res.status(500).json({ ok: false, error: err.message || "Dial failed" });
    }
  });

  // ==================== DISPOSITION ====================

  app.post("/api/disposition", async (req, res) => {
    try {
      const { lead_id, call_id, disposition, notes, follow_up_at, dnc } = req.body;
      if (!lead_id) return res.status(400).json({ ok: false, error: "lead_id required" });
      if (!disposition) return res.status(400).json({ ok: false, error: "disposition required" });

      const lead = await storage.getCrmLead(Number(lead_id));
      if (!lead) return res.status(404).json({ ok: false, error: "Lead not found" });

      const updates: any = { lead_status: disposition };
      if (notes) updates.notes = notes;
      if (follow_up_at) updates.next_followup_at = new Date(follow_up_at);

      if (dnc || disposition.toLowerCase() === "dnc" || disposition === "do_not_call") {
        updates.lead_status = "do_not_call";
        await storage.addDnc({ phone_e164: lead.phone_e164, reason: `Disposition: ${disposition}`, source: "manual" });
      }

      await storage.updateCrmLead(lead.id, updates);

      if (call_id) {
        const attempt = await storage.getCallAttemptByVapiId(String(call_id));
        if (attempt) {
          await storage.updateCallAttempt(attempt.id, { disposition, notes: notes || null });
        }
      }

      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ==================== DNC ====================

  app.get("/api/dnc", async (_req, res) => {
    try {
      const entries = await storage.listDnc();
      return res.json(entries);
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to load DNC list." });
    }
  });

  app.delete("/api/dnc/:phone", async (req, res) => {
    try {
      await storage.removeDnc(req.params.phone);
      return res.json({ message: "Removed from DNC" });
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to remove from DNC." });
    }
  });

  app.get("/api/mobile/config", async (_req, res) => {
    return res.json({
      ok: true,
      version: "1.0.0",
      demo_mode: isDemoMode(),
      endpoints: {
        health: "/api/health",
        lists: "/api/lists",
        leads: "/api/lists/:list_id/leads",
        dial: "/api/dial",
        disposition: "/api/disposition",
        pipeline: "/api/pipeline",
        calls: "/api/calls",
        analytics: "/api/analytics",
        ai_search: "/api/ai/search",
        ai_nba: "/api/ai/next_best_action",
        ai_segments: "/api/ai/segment_stats",
        campaigns: "/api/campaigns",
        dnc: "/api/dnc",
      },
    });
  });

  app.get("/api/mobile/leads", async (req, res) => {
    try {
      const listName = (req.query.list_name as string) || "";
      const territory = (req.query.territory as string) || "";
      const owner = (req.query.owner as string) || "";
      const stage = (req.query.stage as string) || "";
      const search = (req.query.q as string) || "";
      const limit = parseInt((req.query.limit as string) || "50", 10);
      const offset = parseInt((req.query.offset as string) || "0", 10);

      const conditions: any[] = [];
      if (territory) conditions.push(eq(crmLeads.territory, territory));
      if (owner) conditions.push(eq(crmLeads.owner, owner));
      if (stage) conditions.push(eq(crmLeads.pipeline_stage, stage));
      if (search) {
        const like = `%${search}%`;
        conditions.push(or(
          ilike(crmLeads.business_name, like),
          ilike(crmLeads.phone_e164, like),
          ilike(crmLeads.city, like),
        ));
      }

      if (listName) {
        const lists = await storage.listLists();
        const list = lists.find(l => l.name === listName);
        if (list) conditions.push(eq(crmLeads.list_id, list.id));
      }

      let query = db.select().from(crmLeads);
      if (conditions.length === 1) {
        query = query.where(conditions[0]) as any;
      } else if (conditions.length > 1) {
        query = query.where(sql`${sql.join(conditions, sql` AND `)}`) as any;
      }

      const results = await query
        .orderBy(desc(crmLeads.created_at))
        .offset(offset)
        .limit(limit);

      return res.json({
        ok: true,
        count: results.length,
        leads: results.map((l: CrmLead) => ({
          id: l.id,
          list_id: l.list_id,
          business_name: l.business_name,
          phone: l.phone_e164 || l.phone_raw,
          city: l.city,
          state: l.state,
          zip: l.zip,
          territory: l.territory,
          category: l.category,
          pipeline_stage: l.pipeline_stage || "new",
          lead_status: l.lead_status,
          owner: l.owner,
          enrichment_status: l.enrichment_status,
          last_call_at: l.last_call_at,
          next_followup_at: l.next_followup_at,
        })),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Failed to fetch leads" });
    }
  });

  app.get("/api/mobile/dashboard", async (_req, res) => {
    try {
      const lists = await storage.listLists();
      const analyticsData = await storage.getAnalytics();
      const seg = await segmentStats({});

      return res.json({
        ok: true,
        lists_count: lists.length,
        total_leads: analyticsData.total_leads,
        mvl_ready: analyticsData.leads_mvl_ready,
        connect_rate: seg.rates.connect_rate,
        demo_rate: seg.rates.demo_rate,
        win_rate: seg.rates.win_rate,
        total_calls: seg.calls.total_calls,
        connected_calls: seg.calls.connected,
        pipeline_stages: analyticsData.by_pipeline_stage,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: "Failed to load dashboard" });
    }
  });

  return httpServer;
}
