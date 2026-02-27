import { useState, useEffect, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useLocation, useParams } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  ChevronLeft, Search, Phone, PhoneOff, Users, CheckCircle2,
  MessageSquare, Download, Loader2, XCircle, Clock, Zap,
  StickyNote, PhoneCall, Ban, Calendar, User, Star,
  MapPin, Lightbulb, Play, FileText, ArrowRight,
} from "lucide-react";
import type { CrmLead, ScrapeList, CallAttempt } from "@shared/schema";

type ListWithCount = ScrapeList & { lead_count: number };

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: any }> = {
  new: { label: "New", color: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400", icon: Zap },
  queued: { label: "Queued", color: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400", icon: Clock },
  dialing: { label: "Dialing", color: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400", icon: PhoneCall },
  calling: { label: "Calling", color: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400", icon: PhoneCall },
  connected: { label: "Connected", color: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400", icon: CheckCircle2 },
  no_answer: { label: "No Answer", color: "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400", icon: PhoneOff },
  left_voicemail: { label: "Left VM", color: "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400", icon: MessageSquare },
  voicemail: { label: "Voicemail", color: "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400", icon: MessageSquare },
  busy: { label: "Busy", color: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400", icon: Phone },
  failed: { label: "Failed", color: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400", icon: XCircle },
  callback: { label: "Callback", color: "bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400", icon: Clock },
  follow_up: { label: "Follow Up", color: "bg-teal-100 text-teal-700 dark:bg-teal-900/30 dark:text-teal-400", icon: Calendar },
  booked_meeting: { label: "Meeting", color: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400", icon: Star },
  not_interested: { label: "Not Interested", color: "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-500", icon: Ban },
  do_not_call: { label: "DNC", color: "bg-red-200 text-red-800 dark:bg-red-900/40 dark:text-red-400", icon: Ban },
  disqualified: { label: "Disqualified", color: "bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-400", icon: XCircle },
  wrong_number: { label: "Wrong #", color: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400", icon: XCircle },
  invalid_phone: { label: "Invalid", color: "bg-gray-100 text-gray-400 dark:bg-gray-800 dark:text-gray-500", icon: XCircle },
};

const PIPELINE_STAGES = [
  { value: "new", label: "New", color: "bg-blue-500" },
  { value: "contacted", label: "Contacted", color: "bg-sky-500" },
  { value: "interested", label: "Interested", color: "bg-emerald-500" },
  { value: "demo_booked", label: "Demo Booked", color: "bg-green-500" },
  { value: "follow_up", label: "Follow Up", color: "bg-teal-500" },
  { value: "not_interested", label: "Not Interested", color: "bg-gray-500" },
  { value: "dnc", label: "DNC", color: "bg-red-500" },
  { value: "closed_won", label: "Closed Won", color: "bg-purple-500" },
  { value: "closed_lost", label: "Closed Lost", color: "bg-gray-600" },
];

const FILTER_CHIPS = [
  { key: "all", label: "All" },
  { key: "callable", label: "Callable" },
  { key: "new", label: "New" },
  { key: "connected", label: "Connected" },
  { key: "booked_meeting", label: "Meeting" },
  { key: "follow_up", label: "Follow Up" },
  { key: "callback", label: "Callback" },
  { key: "do_not_call", label: "DNC" },
  { key: "invalid_phone", label: "Invalid" },
];

const STATUS_UPDATE_OPTIONS = [
  { value: "new", label: "New" },
  { value: "queued", label: "Queued" },
  { value: "connected", label: "Connected" },
  { value: "no_answer", label: "No Answer" },
  { value: "left_voicemail", label: "Left Voicemail" },
  { value: "follow_up", label: "Follow Up" },
  { value: "booked_meeting", label: "Booked Meeting" },
  { value: "callback", label: "Callback" },
  { value: "not_interested", label: "Not Interested" },
  { value: "disqualified", label: "Disqualified" },
  { value: "do_not_call", label: "Do Not Call" },
];

function StatusBadge({ status }: { status: string }) {
  const config = STATUS_CONFIG[status] || STATUS_CONFIG.new;
  return (
    <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${config.color}`}>
      {config.label}
    </Badge>
  );
}

function PipelinePill({ stage }: { stage: string }) {
  const config = PIPELINE_STAGES.find(s => s.value === stage) || PIPELINE_STAGES[0];
  return (
    <Badge className={`${config.color} text-white text-[10px] px-2 py-0.5`}>
      {config.label}
    </Badge>
  );
}

function EnrichBadge({ status }: { status: string }) {
  if (!status || status === "none") return null;
  const colors: Record<string, string> = {
    partial: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400",
    enriched: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
    failed: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  };
  return (
    <Badge variant="outline" className={`text-[10px] px-1 py-0 ${colors[status] || ""}`}>
      {status}
    </Badge>
  );
}

interface TimelineData {
  ok: boolean;
  lead: CrmLead;
  calls: CallAttempt[];
  next_best_action: { action: string; reason: string; confidence: number };
}

function LeadDrawer({
  lead,
  open,
  onOpenChange,
  listId,
}: {
  lead: CrmLead | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  listId: number;
}) {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("info");
  const [noteText, setNoteText] = useState("");
  const [ownerText, setOwnerText] = useState("");
  const [statusUpdate, setStatusUpdate] = useState("");
  const [stageUpdate, setStageUpdate] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [meetingLink, setMeetingLink] = useState("");
  const [meetingNotes, setMeetingNotes] = useState("");
  const [newNote, setNewNote] = useState("");

  useEffect(() => {
    if (lead) {
      setNoteText(lead.notes || "");
      setOwnerText(lead.owner || "");
      setStatusUpdate(lead.lead_status || "new");
      setStageUpdate(lead.pipeline_stage || "new");
      setFollowUpDate(lead.next_followup_at ? new Date(lead.next_followup_at).toISOString().slice(0, 16) : "");
      setMeetingLink(lead.meeting_link || "");
      setMeetingNotes(lead.meeting_notes || "");
      setNewNote("");
    }
  }, [lead]);

  const timelineQuery = useQuery<TimelineData>({
    queryKey: ["/api/crm-leads", lead?.id, "timeline"],
    queryFn: async () => {
      if (!lead) throw new Error("No lead selected");
      const res = await fetch(`/api/crm-leads/${lead.id}/timeline`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load timeline");
      return res.json();
    },
    enabled: !!lead && open,
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: any }) => {
      const res = await apiRequest("PATCH", `/api/crm-leads/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/lists", listId] });
      queryClient.invalidateQueries({ queryKey: ["/api/crm-leads", lead?.id] });
      toast({ title: "Lead updated" });
    },
  });

  const stageMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: any }) => {
      const res = await apiRequest("POST", `/api/crm-leads/${id}/stage`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/lists", listId] });
      queryClient.invalidateQueries({ queryKey: ["/api/crm-leads", lead?.id] });
      queryClient.invalidateQueries({ queryKey: ["/api/crm-leads", lead?.id, "timeline"] });
      toast({ title: "Pipeline stage updated" });
    },
  });

  const noteMutation = useMutation({
    mutationFn: async ({ id, note }: { id: number; note: string }) => {
      const res = await apiRequest("POST", `/api/crm-leads/${id}/note`, { note });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/crm-leads", lead?.id] });
      queryClient.invalidateQueries({ queryKey: ["/api/crm-leads", lead?.id, "timeline"] });
      toast({ title: "Note added" });
      setNewNote("");
    },
  });

  const callMutation = useMutation({
    mutationFn: async (leadId: number) => {
      const res = await apiRequest("POST", "/api/vapi/call", { lead_id: leadId });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/lists", listId] });
      queryClient.invalidateQueries({ queryKey: ["/api/crm-leads", lead?.id] });
      toast({ title: data.demo ? "Demo call initiated" : "Call initiated" });
    },
    onError: (err: Error) => {
      toast({ title: "Call failed", description: err.message, variant: "destructive" });
    },
  });

  const dncMutation = useMutation({
    mutationFn: async (leadId: number) => {
      await apiRequest("POST", `/api/crm-leads/${leadId}/dnc`, { reason: "Manually marked" });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/lists", listId] });
      toast({ title: "Added to DNC" });
      onOpenChange(false);
    },
  });

  const saveChanges = () => {
    if (!lead) return;
    const data: any = { notes: noteText };
    if (ownerText !== (lead.owner || "")) data.owner = ownerText || null;
    if (statusUpdate && statusUpdate !== lead.lead_status) data.lead_status = statusUpdate;
    if (followUpDate) {
      data.next_followup_at = new Date(followUpDate).toISOString();
    } else if (lead.next_followup_at && !followUpDate) {
      data.next_followup_at = null;
    }
    updateMutation.mutate({ id: lead.id, data });
  };

  const saveStage = () => {
    if (!lead || stageUpdate === (lead.pipeline_stage || "new")) return;
    const data: any = { pipeline_stage: stageUpdate };
    if (followUpDate) data.next_follow_up_at = new Date(followUpDate).toISOString();
    if (stageUpdate === "demo_booked") {
      if (meetingLink) data.meeting_link = meetingLink;
      if (meetingNotes) data.meeting_notes = meetingNotes;
      data.meeting_booked_at = new Date().toISOString();
    }
    stageMutation.mutate({ id: lead.id, data });
  };

  const timeline = timelineQuery.data;
  const nba = timeline?.next_best_action;

  if (!lead) return null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-2xl max-h-[90vh] overflow-y-auto">
        <div className="pb-6">
          <SheetHeader className="mb-3">
            <SheetTitle className="text-left text-lg flex items-center gap-2" data-testid="text-lead-detail-name">
              {lead.business_name || "Unknown"}
              <PipelinePill stage={lead.pipeline_stage || "new"} />
            </SheetTitle>
          </SheetHeader>

          <div className="space-y-2 mb-4">
            <div className="flex items-center gap-2 text-sm">
              <Phone className="w-4 h-4 text-muted-foreground" />
              <span className="font-mono">{lead.phone_e164 || lead.phone_raw || "---"}</span>
              <StatusBadge status={lead.lead_status || "new"} />
              <EnrichBadge status={lead.enrichment_status || ""} />
            </div>
            {(lead.city || lead.state || lead.territory) && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <MapPin className="w-3 h-3" />
                <span>
                  {[lead.city, lead.state, lead.zip].filter(Boolean).join(", ")}
                  {lead.territory && ` | ${lead.territory}`}
                  {lead.county && ` (${lead.county})`}
                </span>
              </div>
            )}
            {lead.category && (
              <p className="text-xs text-muted-foreground">Industry: {lead.category}</p>
            )}
          </div>

          {nba && (
            <div className="mb-4 p-3 rounded-xl border bg-accent/50 flex items-start gap-2" data-testid="nba-card">
              <Lightbulb className="w-4 h-4 text-yellow-500 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-semibold capitalize">{nba.action.replace(/_/g, " ")}</p>
                <p className="text-xs text-muted-foreground">{nba.reason}</p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 mb-4">
            <Button
              size="lg"
              className="h-12 rounded-xl"
              disabled={!lead.phone_e164 || lead.lead_status === "do_not_call" || callMutation.isPending}
              onClick={() => callMutation.mutate(lead.id)}
              data-testid="button-call-now"
            >
              {callMutation.isPending ? <Loader2 className="w-5 h-5 animate-spin mr-2" /> : <PhoneCall className="w-5 h-5 mr-2" />}
              Call Now
            </Button>
            <Button
              variant="destructive"
              size="lg"
              className="h-12 rounded-xl"
              disabled={lead.lead_status === "do_not_call" || dncMutation.isPending}
              onClick={() => dncMutation.mutate(lead.id)}
              data-testid="button-mark-dnc"
            >
              <Ban className="w-5 h-5 mr-2" />
              Mark DNC
            </Button>
          </div>

          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="w-full mb-3">
              <TabsTrigger value="info" className="flex-1" data-testid="tab-info">Details</TabsTrigger>
              <TabsTrigger value="timeline" className="flex-1" data-testid="tab-timeline">Timeline</TabsTrigger>
              <TabsTrigger value="notes" className="flex-1" data-testid="tab-notes">Notes</TabsTrigger>
            </TabsList>

            <TabsContent value="info">
              <div className="space-y-3">
                <div>
                  <Label className="text-xs">Pipeline Stage</Label>
                  <div className="flex gap-2">
                    <Select value={stageUpdate} onValueChange={setStageUpdate}>
                      <SelectTrigger className="rounded-lg h-9 flex-1" data-testid="select-pipeline-stage">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PIPELINE_STAGES.map(s => (
                          <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      size="sm"
                      className="h-9 rounded-lg"
                      disabled={stageUpdate === (lead.pipeline_stage || "new") || stageMutation.isPending}
                      onClick={saveStage}
                      data-testid="button-save-stage"
                    >
                      {stageMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
                    </Button>
                  </div>
                </div>

                {stageUpdate === "demo_booked" && (
                  <div className="space-y-2 p-3 rounded-lg border bg-green-50 dark:bg-green-900/10">
                    <Label className="text-xs">Meeting Link</Label>
                    <Input value={meetingLink} onChange={e => setMeetingLink(e.target.value)} placeholder="https://..." className="h-8 rounded-lg" data-testid="input-meeting-link" />
                    <Label className="text-xs">Meeting Notes</Label>
                    <Input value={meetingNotes} onChange={e => setMeetingNotes(e.target.value)} placeholder="Agenda..." className="h-8 rounded-lg" data-testid="input-meeting-notes" />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs">Dial Status</Label>
                    <Select value={statusUpdate} onValueChange={setStatusUpdate}>
                      <SelectTrigger className="rounded-lg h-9" data-testid="select-status">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {STATUS_UPDATE_OPTIONS.map(opt => (
                          <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs">Owner</Label>
                    <Input value={ownerText} onChange={e => setOwnerText(e.target.value)} placeholder="Assign..." className="rounded-lg h-9" data-testid="input-owner" />
                  </div>
                </div>

                <div>
                  <Label className="text-xs">Follow-up Date</Label>
                  <Input type="datetime-local" value={followUpDate} onChange={e => setFollowUpDate(e.target.value)} className="rounded-lg h-9" data-testid="input-followup" />
                </div>

                <Textarea value={noteText} onChange={e => setNoteText(e.target.value)} placeholder="Notes..." rows={2} className="rounded-lg" data-testid="textarea-notes" />

                <Button variant="outline" size="sm" className="rounded-lg w-full" onClick={saveChanges} disabled={updateMutation.isPending} data-testid="button-save-changes">
                  {updateMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <StickyNote className="w-3.5 h-3.5 mr-1.5" />}
                  Save Changes
                </Button>

                <div className="flex gap-4 text-xs text-muted-foreground pt-2">
                  <span>Attempts: {lead.call_attempts}</span>
                  {lead.last_call_at && <span>Last: {new Date(lead.last_call_at).toLocaleDateString()}</span>}
                  {lead.next_followup_at && <span>Follow-up: {new Date(lead.next_followup_at).toLocaleDateString()}</span>}
                </div>
                {lead.website && (
                  <a href={lead.website} target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline">{lead.website}</a>
                )}
              </div>
            </TabsContent>

            <TabsContent value="timeline">
              {timelineQuery.isLoading && (
                <div className="space-y-2">
                  {[1, 2, 3].map(i => <Skeleton key={i} className="h-14 rounded-lg" />)}
                </div>
              )}
              {timelineQuery.isError && (
                <p className="text-sm text-destructive text-center py-6" data-testid="timeline-error">Failed to load timeline</p>
              )}
              {timeline && timeline.calls.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-6">No call history yet</p>
              )}
              <div className="space-y-2">
                {timeline?.calls.map((call: CallAttempt) => (
                  <div key={call.id} className="p-3 rounded-lg border bg-card" data-testid={`call-entry-${call.id}`}>
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-2">
                        {call.disposition === "note" ? (
                          <FileText className="w-3.5 h-3.5 text-muted-foreground" />
                        ) : (
                          <PhoneCall className="w-3.5 h-3.5 text-muted-foreground" />
                        )}
                        <StatusBadge status={call.status || "unknown"} />
                        {call.disposition && call.disposition !== "note" && (
                          <span className="text-[10px] text-muted-foreground">{call.disposition}</span>
                        )}
                      </div>
                      <span className="text-[10px] text-muted-foreground">
                        {call.started_at ? new Date(call.started_at).toLocaleString() : "---"}
                      </span>
                    </div>
                    {call.duration_sec != null && call.duration_sec > 0 && (
                      <p className="text-xs text-muted-foreground">Duration: {call.duration_sec}s</p>
                    )}
                    {call.notes && <p className="text-xs mt-1">{call.notes}</p>}
                    {call.transcript && (
                      <details className="mt-1">
                        <summary className="text-[10px] text-primary cursor-pointer">Transcript</summary>
                        <p className="text-xs mt-1 whitespace-pre-wrap max-h-40 overflow-y-auto">{call.transcript}</p>
                      </details>
                    )}
                    {call.recording_url && (
                      <a href={call.recording_url} target="_blank" rel="noopener noreferrer" className="text-[10px] text-primary underline mt-1 block">
                        Recording
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </TabsContent>

            <TabsContent value="notes">
              <div className="space-y-3">
                <div className="flex gap-2">
                  <Textarea
                    value={newNote}
                    onChange={e => setNewNote(e.target.value)}
                    placeholder="Add a note..."
                    rows={2}
                    className="rounded-lg flex-1"
                    data-testid="textarea-new-note"
                  />
                  <Button
                    size="sm"
                    className="h-auto rounded-lg"
                    disabled={!newNote.trim() || noteMutation.isPending}
                    onClick={() => noteMutation.mutate({ id: lead.id, note: newNote.trim() })}
                    data-testid="button-add-note"
                  >
                    {noteMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <StickyNote className="w-4 h-4" />}
                  </Button>
                </div>
                {timeline?.calls.filter((c: CallAttempt) => c.disposition === "note" || c.notes).map((call: CallAttempt) => (
                  <div key={call.id} className="p-2 rounded-lg border bg-card text-xs" data-testid={`note-entry-${call.id}`}>
                    <p className="font-medium">{call.notes}</p>
                    <p className="text-[10px] text-muted-foreground mt-1">
                      {call.started_at ? new Date(call.started_at).toLocaleString() : ""}
                    </p>
                  </div>
                ))}
                {timeline && timeline.calls.filter((c: CallAttempt) => c.disposition === "note" || c.notes).length === 0 && (
                  <p className="text-sm text-muted-foreground text-center py-4">No notes yet</p>
                )}
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export default function CrmLeadsPage() {
  const params = useParams<{ id: string }>();
  const listId = parseInt(params.id || "0", 10);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeSearch, setActiveSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedLead, setSelectedLead] = useState<CrmLead | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const listQuery = useQuery<ListWithCount>({
    queryKey: ["/api/lists", listId],
  });

  const statsQuery = useQuery<Record<string, number>>({
    queryKey: ["/api/lists", listId, "stats"],
  });

  const leadsQuery = useQuery<CrmLead[]>({
    queryKey: ["/api/lists", listId, "leads", activeSearch, statusFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (activeSearch) params.set("q", activeSearch);
      if (statusFilter !== "all") params.set("status", statusFilter);
      params.set("limit", "200");
      const res = await fetch(`/api/lists/${listId}/leads?${params}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load");
      return res.json();
    },
  });

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    setActiveSearch(searchQuery);
  };

  const openLead = (lead: CrmLead) => {
    setSelectedLead(lead);
    setSheetOpen(true);
  };

  const list = listQuery.data;
  const stats = statsQuery.data || {};
  const leads = leadsQuery.data || [];

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-lg mx-auto px-4 py-4">
        <div className="flex items-center gap-2 mb-4">
          <Button variant="ghost" size="icon" onClick={() => setLocation("/lists")} data-testid="button-back-lists">
            <ChevronLeft className="w-5 h-5" />
          </Button>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-bold truncate" data-testid="text-list-heading">
              {list?.name || "Loading..."}
            </h1>
            <p className="text-xs text-muted-foreground truncate">{list?.source_url}</p>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2 mb-4">
          {[
            { label: "Total", value: stats.total || 0, color: "text-foreground" },
            { label: "Callable", value: stats.callable || 0, color: "text-blue-600 dark:text-blue-400" },
            { label: "Connected", value: stats.connected || 0, color: "text-emerald-600 dark:text-emerald-400" },
            { label: "DNC", value: stats.dnc || 0, color: "text-red-600 dark:text-red-400" },
          ].map(s => (
            <Card key={s.label} className="rounded-xl">
              <CardContent className="p-2.5 text-center">
                <p className={`text-xl font-bold ${s.color}`} data-testid={`stat-${s.label.toLowerCase()}`}>{s.value}</p>
                <p className="text-[10px] text-muted-foreground">{s.label}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        <form onSubmit={handleSearch} className="flex gap-2 mb-3">
          <Input placeholder="Search name or phone..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="rounded-lg h-10" data-testid="input-lead-search" />
          <Button type="submit" size="icon" className="h-10 w-10 rounded-lg shrink-0" data-testid="button-lead-search">
            <Search className="w-4 h-4" />
          </Button>
        </form>

        <div className="flex gap-1.5 overflow-x-auto pb-2 mb-3 no-scrollbar">
          {FILTER_CHIPS.map(chip => (
            <button
              key={chip.key}
              onClick={() => setStatusFilter(chip.key)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                statusFilter === chip.key ? "bg-primary text-primary-foreground" : "bg-accent text-accent-foreground"
              }`}
              data-testid={`filter-${chip.key}`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between mb-3">
          <Button size="lg" className="rounded-xl h-12 flex-1 mr-2 text-base" onClick={() => setLocation(`/lists/${listId}/batch`)} data-testid="button-start-batch">
            <Phone className="w-5 h-5 mr-2" />
            Start Dial Batch
          </Button>
          <Button variant="outline" size="icon" className="h-12 w-12 rounded-xl shrink-0" onClick={() => window.open(`/api/lists/${listId}/export.csv`, "_blank")} data-testid="button-export-csv">
            <Download className="w-5 h-5" />
          </Button>
        </div>

        {leadsQuery.isLoading && (
          <div className="space-y-2">
            {[1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-16 rounded-xl" />)}
          </div>
        )}

        {!leadsQuery.isLoading && leads.length === 0 && (
          <Card className="rounded-xl">
            <CardContent className="py-10 text-center">
              <Users className="w-8 h-8 mx-auto mb-2 text-muted-foreground/50" />
              <p className="text-sm text-muted-foreground">No leads found</p>
            </CardContent>
          </Card>
        )}

        <div className="space-y-1.5">
          {leads.map(lead => (
            <div
              key={lead.id}
              className="flex items-center gap-3 p-3 rounded-xl border bg-card cursor-pointer active:scale-[0.98] transition-transform"
              onClick={() => openLead(lead)}
              data-testid={`lead-row-${lead.id}`}
            >
              <div className="flex-1 min-w-0">
                <p className="font-medium text-sm truncate">{lead.business_name || "Unknown"}</p>
                <div className="flex items-center gap-2">
                  <p className="text-xs text-muted-foreground font-mono">{lead.phone_e164 || lead.phone_raw || "No phone"}</p>
                  {lead.owner && (
                    <span className="text-[10px] text-muted-foreground flex items-center gap-0.5">
                      <User className="w-2.5 h-2.5" />{lead.owner}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {lead.call_attempts! > 0 && <span className="text-[10px] text-muted-foreground">{lead.call_attempts}x</span>}
                <PipelinePill stage={lead.pipeline_stage || "new"} />
                <StatusBadge status={lead.lead_status || "new"} />
              </div>
            </div>
          ))}
        </div>

        <LeadDrawer lead={selectedLead} open={sheetOpen} onOpenChange={setSheetOpen} listId={listId} />
      </div>
    </div>
  );
}
