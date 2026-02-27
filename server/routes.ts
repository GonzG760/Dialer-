import type { Express } from "express";
import { type Server } from "http";
import { storage } from "./storage";
import { enrichOne, enrichMany } from "./scraper";
import { scrapeDirectory } from "./scraper-directory";
import { scrapeRequestSchema, bulkScrapeRequestSchema, directoryScrapeRequestSchema } from "@shared/schema";
import type { EnrichResult, InsertDirectoryLead, InsertCrmLead } from "@shared/schema";
import { parsePhoneNumber, isValidPhoneNumber } from "libphonenumber-js";
import {
  makeCall, isDemoMode, startBatchRunner, pauseBatch, resumeBatch, stopBatch,
  getBatchRunner, handleVapiWebhook, simulateDemoOutcome,
} from "./vapi";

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
  app.get("/api/health", async (_req, res) => {
    try {
      const count = await storage.getLeadCount();
      return res.json({ ok: true, db: true, lead_count: count, demo_mode: isDemoMode() });
    } catch (err: any) {
      return res.json({ ok: true, db: false, error: err.message });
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
      return res.json(response);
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
      const { name, source_url, pages_planned, scrape_limit } = req.body;
      if (!name || !source_url) {
        return res.status(400).json({ message: "Name and source_url are required" });
      }
      const list = await storage.createList({
        name,
        source_url,
        pages_planned: pages_planned || 1,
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
      const { lead_status, notes, tags, callback_at } = req.body;
      const update: any = {};
      if (lead_status) update.lead_status = lead_status;
      if (notes !== undefined) update.notes = notes;
      if (tags !== undefined) update.tags = typeof tags === "string" ? tags : JSON.stringify(tags);
      const lead = await storage.updateCrmLead(id, update);
      return res.json(lead);
    } catch (err: any) {
      return res.status(500).json({ message: "Failed to update lead." });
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
      const fields = ["business_name", "phone_e164", "phone_raw", "address", "website", "category", "lead_status", "call_attempts", "notes", "listing_url"];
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
      const { lead_id, batch_id } = req.body;
      if (!lead_id) return res.status(400).json({ message: "lead_id required" });

      const lead = await storage.getCrmLead(lead_id);
      if (!lead) return res.status(404).json({ message: "Lead not found" });
      if (!lead.phone_e164) return res.status(400).json({ message: "No valid phone number" });

      const isDnc = await storage.isDnc(lead.phone_e164);
      if (isDnc) return res.status(400).json({ message: "Phone is on DNC list" });

      await storage.updateCrmLead(lead_id, { lead_status: "calling" });

      const callResponse = await makeCall({
        phoneNumber: lead.phone_e164,
        metadata: { lead_id, batch_id, list_id: lead.list_id },
      });

      const attempt = await storage.createCallAttempt({
        batch_id: batch_id || 0,
        lead_id,
        vapi_call_id: callResponse.id,
        status: "initiated",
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

      return res.json({ call_id: callResponse.id, attempt_id: attempt.id, demo: isDemoMode() });
    } catch (err: any) {
      return res.status(500).json({ message: err.message || "Call failed." });
    }
  });

  app.post("/api/vapi/webhook", async (req, res) => {
    try {
      await handleVapiWebhook(req.body);
      return res.json({ ok: true });
    } catch (err: any) {
      console.error("Webhook error:", err);
      return res.status(500).json({ message: "Webhook processing failed." });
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

  // ==================== DNC ====================

  app.get("/api/dnc", async (_req, res) => {
    try {
      const list = await storage.listDnc();
      return res.json(list);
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

  return httpServer;
}
