import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Globe,
  Search,
  Building2,
  Phone,
  Briefcase,
  Mail,
  MapPin,
  ExternalLink,
  Trash2,
  Loader2,
  CheckCircle2,
  XCircle,
  Download,
  FileJson,
  FileSpreadsheet,
  Sparkles,
  Users,
  Share2,
  Zap,
  FolderSearch,
  AlertTriangle,
} from "lucide-react";
import { Label } from "@/components/ui/label";
import {
  SiFacebook,
  SiInstagram,
  SiLinkedin,
  SiYoutube,
  SiTiktok,
} from "react-icons/si";
import { FaXTwitter } from "react-icons/fa6";
import { Link } from "wouter";
import type { Lead, DirectoryLead, DirectoryScrapeResponse, VerificationReport } from "@shared/schema";

function confidenceColor(conf: number): string {
  if (conf >= 0.7) return "text-emerald-600 dark:text-emerald-400";
  if (conf >= 0.4) return "text-amber-600 dark:text-amber-400";
  return "text-muted-foreground";
}

function confidenceBg(conf: number): string {
  if (conf >= 0.7) return "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  if (conf >= 0.4) return "bg-amber-500/10 text-amber-700 dark:text-amber-300";
  return "bg-muted text-muted-foreground";
}

function parseSocials(socialsStr: string): Record<string, string> {
  try {
    return JSON.parse(socialsStr || "{}");
  } catch {
    return {};
  }
}

const socialIconMap: Record<string, any> = {
  facebook: SiFacebook,
  instagram: SiInstagram,
  linkedin: SiLinkedin,
  twitter: FaXTwitter,
  youtube: SiYoutube,
  tiktok: SiTiktok,
};

function SocialIcons({ socials }: { socials: Record<string, string> }) {
  const entries = Object.entries(socials);
  if (entries.length === 0) return <span className="text-xs text-muted-foreground italic">None</span>;
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {entries.map(([key, url]) => {
        const Icon = socialIconMap[key];
        if (!Icon) return null;
        return (
          <Tooltip key={key}>
            <TooltipTrigger asChild>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-muted-foreground transition-colors"
                data-testid={`social-${key}`}
              >
                <Icon className="w-3.5 h-3.5" />
              </a>
            </TooltipTrigger>
            <TooltipContent side="top">
              <p className="capitalize text-xs">{key}</p>
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}

function ResultDetailField({
  icon: Icon,
  label,
  value,
  testId,
}: {
  icon: any;
  label: string;
  value: string;
  testId: string;
}) {
  const found = value && value.trim().length > 0;
  return (
    <div className="flex items-start gap-3 py-2.5" data-testid={testId}>
      <div className="flex items-center justify-center w-8 h-8 rounded-md bg-accent/60 shrink-0">
        <Icon className="w-3.5 h-3.5 text-accent-foreground" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider mb-0.5">{label}</p>
        {found ? (
          <p className="text-sm font-medium break-words" data-testid={`${testId}-value`}>{value}</p>
        ) : (
          <p className="text-sm text-muted-foreground italic" data-testid={`${testId}-empty`}>Not found</p>
        )}
      </div>
      {found ? (
        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400 mt-2 shrink-0" />
      ) : (
        <XCircle className="w-3.5 h-3.5 text-muted-foreground/40 mt-2 shrink-0" />
      )}
    </div>
  );
}

function EnrichResultCard({ lead }: { lead: Lead }) {
  const socials = parseSocials(lead.socials || "");
  const socialCount = Object.keys(socials).length;

  const fields = [
    { icon: Building2, label: "Business Name", value: lead.business_name || "", testId: "result-name" },
    { icon: Briefcase, label: "Industry", value: lead.industry || "", testId: "result-industry" },
    { icon: Phone, label: "Phone", value: lead.phone || "", testId: "result-phone" },
    { icon: Mail, label: "Emails", value: lead.emails || "", testId: "result-emails" },
    { icon: MapPin, label: "Address", value: lead.address || "", testId: "result-address" },
  ];

  const foundCount = fields.filter((f) => f.value.trim().length > 0).length;

  return (
    <Card data-testid="card-enrich-result">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-1">
          <CardTitle className="text-base">Enrichment Results</CardTitle>
          <div className="flex items-center gap-2">
            <Badge className={confidenceBg(lead.confidence || 0)} data-testid="badge-confidence">
              {Math.round((lead.confidence || 0) * 100)}% conf
            </Badge>
            <Badge variant={foundCount >= 4 ? "default" : "secondary"} data-testid="badge-found-count">
              {foundCount}/{fields.length} found
            </Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="divide-y divide-border">
          {fields.map((f) => (
            <ResultDetailField key={f.label} {...f} />
          ))}
        </div>

        {socialCount > 0 && (
          <div className="flex items-center gap-3 py-2.5 border-t">
            <div className="flex items-center justify-center w-8 h-8 rounded-md bg-accent/60 shrink-0">
              <Share2 className="w-3.5 h-3.5 text-accent-foreground" />
            </div>
            <div className="flex-1">
              <p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider mb-1">Social Media</p>
              <SocialIcons socials={socials} />
            </div>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400 mt-0.5 shrink-0" />
          </div>
        )}

        {lead.domain && (
          <div className="mt-2 pt-2 border-t">
            <a
              href={lead.final_url || lead.input_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
              data-testid="link-domain"
            >
              <Globe className="w-3 h-3" />
              <span>{lead.domain}</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function LoadingCard({ message }: { message: string }) {
  return (
    <Card data-testid="card-loading">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-primary" />
          <CardTitle className="text-base">{message}</CardTitle>
        </div>
        <p className="text-xs text-muted-foreground mt-1">
          Checking homepage, contact, and about pages for business information
        </p>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="w-8 h-8 rounded-md" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="w-16 h-2.5" />
                <Skeleton className="w-36 h-3.5" />
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function LeadsTable({
  leads,
  onDelete,
  isDeleting,
}: {
  leads: Lead[];
  onDelete: (id: number) => void;
  isDeleting: boolean;
}) {
  if (leads.length === 0) {
    return (
      <div className="text-center py-16" data-testid="empty-leads">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-accent/60 mb-3">
          <Users className="w-5 h-5 text-muted-foreground" />
        </div>
        <p className="text-sm text-muted-foreground">No leads yet. Enrich a URL to get started.</p>
      </div>
    );
  }

  return (
    <div className="rounded-md border overflow-auto" data-testid="table-leads">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="min-w-[160px]">Business</TableHead>
            <TableHead className="min-w-[120px]">Industry</TableHead>
            <TableHead className="min-w-[120px]">Phone</TableHead>
            <TableHead className="min-w-[160px]">Emails</TableHead>
            <TableHead className="min-w-[80px]">Socials</TableHead>
            <TableHead className="min-w-[100px]">Domain</TableHead>
            <TableHead className="min-w-[60px] text-center">Conf</TableHead>
            <TableHead className="w-10"></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {leads.map((lead) => {
            const socials = parseSocials(lead.socials || "");
            return (
              <TableRow key={lead.id} data-testid={`lead-row-${lead.id}`}>
                <TableCell className="font-medium text-sm">
                  {lead.business_name || <span className="text-muted-foreground italic">Unknown</span>}
                </TableCell>
                <TableCell className="text-sm">{lead.industry || "-"}</TableCell>
                <TableCell className="text-sm font-mono">{lead.phone || "-"}</TableCell>
                <TableCell className="text-sm max-w-[200px]">
                  <span className="truncate block">{lead.emails || "-"}</span>
                </TableCell>
                <TableCell>
                  <SocialIcons socials={socials} />
                </TableCell>
                <TableCell className="text-sm">
                  {lead.domain ? (
                    <a
                      href={lead.final_url || lead.input_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-muted-foreground inline-flex items-center gap-1"
                      data-testid={`link-domain-${lead.id}`}
                    >
                      <span className="truncate max-w-[100px]">{lead.domain}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ) : "-"}
                </TableCell>
                <TableCell className="text-center">
                  <span className={`text-xs font-semibold ${confidenceColor(lead.confidence || 0)}`}>
                    {Math.round((lead.confidence || 0) * 100)}%
                  </span>
                </TableCell>
                <TableCell>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => onDelete(lead.id)}
                    disabled={isDeleting}
                    data-testid={`button-delete-${lead.id}`}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-muted-foreground" />
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function DirectoryLeadsTable({
  leads,
  onDelete,
  isDeleting,
}: {
  leads: DirectoryLead[];
  onDelete: (id: number) => void;
  isDeleting: boolean;
}) {
  if (leads.length === 0) {
    return (
      <div className="text-center py-16" data-testid="empty-dir-leads">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-accent/60 mb-3">
          <FolderSearch className="w-5 h-5 text-muted-foreground" />
        </div>
        <p className="text-sm text-muted-foreground">No directory leads yet. Scrape a directory page to get started.</p>
      </div>
    );
  }

  return (
    <div className="rounded-md border overflow-auto" data-testid="table-dir-leads">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="min-w-[160px]">Business</TableHead>
            <TableHead className="min-w-[120px]">Phone</TableHead>
            <TableHead className="min-w-[120px]">Industry</TableHead>
            <TableHead className="min-w-[140px]">Address</TableHead>
            <TableHead className="min-w-[100px]">Source</TableHead>
            <TableHead className="min-w-[60px] text-center">Conf</TableHead>
            <TableHead className="w-10"></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {leads.map((lead) => (
            <TableRow key={lead.id} data-testid={`dir-lead-row-${lead.id}`}>
              <TableCell className="font-medium text-sm">
                {lead.listing_url ? (
                  <a href={lead.listing_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1" data-testid={`dir-link-${lead.id}`}>
                    {lead.business_name || <span className="text-muted-foreground italic">Unknown</span>}
                    <ExternalLink className="w-3 h-3 shrink-0 text-muted-foreground" />
                  </a>
                ) : (
                  lead.business_name || <span className="text-muted-foreground italic">Unknown</span>
                )}
              </TableCell>
              <TableCell className="text-sm font-mono">{lead.phone || "-"}</TableCell>
              <TableCell className="text-sm">{lead.industry || "-"}</TableCell>
              <TableCell className="text-sm">
                <span className="truncate block max-w-[160px]">{lead.address || "-"}</span>
              </TableCell>
              <TableCell className="text-sm">
                <span className="truncate block max-w-[120px]">{lead.domain || "-"}</span>
              </TableCell>
              <TableCell className="text-center">
                <span className={`text-xs font-semibold ${confidenceColor(lead.confidence || 0)}`}>
                  {Math.round((lead.confidence || 0) * 100)}%
                </span>
              </TableCell>
              <TableCell>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => onDelete(lead.id)}
                  disabled={isDeleting}
                  data-testid={`button-delete-dir-${lead.id}`}
                >
                  <Trash2 className="w-3.5 h-3.5 text-muted-foreground" />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export default function Home() {
  const [singleUrl, setSingleUrl] = useState("");
  const [bulkUrls, setBulkUrls] = useState("");
  const [directoryUrl, setDirectoryUrl] = useState("");
  const [dirListName, setDirListName] = useState("");
  const [dirMaxPages, setDirMaxPages] = useState("10");
  const [dirMaxListings, setDirMaxListings] = useState("500");
  const [dirDelay, setDirDelay] = useState("1.0");
  const [dirResult, setDirResult] = useState<DirectoryScrapeResponse | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeSearch, setActiveSearch] = useState("");
  const [dirSearchQuery, setDirSearchQuery] = useState("");
  const [activeDirSearch, setActiveDirSearch] = useState("");
  const { toast } = useToast();

  const leadsQuery = useQuery<Lead[]>({
    queryKey: ["/api/leads", activeSearch],
    queryFn: async () => {
      const url = activeSearch ? `/api/leads?q=${encodeURIComponent(activeSearch)}` : "/api/leads";
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load leads");
      return res.json();
    },
  });

  const enrichMutation = useMutation({
    mutationFn: async (url: string) => {
      const res = await apiRequest("POST", "/api/enrich", { url });
      return (await res.json()) as Lead;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/leads"] });
      toast({ title: "Lead enriched and saved" });
    },
    onError: (err: Error) => {
      toast({ title: "Enrichment failed", description: err.message, variant: "destructive" });
    },
  });

  const bulkMutation = useMutation({
    mutationFn: async (urls: string[]) => {
      const res = await apiRequest("POST", "/api/enrich/bulk", { urls, concurrency: 5 });
      return (await res.json()) as { count: number; leads: Lead[] };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/leads"] });
      toast({ title: `Enriched ${data.count} leads` });
      setBulkUrls("");
    },
    onError: (err: Error) => {
      toast({ title: "Bulk enrichment failed", description: err.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/leads/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/leads"] });
    },
  });

  const directoryMutation = useMutation({
    mutationFn: async (params: { url: string; max_pages: number; max_listings: number; delay_seconds: number; list_name: string }) => {
      const res = await apiRequest("POST", "/api/scrape_directory", { ...params, save: true, list_name: params.list_name });
      return (await res.json()) as DirectoryScrapeResponse & { list_id?: number; list_name?: string };
    },
    onSuccess: (data) => {
      setDirResult(data);
      queryClient.invalidateQueries({ queryKey: ["/api/directory_leads"] });
      queryClient.invalidateQueries({ queryKey: ["/api/lists"] });
      const listMsg = data.list_name ? ` → saved to "${data.list_name}"` : "";
      toast({ title: `Found ${data.count} listings across ${data.pages_scraped} pages${listMsg}` });
    },
    onError: (err: Error) => {
      toast({ title: "Directory scraping failed", description: err.message, variant: "destructive" });
    },
  });

  const testModeMutation = useMutation({
    mutationFn: async (url: string) => {
      const res = await apiRequest("POST", "/api/scrape_directory/test", { url, max_pages: 1, max_listings: 100, delay_seconds: 0.5 });
      return res.json();
    },
    onSuccess: (data: any) => {
      setDirResult({
        count: data.total_extracted,
        pages_scraped: data.verification?.totals?.pagesScraped || 1,
        saved: false,
        results: [],
        errors: data.errors || [],
        verification: data.verification,
      });
      toast({ title: `Test: ${data.total_extracted} listings extracted from 1 page` });
    },
    onError: (err: Error) => {
      toast({ title: "Test mode failed", description: err.message, variant: "destructive" });
    },
  });

  const dirLeadsQuery = useQuery<DirectoryLead[]>({
    queryKey: ["/api/directory_leads", activeDirSearch],
    queryFn: async () => {
      const url = activeDirSearch ? `/api/directory_leads?q=${encodeURIComponent(activeDirSearch)}` : "/api/directory_leads";
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load directory leads");
      return res.json();
    },
  });

  const deleteDirMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/directory_leads/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/directory_leads"] });
    },
  });

  const handleSingleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!singleUrl.trim()) return;
    enrichMutation.mutate(singleUrl.trim());
  };

  const handleBulkSubmit = (e: FormEvent) => {
    e.preventDefault();
    const urls = bulkUrls.split("\n").map((u) => u.trim()).filter(Boolean);
    if (urls.length === 0) return;
    if (urls.length > 50) {
      toast({ title: "Too many URLs", description: "Maximum 50 URLs at a time", variant: "destructive" });
      return;
    }
    bulkMutation.mutate(urls);
  };

  const handleDirectorySubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!directoryUrl.trim()) return;
    directoryMutation.mutate({
      url: directoryUrl.trim(),
      list_name: dirListName.trim(),
      max_pages: parseInt(dirMaxPages) || 10,
      max_listings: parseInt(dirMaxListings) || 500,
      delay_seconds: parseFloat(dirDelay) || 1.0,
    });
  };

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    setActiveSearch(searchQuery);
  };

  const handleDirSearch = (e: FormEvent) => {
    e.preventDefault();
    setActiveDirSearch(dirSearchQuery);
  };

  const leads = leadsQuery.data || [];
  const dirLeads = dirLeadsQuery.data || [];

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-6xl mx-auto px-4 py-8 sm:py-12">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary/10 mb-3">
            <Sparkles className="w-6 h-6 text-primary" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mb-1.5" data-testid="text-title">
            Lead Enricher
          </h1>
          <p className="text-muted-foreground text-sm max-w-lg mx-auto mb-3" data-testid="text-subtitle">
            Paste URLs to extract business name, industry, phone, emails, socials, and address. All leads are saved automatically.
          </p>
          <div className="flex items-center justify-center gap-3 flex-wrap">
            <Link href="/lists" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary/10 text-primary text-sm font-medium hover:bg-primary/20 transition-colors" data-testid="link-crm">
              <Phone className="w-4 h-4" />
              CRM &amp; Dialer
            </Link>
            <Link href="/dialer" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-violet-500/10 text-violet-700 dark:text-violet-400 text-sm font-medium hover:bg-violet-500/20 transition-colors" data-testid="link-dialer">
              <Phone className="w-4 h-4" />
              Quick Dialer
            </Link>
            <Link href="/analytics" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-sm font-medium hover:bg-emerald-500/20 transition-colors" data-testid="link-analytics">
              <Zap className="w-4 h-4" />
              Analytics
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
          <Card className="lg:col-span-2">
            <CardContent className="pt-6">
              <Tabs defaultValue="single">
                <TabsList className="mb-4">
                  <TabsTrigger value="single" data-testid="tab-single">
                    <Zap className="w-3.5 h-3.5 mr-1.5" />
                    Single URL
                  </TabsTrigger>
                  <TabsTrigger value="bulk" data-testid="tab-bulk">
                    <Users className="w-3.5 h-3.5 mr-1.5" />
                    Bulk URLs
                  </TabsTrigger>
                  <TabsTrigger value="directory" data-testid="tab-directory">
                    <FolderSearch className="w-3.5 h-3.5 mr-1.5" />
                    Directory
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="single">
                  <form onSubmit={handleSingleSubmit} data-testid="form-single">
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Globe className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                        <Input
                          type="text"
                          placeholder="example.com or https://example.com"
                          value={singleUrl}
                          onChange={(e) => setSingleUrl(e.target.value)}
                          className="pl-9"
                          disabled={enrichMutation.isPending}
                          data-testid="input-single-url"
                        />
                      </div>
                      <Button
                        type="submit"
                        disabled={enrichMutation.isPending || !singleUrl.trim()}
                        data-testid="button-enrich"
                      >
                        {enrichMutation.isPending ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Zap className="w-4 h-4" />
                        )}
                        <span className="ml-1.5">Enrich</span>
                      </Button>
                    </div>
                  </form>
                </TabsContent>

                <TabsContent value="bulk">
                  <form onSubmit={handleBulkSubmit} data-testid="form-bulk">
                    <Textarea
                      placeholder={"Paste one URL per line (max 50)\n\nexample1.com\nexample2.com\nexample3.com"}
                      value={bulkUrls}
                      onChange={(e) => setBulkUrls(e.target.value)}
                      className="min-h-[140px] text-sm mb-3"
                      disabled={bulkMutation.isPending}
                      data-testid="input-bulk-urls"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">
                        {bulkUrls.split("\n").filter((u) => u.trim()).length} URLs entered
                      </p>
                      <Button
                        type="submit"
                        disabled={bulkMutation.isPending || !bulkUrls.trim()}
                        data-testid="button-bulk-enrich"
                      >
                        {bulkMutation.isPending ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Users className="w-4 h-4" />
                        )}
                        <span className="ml-1.5">Enrich All</span>
                      </Button>
                    </div>
                  </form>
                </TabsContent>

                <TabsContent value="directory">
                  <form onSubmit={handleDirectorySubmit} data-testid="form-directory">
                    <div className="mb-3">
                      <Label className="text-xs text-muted-foreground">List Name</Label>
                      <Input
                        type="text"
                        placeholder='e.g. "LA Plumbers" — names your CRM list'
                        value={dirListName}
                        onChange={(e) => setDirListName(e.target.value)}
                        disabled={directoryMutation.isPending}
                        data-testid="input-dir-list-name"
                      />
                    </div>
                    <div className="flex gap-2 mb-3">
                      <div className="relative flex-1">
                        <FolderSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                        <Input
                          type="text"
                          placeholder="Paste a directory/search results URL"
                          value={directoryUrl}
                          onChange={(e) => setDirectoryUrl(e.target.value)}
                          className="pl-9"
                          disabled={directoryMutation.isPending}
                          data-testid="input-directory-url"
                        />
                      </div>
                      <Button
                        type="submit"
                        disabled={directoryMutation.isPending || !directoryUrl.trim()}
                        data-testid="button-scrape-directory"
                      >
                        {directoryMutation.isPending ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <FolderSearch className="w-4 h-4" />
                        )}
                        <span className="ml-1.5">Scrape</span>
                      </Button>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <Label className="text-xs text-muted-foreground">Max Pages</Label>
                        <Input
                          type="number"
                          min="1"
                          max="100"
                          value={dirMaxPages}
                          onChange={(e) => setDirMaxPages(e.target.value)}
                          disabled={directoryMutation.isPending}
                          data-testid="input-max-pages"
                        />
                      </div>
                      <div>
                        <Label className="text-xs text-muted-foreground">Max Listings</Label>
                        <Input
                          type="number"
                          min="1"
                          max="2000"
                          value={dirMaxListings}
                          onChange={(e) => setDirMaxListings(e.target.value)}
                          disabled={directoryMutation.isPending}
                          data-testid="input-max-listings"
                        />
                      </div>
                      <div>
                        <Label className="text-xs text-muted-foreground">Delay (sec)</Label>
                        <Input
                          type="number"
                          min="0.5"
                          max="10"
                          step="0.5"
                          value={dirDelay}
                          onChange={(e) => setDirDelay(e.target.value)}
                          disabled={directoryMutation.isPending}
                          data-testid="input-delay"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between mt-3">
                      <p className="text-[11px] text-muted-foreground">
                        Respects robots.txt, rate-limits requests, deduplicates, paginates automatically.
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={testModeMutation.isPending || directoryMutation.isPending || !directoryUrl.trim()}
                        onClick={() => testModeMutation.mutate(directoryUrl.trim())}
                        data-testid="button-test-mode"
                      >
                        {testModeMutation.isPending ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
                        ) : (
                          <Search className="w-3.5 h-3.5 mr-1" />
                        )}
                        Test (1 page)
                      </Button>
                    </div>
                  </form>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>

          <div className="space-y-4">
            {enrichMutation.isPending && <LoadingCard message="Enriching..." />}
            {bulkMutation.isPending && <LoadingCard message="Bulk enriching..." />}
            {directoryMutation.isPending && <LoadingCard message="Scraping directory..." />}
            {testModeMutation.isPending && <LoadingCard message="Running test scrape (1 page)..." />}
            {!enrichMutation.isPending && enrichMutation.data && (
              <EnrichResultCard lead={enrichMutation.data} />
            )}
            {!bulkMutation.isPending && bulkMutation.data && (
              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-center gap-2 mb-1">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    <p className="text-sm font-medium">Bulk enrichment complete</p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {bulkMutation.data.count} leads processed and saved
                  </p>
                </CardContent>
              </Card>
            )}
            {!directoryMutation.isPending && !testModeMutation.isPending && dirResult && (
              <Card data-testid="card-dir-result">
                <CardContent className="pt-6">
                  <div className="flex items-center gap-2 mb-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    <p className="text-sm font-medium">
                      {dirResult.saved === false && dirResult.results.length === 0
                        ? "Test scrape complete"
                        : "Directory scrape complete"}
                    </p>
                  </div>
                  <div className="space-y-1 text-xs text-muted-foreground">
                    <p data-testid="text-dir-count">{dirResult.count} listings found</p>
                    <p>{dirResult.pages_scraped} page{dirResult.pages_scraped !== 1 ? "s" : ""} scraped</p>
                    <p>{dirResult.saved ? "Saved to database" : "Not saved (preview only)"}</p>
                  </div>
                  {dirResult.verification && (
                    <div className="mt-3 p-3 rounded-lg bg-accent/40 border text-xs space-y-2" data-testid="verification-report">
                      <p className="font-semibold text-foreground">Verification Report</p>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-muted-foreground">
                        <span>DOM cards seen:</span>
                        <span className="font-mono">{dirResult.verification.totals.totalCardsSeen}</span>
                        <span>Records extracted:</span>
                        <span className="font-mono">{dirResult.verification.totals.totalExtracted}</span>
                        <span>Valid phones:</span>
                        <span className="font-mono">{dirResult.verification.totals.totalValidPhones}</span>
                        <span>After dedup:</span>
                        <span className="font-mono font-semibold text-foreground">{dirResult.verification.totals.totalAfterDedupe}</span>
                      </div>
                      {dirResult.verification.perPage.length > 1 && (
                        <div className="pt-1 border-t space-y-1">
                          <p className="font-medium text-muted-foreground">Per-page breakdown:</p>
                          {dirResult.verification.perPage.map((p, i) => (
                            <div key={i} className="flex items-center gap-2 text-[11px] text-muted-foreground">
                              <span className="font-mono">Page {p.pageIndex}:</span>
                              <span>{p.domCardCount} DOM</span>
                              <span className="text-muted-foreground/50">/</span>
                              <span>{p.extractedCount} extracted</span>
                              <span className="text-muted-foreground/50">/</span>
                              <span>{p.newRecordsAdded} new</span>
                              <span className="ml-auto text-[10px] font-mono opacity-60">{p.strategy}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {dirResult.errors.length > 0 && (
                    <div className="mt-2 space-y-1">
                      {dirResult.errors.map((e, i) => (
                        <div key={i} className="flex items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                          <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />
                          <span>{e}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
            {!enrichMutation.isPending && !enrichMutation.data && !bulkMutation.isPending && !bulkMutation.data && !directoryMutation.isPending && !testModeMutation.isPending && !dirResult && (
              <Card>
                <CardContent className="pt-6 text-center py-10">
                  <div className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-accent/60 mb-2">
                    <Search className="w-4 h-4 text-muted-foreground" />
                  </div>
                  <p className="text-sm text-muted-foreground">Results will appear here</p>
                </CardContent>
              </Card>
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold" data-testid="text-leads-title">Saved Leads</h2>
              {!leadsQuery.isLoading && (
                <Badge variant="secondary" data-testid="badge-lead-count">{leads.length}</Badge>
              )}
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <form onSubmit={handleSearch} className="flex gap-2 flex-1 sm:flex-initial" data-testid="form-search">
                <div className="relative flex-1 sm:w-64">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                  <Input
                    type="search"
                    placeholder="Search leads..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9"
                    data-testid="input-search"
                  />
                </div>
                <Button type="submit" variant="secondary" size="default" data-testid="button-search">
                  <Search className="w-3.5 h-3.5" />
                </Button>
                {activeSearch && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="default"
                    onClick={() => { setSearchQuery(""); setActiveSearch(""); }}
                    data-testid="button-clear-search"
                  >
                    Clear
                  </Button>
                )}
              </form>
              <div className="flex gap-1">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="icon"
                      asChild
                      data-testid="button-export-csv"
                    >
                      <a href="/api/export/csv" download>
                        <FileSpreadsheet className="w-4 h-4" />
                      </a>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Export CSV</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="outline"
                      size="icon"
                      asChild
                      data-testid="button-export-json"
                    >
                      <a href="/api/export/json" download>
                        <FileJson className="w-4 h-4" />
                      </a>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Export JSON</TooltipContent>
                </Tooltip>
              </div>
            </div>
          </div>

          {leadsQuery.isLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="w-full h-12 rounded-md" />
              ))}
            </div>
          ) : (
            <LeadsTable
              leads={leads}
              onDelete={(id) => deleteMutation.mutate(id)}
              isDeleting={deleteMutation.isPending}
            />
          )}
        </div>

        <div className="space-y-4 mt-8">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold" data-testid="text-dir-leads-title">Directory Leads</h2>
              {!dirLeadsQuery.isLoading && (
                <Badge variant="secondary" data-testid="badge-dir-lead-count">{dirLeads.length}</Badge>
              )}
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <form onSubmit={handleDirSearch} className="flex gap-2 flex-1 sm:flex-initial" data-testid="form-dir-search">
                <div className="relative flex-1 sm:w-64">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                  <Input
                    type="search"
                    placeholder="Search directory leads..."
                    value={dirSearchQuery}
                    onChange={(e) => setDirSearchQuery(e.target.value)}
                    className="pl-9"
                    data-testid="input-dir-search"
                  />
                </div>
                <Button type="submit" variant="secondary" size="default" data-testid="button-dir-search">
                  <Search className="w-3.5 h-3.5" />
                </Button>
                {activeDirSearch && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="default"
                    onClick={() => { setDirSearchQuery(""); setActiveDirSearch(""); }}
                    data-testid="button-clear-dir-search"
                  >
                    Clear
                  </Button>
                )}
              </form>
              <div className="flex gap-1">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="outline" size="icon" asChild data-testid="button-export-dir-csv">
                      <a href="/api/export/directory/csv" download>
                        <FileSpreadsheet className="w-4 h-4" />
                      </a>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Export Directory CSV</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="outline" size="icon" asChild data-testid="button-export-dir-json">
                      <a href="/api/export/directory/json" download>
                        <FileJson className="w-4 h-4" />
                      </a>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Export Directory JSON</TooltipContent>
                </Tooltip>
              </div>
            </div>
          </div>

          {dirLeadsQuery.isLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="w-full h-12 rounded-md" />
              ))}
            </div>
          ) : (
            <DirectoryLeadsTable
              leads={dirLeads}
              onDelete={(id) => deleteDirMutation.mutate(id)}
              isDeleting={deleteDirMutation.isPending}
            />
          )}
        </div>

        <footer className="mt-12 text-center">
          <p className="text-xs text-muted-foreground/60">
            Extracts business details from homepage, contact, about, and service pages using structured data and pattern matching.
          </p>
        </footer>
      </div>
    </div>
  );
}
