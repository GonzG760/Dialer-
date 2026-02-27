import { db } from "./db";
import { crmLeads, callAttempts } from "@shared/schema";
import type { CrmLead } from "@shared/schema";
import { sql, desc, eq, ilike, or } from "drizzle-orm";

export const PIPELINE_ORDER = [
  "new", "contacted", "interested", "follow_up", "demo_booked",
  "closed_won", "closed_lost", "not_interested", "dnc"
];

interface SegmentStats {
  calls: { total_calls: number; connected: number; qualified: number };
  leads: { total_leads: number; demo_booked: number; won: number };
  rates: { connect_rate: number; qualified_rate: number; demo_rate: number; win_rate: number };
}

interface NextBestAction {
  action: string;
  reason: string;
  confidence: number;
}

function rate(n: number, d: number): number {
  return d > 0 ? n / d : 0;
}

export async function segmentStats(filters: Record<string, string>): Promise<SegmentStats> {
  let allLeads: CrmLead[] = [];
  const leadsQuery = db.select().from(crmLeads);
  allLeads = await leadsQuery;

  if (filters.industry) allLeads = allLeads.filter(l => (l.industry_normalized || l.category || "") === filters.industry);
  if (filters.city) allLeads = allLeads.filter(l => (l.city || "") === filters.city);
  if (filters.zip) allLeads = allLeads.filter(l => (l.zip || "") === filters.zip);
  if (filters.territory) allLeads = allLeads.filter(l => (l.territory || "") === filters.territory);
  if (filters.county) allLeads = allLeads.filter(l => (l.county || "") === filters.county);
  if (filters.owner) allLeads = allLeads.filter(l => (l.owner || "") === filters.owner);

  const leadIds = new Set(allLeads.map(l => l.id));

  let allAttempts = await db.select().from(callAttempts).limit(5000);
  if (Object.values(filters).some(v => v)) {
    allAttempts = allAttempts.filter(a => leadIds.has(a.lead_id));
  }

  const totalCalls = allAttempts.length;
  const connected = allAttempts.filter(a =>
    a.status === "connected" || (a.duration_sec && a.duration_sec > 0)
  ).length;
  const qualified = allAttempts.filter(a =>
    a.duration_sec && a.duration_sec >= 30
  ).length;

  const totalLeads = allLeads.length;
  const demoBooked = allLeads.filter(l => (l.pipeline_stage || "new") === "demo_booked").length;
  const won = allLeads.filter(l => (l.pipeline_stage || "new") === "closed_won").length;

  return {
    calls: { total_calls: totalCalls, connected, qualified },
    leads: { total_leads: totalLeads, demo_booked: demoBooked, won },
    rates: {
      connect_rate: rate(connected, totalCalls),
      qualified_rate: rate(qualified, totalCalls),
      demo_rate: rate(demoBooked, totalLeads),
      win_rate: rate(won, totalLeads),
    },
  };
}

export function nextBestAction(lead: CrmLead): NextBestAction {
  const stage = (lead.pipeline_stage || "new").trim();
  const phone = (lead.phone_e164 || "").trim();
  const isDnc = lead.lead_status === "do_not_call" || stage === "dnc";

  if (isDnc) {
    return { action: "do_not_call", reason: "Lead is marked DNC", confidence: 1.0 };
  }

  if (!phone) {
    return { action: "enrich_contact", reason: "No phone number available", confidence: 0.9 };
  }

  if (stage === "new") {
    return { action: "call_now", reason: "New lead with phone; first touch recommended", confidence: 0.75 };
  }

  if (stage === "contacted" || stage === "follow_up") {
    return { action: "schedule_follow_up", reason: "Already contacted; set follow-up + call window", confidence: 0.7 };
  }

  if (stage === "interested") {
    return { action: "book_demo", reason: "Marked interested; propose demo times and lock next step", confidence: 0.85 };
  }

  if (stage === "demo_booked") {
    return { action: "prep_demo", reason: "Demo booked; send confirmation and agenda", confidence: 0.9 };
  }

  if (stage === "not_interested" || stage === "closed_lost") {
    return { action: "cool_off", reason: "Not interested/lost; avoid over-contacting", confidence: 0.8 };
  }

  return { action: "review", reason: "No clear recommendation; review activity", confidence: 0.5 };
}

export async function searchRankedLeads(
  query: string,
  filters: Record<string, string>,
  limit: number = 50
): Promise<(CrmLead & { _score: number; _why: string })[]> {
  let results: CrmLead[];

  if (query && query.trim()) {
    const like = `%${query.trim()}%`;
    results = await db.select().from(crmLeads)
      .where(or(
        ilike(crmLeads.business_name, like),
        ilike(crmLeads.category, like),
        ilike(crmLeads.city, like),
        ilike(crmLeads.county, like),
        ilike(crmLeads.zip, like),
        ilike(crmLeads.territory, like),
      ))
      .orderBy(desc(crmLeads.created_at))
      .limit(limit * 2);
  } else {
    results = await db.select().from(crmLeads)
      .orderBy(desc(crmLeads.created_at))
      .limit(limit * 2);
  }

  if (filters.industry) results = results.filter(l => (l.industry_normalized || l.category || "") === filters.industry);
  if (filters.city) results = results.filter(l => (l.city || "") === filters.city);
  if (filters.zip) results = results.filter(l => (l.zip || "") === filters.zip);
  if (filters.territory) results = results.filter(l => (l.territory || "") === filters.territory);
  if (filters.county) results = results.filter(l => (l.county || "") === filters.county);
  if (filters.owner) results = results.filter(l => (l.owner || "") === filters.owner);

  const seg = await segmentStats(filters);
  const demoRate = seg.rates.demo_rate;

  const ranked = results.map(r => {
    let score = 0;
    const isDnc = r.lead_status === "do_not_call" || r.pipeline_stage === "dnc";
    if (isDnc) score -= 10;
    if (r.phone_e164) score += 2;
    const stage = r.pipeline_stage || "new";
    if (stage === "demo_booked") score -= 1;
    if (stage === "new") score += 1;
    score += demoRate * 5.0;

    return {
      ...r,
      _score: Math.round(score * 1000) / 1000,
      _why: `Segment demo-rate boost=${Math.round(demoRate * 1000) / 1000}; phone=${r.phone_e164 ? "yes" : "no"}; stage=${stage}`,
    };
  });

  ranked.sort((a, b) => b._score - a._score);
  return ranked.slice(0, limit);
}
