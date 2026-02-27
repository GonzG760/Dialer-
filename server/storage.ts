import { randomUUID } from "crypto";
import type { ScrapeResult, ScrapeHistoryItem } from "@shared/schema";

export interface IStorage {
  addScrapeResult(url: string, result: ScrapeResult): ScrapeHistoryItem;
  getScrapeHistory(): ScrapeHistoryItem[];
  clearHistory(): void;
}

export class MemStorage implements IStorage {
  private history: ScrapeHistoryItem[] = [];

  addScrapeResult(url: string, result: ScrapeResult): ScrapeHistoryItem {
    const item: ScrapeHistoryItem = {
      id: randomUUID(),
      url,
      result,
      scrapedAt: new Date().toISOString(),
    };
    this.history.unshift(item);
    if (this.history.length > 50) {
      this.history = this.history.slice(0, 50);
    }
    return item;
  }

  getScrapeHistory(): ScrapeHistoryItem[] {
    return [...this.history];
  }

  clearHistory(): void {
    this.history = [];
  }
}

export const storage = new MemStorage();
