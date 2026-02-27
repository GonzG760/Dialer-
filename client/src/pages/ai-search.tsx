import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Link } from "wouter";
import {
  ChevronLeft, Search, Brain, TrendingUp, Zap, Phone,
  MapPin, Building2, User, Star, ArrowUpDown, PhoneCall,
  Sparkles, Target, BarChart3, Loader2,
} from "lucide-react";

interface RankedLead {
  id: number;
  list_id: number;
  business_name: string;
  phone_e164: string | null;
  phone_raw: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  county: string | null;
  territory: string | null;
  category: string | null;
  pipeline_stage: string | null;
  lead_status: string | null;
  owner: string | null;
  enrichment_status: string | null;
  _score: number;
  _why: string;
}

interface SearchResponse {
  ok: boolean;
  count: number;
  results: RankedLead[];
}

interface SegmentResponse {
  ok: boolean;
  calls: { total_calls: number; connected: number; qualified: number };
  leads: { total_leads: number; demo_booked: number; won: number };
  rates: { connect_rate: number; qualified_rate: number; demo_rate: number; win_rate: number };
}

interface NBAResponse {
  ok: boolean;
  lead_id: number;
  recommendation: { action: string; reason: string; confidence: number };
}

interface FilterValue {
  value: string;
  count: number;
}

interface FiltersData {
  ok: boolean;
  filters: {
    industries: FilterValue[];
    territories: FilterValue[];
    owners: FilterValue[];
    cities: FilterValue[];
    counties: FilterValue[];
    states: FilterValue[];
    zips: FilterValue[];
    city_groups: FilterValue[];
    zip_groups: FilterValue[];
  };
}

const STAGE_COLORS: Record<string, string> = {
  new: "bg-blue-500/10 text-blue-400 border-blue-500/20",
  contacted: "bg-sky-500/10 text-sky-400 border-sky-500/20",
  interested: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  demo_booked: "bg-green-500/10 text-green-400 border-green-500/20",
  follow_up: "bg-teal-500/10 text-teal-400 border-teal-500/20",
  not_interested: "bg-gray-500/10 text-gray-400 border-gray-500/20",
  dnc: "bg-red-500/10 text-red-400 border-red-500/20",
  closed_won: "bg-purple-500/10 text-purple-400 border-purple-500/20",
  closed_lost: "bg-gray-600/10 text-gray-500 border-gray-600/20",
};

const ACTION_CONFIG: Record<string, { icon: any; color: string; label: string }> = {
  call_now: { icon: PhoneCall, color: "text-green-400", label: "Call Now" },
  schedule_follow_up: { icon: Target, color: "text-sky-400", label: "Follow Up" },
  book_demo: { icon: Star, color: "text-yellow-400", label: "Book Demo" },
  prep_demo: { icon: Sparkles, color: "text-purple-400", label: "Prep Demo" },
  enrich_contact: { icon: Search, color: "text-orange-400", label: "Enrich" },
  cool_off: { icon: TrendingUp, color: "text-gray-400", label: "Cool Off" },
  do_not_call: { icon: Phone, color: "text-red-400", label: "DNC" },
  review: { icon: Brain, color: "text-muted-foreground", label: "Review" },
};

function pct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

export default function AISearchPage() {
  const { toast } = useToast();
  const [query, setQuery] = useState("");
  const [territory, setTerritory] = useState("");
  const [industry, setIndustry] = useState("");
  const [owner, setOwner] = useState("");
  const [city, setCity] = useState("");
  const [expandedLead, setExpandedLead] = useState<number | null>(null);

  const filtersQuery = useQuery<FiltersData>({
    queryKey: ["/api/filters"],
  });

  const filters: Record<string, string> = {};
  if (territory) filters.territory = territory;
  if (industry) filters.industry = industry;
  if (owner) filters.owner = owner;
  if (city) filters.city = city;

  const segmentQuery = useQuery<SegmentResponse>({
    queryKey: ["/api/ai/segment_stats", territory, industry, owner, city],
    queryFn: async () => {
      const params = new URLSearchParams(filters);
      const res = await fetch(`/api/ai/segment_stats?${params}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const searchMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/ai/search", {
        query,
        filters,
        limit: 50,
      });
      return (await res.json()) as SearchResponse;
    },
    onError: () => toast({ title: "Search failed", variant: "destructive" }),
  });

  const nbaMutation = useMutation({
    mutationFn: async (leadId: number) => {
      const res = await fetch(`/api/ai/next_best_action?lead_id=${leadId}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return (await res.json()) as NBAResponse;
    },
  });

  const runSearch = () => {
    searchMutation.mutate();
  };

  const toggleLead = (leadId: number) => {
    if (expandedLead === leadId) {
      setExpandedLead(null);
    } else {
      setExpandedLead(leadId);
      nbaMutation.mutate(leadId);
    }
  };

  const results = searchMutation.data?.results || [];
  const seg = segmentQuery.data;
  const ff = filtersQuery.data?.filters;

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-2xl mx-auto px-4 py-4">
        <div className="flex items-center gap-2 mb-4">
          <Link href="/analytics">
            <Button variant="ghost" size="icon" data-testid="button-back">
              <ChevronLeft className="w-5 h-5" />
            </Button>
          </Link>
          <div className="flex-1">
            <h1 className="text-lg font-bold flex items-center gap-2" data-testid="text-ai-search-heading">
              <Brain className="w-5 h-5 text-primary" />
              AI Search
            </h1>
            <p className="text-xs text-muted-foreground">Rank leads by fit, get next-best-action insights</p>
          </div>
        </div>

        <Card className="rounded-xl mb-4 border-primary/20" data-testid="card-search-form">
          <CardContent className="p-4 space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                className="pl-9 rounded-lg"
                placeholder="Search leads by name, industry, city, zip..."
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => e.key === "Enter" && runSearch()}
                data-testid="input-ai-query"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Select value={territory || "_all"} onValueChange={v => setTerritory(v === "_all" ? "" : v)}>
                <SelectTrigger className="text-xs" data-testid="select-territory">
                  <SelectValue placeholder="Territory" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_all">All Territories</SelectItem>
                  {ff?.territories?.map(t => (
                    <SelectItem key={t.value} value={t.value}>{t.value} ({t.count})</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={industry || "_all"} onValueChange={v => setIndustry(v === "_all" ? "" : v)}>
                <SelectTrigger className="text-xs" data-testid="select-industry">
                  <SelectValue placeholder="Industry" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_all">All Industries</SelectItem>
                  {ff?.industries?.map(i => (
                    <SelectItem key={i.value} value={i.value}>{i.value} ({i.count})</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={owner || "_all"} onValueChange={v => setOwner(v === "_all" ? "" : v)}>
                <SelectTrigger className="text-xs" data-testid="select-owner">
                  <SelectValue placeholder="Owner" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_all">All Owners</SelectItem>
                  {ff?.owners?.map(o => (
                    <SelectItem key={o.value} value={o.value}>{o.value} ({o.count})</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={city || "_all"} onValueChange={v => setCity(v === "_all" ? "" : v)}>
                <SelectTrigger className="text-xs" data-testid="select-city">
                  <SelectValue placeholder="City" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="_all">All Cities</SelectItem>
                  {ff?.cities?.map(c => (
                    <SelectItem key={c.value} value={c.value}>{c.value} ({c.count})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Button
              className="w-full rounded-lg"
              onClick={runSearch}
              disabled={searchMutation.isPending}
              data-testid="button-search"
            >
              {searchMutation.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
              ) : (
                <Zap className="w-4 h-4 mr-2" />
              )}
              Search & Rank
            </Button>
          </CardContent>
        </Card>

        <div className="grid grid-cols-4 gap-2 mb-4">
          <Card className="rounded-xl" data-testid="stat-connect-rate">
            <CardContent className="p-3 text-center">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Connect</p>
              <p className="text-lg font-bold text-primary">
                {seg ? pct(seg.rates.connect_rate) : "—"}
              </p>
            </CardContent>
          </Card>
          <Card className="rounded-xl" data-testid="stat-qualified-rate">
            <CardContent className="p-3 text-center">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Qualified</p>
              <p className="text-lg font-bold text-emerald-500">
                {seg ? pct(seg.rates.qualified_rate) : "—"}
              </p>
            </CardContent>
          </Card>
          <Card className="rounded-xl" data-testid="stat-demo-rate">
            <CardContent className="p-3 text-center">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Demo</p>
              <p className="text-lg font-bold text-yellow-500">
                {seg ? pct(seg.rates.demo_rate) : "—"}
              </p>
            </CardContent>
          </Card>
          <Card className="rounded-xl" data-testid="stat-win-rate">
            <CardContent className="p-3 text-center">
              <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Win</p>
              <p className="text-lg font-bold text-purple-500">
                {seg ? pct(seg.rates.win_rate) : "—"}
              </p>
            </CardContent>
          </Card>
        </div>

        {searchMutation.isPending && (
          <div className="space-y-2">
            {[1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-20 rounded-xl" />)}
          </div>
        )}

        {results.length > 0 && (
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-semibold flex items-center gap-2" data-testid="text-result-count">
              <ArrowUpDown className="w-4 h-4 text-muted-foreground" />
              {results.length} leads ranked
            </p>
            <Badge variant="outline" className="text-[10px]">
              Sorted by AI score
            </Badge>
          </div>
        )}

        <div className="space-y-2">
          {results.map((lead, idx) => {
            const stageClass = STAGE_COLORS[lead.pipeline_stage || "new"] || STAGE_COLORS.new;
            const isExpanded = expandedLead === lead.id;
            const nba = isExpanded && nbaMutation.data?.lead_id === lead.id ? nbaMutation.data.recommendation : null;
            const actionCfg = nba ? (ACTION_CONFIG[nba.action] || ACTION_CONFIG.review) : null;

            return (
              <Card
                key={lead.id}
                className={`rounded-xl cursor-pointer transition-all ${isExpanded ? "border-primary/40 shadow-md" : "hover:border-primary/20"}`}
                onClick={() => toggleLead(lead.id)}
                data-testid={`result-lead-${lead.id}`}
              >
                <CardContent className="p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-xs font-mono text-muted-foreground w-5">#{idx + 1}</span>
                        <p className="text-sm font-semibold truncate" data-testid={`text-lead-name-${lead.id}`}>
                          {lead.business_name}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap ml-7">
                        {lead.phone_e164 && (
                          <span className="text-[10px] text-muted-foreground font-mono flex items-center gap-1">
                            <Phone className="w-3 h-3" />
                            {lead.phone_raw || lead.phone_e164}
                          </span>
                        )}
                        {(lead.city || lead.state) && (
                          <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                            <MapPin className="w-3 h-3" />
                            {[lead.city, lead.state].filter(Boolean).join(", ")}
                          </span>
                        )}
                        {lead.category && (
                          <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                            <Building2 className="w-3 h-3" />
                            {lead.category.length > 30 ? lead.category.slice(0, 30) + "..." : lead.category}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <Badge className="text-[10px] bg-primary/10 text-primary border-primary/20">
                        <Star className="w-3 h-3 mr-1" />
                        {lead._score}
                      </Badge>
                      <Badge variant="outline" className={`text-[10px] ${stageClass}`}>
                        {(lead.pipeline_stage || "new").replace(/_/g, " ")}
                      </Badge>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-3 ml-7 space-y-2 border-t pt-3">
                      <p className="text-[10px] text-muted-foreground italic" data-testid={`text-why-${lead.id}`}>
                        {lead._why}
                      </p>
                      <div className="flex items-center gap-2 flex-wrap">
                        {lead.territory && (
                          <Badge variant="outline" className="text-[10px]">
                            <MapPin className="w-3 h-3 mr-1" />
                            {lead.territory}
                          </Badge>
                        )}
                        {lead.owner && (
                          <Badge variant="outline" className="text-[10px]">
                            <User className="w-3 h-3 mr-1" />
                            {lead.owner}
                          </Badge>
                        )}
                        {lead.enrichment_status && (
                          <Badge variant="outline" className="text-[10px]">
                            {lead.enrichment_status}
                          </Badge>
                        )}
                      </div>

                      {nbaMutation.isPending && expandedLead === lead.id && (
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Computing next best action...
                        </div>
                      )}

                      {nba && actionCfg && (
                        <Card className="rounded-lg border-primary/20 bg-primary/5" data-testid={`nba-card-${lead.id}`}>
                          <CardContent className="p-3">
                            <div className="flex items-start gap-2">
                              <actionCfg.icon className={`w-4 h-4 mt-0.5 ${actionCfg.color}`} />
                              <div className="flex-1">
                                <div className="flex items-center gap-2 mb-1">
                                  <span className="text-xs font-semibold">{actionCfg.label}</span>
                                  <span className="text-[10px] text-muted-foreground">
                                    {(nba.confidence * 100).toFixed(0)}% confidence
                                  </span>
                                </div>
                                <p className="text-[11px] text-muted-foreground leading-relaxed">{nba.reason}</p>
                              </div>
                            </div>
                          </CardContent>
                        </Card>
                      )}

                      <div className="flex gap-2 pt-1">
                        <Link href={`/lists/${lead.list_id}/leads`}>
                          <Button variant="outline" size="sm" className="text-xs rounded-lg" data-testid={`button-view-lead-${lead.id}`}>
                            View in List
                          </Button>
                        </Link>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>

        {searchMutation.isSuccess && results.length === 0 && (
          <div className="text-center py-12">
            <Brain className="w-10 h-10 mx-auto text-muted-foreground mb-3 opacity-40" />
            <p className="text-sm text-muted-foreground" data-testid="text-no-results">No leads match your search</p>
          </div>
        )}

        {!searchMutation.data && !searchMutation.isPending && (
          <div className="text-center py-16">
            <Sparkles className="w-12 h-12 mx-auto text-primary/30 mb-4" />
            <p className="text-sm font-medium mb-1">AI-Powered Lead Search</p>
            <p className="text-xs text-muted-foreground max-w-xs mx-auto">
              Search across all leads. Results are ranked by AI score based on segment conversion rates, 
              pipeline stage, and contact availability.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
