import { leads, directoryLeads, type Lead, type InsertLead, type DirectoryLead, type InsertDirectoryLead } from "@shared/schema";
import { db } from "./db";
import { desc, eq, ilike, or, sql } from "drizzle-orm";

export interface IStorage {
  upsertLead(data: InsertLead): Promise<Lead>;
  listLeads(q?: string, limit?: number): Promise<Lead[]>;
  getLead(id: number): Promise<Lead | undefined>;
  deleteLead(id: number): Promise<void>;
  getLeadCount(): Promise<number>;
  insertDirectoryLead(data: InsertDirectoryLead): Promise<DirectoryLead>;
  bulkInsertDirectoryLeads(data: InsertDirectoryLead[]): Promise<DirectoryLead[]>;
  listDirectoryLeads(q?: string, limit?: number): Promise<DirectoryLead[]>;
  deleteDirectoryLead(id: number): Promise<void>;
  getDirectoryLeadCount(): Promise<number>;
  clearDirectoryLeads(): Promise<void>;
}

export class DatabaseStorage implements IStorage {
  async upsertLead(data: InsertLead): Promise<Lead> {
    if (!data || !data.input_url) {
      throw new Error("Invalid lead data");
    }
    const domain = data.domain || "";
    const finalUrl = data.final_url || "";
    const keyField = domain || finalUrl;

    if (keyField) {
      const existing = await db
        .select()
        .from(leads)
        .where(domain ? eq(leads.domain, keyField) : eq(leads.final_url, keyField))
        .limit(1);

      if (existing.length > 0) {
        const [updated] = await db
          .update(leads)
          .set({
            input_url: data.input_url,
            final_url: data.final_url,
            domain: data.domain,
            business_name: data.business_name,
            industry: data.industry,
            phone: data.phone,
            emails: data.emails,
            address: data.address,
            socials: data.socials,
            confidence: data.confidence,
            notes: data.notes,
          })
          .where(eq(leads.id, existing[0].id))
          .returning();
        return updated;
      }
    }

    const [inserted] = await db.insert(leads).values(data).returning();
    return inserted;
  }

  async listLeads(q?: string, limit = 200): Promise<Lead[]> {
    if (q && q.trim()) {
      const like = `%${q.trim()}%`;
      return db
        .select()
        .from(leads)
        .where(
          or(
            ilike(leads.business_name, like),
            ilike(leads.industry, like),
            ilike(leads.phone, like),
            ilike(leads.domain, like),
            ilike(leads.emails, like),
          ),
        )
        .orderBy(desc(leads.created_at))
        .limit(limit);
    }
    return db.select().from(leads).orderBy(desc(leads.created_at)).limit(limit);
  }

  async getLead(id: number): Promise<Lead | undefined> {
    const [lead] = await db
      .select()
      .from(leads)
      .where(eq(leads.id, id))
      .limit(1);
    return lead;
  }

  async deleteLead(id: number): Promise<void> {
    await db.delete(leads).where(eq(leads.id, id));
  }

  async getLeadCount(): Promise<number> {
    const result = await db.select({ count: sql<number>`count(*)` }).from(leads);
    return Number(result[0]?.count || 0);
  }

  async insertDirectoryLead(data: InsertDirectoryLead): Promise<DirectoryLead> {
    const [inserted] = await db.insert(directoryLeads).values(data).returning();
    return inserted;
  }

  async bulkInsertDirectoryLeads(data: InsertDirectoryLead[]): Promise<DirectoryLead[]> {
    if (data.length === 0) return [];
    const results: DirectoryLead[] = [];
    for (const item of data) {
      const domain = item.domain || "";
      const phone = (item.phone || "").trim();
      const name = (item.business_name || "").trim().toLowerCase();
      const listingUrl = (item.listing_url || "").trim();

      let existing: DirectoryLead[] = [];
      if (phone && domain) {
        existing = await db
          .select()
          .from(directoryLeads)
          .where(sql`${directoryLeads.domain} = ${domain} AND ${directoryLeads.phone} = ${phone}`)
          .limit(1);
      } else if (name && domain) {
        existing = await db
          .select()
          .from(directoryLeads)
          .where(sql`${directoryLeads.domain} = ${domain} AND lower(${directoryLeads.business_name}) = ${name} AND ${directoryLeads.listing_url} = ${listingUrl}`)
          .limit(1);
      }

      if (existing.length > 0) {
        const [updated] = await db
          .update(directoryLeads)
          .set(item)
          .where(eq(directoryLeads.id, existing[0].id))
          .returning();
        results.push(updated);
      } else {
        const [inserted] = await db.insert(directoryLeads).values(item).returning();
        results.push(inserted);
      }
    }
    return results;
  }

  async listDirectoryLeads(q?: string, limit = 500): Promise<DirectoryLead[]> {
    if (q && q.trim()) {
      const like = `%${q.trim()}%`;
      return db
        .select()
        .from(directoryLeads)
        .where(
          or(
            ilike(directoryLeads.business_name, like),
            ilike(directoryLeads.industry, like),
            ilike(directoryLeads.phone, like),
            ilike(directoryLeads.domain, like),
          ),
        )
        .orderBy(desc(directoryLeads.created_at))
        .limit(limit);
    }
    return db.select().from(directoryLeads).orderBy(desc(directoryLeads.created_at)).limit(limit);
  }

  async deleteDirectoryLead(id: number): Promise<void> {
    await db.delete(directoryLeads).where(eq(directoryLeads.id, id));
  }

  async getDirectoryLeadCount(): Promise<number> {
    const result = await db.select({ count: sql<number>`count(*)` }).from(directoryLeads);
    return Number(result[0]?.count || 0);
  }

  async clearDirectoryLeads(): Promise<void> {
    await db.delete(directoryLeads);
  }
}

export const storage = new DatabaseStorage();
