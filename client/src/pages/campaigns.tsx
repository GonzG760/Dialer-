import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { getGameState, awardXP, getXPProgress } from "@/lib/gamification";
import { ConfettiOverlay, useConfetti } from "@/components/confetti";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Plus, BarChart3, Phone, Users, Calendar, ChevronRight,
  Loader2, Zap, Trophy, Flame, Star
} from "lucide-react";
import type { Campaign } from "@shared/schema";

function StatusDot({ status }: { status: string }) {
  const colors: Record<string, string> = {
    draft: "bg-slate-400",
    ready: "bg-blue-500",
    calling: "bg-green-500",
    complete: "bg-emerald-500",
  };
  return <span className={`inline-block w-2 h-2 rounded-full ${colors[status] || "bg-slate-400"}`} />;
}

export default function CampaignsPage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { active: confettiActive, fire: fireConfetti } = useConfetti();
  const [showNewForm, setShowNewForm] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    industry: "Electricians",
    location: "San Diego, CA",
    leadTarget: "50",
  });

  const campaignsQuery = useQuery<{ ok: boolean; campaigns: Campaign[] }>({
    queryKey: ["/api/campaigns"],
  });

  const createMutation = useMutation({
    mutationFn: async (data: typeof formData) => {
      const res = await apiRequest("POST", "/api/campaigns", data);
      return (await res.json()) as { ok: boolean; campaign: Campaign };
    },
    onSuccess: async (data) => {
      const result = awardXP(35);
      toast({ title: `+35 XP`, description: "Campaign created" });
      if (result.leveledUp) {
        fireConfetti();
        toast({ title: "Level up!", description: `You're now Level ${result.state.level}` });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/campaigns"] });

      toast({ title: "Building your list...", description: "Give it a second" });
      const buildRes = await apiRequest("POST", `/api/campaigns/${data.campaign.id}/build`);
      const buildData = await buildRes.json();
      if (buildData.ok) {
        const result2 = awardXP(75);
        toast({ title: `+75 XP`, description: "List built" });
        if (result2.leveledUp) fireConfetti();
        queryClient.invalidateQueries({ queryKey: ["/api/campaigns"] });
      }
      setShowNewForm(false);
      setLocation(`/campaigns/${data.campaign.id}`);
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const campaigns = campaignsQuery.data?.campaigns || [];
  const game = getGameState();
  const xpProgress = getXPProgress();

  const summary = campaigns.reduce(
    (acc, c) => {
      if (c.status === "ready" || c.status === "calling") acc.active++;
      acc.callsToday += c.calls_today || 0;
      acc.conversations += c.conversations || 0;
      acc.appointments += c.appointments || 0;
      return acc;
    },
    { active: 0, callsToday: 0, conversations: 0, appointments: 0 }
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
              className="px-3 py-2 rounded-full border border-blue-300 text-sm font-medium"
              data-testid="nav-campaigns"
            >
              Campaigns
            </button>
            <button
              onClick={() => setLocation("/")}
              className="px-3 py-2 rounded-full border border-slate-200 text-sm text-muted-foreground hover:-translate-y-px hover:shadow-md transition"
              data-testid="nav-enricher"
            >
              Enricher
            </button>
            <button
              onClick={() => setLocation("/lists")}
              className="px-3 py-2 rounded-full border border-slate-200 text-sm text-muted-foreground hover:-translate-y-px hover:shadow-md transition"
              data-testid="nav-lists"
            >
              Lists
            </button>
            <button
              onClick={() => setLocation("/analytics")}
              className="px-3 py-2 rounded-full border border-slate-200 text-sm text-muted-foreground hover:-translate-y-px hover:shadow-md transition"
              data-testid="nav-analytics"
            >
              Analytics
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-[1100px] mx-auto px-6 py-8 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-[28px] font-extrabold tracking-tight" data-testid="text-page-title">Campaigns</h1>
            <p className="text-muted-foreground">Build lists, review leads, start calling.</p>
          </div>
          <Button
            onClick={() => setShowNewForm(!showNewForm)}
            className="rounded-xl font-bold"
            data-testid="button-new-campaign"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            New campaign
          </Button>
        </div>

        <div className="flex items-center justify-between p-3 rounded-[14px] border border-slate-200 bg-gradient-to-b from-white to-slate-50">
          <div className="flex items-center gap-3">
            <div className="w-[34px] h-[34px] rounded-xl bg-gradient-to-br from-yellow-400 via-orange-500 to-red-500 shadow-lg shadow-orange-500/20" />
            <div>
              <div className="text-xs text-muted-foreground">Level {game.level}</div>
              <div className="font-black tracking-tight">
                {game.xp} / {xpProgress.needed} XP
              </div>
            </div>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <div className="flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-orange-500" />
              <span className="font-bold">{game.streak} day streak</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Trophy className="w-4 h-4 text-amber-500" />
              <span className="font-bold">{Object.keys(game.badges).length} badges</span>
            </div>
          </div>
        </div>

        <div className="w-full h-[10px] rounded-full bg-slate-100 border border-slate-200 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-blue-600 to-green-500 transition-all duration-350"
            style={{ width: `${xpProgress.percent}%` }}
          />
        </div>

        <div className="grid grid-cols-4 gap-3" data-testid="kpi-grid">
          <Card className="shadow-none border">
            <CardContent className="p-4">
              <div className="font-extrabold text-xl" data-testid="kpi-active">{summary.active}</div>
              <div className="text-xs text-muted-foreground mt-1">Active campaigns</div>
            </CardContent>
          </Card>
          <Card className="shadow-none border">
            <CardContent className="p-4">
              <div className="font-extrabold text-xl" data-testid="kpi-calls">{summary.callsToday}</div>
              <div className="text-xs text-muted-foreground mt-1">Calls today</div>
            </CardContent>
          </Card>
          <Card className="shadow-none border">
            <CardContent className="p-4">
              <div className="font-extrabold text-xl" data-testid="kpi-conversations">{summary.conversations}</div>
              <div className="text-xs text-muted-foreground mt-1">Conversations</div>
            </CardContent>
          </Card>
          <Card className="shadow-none border">
            <CardContent className="p-4">
              <div className="font-extrabold text-xl" data-testid="kpi-appointments">{summary.appointments}</div>
              <div className="text-xs text-muted-foreground mt-1">Appointments</div>
            </CardContent>
          </Card>
        </div>

        {showNewForm && (
          <Card className="border shadow-lg" data-testid="card-new-campaign">
            <CardHeader>
              <CardTitle className="text-lg">New Campaign</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  createMutation.mutate({
                    ...formData,
                    name: formData.name || `${formData.industry} - ${formData.location}`,
                  });
                }}
                className="space-y-4"
              >
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs text-muted-foreground">Industry</Label>
                    <Select
                      value={formData.industry}
                      onValueChange={(v) => setFormData((f) => ({ ...f, industry: v }))}
                    >
                      <SelectTrigger data-testid="select-industry">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Electricians">Electricians</SelectItem>
                        <SelectItem value="Plumbers">Plumbers</SelectItem>
                        <SelectItem value="Roofers">Roofers</SelectItem>
                        <SelectItem value="HVAC">HVAC</SelectItem>
                        <SelectItem value="General Contractors">General Contractors</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Location</Label>
                    <Input
                      value={formData.location}
                      onChange={(e) => setFormData((f) => ({ ...f, location: e.target.value }))}
                      placeholder="San Diego, CA"
                      data-testid="input-location"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs text-muted-foreground">How many leads?</Label>
                    <Input
                      type="number"
                      min="5"
                      max="500"
                      value={formData.leadTarget}
                      onChange={(e) => setFormData((f) => ({ ...f, leadTarget: e.target.value }))}
                      data-testid="input-lead-target"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Campaign name</Label>
                    <Input
                      value={formData.name}
                      onChange={(e) => setFormData((f) => ({ ...f, name: e.target.value }))}
                      placeholder="LA Electricians - March"
                      data-testid="input-campaign-name"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    disabled={createMutation.isPending}
                    className="rounded-xl font-bold"
                    data-testid="button-build-list"
                  >
                    {createMutation.isPending ? (
                      <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                    ) : (
                      <Zap className="w-4 h-4 mr-1.5" />
                    )}
                    Build my list
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {campaignsQuery.isLoading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : campaigns.length === 0 ? (
          <Card className="border shadow-sm">
            <CardContent className="py-12 text-center">
              <Users className="w-10 h-10 mx-auto text-muted-foreground/50 mb-3" />
              <p className="text-muted-foreground">No campaigns yet. Create one to get started.</p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-2">
            {campaigns.map((c) => (
              <div
                key={c.id}
                onClick={() => setLocation(`/campaigns/${c.id}`)}
                className="flex items-center justify-between p-4 rounded-[14px] border border-slate-200 bg-white shadow-sm hover:-translate-y-px hover:shadow-md cursor-pointer transition-all"
                data-testid={`card-campaign-${c.id}`}
              >
                <div className="flex items-center gap-4">
                  <StatusDot status={c.status || "draft"} />
                  <div>
                    <div className="font-bold">{c.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {c.industry} · {c.location} · {c.lead_target} leads
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-6 text-sm">
                  <div className="text-center">
                    <div className="font-bold">{c.calls_today || 0}</div>
                    <div className="text-xs text-muted-foreground">Calls</div>
                  </div>
                  <div className="text-center">
                    <div className="font-bold">{c.conversations || 0}</div>
                    <div className="text-xs text-muted-foreground">Convos</div>
                  </div>
                  <div className="text-center">
                    <div className="font-bold">{c.appointments || 0}</div>
                    <div className="text-xs text-muted-foreground">Booked</div>
                  </div>
                  <span className="px-3 py-1 rounded-full border text-xs font-bold capitalize">
                    {c.status || "draft"}
                  </span>
                  <ChevronRight className="w-4 h-4 text-muted-foreground" />
                </div>
              </div>
            ))}
          </div>
        )}

        {Object.keys(game.badges).length > 0 && (
          <Card className="border shadow-sm">
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Star className="w-4 h-4 text-amber-500" /> Badges
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-2">
                {Object.entries(game.badges).map(([key, badge]) => (
                  <span
                    key={key}
                    className="px-3 py-1.5 rounded-full border text-xs font-bold bg-white"
                    title={badge.desc}
                    data-testid={`badge-${key}`}
                  >
                    {badge.title}
                  </span>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
