import { normalizeIndustry } from "./industry-normalizer";
import {
  leads, directoryLeads, scrapeLists, crmLeads, callBatches, callAttempts, dncList, campaigns,
  type Lead, type InsertLead,
  type DirectoryLead, type InsertDirectoryLead,
  type ScrapeList, type InsertScrapeList,
  type CrmLead, type InsertCrmLead,
  type CallBatch, type InsertCallBatch,
  type CallAttempt, type InsertCallAttempt,
  type DncEntry, type InsertDnc,
  type Campaign, type InsertCampaign,
  type AnalyticsData,
} from "@shared/schema";
import { db } from "./db";
import { desc, eq, ilike, or, sql, and, inArray, not, isNull, lte, gt } from "drizzle-orm";
import crypto from "crypto";

function normalizeBusinessName(name: string): string {
  return (name || "").trim().toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
}

function normalizePhoneDigits(phone: string): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) return digits;
  if (digits.length === 10) return "1" + digits;
  return digits;
}

export function makeFingerprint(businessName: string, phone: string): string {
  const bn = normalizeBusinessName(businessName);
  const ph = normalizePhoneDigits(phone);
  const raw = `${ph}|${bn}`;
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function computeEnrichmentStatus(data: Partial<CrmLead>): string {
  const hasAny = !!(data.website || data.address || data.category || data.city || data.state || data.zip);
  if (!hasAny) return "none";
  const hasMany = [data.website, data.address, data.city, data.state, data.category].filter(Boolean).length >= 3;
  return hasMany ? "enriched" : "partial";
}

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
  getQueue(limit: number, owner?: string): Promise<CrmLead[]>;
  getAnalytics(): Promise<AnalyticsData>;

  createBatch(data: InsertCallBatch): Promise<CallBatch>;
  getBatch(id: number): Promise<CallBatch | undefined>;
  listBatches(listId?: number): Promise<CallBatch[]>;
  updateBatch(id: number, data: Partial<CallBatch>): Promise<CallBatch>;

  createCallAttempt(data: InsertCallAttempt): Promise<CallAttempt>;
  updateCallAttempt(id: number, data: Partial<CallAttempt>): Promise<CallAttempt>;
  getCallAttemptsByBatch(batchId: number): Promise<CallAttempt[]>;
  getCallAttemptsByLead(leadId: number): Promise<CallAttempt[]>;
  getCallAttemptByVapiId(vapiCallId: string): Promise<CallAttempt | undefined>;

  addDnc(data: InsertDnc): Promise<DncEntry>;
  isDnc(phoneE164: string): Promise<boolean>;
  listDnc(): Promise<DncEntry[]>;
  removeDnc(phoneE164: string): Promise<void>;

  createCampaign(data: InsertCampaign): Promise<Campaign>;
  getCampaign(id: number): Promise<Campaign | undefined>;
  listCampaigns(): Promise<Campaign[]>;
  updateCampaign(id: number, data: Partial<Campaign>): Promise<Campaign>;
  deleteCampaign(id: number): Promise<void>;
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
      source: data.source || "directory",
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
    const bn = (data.business_name || "").trim();
    let existing: CrmLead[] = [];

    if (phone && bn && data.list_id) {
      const fp = makeFingerprint(bn, phone);
      existing = await db.select().from(crmLeads)
        .where(and(eq(crmLeads.fingerprint, fp), eq(crmLeads.list_id, data.list_id)))
        .limit(1);

      if (existing.length === 0) {
        existing = await db.select().from(crmLeads)
          .where(and(eq(crmLeads.phone_e164, phone), eq(crmLeads.list_id, data.list_id)))
          .limit(1);
      }

      data.fingerprint = fp;
    } else if (!phone && data.list_id && data.listing_url) {
      existing = await db.select().from(crmLeads)
        .where(and(
          eq(crmLeads.listing_url, data.listing_url),
          eq(crmLeads.list_id, data.list_id),
        ))
        .limit(1);
    } else if (!phone && data.list_id && bn) {
      existing = await db.select().from(crmLeads)
        .where(and(
          eq(crmLeads.business_name, bn),
          eq(crmLeads.list_id, data.list_id),
        ))
        .limit(1);
    }

    if (existing.length > 0) {
      const mergeData: Partial<CrmLead> = {
        business_name: bn || existing[0].business_name,
        address: data.address || existing[0].address,
        website: data.website || existing[0].website,
        category: data.category || existing[0].category,
        industry_normalized: normalizeIndustry(data.category || existing[0].category),
        listing_url: data.listing_url || existing[0].listing_url,
        phone_e164: phone || existing[0].phone_e164,
        phone_raw: data.phone_raw || existing[0].phone_raw,
        phone_secondary: data.phone_secondary || existing[0].phone_secondary,
        city: data.city || existing[0].city,
        state: data.state || existing[0].state,
        zip: data.zip || existing[0].zip,
        raw_source_url: data.raw_source_url || existing[0].raw_source_url,
        raw_source_payload: data.raw_source_payload || existing[0].raw_source_payload,
        fingerprint: data.fingerprint || existing[0].fingerprint,
        owner: data.owner || existing[0].owner,
        updated_at: new Date(),
      };
      mergeData.enrichment_status = computeEnrichmentStatus(mergeData as CrmLead);

      const [updated] = await db.update(crmLeads)
        .set(mergeData)
        .where(eq(crmLeads.id, existing[0].id))
        .returning();
      return updated;
    }

    const enrichStatus = computeEnrichmentStatus(data as any);
    const [inserted] = await db.insert(crmLeads).values({
      ...data,
      fingerprint: data.fingerprint || null,
      enrichment_status: enrichStatus,
      industry_normalized: normalizeIndustry(data.category),
    }).returning();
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
          inArray(crmLeads.lead_status, ["new", "queued", "no_answer", "voicemail", "left_voicemail", "busy", "failed", "callback", "follow_up"])
        );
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

    const callableStatuses = ["new", "queued", "no_answer", "voicemail", "left_voicemail", "busy", "failed", "callback", "follow_up"];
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
    const callableStatuses = ["new", "queued", "no_answer", "voicemail", "left_voicemail", "busy", "failed", "callback", "follow_up"];

    const dncPhones = await db.select({ phone: dncList.phone_e164 }).from(dncList);
    const dncSet = new Set(dncPhones.map(d => d.phone));

    const candidates = await db.select().from(crmLeads)
      .where(and(
        eq(crmLeads.list_id, listId),
        inArray(crmLeads.lead_status, callableStatuses),
        sql`${crmLeads.call_attempts} < ${maxAttempts}`,
        sql`(${crmLeads.last_call_at} IS NULL OR ${crmLeads.last_call_at} < ${cooldownCutoff})`,
      ))
      .orderBy(
        sql`CASE WHEN ${crmLeads.lead_status} = 'callback' THEN 0 WHEN ${crmLeads.lead_status} = 'follow_up' THEN 1 WHEN ${crmLeads.lead_status} = 'new' THEN 2 ELSE 3 END`,
        crmLeads.created_at
      )
      .limit(batchSize * 2);

    return candidates
      .filter(c => c.phone_e164 && !dncSet.has(c.phone_e164))
      .slice(0, batchSize);
  }

  async getQueue(limit: number, owner?: string): Promise<CrmLead[]> {
    const conditions = [
      inArray(crmLeads.lead_status, ["new", "queued"]),
    ];
    if (owner) {
      conditions.push(eq(crmLeads.owner, owner));
    }
    return db.select().from(crmLeads)
      .where(and(...conditions))
      .orderBy(crmLeads.created_at)
      .limit(limit);
  }

  async getAnalytics(): Promise<AnalyticsData> {
    const totalLists = await db.select({ count: sql<number>`count(*)` }).from(scrapeLists);
    const totalLeads = await db.select({ count: sql<number>`count(*)` }).from(crmLeads);
    const mvlReady = await db.select({ count: sql<number>`count(*)` }).from(crmLeads)
      .where(sql`${crmLeads.phone_e164} IS NOT NULL AND ${crmLeads.phone_e164} != ''`);
    const queued = await db.select({ count: sql<number>`count(*)` }).from(crmLeads)
      .where(eq(crmLeads.lead_status, "queued"));
    const connected = await db.select({ count: sql<number>`count(*)` }).from(crmLeads)
      .where(eq(crmLeads.lead_status, "connected"));
    const bookedMeeting = await db.select({ count: sql<number>`count(*)` }).from(crmLeads)
      .where(eq(crmLeads.lead_status, "booked_meeting"));
    const dnc = await db.select({ count: sql<number>`count(*)` }).from(crmLeads)
      .where(eq(crmLeads.lead_status, "do_not_call"));
    const followUp = await db.select({ count: sql<number>`count(*)` }).from(crmLeads)
      .where(eq(crmLeads.lead_status, "follow_up"));
    const attempted = await db.select({ count: sql<number>`count(*)` }).from(crmLeads)
      .where(sql`${crmLeads.call_attempts} > 0`);

    const attemptedCount = Number(attempted[0]?.count || 0);
    const connectedCount = Number(connected[0]?.count || 0);
    const bookedCount = Number(bookedMeeting[0]?.count || 0);

    return {
      total_lists: Number(totalLists[0]?.count || 0),
      total_leads: Number(totalLeads[0]?.count || 0),
      leads_mvl_ready: Number(mvlReady[0]?.count || 0),
      queued: Number(queued[0]?.count || 0),
      connected: connectedCount,
      booked_meeting: bookedCount,
      dnc: Number(dnc[0]?.count || 0),
      follow_up: Number(followUp[0]?.count || 0),
      connect_rate: attemptedCount > 0 ? parseFloat((connectedCount / attemptedCount).toFixed(4)) : 0,
      meeting_rate: attemptedCount > 0 ? parseFloat((bookedCount / attemptedCount).toFixed(4)) : 0,
    };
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

  async getCallAttemptsByLead(leadId: number): Promise<CallAttempt[]> {
    return db.select().from(callAttempts)
      .where(eq(callAttempts.lead_id, leadId))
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

  async createCampaign(data: InsertCampaign): Promise<Campaign> {
    const [campaign] = await db.insert(campaigns).values(data).returning();
    return campaign;
  }

  async getCampaign(id: number): Promise<Campaign | undefined> {
    const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    return campaign;
  }

  async listCampaigns(): Promise<Campaign[]> {
    return db.select().from(campaigns).orderBy(desc(campaigns.created_at));
  }

  async updateCampaign(id: number, data: Partial<Campaign>): Promise<Campaign> {
    const [updated] = await db.update(campaigns)
      .set({ ...data, updated_at: new Date() })
      .where(eq(campaigns.id, id))
      .returning();
    return updated;
  }

  async deleteCampaign(id: number): Promise<void> {
    await db.delete(campaigns).where(eq(campaigns.id, id));
  }
}

export const storage = new DatabaseStorage();
