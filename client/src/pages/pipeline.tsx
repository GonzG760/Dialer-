import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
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
import {
  ChevronLeft, TrendingUp, Users, Calendar, Trophy,
  UserX, Ban, CheckCircle, XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";

const STAGE_CONFIG: Record<string, { label: string; color: string; icon: any }> = {
  new: { label: "New", color: "bg-blue-500", icon: Users },
  contacted: { label: "Contacted", color: "bg-sky-500", icon: TrendingUp },
  interested: { label: "Interested", color: "bg-emerald-500", icon: CheckCircle },
  demo_booked: { label: "Demo Booked", color: "bg-green-500", icon: Calendar },
  follow_up: { label: "Follow Up", color: "bg-teal-500", icon: Calendar },
  not_interested: { label: "Not Interested", color: "bg-gray-500", icon: UserX },
  dnc: { label: "DNC", color: "bg-red-500", icon: Ban },
  closed_won: { label: "Closed Won", color: "bg-purple-500", icon: Trophy },
  closed_lost: { label: "Closed Lost", color: "bg-gray-600", icon: XCircle },
};

interface PipelineData {
  ok: boolean;
  stages: { stage: string; count: number }[];
  demo_booked: any[];
  total_leads: number;
  dropdowns: { territories: string[]; owners: string[]; industries: string[] };
}

export default function PipelinePage() {
  const [territory, setTerritory] = useState("");
  const [owner, setOwner] = useState("");
  const [industry, setIndustry] = useState("");

  const params = new URLSearchParams();
  if (territory) params.set("territory", territory);
  if (owner) params.set("owner", owner);
  if (industry) params.set("industry", industry);

  const pipelineQuery = useQuery<PipelineData>({
    queryKey: ["/api/pipeline", territory, owner, industry],
    queryFn: async () => {
      const res = await fetch(`/api/pipeline?${params}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const data = pipelineQuery.data;
  const stages = data?.stages || [];
  const demos = data?.demo_booked || [];
  const totalLeads = data?.total_leads || 0;

  const stageOrder = ["new", "contacted", "interested", "demo_booked", "follow_up", "closed_won", "closed_lost", "not_interested", "dnc"];
  const sortedStages = stageOrder
    .map(s => stages.find(st => st.stage === s))
    .filter(Boolean) as { stage: string; count: number }[];

  const maxCount = Math.max(...sortedStages.map(s => s.count), 1);

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-lg mx-auto px-4 py-4">
        <div className="flex items-center gap-2 mb-4">
          <Link href="/analytics">
            <Button variant="ghost" size="icon" data-testid="button-back-analytics">
              <ChevronLeft className="w-5 h-5" />
            </Button>
          </Link>
          <div className="flex-1">
            <h1 className="text-lg font-bold" data-testid="text-pipeline-heading">Pipeline</h1>
            <p className="text-xs text-muted-foreground">{totalLeads} total leads</p>
          </div>
        </div>

        <div className="flex gap-2 mb-4 overflow-x-auto no-scrollbar">
          <Select value={territory || "_all"} onValueChange={v => setTerritory(v === "_all" ? "" : v)}>
            <SelectTrigger className="rounded-lg h-8 text-xs min-w-[120px]" data-testid="select-territory">
              <SelectValue placeholder="Territory" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="_all">All Territories</SelectItem>
              {data?.dropdowns?.territories?.map(t => (
                <SelectItem key={t} value={t}>{t}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={owner || "_all"} onValueChange={v => setOwner(v === "_all" ? "" : v)}>
            <SelectTrigger className="rounded-lg h-8 text-xs min-w-[100px]" data-testid="select-owner">
              <SelectValue placeholder="Owner" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="_all">All Owners</SelectItem>
              {data?.dropdowns?.owners?.map(o => (
                <SelectItem key={o} value={o}>{o}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={industry || "_all"} onValueChange={v => setIndustry(v === "_all" ? "" : v)}>
            <SelectTrigger className="rounded-lg h-8 text-xs min-w-[100px]" data-testid="select-industry">
              <SelectValue placeholder="Industry" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="_all">All Industries</SelectItem>
              {data?.dropdowns?.industries?.map(i => (
                <SelectItem key={i} value={i}>{i}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {pipelineQuery.isLoading && (
          <div className="space-y-2">
            {[1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-12 rounded-xl" />)}
          </div>
        )}

        <div className="space-y-2 mb-6">
          {sortedStages.map(s => {
            const config = STAGE_CONFIG[s.stage] || { label: s.stage, color: "bg-gray-500", icon: Users };
            const Icon = config.icon;
            const pct = (s.count / maxCount) * 100;
            return (
              <div key={s.stage} className="flex items-center gap-3" data-testid={`pipeline-stage-${s.stage}`}>
                <div className="flex items-center gap-2 w-28 shrink-0">
                  <Icon className="w-4 h-4 text-muted-foreground" />
                  <span className="text-xs font-medium truncate">{config.label}</span>
                </div>
                <div className="flex-1 h-8 bg-accent rounded-lg overflow-hidden relative">
                  <div className={`h-full ${config.color} rounded-lg transition-all`} style={{ width: `${pct}%` }} />
                  <span className="absolute inset-0 flex items-center justify-center text-xs font-bold">
                    {s.count}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {demos.length > 0 && (
          <>
            <h2 className="text-sm font-bold mb-2 flex items-center gap-2">
              <Calendar className="w-4 h-4" />
              Demos Booked ({demos.length})
            </h2>
            <div className="space-y-1.5">
              {demos.map((d: any) => (
                <Card key={d.id} className="rounded-xl" data-testid={`demo-lead-${d.id}`}>
                  <CardContent className="p-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-medium">{d.business_name}</p>
                        <p className="text-xs text-muted-foreground font-mono">{d.phone}</p>
                        <p className="text-xs text-muted-foreground">
                          {[d.city, d.state].filter(Boolean).join(", ")}
                          {d.territory && ` | ${d.territory}`}
                        </p>
                      </div>
                      <div className="text-right">
                        {d.owner && <Badge variant="outline" className="text-[10px] mb-1">{d.owner}</Badge>}
                        {d.meeting_booked_at && (
                          <p className="text-[10px] text-muted-foreground">
                            {new Date(d.meeting_booked_at).toLocaleDateString()}
                          </p>
                        )}
                        {d.meeting_link && (
                          <a href={d.meeting_link} target="_blank" rel="noopener noreferrer" className="text-[10px] text-primary underline">
                            Join
                          </a>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
