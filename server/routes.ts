import type { Express } from "express";
import { type Server } from "http";
import { storage } from "./storage";
import { scrapeUrl } from "./scraper";
import { scrapeRequestSchema } from "@shared/schema";

export async function registerRoutes(
  httpServer: Server,
  app: Express,
): Promise<Server> {
  app.post("/api/scrape", async (req, res) => {
    try {
      const parsed = scrapeRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "A valid URL is required" });
      }

      const { url } = parsed.data;
      const result = await scrapeUrl(url);
      const item = storage.addScrapeResult(url, result);
      return res.json(item);
    } catch (err: any) {
      console.error("Scrape error:", err);
      return res
        .status(500)
        .json({ message: "Failed to scrape the website. Please try again." });
    }
  });

  app.get("/api/history", (_req, res) => {
    const history = storage.getScrapeHistory();
    return res.json(history);
  });

  app.delete("/api/history", (_req, res) => {
    storage.clearHistory();
    return res.json({ message: "History cleared" });
  });

  return httpServer;
}
