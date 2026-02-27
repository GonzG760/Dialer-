import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation, useParams } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { awardXP, earnBadge, getGameState } from "@/lib/gamification";
import { ConfettiOverlay, useConfetti } from "@/components/confetti";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  ArrowLeft, Rocket, Square, Loader2, Zap, Phone,
  Users, Calendar, MessageSquare, CheckCircle2, XCircle
} from "lucide-react";
import type { Campaign, CrmLead } from "@shared/schema";

function prettyStatus(s: string): string {
  const map: Record<string, string> = {
    new: "New", queued: "Queued", dialing: "Dialing", calling: "Calling",
    connected: "Connected", no_answer: "No answer", voicemail: "Voicemail",
    left_voicemail: "Left VM", busy: "Busy", failed: "Failed",
    callback: "Callback", follow_up: "Follow up", booked_meeting: "Booked",
    not_interested: "Not interested", do_not_call: "DNC",
    disqualified: "Removed", wrong_number: "Wrong #", invalid_phone: "Invalid",
  };
  return map[s] || s;
}

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    new: "bg-slate-400", queued: "bg-blue-500", connected: "bg-green-500",
    booked_meeting: "bg-emerald-500", voicemail: "bg-amber-500",
    no_answer: "bg-slate-500", not_interested: "bg-red-400",
    disqualified: "bg-red-300",
  };
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-bold bg-white">
      <span className={`w-2 h-2 rounded-full ${colors[status] || "bg-slate-400"}`} />
      {prettyStatus(status)}
    </span>
  );
}

type ViewMode = "review" | "call" | "results";

export default function CampaignDetailPage() {
  const params = useParams<{ id: string }>();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { active: confettiActive, fire: fireConfetti } = useConfetti();
  const [view, setView] = useState<ViewMode>("review");
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const pollerRef = useRef<NodeJS.Timeout | null>(null);
  const [callStatus, setCallStatus] = useState<any>(null);

  const campaignId = Number(params.id);

  const campaignQuery = useQuery<{ ok: boolean; campaign: Campaign; leads: CrmLead[] }>({
    queryKey: ["/api/campaigns", campaignId],
    refetchInterval: view === "call" ? false : 5000,
  });

  const campaign = campaignQuery.data?.campaign;
  const leads = campaignQuery.data?.leads || [];

  useEffect(() => {
    if (campaign?.status === "calling" && view !== "call") {
      setView("call");
    }
  }, [campaign?.status]);

  useEffect(() => {
    if (view === "call") {
      const poll = async () => {
        try {
          const res = await fetch(`/api/campaigns/${campaignId}/call/status`);
          const data = await res.json();
          setCallStatus(data);

          if (data.running && Math.random() > 0.88) {
            awardXP(2);
          }

          if (!data.running && data.startedAt) {
            earnBadge("queue_done", "Clear Queue", "You finished the call queue.");
            queryClient.invalidateQueries({ queryKey: ["/api/campaigns", campaignId] });
            setView("results");
          }
        } catch {}
      };
      poll();
      pollerRef.current = setInterval(poll, 1200);
      return () => {
        if (pollerRef.current) clearInterval(pollerRef.current);
      };
    } else {
      if (pollerRef.current) clearInterval(pollerRef.current);
    }
  }, [view, campaignId]);

  const updateLeadsMutation = useMutation({
    mutationFn: async (updates: Array<{ id: number; status?: string; remove?: boolean }>) => {
      const res = await apiRequest("POST", `/api/campaigns/${campaignId}/leads/update`, { updates });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/campaigns", campaignId] });
    },
  });

  const startCallingMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/campaigns/${campaignId}/call/start`);
      return res.json();
    },
    onSuccess: (data) => {
      if (!data.ok) {
        toast({ title: "Can't start", description: data.error, variant: "destructive" });
        return;
      }
      const r = awardXP(40);
      toast({ title: "+40 XP", description: "Dialer started" });
      if (r.leveledUp) fireConfetti();
      const b = earnBadge("first_launch", "Launch", "You started your first calling session.");
      if (b.earned) fireConfetti();
      setView("call");
      queryClient.invalidateQueries({ queryKey: ["/api/campaigns", campaignId] });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const stopCallingMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", `/api/campaigns/${campaignId}/call/stop`);
      return res.json();
    },
    onSuccess: () => {
      awardXP(15);
      toast({ title: "+15 XP", description: "Session stopped" });
      queryClient.invalidateQueries({ queryKey: ["/api/campaigns", campaignId] });
      setView("results");
    },
  });

  const handleQueueSelected = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      toast({ title: "No leads selected", description: "Select at least one lead." });
      return;
    }
    const updates = ids.map((id) => ({ id, status: "queued" }));
    updateLeadsMutation.mutate(updates);
    const r = awardXP(10);
    toast({ title: "+10 XP", description: "Leads queued" });
    if (ids.length >= 25) {
      const b = earnBadge("quarter_stack", "Stack Builder", "Queued 25+ leads at once.");
      if (b.earned) fireConfetti();
    }
    setSelectedIds(new Set());
  };

  const handleQueueAll = () => {
    const updates = leads.filter(l => l.lead_status !== "disqualified").map((l) => ({ id: l.id, status: "queued" }));
    updateLeadsMutation.mutate(updates);
    const r = awardXP(25);
    toast({ title: "+25 XP", description: "Queue filled" });
    const b = earnBadge("full_queue", "Full Queue", "Queued the whole list.");
    if (b.earned) fireConfetti();
    setSelectedIds(new Set());
  };

  const handleRemoveSelected = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) {
      toast({ title: "No leads selected", description: "Select leads to remove." });
      return;
    }
    const updates = ids.map((id) => ({ id, remove: true }));
    updateLeadsMutation.mutate(updates);
    awardXP(8);
    toast({ title: "+8 XP", description: "List cleaned" });
    setSelectedIds(new Set());
  };

  const handleMiniBoost = () => {
    const r = awardXP(12);
    toast({ title: "+12 XP", description: "Mini boost" });
    if (r.leveledUp) fireConfetti();
    if (Math.random() > 0.7) fireConfetti();
  };

  if (campaignQuery.isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!campaign) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <p className="text-muted-foreground">Campaign not found.</p>
      </div>
    );
  }

  const activeLeads = leads.filter(l => l.lead_status !== "disqualified");
  const breakdown = leads.reduce(
    (acc, l) => {
      if (l.lead_status === "booked_meeting") acc.booked++;
      if (l.lead_status === "connected") acc.interested++;
      if (l.lead_status === "voicemail" || l.lead_status === "left_voicemail") acc.voicemail++;
      if (l.lead_status === "no_answer") acc.no_answer++;
      return acc;
    },
    { booked: 0, interested: 0, voicemail: 0, no_answer: 0 }
  );

  return (
    <div className="min-h-screen bg-gradient-to-b from-white to-slate-50">
      <ConfettiOverlay active={confettiActive} />

      <div className="sticky top-0 z-10 bg-white/86 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-[1100px] mx-auto px-6 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-[34px] h-[34px] rounded-[10px] bg-gradient-to-br from-blue-600 via-emerald-500 to-amber-500 shadow-lg shadow-blue-500/20" />
            <span className="font-extrabold tracking-tight text-lg">Campaign Dialer</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setLocation("/campaigns")}
              className="px-3 py-2 rounded-full border border-slate-200 text-sm text-muted-foreground hover:-translate-y-px hover:shadow-md transition"
              data-testid="nav-back-campaigns"
            >
              All Campaigns
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-[1100px] mx-auto px-6 py-8 space-y-6">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => setLocation("/campaigns")} data-testid="button-back">
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div>
            <h1 className="text-[28px] font-extrabold tracking-tight" data-testid="text-campaign-name">
              {campaign.name}
            </h1>
            <p className="text-muted-foreground text-sm">
              {campaign.industry} · {campaign.location} · {activeLeads.length} leads · <span className="capitalize font-medium">{campaign.status}</span>
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => setView("review")}
            className={`px-4 py-2 rounded-full border text-sm font-medium transition ${
              view === "review" ? "border-blue-300 text-blue-700 bg-blue-50" : "border-slate-200"
            }`}
            data-testid="tab-review"
          >
            <Users className="w-4 h-4 inline mr-1.5" />Review Leads
          </button>
          <button
            onClick={() => setView("call")}
            className={`px-4 py-2 rounded-full border text-sm font-medium transition ${
              view === "call" ? "border-blue-300 text-blue-700 bg-blue-50" : "border-slate-200"
            }`}
            data-testid="tab-call"
          >
            <Phone className="w-4 h-4 inline mr-1.5" />Calling
          </button>
          <button
            onClick={() => setView("results")}
            className={`px-4 py-2 rounded-full border text-sm font-medium transition ${
              view === "results" ? "border-blue-300 text-blue-700 bg-blue-50" : "border-slate-200"
            }`}
            data-testid="tab-results"
          >
            <CheckCircle2 className="w-4 h-4 inline mr-1.5" />Results
          </button>
        </div>

        {view === "review" && (
          <Card className="border shadow-lg">
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="text-sm text-muted-foreground">
                  Select leads to remove or queue. If you do nothing, we'll call everyone.
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={handleQueueSelected} disabled={updateLeadsMutation.isPending} data-testid="button-queue-selected">
                    Add to queue
                  </Button>
                  <Button variant="outline" size="sm" onClick={handleQueueAll} disabled={updateLeadsMutation.isPending} data-testid="button-queue-all">
                    Queue all
                  </Button>
                  <Button variant="destructive" size="sm" onClick={handleRemoveSelected} disabled={updateLeadsMutation.isPending} data-testid="button-remove-selected">
                    Remove selected
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => startCallingMutation.mutate()}
                    disabled={startCallingMutation.isPending}
                    className="font-bold"
                    data-testid="button-start-calling"
                  >
                    {startCallingMutation.isPending ? (
                      <Loader2 className="w-4 h-4 animate-spin mr-1" />
                    ) : (
                      <Rocket className="w-4 h-4 mr-1" />
                    )}
                    Start calling
                  </Button>
                </div>
              </div>

              <div className="overflow-hidden rounded-[14px] border">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50">
                      <th className="p-3 text-left w-[46px]"></th>
                      <th className="p-3 text-left text-muted-foreground font-bold">Business</th>
                      <th className="p-3 text-left text-muted-foreground font-bold">Phone</th>
                      <th className="p-3 text-left text-muted-foreground font-bold">Website</th>
                      <th className="p-3 text-left text-muted-foreground font-bold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeLeads.slice(0, 200).map((lead) => (
                      <tr key={lead.id} className="border-t hover:bg-slate-50/50">
                        <td className="p-3">
                          <Checkbox
                            checked={selectedIds.has(lead.id)}
                            onCheckedChange={(checked) => {
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (checked) next.add(lead.id);
                                else next.delete(lead.id);
                                return next;
                              });
                            }}
                            data-testid={`checkbox-lead-${lead.id}`}
                          />
                        </td>
                        <td className="p-3 font-medium">{lead.business_name}</td>
                        <td className="p-3 text-muted-foreground">{lead.phone_raw || lead.phone_e164}</td>
                        <td className="p-3">
                          {lead.website ? (
                            <a
                              href={lead.website}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-blue-600 hover:underline text-xs"
                              data-testid={`link-website-${lead.id}`}
                            >
                              Visit
                            </a>
                          ) : null}
                        </td>
                        <td className="p-3">
                          <StatusBadge status={lead.lead_status || "new"} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {activeLeads.length > 200 && (
                <p className="text-xs text-muted-foreground">Showing first 200 of {activeLeads.length} leads.</p>
              )}
            </CardContent>
          </Card>
        )}

        {view === "call" && (
          <div className="grid grid-cols-[1.2fr_0.8fr] gap-4">
            <div className="space-y-4">
              <Card className="border shadow-lg">
                <CardContent className="p-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-xl font-extrabold tracking-tight">Calling</h2>
                      <p className="text-sm text-muted-foreground">{campaign.name}</p>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" onClick={() => setView("review")} data-testid="button-review-leads">
                        Review leads
                      </Button>
                      <Button variant="destructive" size="sm" onClick={() => stopCallingMutation.mutate()} disabled={stopCallingMutation.isPending} data-testid="button-stop-calling">
                        <Square className="w-3.5 h-3.5 mr-1" />
                        Stop
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card className="border shadow-none bg-slate-50 border-dashed">
                <CardContent className="p-4">
                  <div className="text-xs text-muted-foreground">Now dialing</div>
                  <div className="font-black tracking-tight mt-1" data-testid="text-now-dialing">
                    {callStatus?.currentLead?.business_name || callStatus?.currentLead?.businessName || "Queue finished"}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">
                    {callStatus?.currentLead?.phone_raw || callStatus?.currentLead?.phone || ""}
                    {callStatus?.currentLead?.website ? ` · ${callStatus.currentLead.website}` : ""}
                  </div>
                </CardContent>
              </Card>

              <Card className="border shadow-sm">
                <CardContent className="p-4">
                  <div className="font-black">Live transcript</div>
                  <div className="text-xs text-muted-foreground mb-3">Real-time conversation feed</div>
                  <TranscriptView transcript={callStatus?.transcript || []} />
                </CardContent>
              </Card>
            </div>

            <div className="space-y-4">
              <Card className="border shadow-sm">
                <CardContent className="p-4">
                  <div className="font-black">Session stats</div>
                  <div className="text-xs text-muted-foreground mb-3">Live performance</div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3 rounded-xl border bg-gradient-to-b from-white to-slate-50">
                      <div className="font-extrabold text-xl" data-testid="stat-calls">{campaign.calls_today || 0}</div>
                      <div className="text-xs text-muted-foreground mt-1">Calls</div>
                    </div>
                    <div className="p-3 rounded-xl border bg-gradient-to-b from-white to-slate-50">
                      <div className="font-extrabold text-xl" data-testid="stat-convos">{campaign.conversations || 0}</div>
                      <div className="text-xs text-muted-foreground mt-1">Conversations</div>
                    </div>
                    <div className="p-3 rounded-xl border bg-gradient-to-b from-white to-slate-50">
                      <div className="font-extrabold text-xl" data-testid="stat-booked">{campaign.appointments || 0}</div>
                      <div className="text-xs text-muted-foreground mt-1">Appointments</div>
                    </div>
                    <div className="p-3 rounded-xl border bg-gradient-to-b from-white to-slate-50">
                      <div className="font-extrabold text-xl" data-testid="stat-queue">
                        {activeLeads.filter(l => l.lead_status === "new" || l.lead_status === "queued").length}
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">Remaining</div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card className="border shadow-sm">
                <CardContent className="p-4">
                  <div className="font-black">Power controls</div>
                  <div className="text-xs text-muted-foreground mb-3">Keep the momentum going</div>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={handleMiniBoost} className="font-bold" data-testid="button-mini-boost">
                      <Zap className="w-4 h-4 mr-1" />
                      Mini boost
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setView("results")} data-testid="button-view-results">
                      View results
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {view === "results" && (
          <Card className="border shadow-lg">
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl font-extrabold tracking-tight">Results</h2>
                  <p className="text-sm text-muted-foreground">{campaign.name} · Clean summary</p>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => setView("review")} data-testid="button-back-review">
                    Back to leads
                  </Button>
                  <Button size="sm" onClick={() => setLocation("/campaigns")} data-testid="button-new-campaign-from-results">
                    New campaign
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-3" data-testid="results-kpi">
                <div className="p-3.5 rounded-[14px] border bg-gradient-to-b from-white to-slate-50">
                  <div className="font-extrabold text-xl">{breakdown.booked}</div>
                  <div className="text-xs text-muted-foreground mt-1">Appointments</div>
                </div>
                <div className="p-3.5 rounded-[14px] border bg-gradient-to-b from-white to-slate-50">
                  <div className="font-extrabold text-xl">{breakdown.interested}</div>
                  <div className="text-xs text-muted-foreground mt-1">Connected</div>
                </div>
                <div className="p-3.5 rounded-[14px] border bg-gradient-to-b from-white to-slate-50">
                  <div className="font-extrabold text-xl">{breakdown.voicemail}</div>
                  <div className="text-xs text-muted-foreground mt-1">Voicemails</div>
                </div>
                <div className="p-3.5 rounded-[14px] border bg-gradient-to-b from-white to-slate-50">
                  <div className="font-extrabold text-xl">{breakdown.no_answer}</div>
                  <div className="text-xs text-muted-foreground mt-1">No answer</div>
                </div>
              </div>

              <div className="overflow-hidden rounded-[14px] border">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50">
                      <th className="p-3 text-left text-muted-foreground font-bold">Business</th>
                      <th className="p-3 text-left text-muted-foreground font-bold">Phone</th>
                      <th className="p-3 text-left text-muted-foreground font-bold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeLeads.slice(0, 80).map((lead) => (
                      <tr key={lead.id} className="border-t hover:bg-slate-50/50">
                        <td className="p-3 font-medium">{lead.business_name}</td>
                        <td className="p-3 text-muted-foreground">{lead.phone_raw || lead.phone_e164}</td>
                        <td className="p-3">
                          <StatusBadge status={lead.lead_status || "new"} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {activeLeads.length > 80 && (
                <p className="text-xs text-muted-foreground">Showing first 80 leads.</p>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

function TranscriptView({ transcript }: { transcript: Array<{ t: number; who: string; text: string }> }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const lines = transcript.slice(-80);

  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [lines.length]);

  return (
    <div
      ref={containerRef}
      className="h-[280px] overflow-auto p-3 rounded-[14px] border bg-white"
      data-testid="transcript-container"
    >
      {lines.map((x, i) => {
        const who = x.who === "system" ? "System" : x.who === "agent" ? "Agent" : "Lead";
        const color = x.who === "system" ? "text-muted-foreground" : "text-foreground";
        return (
          <div key={i} className="mb-2.5">
            <div className={`text-xs font-extrabold ${color}`}>{who}</div>
            <div className="leading-relaxed text-sm">{x.text}</div>
          </div>
        );
      })}
      {lines.length === 0 && (
        <div className="text-sm text-muted-foreground text-center py-8">
          Waiting for call to start...
        </div>
      )}
    </div>
  );
}
