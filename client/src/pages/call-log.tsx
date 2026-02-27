import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import {
  ChevronLeft, Phone, PhoneCall, PhoneOff, Clock,
  CheckCircle2, MessageSquare, Ban, XCircle,
} from "lucide-react";

const STATUS_ICONS: Record<string, any> = {
  connected: CheckCircle2,
  no_answer: PhoneOff,
  voicemail: MessageSquare,
  left_voicemail: MessageSquare,
  busy: Phone,
  failed: XCircle,
  callback: Clock,
  do_not_call: Ban,
  initiated: PhoneCall,
};

const STATUS_COLORS: Record<string, string> = {
  connected: "text-emerald-500",
  no_answer: "text-gray-400",
  voicemail: "text-purple-500",
  left_voicemail: "text-purple-500",
  busy: "text-amber-500",
  failed: "text-red-500",
  callback: "text-cyan-500",
  initiated: "text-blue-500",
  note: "text-muted-foreground",
};

interface CallEntry {
  id: number;
  status: string;
  disposition: string | null;
  started_at: string | null;
  duration_sec: number | null;
  transcript: string | null;
  recording_url: string | null;
  notes: string | null;
  lead_name: string;
  lead_phone: string;
  lead_city: string;
  lead_state: string;
  lead_industry: string;
  lead_owner: string;
  lead_territory: string;
}

interface CallLogData {
  ok: boolean;
  calls: CallEntry[];
  total: number;
}

export default function CallLogPage() {
  const [owner, setOwner] = useState("");
  const [status, setStatus] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const params = new URLSearchParams();
  if (owner) params.set("owner", owner);
  if (status) params.set("status", status);
  if (startDate) params.set("start", startDate);
  if (endDate) params.set("end", endDate);
  params.set("limit", "200");

  const callsQuery = useQuery<CallLogData>({
    queryKey: ["/api/calls", owner, status, startDate, endDate],
    queryFn: async () => {
      const res = await fetch(`/api/calls?${params}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const calls = callsQuery.data?.calls || [];
  const total = callsQuery.data?.total || 0;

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
            <h1 className="text-lg font-bold" data-testid="text-calllog-heading">Call Log</h1>
            <p className="text-xs text-muted-foreground">{total} calls</p>
          </div>
        </div>

        <div className="flex gap-2 mb-4 flex-wrap">
          <Input
            type="text"
            placeholder="Owner"
            value={owner}
            onChange={e => setOwner(e.target.value)}
            className="rounded-lg h-8 text-xs w-24"
            data-testid="input-filter-owner"
          />
          <Select value={status || "_all"} onValueChange={v => setStatus(v === "_all" ? "" : v)}>
            <SelectTrigger className="rounded-lg h-8 text-xs w-28" data-testid="select-filter-status">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="_all">All Status</SelectItem>
              <SelectItem value="connected">Connected</SelectItem>
              <SelectItem value="no_answer">No Answer</SelectItem>
              <SelectItem value="voicemail">Voicemail</SelectItem>
              <SelectItem value="busy">Busy</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
              <SelectItem value="callback">Callback</SelectItem>
            </SelectContent>
          </Select>
          <Input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="rounded-lg h-8 text-xs w-32" data-testid="input-start-date" />
          <Input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="rounded-lg h-8 text-xs w-32" data-testid="input-end-date" />
        </div>

        {callsQuery.isLoading && (
          <div className="space-y-2">
            {[1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-16 rounded-xl" />)}
          </div>
        )}

        {!callsQuery.isLoading && calls.length === 0 && (
          <Card className="rounded-xl">
            <CardContent className="py-10 text-center">
              <Phone className="w-8 h-8 mx-auto mb-2 text-muted-foreground/50" />
              <p className="text-sm text-muted-foreground">No calls found</p>
            </CardContent>
          </Card>
        )}

        <div className="space-y-1.5">
          {calls.map(call => {
            const StatusIcon = STATUS_ICONS[call.status] || PhoneCall;
            const statusColor = STATUS_COLORS[call.status] || "text-muted-foreground";
            return (
              <Card key={call.id} className="rounded-xl" data-testid={`call-row-${call.id}`}>
                <CardContent className="p-3">
                  <div className="flex items-start gap-3">
                    <StatusIcon className={`w-5 h-5 mt-0.5 shrink-0 ${statusColor}`} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <p className="text-sm font-medium truncate">{call.lead_name || "Unknown"}</p>
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 shrink-0">
                          {call.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground font-mono">{call.lead_phone}</p>
                      <div className="flex items-center gap-2 text-[10px] text-muted-foreground mt-0.5">
                        {call.lead_city && <span>{call.lead_city}, {call.lead_state}</span>}
                        {call.lead_territory && <span>| {call.lead_territory}</span>}
                        {call.lead_owner && <span>| {call.lead_owner}</span>}
                      </div>
                      {call.duration_sec != null && call.duration_sec > 0 && (
                        <p className="text-[10px] text-muted-foreground mt-0.5">
                          Duration: {Math.floor(call.duration_sec / 60)}m {call.duration_sec % 60}s
                        </p>
                      )}
                      {call.notes && <p className="text-xs mt-1 text-muted-foreground">{call.notes}</p>}
                      {call.transcript && (
                        <details className="mt-1">
                          <summary className="text-[10px] text-primary cursor-pointer">Transcript</summary>
                          <p className="text-xs mt-1 whitespace-pre-wrap max-h-32 overflow-y-auto">{call.transcript}</p>
                        </details>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[10px] text-muted-foreground">
                        {call.started_at ? new Date(call.started_at).toLocaleString() : "---"}
                      </p>
                      {call.recording_url && (
                        <a href={call.recording_url} target="_blank" rel="noopener noreferrer" className="text-[10px] text-primary underline">
                          Recording
                        </a>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
