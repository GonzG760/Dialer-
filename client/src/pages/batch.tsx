import { useState, useEffect, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useLocation, useParams } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  ChevronLeft, Phone, Play, Pause, Square, Loader2,
  CheckCircle2, PhoneOff, MessageSquare, Users, Zap, Clock,
} from "lucide-react";
import type { CallBatch, ScrapeList } from "@shared/schema";

type ListWithCount = ScrapeList & { lead_count: number };

interface BatchLive {
  status: string;
  queueLength: number;
  currentIndex: number;
  inFlight: number;
  logs: Array<{ time: string; leadId: number; leadName: string; status: string }>;
}

type BatchWithLive = CallBatch & { live: BatchLive | null };

function outcomeIcon(status: string) {
  if (status === "connected") return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />;
  if (status === "no_answer") return <PhoneOff className="w-3.5 h-3.5 text-gray-400" />;
  if (status === "voicemail") return <MessageSquare className="w-3.5 h-3.5 text-purple-500" />;
  if (status === "callback") return <Clock className="w-3.5 h-3.5 text-cyan-500" />;
  return <Phone className="w-3.5 h-3.5 text-muted-foreground" />;
}

export default function BatchPage() {
  const params = useParams<{ id: string }>();
  const listId = parseInt(params.id || "0", 10);
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const [batchSize, setBatchSize] = useState("10");
  const [concurrency, setConcurrency] = useState("1");
  const [cooldown, setCooldown] = useState("72");
  const [activeBatchId, setActiveBatchId] = useState<number | null>(null);

  const listQuery = useQuery<ListWithCount>({
    queryKey: ["/api/lists", listId],
  });

  const statsQuery = useQuery<Record<string, number>>({
    queryKey: ["/api/lists", listId, "stats"],
  });

  const batchQuery = useQuery<BatchWithLive>({
    queryKey: ["/api/batches", activeBatchId],
    queryFn: async () => {
      if (!activeBatchId) return null;
      const res = await fetch(`/api/batches/${activeBatchId}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    enabled: !!activeBatchId,
    refetchInterval: activeBatchId ? 2000 : false,
  });

  const configQuery = useQuery({
    queryKey: ["/api/vapi/config"],
  });

  const createAndStartMutation = useMutation({
    mutationFn: async () => {
      const createRes = await apiRequest("POST", "/api/batches", {
        list_id: listId,
        batch_size: parseInt(batchSize) || 10,
        concurrency: parseInt(concurrency) || 1,
        cooldown_hours: parseInt(cooldown) || 72,
      });
      const batch = await createRes.json();
      await apiRequest("POST", `/api/batches/${batch.id}/start`);
      return batch;
    },
    onSuccess: (batch) => {
      setActiveBatchId(batch.id);
      toast({ title: "Batch started" });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to start batch", description: err.message, variant: "destructive" });
    },
  });

  const pauseMutation = useMutation({
    mutationFn: async () => {
      if (!activeBatchId) return;
      await apiRequest("POST", `/api/batches/${activeBatchId}/pause`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/batches", activeBatchId] });
      toast({ title: "Batch paused" });
    },
  });

  const resumeMutation = useMutation({
    mutationFn: async () => {
      if (!activeBatchId) return;
      await apiRequest("POST", `/api/batches/${activeBatchId}/resume`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/batches", activeBatchId] });
      toast({ title: "Batch resumed" });
    },
  });

  const stopMutation = useMutation({
    mutationFn: async () => {
      if (!activeBatchId) return;
      await apiRequest("POST", `/api/batches/${activeBatchId}/stop`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/batches", activeBatchId] });
      toast({ title: "Batch stopped" });
    },
  });

  const batch = batchQuery.data;
  const stats = statsQuery.data || {};
  const isRunning = batch?.status === "running";
  const isPaused = batch?.status === "paused";
  const isCompleted = batch?.status === "completed" || batch?.status === "cancelled";
  const demoMode = (configQuery.data as any)?.demo_mode;

  const attempted = batch?.attempted || 0;
  const total = batch?.total_leads || 0;
  const progress = total > 0 ? Math.round((attempted / total) * 100) : 0;

  const summaryFromLogs = () => {
    const logs = batch?.live?.logs || [];
    const counts: Record<string, number> = {};
    for (const log of logs) {
      counts[log.status] = (counts[log.status] || 0) + 1;
    }
    return counts;
  };

  const summary = summaryFromLogs();

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-lg mx-auto px-4 py-4">
        <div className="flex items-center gap-2 mb-5">
          <Button variant="ghost" size="icon" onClick={() => setLocation(`/lists/${listId}/leads`)} data-testid="button-back-leads">
            <ChevronLeft className="w-5 h-5" />
          </Button>
          <div className="flex-1">
            <h1 className="text-lg font-bold" data-testid="text-batch-title">Dial Batch</h1>
            <p className="text-xs text-muted-foreground">{listQuery.data?.name || "Loading..."}</p>
          </div>
          {demoMode && (
            <Badge variant="outline" className="text-[10px] bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
              Demo Mode
            </Badge>
          )}
        </div>

        {!activeBatchId && (
          <>
            <Card className="rounded-xl mb-4">
              <CardContent className="p-4 space-y-4">
                <h2 className="font-semibold text-sm">Batch Setup</h2>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <Label className="text-xs">Batch Size</Label>
                    <Input
                      type="number"
                      min="1"
                      max="100"
                      value={batchSize}
                      onChange={e => setBatchSize(e.target.value)}
                      className="rounded-lg"
                      data-testid="input-batch-size"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Concurrency</Label>
                    <Input
                      type="number"
                      min="1"
                      max="5"
                      value={concurrency}
                      onChange={e => setConcurrency(e.target.value)}
                      className="rounded-lg"
                      data-testid="input-concurrency"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Cooldown (hr)</Label>
                    <Input
                      type="number"
                      min="1"
                      max="720"
                      value={cooldown}
                      onChange={e => setCooldown(e.target.value)}
                      className="rounded-lg"
                      data-testid="input-cooldown"
                    />
                  </div>
                </div>

                <div className="text-xs text-muted-foreground space-y-1">
                  <p>Callable leads: <span className="font-semibold text-foreground">{stats.callable || 0}</span></p>
                  <p>Excluded: DNC, invalid, not interested, wrong numbers, recently called</p>
                  <p>Max attempts per lead: 3</p>
                </div>
              </CardContent>
            </Card>

            <Button
              size="lg"
              className="w-full h-14 rounded-xl text-lg"
              disabled={createAndStartMutation.isPending || (stats.callable || 0) === 0}
              onClick={() => createAndStartMutation.mutate()}
              data-testid="button-start-dialing"
            >
              {createAndStartMutation.isPending ? (
                <Loader2 className="w-5 h-5 animate-spin mr-2" />
              ) : (
                <Phone className="w-5 h-5 mr-2" />
              )}
              Start Dialing
            </Button>
          </>
        )}

        {activeBatchId && batch && (
          <>
            <Card className="rounded-xl mb-4">
              <CardContent className="p-4">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className={`text-xs ${
                      isRunning ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 animate-pulse" :
                      isPaused ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400" :
                      "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400"
                    }`}>
                      {batch.status}
                    </Badge>
                    {batch.live?.inFlight ? (
                      <span className="text-xs text-muted-foreground">{batch.live.inFlight} in-flight</span>
                    ) : null}
                  </div>
                  <span className="text-sm font-mono font-bold" data-testid="text-progress">
                    {attempted}/{total}
                  </span>
                </div>

                <div className="w-full bg-accent rounded-full h-3 mb-2">
                  <div
                    className="bg-primary h-3 rounded-full transition-all duration-300"
                    style={{ width: `${progress}%` }}
                    data-testid="progress-bar"
                  />
                </div>
                <p className="text-xs text-muted-foreground text-right">{progress}% complete</p>
              </CardContent>
            </Card>

            <div className="flex gap-3 mb-4">
              {isRunning && (
                <>
                  <Button
                    size="lg"
                    variant="outline"
                    className="flex-1 h-12 rounded-xl"
                    onClick={() => pauseMutation.mutate()}
                    disabled={pauseMutation.isPending}
                    data-testid="button-pause"
                  >
                    <Pause className="w-5 h-5 mr-2" />
                    Pause
                  </Button>
                  <Button
                    size="lg"
                    variant="destructive"
                    className="flex-1 h-12 rounded-xl"
                    onClick={() => stopMutation.mutate()}
                    disabled={stopMutation.isPending}
                    data-testid="button-stop"
                  >
                    <Square className="w-5 h-5 mr-2" />
                    Stop
                  </Button>
                </>
              )}
              {isPaused && (
                <>
                  <Button
                    size="lg"
                    className="flex-1 h-12 rounded-xl"
                    onClick={() => resumeMutation.mutate()}
                    disabled={resumeMutation.isPending}
                    data-testid="button-resume"
                  >
                    <Play className="w-5 h-5 mr-2" />
                    Resume
                  </Button>
                  <Button
                    size="lg"
                    variant="destructive"
                    className="flex-1 h-12 rounded-xl"
                    onClick={() => stopMutation.mutate()}
                    disabled={stopMutation.isPending}
                    data-testid="button-stop-paused"
                  >
                    <Square className="w-5 h-5 mr-2" />
                    Stop
                  </Button>
                </>
              )}
              {isCompleted && (
                <Button
                  size="lg"
                  variant="outline"
                  className="flex-1 h-12 rounded-xl"
                  onClick={() => { setActiveBatchId(null); }}
                  data-testid="button-new-batch"
                >
                  <Zap className="w-5 h-5 mr-2" />
                  New Batch
                </Button>
              )}
            </div>

            {isCompleted && (
              <Card className="rounded-xl mb-4">
                <CardContent className="p-4">
                  <h3 className="font-semibold text-sm mb-3">Summary</h3>
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div>
                      <p className="text-xl font-bold text-emerald-600">{batch.connected || 0}</p>
                      <p className="text-[10px] text-muted-foreground">Connected</p>
                    </div>
                    <div>
                      <p className="text-xl font-bold text-gray-500">{summary.no_answer || 0}</p>
                      <p className="text-[10px] text-muted-foreground">No Answer</p>
                    </div>
                    <div>
                      <p className="text-xl font-bold text-purple-600">{summary.voicemail || 0}</p>
                      <p className="text-[10px] text-muted-foreground">Voicemail</p>
                    </div>
                  </div>
                  <div className="mt-3">
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full rounded-lg"
                      onClick={() => setLocation(`/lists/${listId}/leads`)}
                      data-testid="button-review-leads"
                    >
                      Review Leads
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {batch?.live?.logs && batch.live.logs.length > 0 && (
              <Card className="rounded-xl">
                <CardContent className="p-4">
                  <h3 className="font-semibold text-sm mb-2">Live Log</h3>
                  <div className="space-y-1.5 max-h-64 overflow-y-auto">
                    {[...batch.live.logs].reverse().map((log, i) => (
                      <div key={i} className="flex items-center gap-2 text-xs">
                        {outcomeIcon(log.status)}
                        <span className="font-medium truncate flex-1">{log.leadName}</span>
                        <Badge variant="outline" className="text-[9px] px-1 py-0">{log.status}</Badge>
                        <span className="text-muted-foreground text-[10px] shrink-0">
                          {new Date(log.time).toLocaleTimeString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}
          </>
        )}
      </div>
    </div>
  );
}
