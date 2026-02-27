import type { Express } from "express";
import { type Server } from "http";
import { storage } from "./storage";
import { enrichOne, enrichMany } from "./scraper";
import { scrapeDirectory } from "./scraper-directory";
import { scrapeRequestSchema, bulkScrapeRequestSchema, directoryScrapeRequestSchema } from "@shared/schema";
import type { EnrichResult, InsertDirectoryLead } from "@shared/schema";

export async function registerRoutes(
  httpServer: Server,
  app: Express,
): Promise<Server> {
  app.get("/api/health", async (_req, res) => {
    try {
      const count = await storage.getLeadCount();
      return res.json({ ok: true, db: true, lead_count: count });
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
      console.error("List leads error:", err);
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

  return httpServer;
}
