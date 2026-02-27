import { storage } from "./storage";

const VAPI_BASE_URL = process.env.VAPI_BASE_URL || "https://api.vapi.ai";
const DEMO_MODE = !process.env.VAPI_API_KEY;

export interface VapiCallRequest {
  phoneNumber: string;
  assistantId?: string;
  metadata?: Record<string, any>;
}

export interface VapiCallResponse {
  id: string;
  status: string;
  phoneNumber?: string;
}

const DEMO_OUTCOMES = [
  "connected", "no_answer", "voicemail", "busy", "connected",
  "no_answer", "voicemail", "connected", "callback",
  "left_voicemail", "follow_up", "booked_meeting",
];

export function isDemoMode(): boolean {
  return DEMO_MODE;
}

export async function makeCall(request: VapiCallRequest): Promise<VapiCallResponse> {
  if (DEMO_MODE) {
    const demoId = `demo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return { id: demoId, status: "initiated", phoneNumber: request.phoneNumber };
  }

  const apiKey = process.env.VAPI_API_KEY;
  const assistantId = request.assistantId || process.env.VAPI_ASSISTANT_ID;

  if (!apiKey) throw new Error("VAPI_API_KEY not configured");
  if (!assistantId) throw new Error("VAPI_ASSISTANT_ID not configured");

  const body: any = {
    assistantId,
    customer: {
      number: request.phoneNumber,
    },
    metadata: request.metadata || {},
  };

  if (process.env.OUTBOUND_CALLER_ID) {
    body.phoneNumberId = process.env.OUTBOUND_CALLER_ID;
  }

  const res = await fetch(`${VAPI_BASE_URL}/call`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  let data: any;
  try {
    data = await res.json();
  } catch {
    data = { raw: await res.text() };
  }

  if (!res.ok) {
    throw new Error(`VAPI_HTTP_${res.status}: ${JSON.stringify(data)}`);
  }

  return {
    id: data.id,
    status: data.status || "initiated",
    phoneNumber: request.phoneNumber,
  };
}

export async function vapiGet(path: string): Promise<any> {
  const apiKey = process.env.VAPI_API_KEY;
  if (!apiKey) throw new Error("VAPI_API_KEY not configured");

  const res = await fetch(`${VAPI_BASE_URL}${path}`, {
    headers: { "Authorization": `Bearer ${apiKey}` },
  });

  let data: any;
  try {
    data = await res.json();
  } catch {
    data = { raw: await res.text() };
  }

  if (!res.ok) {
    throw new Error(`VAPI_HTTP_${res.status}: ${JSON.stringify(data)}`);
  }
  return data;
}

export async function getVapiDiagnostics(): Promise<{
  ok: boolean;
  missing_env?: string[];
  assistantId?: string;
  phoneNumberId?: string;
  assistants_count?: number;
  phone_numbers_count?: number;
  error?: string;
  note?: string;
}> {
  const envVars = ["VAPI_API_KEY", "VAPI_ASSISTANT_ID", "OUTBOUND_CALLER_ID"];
  const missing = envVars.filter(k => !(process.env[k] || "").trim());

  if (missing.length > 0) {
    return { ok: false, missing_env: missing };
  }

  try {
    const assistants = await vapiGet("/assistant");
    const phoneNumbers = await vapiGet("/phone-number");
    return {
      ok: true,
      assistantId: (process.env.VAPI_ASSISTANT_ID || "").trim(),
      phoneNumberId: (process.env.OUTBOUND_CALLER_ID || "").trim(),
      assistants_count: Array.isArray(assistants) ? assistants.length : 0,
      phone_numbers_count: Array.isArray(phoneNumbers) ? phoneNumbers.length : 0,
      note: "If counts are 0 or IDs don't match, check your org/api key.",
    };
  } catch (err: any) {
    return { ok: false, error: err.message };
  }
}

export function mapVapiOutcome(vapiStatus: string): string {
  const mapping: Record<string, string> = {
    "completed": "connected",
    "ended": "connected",
    "connected": "connected",
    "voicemail": "voicemail",
    "left_voicemail": "left_voicemail",
    "no-answer": "no_answer",
    "no_answer": "no_answer",
    "busy": "busy",
    "failed": "failed",
    "error": "failed",
    "do_not_call": "do_not_call",
    "user_requested_dnc": "do_not_call",
    "wrong_number": "wrong_number",
    "not_interested": "not_interested",
    "disqualified": "disqualified",
    "callback_requested": "callback",
    "bad_time": "callback",
    "customer-busy": "busy",
    "follow_up": "follow_up",
    "booked_meeting": "booked_meeting",
    "meeting_booked": "booked_meeting",
    "interested": "follow_up",
  };
  return mapping[vapiStatus] || "failed";
}

export function simulateDemoOutcome(): { status: string; transcript: string; duration: number } {
  const outcome = DEMO_OUTCOMES[Math.floor(Math.random() * DEMO_OUTCOMES.length)];
  const transcripts: Record<string, string> = {
    connected: "Hi, I'm calling about your business services. The owner expressed interest in learning more.",
    no_answer: "No answer after multiple rings.",
    voicemail: "Left a voicemail with the business.",
    left_voicemail: "Left a detailed voicemail regarding our services.",
    busy: "Line was busy.",
    callback: "Spoke with receptionist, owner requested a callback.",
    follow_up: "Owner is interested but wants to follow up next week.",
    booked_meeting: "Meeting booked for next Tuesday at 2pm.",
  };
  return {
    status: outcome,
    transcript: transcripts[outcome] || "Call attempted.",
    duration: Math.floor(Math.random() * 120) + 5,
  };
}

interface BatchRunner {
  batchId: number;
  status: "running" | "paused" | "completed" | "cancelled";
  leadQueue: number[];
  currentIndex: number;
  inFlight: Set<number>;
  logs: Array<{ time: string; leadId: number; leadName: string; status: string }>;
}

const activeBatches = new Map<number, BatchRunner>();

export function getBatchRunner(batchId: number): BatchRunner | undefined {
  return activeBatches.get(batchId);
}

export async function startBatchRunner(batchId: number): Promise<void> {
  const batch = await storage.getBatch(batchId);
  if (!batch) throw new Error("Batch not found");

  if (activeBatches.has(batchId)) {
    const existing = activeBatches.get(batchId)!;
    if (existing.status === "running") throw new Error("Batch already running");
    if (existing.status === "paused") {
      existing.status = "running";
      await storage.updateBatch(batchId, { status: "running" });
      processNext(batchId);
      return;
    }
  }

  const eligible = await storage.getEligibleLeads(
    batch.list_id!,
    batch.cooldown_hours || 72,
    batch.batch_size || 10,
  );

  if (eligible.length === 0) {
    await storage.updateBatch(batchId, { status: "completed", total_leads: 0 });
    return;
  }

  const runner: BatchRunner = {
    batchId,
    status: "running",
    leadQueue: eligible.map(l => l.id),
    currentIndex: 0,
    inFlight: new Set(),
    logs: [],
  };

  activeBatches.set(batchId, runner);
  await storage.updateBatch(batchId, {
    status: "running",
    total_leads: eligible.length,
    attempted: 0,
    connected: 0,
  });

  const concurrency = batch.concurrency || 1;
  for (let i = 0; i < Math.min(concurrency, eligible.length); i++) {
    processNext(batchId);
  }
}

async function processNext(batchId: number): Promise<void> {
  const runner = activeBatches.get(batchId);
  if (!runner || runner.status !== "running") return;

  if (runner.currentIndex >= runner.leadQueue.length && runner.inFlight.size === 0) {
    runner.status = "completed";
    await storage.updateBatch(batchId, { status: "completed" });
    return;
  }

  if (runner.currentIndex >= runner.leadQueue.length) return;

  const leadId = runner.leadQueue[runner.currentIndex];
  runner.currentIndex++;
  runner.inFlight.add(leadId);

  try {
    const lead = await storage.getCrmLead(leadId);
    if (!lead || !lead.phone_e164) {
      runner.inFlight.delete(leadId);
      processNext(batchId);
      return;
    }

    const isDnc = await storage.isDnc(lead.phone_e164);
    if (isDnc) {
      await storage.updateCrmLead(leadId, { lead_status: "do_not_call" });
      runner.inFlight.delete(leadId);
      processNext(batchId);
      return;
    }

    await storage.updateCrmLead(leadId, { lead_status: "calling" });

    const callResponse = await makeCall({
      phoneNumber: lead.phone_e164,
      metadata: { lead_id: leadId, batch_id: batchId, list_id: lead.list_id },
    });

    const attempt = await storage.createCallAttempt({
      batch_id: batchId,
      lead_id: leadId,
      vapi_call_id: callResponse.id,
      status: "initiated",
    });

    if (DEMO_MODE) {
      const delay = Math.random() * 3000 + 1000;
      setTimeout(async () => {
        try {
          const outcome = simulateDemoOutcome();
          const mappedStatus = outcome.status;

          await storage.updateCallAttempt(attempt.id, {
            status: mappedStatus,
            ended_at: new Date(),
            transcript: outcome.transcript,
            outcome_code: outcome.status,
          });

          await storage.updateCrmLead(leadId, {
            lead_status: mappedStatus as any,
            last_call_at: new Date(),
            call_attempts: (lead.call_attempts || 0) + 1,
          });

          if (mappedStatus === "do_not_call") {
            await storage.addDnc({ phone_e164: lead.phone_e164, reason: "VAPI webhook", source: "webhook" });
          }

          const batch = await storage.getBatch(batchId);
          const connected = mappedStatus === "connected" ? (batch?.connected || 0) + 1 : batch?.connected || 0;
          await storage.updateBatch(batchId, {
            attempted: (batch?.attempted || 0) + 1,
            connected,
          });

          runner.logs.push({
            time: new Date().toISOString(),
            leadId,
            leadName: lead.business_name || "Unknown",
            status: mappedStatus,
          });

          runner.inFlight.delete(leadId);
          processNext(batchId);
        } catch (err) {
          console.error("Demo batch call error:", err);
          runner.inFlight.delete(leadId);
          processNext(batchId);
        }
      }, delay);
    } else {
      runner.logs.push({
        time: new Date().toISOString(),
        leadId,
        leadName: lead.business_name || "Unknown",
        status: "initiated",
      });
    }
  } catch (err) {
    console.error("Batch call error for lead", leadId, err);
    runner.inFlight.delete(leadId);

    const batch = await storage.getBatch(batchId);
    await storage.updateBatch(batchId, { attempted: (batch?.attempted || 0) + 1 });

    processNext(batchId);
  }
}

export async function pauseBatch(batchId: number): Promise<void> {
  const runner = activeBatches.get(batchId);
  if (runner) runner.status = "paused";
  await storage.updateBatch(batchId, { status: "paused" });
}

export async function resumeBatch(batchId: number): Promise<void> {
  const runner = activeBatches.get(batchId);
  if (runner) {
    runner.status = "running";
    await storage.updateBatch(batchId, { status: "running" });
    processNext(batchId);
  } else {
    await startBatchRunner(batchId);
  }
}

export async function stopBatch(batchId: number): Promise<void> {
  const runner = activeBatches.get(batchId);
  if (runner) {
    runner.status = "cancelled";
    activeBatches.delete(batchId);
  }
  await storage.updateBatch(batchId, { status: "cancelled" });
}

export async function handleVapiWebhook(payload: any): Promise<void> {
  try {
    const call = payload.call || {};
    const callId = call.id || payload.id;
    const status = call.status || payload.status;
    const endedReason = call.endedReason || payload.endedReason;
    const messageType = payload.message?.type || payload.type || "";

    console.log(`VAPI webhook: type=${messageType} callId=${callId} status=${status} endedReason=${endedReason}`);

    if (!callId) {
      console.log("VAPI webhook: no call ID, skipping");
      return;
    }

    const attempt = await storage.getCallAttemptByVapiId(callId);
    if (!attempt) {
      console.log("VAPI webhook: no matching call attempt for", callId);
      return;
    }

    const patch: any = {
      metadata: JSON.stringify(payload),
    };

    if (status) patch.status = status;
    if (call.startedAt) patch.started_at = new Date(call.startedAt);
    if (call.endedAt) patch.ended_at = new Date(call.endedAt);
    if (endedReason) patch.outcome_code = endedReason;

    const transcript = call.transcript || payload.transcript ||
      payload.artifact?.transcript || null;
    if (transcript) patch.transcript = typeof transcript === "string" ? transcript : JSON.stringify(transcript);

    const recordingUrl = call.recordingUrl || payload.recordingUrl ||
      payload.artifact?.recordingUrl || null;
    if (recordingUrl) patch.recording_url = recordingUrl;

    const summary = call.summary || payload.artifact?.summary || null;
    const structuredData = call.structuredData || payload.artifact?.structuredData || null;
    if (summary || structuredData) {
      patch.analysis_json = JSON.stringify({ summary, structuredData });
    }

    if (call.durationSeconds != null) {
      patch.duration_sec = call.durationSeconds;
    } else if (call.startedAt && call.endedAt) {
      patch.duration_sec = Math.round((new Date(call.endedAt).getTime() - new Date(call.startedAt).getTime()) / 1000);
    }

    const isTerminal = endedReason || status === "ended" || messageType === "end-of-call-report";
    if (isTerminal) {
      const mappedStatus = mapVapiOutcome(endedReason || status || "failed");
      patch.status = mappedStatus;
      patch.disposition = mappedStatus;
      if (!patch.ended_at) patch.ended_at = new Date();
    }

    await storage.updateCallAttempt(attempt.id, patch);

    if (isTerminal) {
      const mappedStatus = patch.status;
      const lead = await storage.getCrmLead(attempt.lead_id);
      if (lead) {
        await storage.updateCrmLead(lead.id, {
          lead_status: mappedStatus as any,
          last_call_at: new Date(),
          call_attempts: (lead.call_attempts || 0) + 1,
        });

        if (mappedStatus === "do_not_call") {
          await storage.addDnc({ phone_e164: lead.phone_e164, reason: "VAPI: " + (endedReason || "user requested"), source: "webhook" });
        }
      }

      const batch = await storage.getBatch(attempt.batch_id);
      if (batch) {
        const connected = ["connected", "booked_meeting", "follow_up"].includes(mappedStatus)
          ? (batch.connected || 0) + 1 : batch.connected || 0;
        await storage.updateBatch(batch.id, {
          attempted: (batch.attempted || 0) + 1,
          connected,
        });
      }

      const runner = activeBatches.get(attempt.batch_id);
      if (runner) {
        const lead = await storage.getCrmLead(attempt.lead_id);
        runner.logs.push({
          time: new Date().toISOString(),
          leadId: attempt.lead_id,
          leadName: lead?.business_name || "Unknown",
          status: mappedStatus,
        });
        runner.inFlight.delete(attempt.lead_id);
        processNext(attempt.batch_id);
      }
    }
  } catch (err) {
    console.error("VAPI webhook processing error:", err);
  }
}
