import {
  leads, directoryLeads, scrapeLists, crmLeads, callBatches, callAttempts, dncList,
  type Lead, type InsertLead,
  type DirectoryLead, type InsertDirectoryLead,
  type ScrapeList, type InsertScrapeList,
  type CrmLead, type InsertCrmLead,
  type CallBatch, type InsertCallBatch,
  type CallAttempt, type InsertCallAttempt,
  type DncEntry, type InsertDnc,
} from "@shared/schema";
import { db } from "./db";
import { desc, eq, ilike, or, sql, and, inArray, not, isNull, lte, gt } from "drizzle-orm";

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

  createList(data: InsertScrapeList): Promise<ScrapeList>;
  getList(id: number): Promise<ScrapeList | undefined>;
  listLists(): Promise<ScrapeList[]>;
  updateList(id: number, data: Partial<ScrapeList>): Promise<ScrapeList>;
  deleteList(id: number): Promise<void>;
  getListLeadCount(listId: number): Promise<number>;

  upsertCrmLead(data: InsertCrmLead): Promise<CrmLead>;
  bulkUpsertCrmLeads(data: InsertCrmLead[]): Promise<CrmLead[]>;
  getCrmLead(id: number): Promise<CrmLead | undefined>;
  listCrmLeads(listId: number, q?: string, status?: string, limit?: number, offset?: number): Promise<CrmLead[]>;
  updateCrmLead(id: number, data: Partial<CrmLead>): Promise<CrmLead>;
  getCrmLeadStats(listId: number): Promise<Record<string, number>>;
  getEligibleLeads(listId: number, cooldownHours: number, batchSize: number, maxAttempts?: number): Promise<CrmLead[]>;

  createBatch(data: InsertCallBatch): Promise<CallBatch>;
  getBatch(id: number): Promise<CallBatch | undefined>;
  listBatches(listId?: number): Promise<CallBatch[]>;
  updateBatch(id: number, data: Partial<CallBatch>): Promise<CallBatch>;

  createCallAttempt(data: InsertCallAttempt): Promise<CallAttempt>;
  updateCallAttempt(id: number, data: Partial<CallAttempt>): Promise<CallAttempt>;
  getCallAttemptsByBatch(batchId: number): Promise<CallAttempt[]>;
  getCallAttemptByVapiId(vapiCallId: string): Promise<CallAttempt | undefined>;

  addDnc(data: InsertDnc): Promise<DncEntry>;
  isDnc(phoneE164: string): Promise<boolean>;
  listDnc(): Promise<DncEntry[]>;
  removeDnc(phoneE164: string): Promise<void>;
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
    const [lead] = await db.select().from(leads).where(eq(leads.id, id)).limit(1);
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

  async createList(data: InsertScrapeList): Promise<ScrapeList> {
    const [inserted] = await db.insert(scrapeLists).values({
      ...data,
      status: "draft",
      pages_scraped: 0,
    }).returning();
    return inserted;
  }

  async getList(id: number): Promise<ScrapeList | undefined> {
    const [list] = await db.select().from(scrapeLists).where(eq(scrapeLists.id, id)).limit(1);
    return list;
  }

  async listLists(): Promise<ScrapeList[]> {
    return db.select().from(scrapeLists).orderBy(desc(scrapeLists.created_at));
  }

  async updateList(id: number, data: Partial<ScrapeList>): Promise<ScrapeList> {
    const [updated] = await db.update(scrapeLists)
      .set({ ...data, updated_at: new Date() })
      .where(eq(scrapeLists.id, id))
      .returning();
    return updated;
  }

  async deleteList(id: number): Promise<void> {
    await db.delete(crmLeads).where(eq(crmLeads.list_id, id));
    await db.delete(scrapeLists).where(eq(scrapeLists.id, id));
  }

  async getListLeadCount(listId: number): Promise<number> {
    const result = await db.select({ count: sql<number>`count(*)` })
      .from(crmLeads)
      .where(eq(crmLeads.list_id, listId));
    return Number(result[0]?.count || 0);
  }

  async upsertCrmLead(data: InsertCrmLead): Promise<CrmLead> {
    const phone = (data.phone_e164 || "").trim();
    let existing: CrmLead[] = [];

    if (phone && data.list_id) {
      existing = await db.select().from(crmLeads)
        .where(and(eq(crmLeads.phone_e164, phone), eq(crmLeads.list_id, data.list_id)))
        .limit(1);
    } else if (!phone && data.list_id && data.listing_url) {
      existing = await db.select().from(crmLeads)
        .where(and(
          eq(crmLeads.listing_url, data.listing_url),
          eq(crmLeads.list_id, data.list_id),
        ))
        .limit(1);
    } else if (!phone && data.list_id && data.business_name) {
      existing = await db.select().from(crmLeads)
        .where(and(
          eq(crmLeads.business_name, data.business_name),
          eq(crmLeads.list_id, data.list_id),
        ))
        .limit(1);
    }

    if (existing.length > 0) {
      const [updated] = await db.update(crmLeads)
        .set({
          business_name: data.business_name || existing[0].business_name,
          address: data.address || existing[0].address,
          website: data.website || existing[0].website,
          category: data.category || existing[0].category,
          listing_url: data.listing_url || existing[0].listing_url,
          phone_e164: phone || existing[0].phone_e164,
          phone_raw: data.phone_raw || existing[0].phone_raw,
          updated_at: new Date(),
        })
        .where(eq(crmLeads.id, existing[0].id))
        .returning();
      return updated;
    }

    const [inserted] = await db.insert(crmLeads).values(data).returning();
    return inserted;
  }

  async bulkUpsertCrmLeads(data: InsertCrmLead[]): Promise<CrmLead[]> {
    const results: CrmLead[] = [];
    for (const item of data) {
      const result = await this.upsertCrmLead(item);
      results.push(result);
    }
    return results;
  }

  async getCrmLead(id: number): Promise<CrmLead | undefined> {
    const [lead] = await db.select().from(crmLeads).where(eq(crmLeads.id, id)).limit(1);
    return lead;
  }

  async listCrmLeads(listId: number, q?: string, status?: string, limit = 200, offset = 0): Promise<CrmLead[]> {
    const conditions = [eq(crmLeads.list_id, listId)];

    if (q && q.trim()) {
      const like = `%${q.trim()}%`;
      conditions.push(
        sql`(${ilike(crmLeads.business_name, like)} OR ${ilike(crmLeads.phone_e164, like)} OR ${ilike(crmLeads.phone_raw, like)})` as any
      );
    }

    if (status && status !== "all") {
      if (status === "callable") {
        conditions.push(
          inArray(crmLeads.lead_status, ["new", "no_answer", "voicemail", "busy", "failed", "callback"])
        );
        conditions.push(not(eq(crmLeads.lead_status, "invalid_phone")));
      } else {
        conditions.push(eq(crmLeads.lead_status, status));
      }
    }

    return db.select().from(crmLeads)
      .where(and(...conditions))
      .orderBy(desc(crmLeads.created_at))
      .limit(limit)
      .offset(offset);
  }

  async updateCrmLead(id: number, data: Partial<CrmLead>): Promise<CrmLead> {
    const [updated] = await db.update(crmLeads)
      .set({ ...data, updated_at: new Date() })
      .where(eq(crmLeads.id, id))
      .returning();
    return updated;
  }

  async getCrmLeadStats(listId: number): Promise<Record<string, number>> {
    const result = await db.select({
      status: crmLeads.lead_status,
      count: sql<number>`count(*)`,
    })
      .from(crmLeads)
      .where(eq(crmLeads.list_id, listId))
      .groupBy(crmLeads.lead_status);

    const stats: Record<string, number> = { total: 0 };
    for (const r of result) {
      const s = r.status || "new";
      stats[s] = Number(r.count);
      stats.total += Number(r.count);
    }

    const dncCount = await db.select({ count: sql<number>`count(*)` })
      .from(crmLeads)
      .where(and(eq(crmLeads.list_id, listId), eq(crmLeads.lead_status, "do_not_call")));
    stats.dnc = Number(dncCount[0]?.count || 0);

    const callableStatuses = ["new", "no_answer", "voicemail", "busy", "failed", "callback"];
    const callableCount = await db.select({ count: sql<number>`count(*)` })
      .from(crmLeads)
      .where(and(
        eq(crmLeads.list_id, listId),
        inArray(crmLeads.lead_status, callableStatuses)
      ));
    stats.callable = Number(callableCount[0]?.count || 0);

    return stats;
  }

  async getEligibleLeads(listId: number, cooldownHours: number, batchSize: number, maxAttempts = 3): Promise<CrmLead[]> {
    const cooldownCutoff = new Date(Date.now() - cooldownHours * 60 * 60 * 1000);
    const callableStatuses = ["new", "no_answer", "voicemail", "busy", "failed", "callback"];

    const dncPhones = await db.select({ phone: dncList.phone_e164 }).from(dncList);
    const dncSet = new Set(dncPhones.map(d => d.phone));

    const candidates = await db.select().from(crmLeads)
      .where(and(
        eq(crmLeads.list_id, listId),
        inArray(crmLeads.lead_status, callableStatuses),
        not(eq(crmLeads.lead_status, "invalid_phone")),
        sql`${crmLeads.call_attempts} < ${maxAttempts}`,
        sql`(${crmLeads.last_call_at} IS NULL OR ${crmLeads.last_call_at} < ${cooldownCutoff})`,
      ))
      .orderBy(
        sql`CASE WHEN ${crmLeads.lead_status} = 'callback' THEN 0 WHEN ${crmLeads.lead_status} = 'new' THEN 1 ELSE 2 END`,
        crmLeads.created_at
      )
      .limit(batchSize * 2);

    return candidates
      .filter(c => c.phone_e164 && !dncSet.has(c.phone_e164))
      .slice(0, batchSize);
  }

  async createBatch(data: InsertCallBatch): Promise<CallBatch> {
    const now = new Date();
    const name = data.name || `Batch ${now.toISOString().slice(0, 16).replace("T", " ")}`;
    const [inserted] = await db.insert(callBatches).values({
      ...data,
      name,
      status: "draft",
      attempted: 0,
      connected: 0,
      total_leads: 0,
    }).returning();
    return inserted;
  }

  async getBatch(id: number): Promise<CallBatch | undefined> {
    const [batch] = await db.select().from(callBatches).where(eq(callBatches.id, id)).limit(1);
    return batch;
  }

  async listBatches(listId?: number): Promise<CallBatch[]> {
    if (listId) {
      return db.select().from(callBatches)
        .where(eq(callBatches.list_id, listId))
        .orderBy(desc(callBatches.created_at));
    }
    return db.select().from(callBatches).orderBy(desc(callBatches.created_at));
  }

  async updateBatch(id: number, data: Partial<CallBatch>): Promise<CallBatch> {
    const [updated] = await db.update(callBatches)
      .set({ ...data, updated_at: new Date() })
      .where(eq(callBatches.id, id))
      .returning();
    return updated;
  }

  async createCallAttempt(data: InsertCallAttempt): Promise<CallAttempt> {
    const [inserted] = await db.insert(callAttempts).values(data).returning();
    return inserted;
  }

  async updateCallAttempt(id: number, data: Partial<CallAttempt>): Promise<CallAttempt> {
    const [updated] = await db.update(callAttempts)
      .set(data)
      .where(eq(callAttempts.id, id))
      .returning();
    return updated;
  }

  async getCallAttemptsByBatch(batchId: number): Promise<CallAttempt[]> {
    return db.select().from(callAttempts)
      .where(eq(callAttempts.batch_id, batchId))
      .orderBy(desc(callAttempts.started_at));
  }

  async getCallAttemptByVapiId(vapiCallId: string): Promise<CallAttempt | undefined> {
    const [attempt] = await db.select().from(callAttempts)
      .where(eq(callAttempts.vapi_call_id, vapiCallId))
      .limit(1);
    return attempt;
  }

  async addDnc(data: InsertDnc): Promise<DncEntry> {
    const existing = await db.select().from(dncList)
      .where(eq(dncList.phone_e164, data.phone_e164))
      .limit(1);
    if (existing.length > 0) return existing[0];
    const [inserted] = await db.insert(dncList).values(data).returning();
    return inserted;
  }

  async isDnc(phoneE164: string): Promise<boolean> {
    const result = await db.select({ id: dncList.id }).from(dncList)
      .where(eq(dncList.phone_e164, phoneE164))
      .limit(1);
    return result.length > 0;
  }

  async listDnc(): Promise<DncEntry[]> {
    return db.select().from(dncList).orderBy(desc(dncList.created_at));
  }

  async removeDnc(phoneE164: string): Promise<void> {
    await db.delete(dncList).where(eq(dncList.phone_e164, phoneE164));
  }
}

export const storage = new DatabaseStorage();
