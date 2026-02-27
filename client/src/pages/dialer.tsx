import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Link } from "wouter";
import {
  Phone, PhoneCall, PhoneOff, Loader2, ArrowLeft, CheckCircle2,
  XCircle, Clock, User, FileText, Mic, Activity, Settings2,
  ChevronDown, MapPin
} from "lucide-react";

interface CallState {
  callId: string;
  attemptId: number;
  leadId: number;
  status: string;
  phone: string;
  name: string;
}

interface CallStatusResponse {
  ok: boolean;
  call: {
    id: number;
    vapi_call_id: string;
    status: string;
    disposition: string | null;
    started_at: string | null;
    ended_at: string | null;
    duration_sec: number | null;
    transcript: string | null;
    recording_url: string | null;
    analysis_json: string | null;
    outcome_code: string | null;
    lead_name: string;
    lead_status: string;
  };
}

function statusBadge(status: string) {
  const colors: Record<string, string> = {
    initiated: "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200",
    queued: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    ringing: "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200",
    "in-progress": "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200",
    calling: "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200",
    connected: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200",
    ended: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    failed: "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200",
    booked_meeting: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200",
    no_answer: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    voicemail: "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200",
    busy: "bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200",
    do_not_call: "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200",
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${colors[status] || "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"}`} data-testid={`badge-status-${status}`}>
      {status.replace(/_/g, " ")}
    </span>
  );
}

export default function DialerPage() {
  const { toast } = useToast();
  const [phone, setPhone] = useState("");
  const [contactName, setContactName] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [listName, setListName] = useState("Quick Dialer");
  const [territory, setTerritory] = useState("");
  const [owner, setOwner] = useState("");
  const [industry, setIndustry] = useState("");
  const [city, setCity] = useState("");
  const [county, setCounty] = useState("");
  const [state, setState] = useState("");
  const [zip, setZip] = useState("");
  const [notes, setNotes] = useState("");
  const [activeCall, setActiveCall] = useState<CallState | null>(null);
  const [callHistory, setCallHistory] = useState<CallState[]>([]);

  const configQuery = useQuery<{ demo_mode: boolean; has_api_key: boolean; has_assistant_id: boolean; has_caller_id: boolean }>({
    queryKey: ["/api/vapi/config"],
  });

  const callStatusQuery = useQuery<CallStatusResponse>({
    queryKey: ["/api/vapi/call_status", activeCall?.callId],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/vapi/call_status?call_id=${activeCall?.callId}`);
      if (!res.ok) throw new Error("Failed to fetch call status");
      return res.json();
    },
    enabled: !!activeCall?.callId,
    refetchInterval: activeCall ? 2000 : false,
  });

  const callStatus = callStatusQuery.data?.call;

  const isTerminal = callStatus && ["connected", "ended", "failed", "no_answer", "voicemail",
    "busy", "do_not_call", "booked_meeting", "follow_up", "callback",
    "left_voicemail", "not_interested", "wrong_number"].includes(callStatus.status);

  const dialMutation = useMutation({
    mutationFn: async (data: {
      phone: string; business_name: string; list_name: string;
      territory: string; owner: string; industry: string;
      city: string; county: string; state: string; zip: string; notes: string;
    }) => {
      const res = await apiRequest("POST", "/api/dial", data);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || json.message || "Dial failed");
      return json;
    },
    onSuccess: (data) => {
      const newCall: CallState = {
        callId: data.call_id,
        attemptId: data.attempt_id,
        leadId: data.lead_id,
        status: "initiated",
        phone,
        name: contactName || phone,
      };
      setActiveCall(newCall);
      toast({ title: "Call initiated", description: `Calling ${contactName || phone}...` });
    },
    onError: (err: Error) => {
      toast({ title: "Call failed", description: err.message, variant: "destructive" });
    },
  });

  function handleCall() {
    if (!phone.trim()) {
      toast({ title: "Phone required", description: "Enter a phone number to call.", variant: "destructive" });
      return;
    }
    dialMutation.mutate({
      phone: phone.trim(),
      business_name: contactName.trim(),
      list_name: listName.trim() || "Quick Dialer",
      territory: territory.trim(),
      owner: owner.trim(),
      industry: industry.trim(),
      city: city.trim(),
      county: county.trim(),
      state: state.trim(),
      zip: zip.trim(),
      notes: notes.trim(),
    });
  }

  function handleEndCall() {
    if (activeCall) {
      setCallHistory(prev => [{ ...activeCall, status: callStatus?.status || "ended" }, ...prev]);
    }
    setActiveCall(null);
  }

  function handleNewCall() {
    if (activeCall) {
      setCallHistory(prev => [{ ...activeCall, status: callStatus?.status || "ended" }, ...prev]);
    }
    setActiveCall(null);
    setPhone("");
    setContactName("");
  }

  const config = configQuery.data;
  const missingConfig = config && (!config.has_api_key || !config.has_assistant_id || !config.has_caller_id);

  let parsedAnalysis: { summary?: string; structuredData?: any } | null = null;
  if (callStatus?.analysis_json) {
    try { parsedAnalysis = JSON.parse(callStatus.analysis_json); } catch {}
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-3xl mx-auto px-4 py-8 sm:py-12">
        <div className="mb-6">
          <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors" data-testid="link-back-home">
            <ArrowLeft className="w-4 h-4" />
            Back to Home
          </Link>
        </div>

        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary/10 mb-3">
            <PhoneCall className="w-6 h-6 text-primary" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mb-1.5" data-testid="text-dialer-title">
            Quick Dialer
          </h1>
          <p className="text-muted-foreground text-sm max-w-md mx-auto">
            Enter a phone number to test your VAPI assistant. Calls go through your configured outbound line.
          </p>
        </div>

        {configQuery.isLoading && (
          <div className="flex justify-center mb-6">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" />
              Checking VAPI configuration...
            </div>
          </div>
        )}

        {configQuery.isError && (
          <Card className="mb-6 border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950">
            <CardContent className="pt-6">
              <div className="flex items-center gap-2 text-sm text-red-700 dark:text-red-300">
                <XCircle className="w-4 h-4" />
                Failed to check VAPI configuration. The app may still work.
              </div>
            </CardContent>
          </Card>
        )}

        {missingConfig && (
          <Card className="mb-6 border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950">
            <CardContent className="pt-6">
              <div className="flex items-start gap-3">
                <Settings2 className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-amber-800 dark:text-amber-200 mb-1">VAPI Configuration Incomplete</p>
                  <ul className="text-xs text-amber-700 dark:text-amber-300 space-y-0.5">
                    {!config?.has_api_key && <li>Missing: VAPI_API_KEY</li>}
                    {!config?.has_assistant_id && <li>Missing: VAPI_ASSISTANT_ID</li>}
                    {!config?.has_caller_id && <li>Missing: OUTBOUND_CALLER_ID</li>}
                  </ul>
                  <a href="/api/vapi/list_ids" target="_blank" className="text-xs text-amber-600 underline mt-1 inline-block" data-testid="link-vapi-ids">
                    View available IDs
                  </a>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {config && !missingConfig && (
          <div className="flex items-center justify-center gap-2 mb-6">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            <span className="text-sm text-emerald-600 dark:text-emerald-400" data-testid="text-vapi-ready">
              VAPI connected — ready to call
            </span>
          </div>
        )}

        {!activeCall ? (
          <Card className="mb-6">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Phone className="w-5 h-5" />
                Make a Call
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="phone" className="text-sm font-medium">Phone Number</Label>
                  <Input
                    id="phone"
                    type="tel"
                    placeholder="+1 (619) 555-1234"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="mt-1"
                    data-testid="input-phone"
                  />
                </div>
                <div>
                  <Label htmlFor="name" className="text-sm font-medium">Business / Contact Name</Label>
                  <Input
                    id="name"
                    placeholder="e.g. John Smith"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="mt-1"
                    data-testid="input-contact-name"
                  />
                </div>
              </div>

              <button
                type="button"
                className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
                onClick={() => setShowAdvanced(!showAdvanced)}
                data-testid="button-toggle-advanced"
              >
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAdvanced ? "rotate-180" : ""}`} />
                {showAdvanced ? "Hide" : "Show"} advanced fields
              </button>

              {showAdvanced && (
                <div className="space-y-3 p-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 dark:bg-slate-900/50 dark:border-slate-700">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label className="text-xs text-muted-foreground">List Name</Label>
                      <Input
                        value={listName}
                        onChange={(e) => setListName(e.target.value)}
                        placeholder="Quick Dialer"
                        className="mt-1"
                        data-testid="input-list-name"
                      />
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">Industry</Label>
                      <Select value={industry} onValueChange={setIndustry}>
                        <SelectTrigger className="mt-1" data-testid="select-industry">
                          <SelectValue placeholder="Select..." />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Electricians">Electricians</SelectItem>
                          <SelectItem value="Plumbers">Plumbers</SelectItem>
                          <SelectItem value="Roofers">Roofers</SelectItem>
                          <SelectItem value="HVAC">HVAC</SelectItem>
                          <SelectItem value="General Contractors">General Contractors</SelectItem>
                          <SelectItem value="Other">Other</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label className="text-xs text-muted-foreground">Territory</Label>
                      <Input
                        value={territory}
                        onChange={(e) => setTerritory(e.target.value)}
                        placeholder="e.g. SoCal"
                        className="mt-1"
                        data-testid="input-territory"
                      />
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">Owner / Rep</Label>
                      <Input
                        value={owner}
                        onChange={(e) => setOwner(e.target.value)}
                        placeholder="e.g. Gabe"
                        className="mt-1"
                        data-testid="input-owner"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1">
                    <MapPin className="w-3.5 h-3.5" />
                    Location
                  </div>
                  <div className="grid grid-cols-4 gap-3">
                    <div>
                      <Label className="text-xs text-muted-foreground">City</Label>
                      <Input
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="Vista"
                        className="mt-1"
                        data-testid="input-city"
                      />
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">County</Label>
                      <Input
                        value={county}
                        onChange={(e) => setCounty(e.target.value)}
                        placeholder="San Diego"
                        className="mt-1"
                        data-testid="input-county"
                      />
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">State</Label>
                      <Input
                        value={state}
                        onChange={(e) => setState(e.target.value)}
                        placeholder="CA"
                        maxLength={2}
                        className="mt-1"
                        data-testid="input-state"
                      />
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">ZIP</Label>
                      <Input
                        value={zip}
                        onChange={(e) => setZip(e.target.value)}
                        placeholder="92081"
                        maxLength={10}
                        className="mt-1"
                        data-testid="input-zip"
                      />
                    </div>
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Notes</Label>
                    <Input
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Optional call notes..."
                      className="mt-1"
                      data-testid="input-notes"
                    />
                  </div>
                </div>
              )}

              <Button
                onClick={handleCall}
                disabled={dialMutation.isPending || !phone.trim()}
                className="w-full"
                size="lg"
                data-testid="button-call"
              >
                {dialMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Initiating Call...
                  </>
                ) : (
                  <>
                    <PhoneCall className="w-4 h-4 mr-2" />
                    Call Now
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card className="mb-6 border-2 border-primary/20">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Activity className="w-5 h-5 text-primary animate-pulse" />
                  Active Call
                </CardTitle>
                {callStatus && statusBadge(callStatus.status)}
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-4 p-4 rounded-lg bg-muted/50">
                <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                  <User className="w-5 h-5 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate" data-testid="text-call-name">{activeCall.name}</p>
                  <p className="text-sm text-muted-foreground" data-testid="text-call-phone">{activeCall.phone}</p>
                </div>
                {callStatus?.duration_sec != null && callStatus.duration_sec > 0 && (
                  <div className="flex items-center gap-1 text-sm text-muted-foreground">
                    <Clock className="w-4 h-4" />
                    <span data-testid="text-call-duration">{callStatus.duration_sec}s</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="p-3 rounded-lg bg-muted/30">
                  <p className="text-muted-foreground text-xs mb-0.5">Call ID</p>
                  <p className="font-mono text-xs truncate" data-testid="text-call-id">{activeCall.callId}</p>
                </div>
                <div className="p-3 rounded-lg bg-muted/30">
                  <p className="text-muted-foreground text-xs mb-0.5">Outcome</p>
                  <p className="font-medium" data-testid="text-call-outcome">
                    {callStatus?.outcome_code || callStatus?.status || "waiting..."}
                  </p>
                </div>
              </div>

              {callStatus?.transcript && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-sm font-medium">
                    <FileText className="w-4 h-4" />
                    Transcript
                  </div>
                  <div className="p-3 rounded-lg bg-muted/30 max-h-48 overflow-y-auto">
                    <p className="text-sm whitespace-pre-wrap" data-testid="text-transcript">
                      {callStatus.transcript}
                    </p>
                  </div>
                </div>
              )}

              {parsedAnalysis?.summary && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-sm font-medium">
                    <Mic className="w-4 h-4" />
                    Summary
                  </div>
                  <div className="p-3 rounded-lg bg-muted/30">
                    <p className="text-sm" data-testid="text-summary">{parsedAnalysis.summary}</p>
                  </div>
                </div>
              )}

              {callStatus?.recording_url && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-sm font-medium">
                    <Mic className="w-4 h-4" />
                    Recording
                  </div>
                  <audio controls src={callStatus.recording_url} className="w-full" data-testid="audio-recording" />
                </div>
              )}

              <div className="flex gap-3 pt-2">
                {isTerminal ? (
                  <Button onClick={handleNewCall} className="flex-1" data-testid="button-new-call">
                    <Phone className="w-4 h-4 mr-2" />
                    New Call
                  </Button>
                ) : (
                  <Button onClick={handleEndCall} variant="destructive" className="flex-1" data-testid="button-end-call">
                    <PhoneOff className="w-4 h-4 mr-2" />
                    Dismiss
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {callHistory.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Clock className="w-5 h-5" />
                Recent Calls ({callHistory.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                {callHistory.map((call, idx) => (
                  <div key={idx} className="flex items-center gap-3 p-3 rounded-lg bg-muted/30" data-testid={`call-history-${idx}`}>
                    <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center shrink-0">
                      <User className="w-4 h-4 text-muted-foreground" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{call.name}</p>
                      <p className="text-xs text-muted-foreground">{call.phone}</p>
                    </div>
                    {statusBadge(call.status)}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
