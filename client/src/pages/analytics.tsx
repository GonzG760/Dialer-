import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ChevronLeft, BarChart3, Users, Phone, Calendar,
  Ban, TrendingUp, UserCheck, PhoneCall, GitBranch,
  List, Brain,
} from "lucide-react";
import type { AnalyticsData } from "@shared/schema";

export default function AnalyticsPage() {
  const [, setLocation] = useLocation();

  const analyticsQuery = useQuery<AnalyticsData>({
    queryKey: ["/api/analytics"],
    refetchInterval: 10000,
  });

  const data = analyticsQuery.data;

  if (analyticsQuery.isLoading) {
    return (
      <div className="min-h-screen bg-background">
        <div className="max-w-lg mx-auto px-4 py-6">
          <div className="space-y-4">
            {[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-24 rounded-xl" />)}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-lg mx-auto px-4 py-6">
        <div className="flex items-center gap-2 mb-6">
          <Button variant="ghost" size="icon" onClick={() => setLocation("/")} data-testid="button-back-home">
            <ChevronLeft className="w-5 h-5" />
          </Button>
          <div>
            <h1 className="text-xl font-bold" data-testid="text-analytics-title">Analytics</h1>
            <p className="text-xs text-muted-foreground">Pipeline performance overview</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 mb-4">
          <Link href="/pipeline">
            <Card className="rounded-xl cursor-pointer hover:border-primary/50 transition-colors" data-testid="link-pipeline">
              <CardContent className="p-4 text-center">
                <GitBranch className="w-5 h-5 mx-auto mb-1 text-purple-500" />
                <p className="text-sm font-semibold">Pipeline View</p>
                <p className="text-[10px] text-muted-foreground">Stages + drilldown</p>
              </CardContent>
            </Card>
          </Link>
          <Link href="/call-log">
            <Card className="rounded-xl cursor-pointer hover:border-primary/50 transition-colors" data-testid="link-call-log">
              <CardContent className="p-4 text-center">
                <List className="w-5 h-5 mx-auto mb-1 text-cyan-500" />
                <p className="text-sm font-semibold">Call Log</p>
                <p className="text-[10px] text-muted-foreground">Team call history</p>
              </CardContent>
            </Card>
          </Link>
        </div>

        <div className="mb-4">
          <Link href="/ai-search">
            <Card className="rounded-xl cursor-pointer hover:border-primary/50 transition-colors" data-testid="link-ai-search">
              <CardContent className="p-4 flex items-center gap-3">
                <Brain className="w-6 h-6 text-primary" />
                <div>
                  <p className="text-sm font-semibold">AI Search & Insights</p>
                  <p className="text-[10px] text-muted-foreground">Rank leads by fit, get next-best-action recommendations</p>
                </div>
              </CardContent>
            </Card>
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-3 mb-5">
          <Card className="rounded-xl">
            <CardContent className="p-4 text-center">
              <Users className="w-5 h-5 mx-auto mb-1 text-blue-500" />
              <p className="text-2xl font-bold" data-testid="stat-total-leads">{data?.total_leads || 0}</p>
              <p className="text-[10px] text-muted-foreground">Total Leads</p>
            </CardContent>
          </Card>
          <Card className="rounded-xl">
            <CardContent className="p-4 text-center">
              <PhoneCall className="w-5 h-5 mx-auto mb-1 text-green-500" />
              <p className="text-2xl font-bold" data-testid="stat-mvl-ready">{data?.leads_mvl_ready || 0}</p>
              <p className="text-[10px] text-muted-foreground">MVL Ready</p>
            </CardContent>
          </Card>
        </div>

        <Card className="rounded-xl mb-5">
          <CardContent className="p-4">
            <h2 className="font-semibold text-sm mb-3 flex items-center gap-2">
              <TrendingUp className="w-4 h-4" />
              Conversion Rates
            </h2>
            <div className="grid grid-cols-2 gap-4">
              <div className="text-center">
                <p className="text-3xl font-bold text-emerald-600 dark:text-emerald-400" data-testid="stat-connect-rate">
                  {data ? (data.connect_rate * 100).toFixed(1) : "0.0"}%
                </p>
                <p className="text-xs text-muted-foreground">Connect Rate</p>
              </div>
              <div className="text-center">
                <p className="text-3xl font-bold text-green-600 dark:text-green-400" data-testid="stat-meeting-rate">
                  {data ? (data.meeting_rate * 100).toFixed(1) : "0.0"}%
                </p>
                <p className="text-xs text-muted-foreground">Meeting Rate</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-xl mb-5">
          <CardContent className="p-4">
            <h2 className="font-semibold text-sm mb-3 flex items-center gap-2">
              <BarChart3 className="w-4 h-4" />
              Pipeline Breakdown
            </h2>
            <div className="space-y-3">
              {[
                { label: "Lists", value: data?.total_lists || 0, icon: <BarChart3 className="w-3.5 h-3.5" />, color: "text-blue-600 dark:text-blue-400" },
                { label: "Queued", value: data?.queued || 0, icon: <Phone className="w-3.5 h-3.5" />, color: "text-yellow-600 dark:text-yellow-400" },
                { label: "Connected", value: data?.connected || 0, icon: <UserCheck className="w-3.5 h-3.5" />, color: "text-emerald-600 dark:text-emerald-400" },
                { label: "Booked Meetings", value: data?.booked_meeting || 0, icon: <Calendar className="w-3.5 h-3.5" />, color: "text-green-600 dark:text-green-400" },
                { label: "Follow Up", value: data?.follow_up || 0, icon: <Calendar className="w-3.5 h-3.5" />, color: "text-teal-600 dark:text-teal-400" },
                { label: "DNC", value: data?.dnc || 0, icon: <Ban className="w-3.5 h-3.5" />, color: "text-red-600 dark:text-red-400" },
              ].map(item => (
                <div key={item.label} className="flex items-center justify-between" data-testid={`stat-row-${item.label.toLowerCase().replace(/\s/g, '-')}`}>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    {item.icon}
                    {item.label}
                  </div>
                  <span className={`font-bold ${item.color}`}>{item.value}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
