import { leads, type Lead, type InsertLead } from "@shared/schema";
import { db } from "./db";
import { desc, ilike, or, sql } from "drizzle-orm";

export interface IStorage {
  upsertLead(data: InsertLead): Promise<Lead>;
  listLeads(q?: string, limit?: number): Promise<Lead[]>;
  getLead(id: number): Promise<Lead | undefined>;
  deleteLead(id: number): Promise<void>;
  getLeadCount(): Promise<number>;
}

export class DatabaseStorage implements IStorage {
  async upsertLead(data: InsertLead): Promise<Lead> {
    const domain = data.domain || "";
    const finalUrl = data.final_url || "";
    const keyField = domain || finalUrl;

    if (keyField) {
      const existing = await db
        .select()
        .from(leads)
        .where(domain ? ilike(leads.domain, keyField) : ilike(leads.final_url, keyField))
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
          .where(ilike(leads.id, sql`${existing[0].id}`))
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
      .where(ilike(leads.id, sql`${id}`))
      .limit(1);
    return lead;
  }

  async deleteLead(id: number): Promise<void> {
    await db.delete(leads).where(ilike(leads.id, sql`${id}`));
  }

  async getLeadCount(): Promise<number> {
    const result = await db.select({ count: sql<number>`count(*)` }).from(leads);
    return Number(result[0]?.count || 0);
  }
}

export const storage = new DatabaseStorage();
