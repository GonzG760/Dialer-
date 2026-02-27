import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Globe,
  Search,
  Building2,
  Phone,
  Briefcase,
  ExternalLink,
  Clock,
  Trash2,
  Loader2,
  CheckCircle2,
  XCircle,
  Link2,
  Sparkles,
} from "lucide-react";
import type { ScrapeHistoryItem, ScrapeResult } from "@shared/schema";

function ResultField({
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
    <div className="flex items-start gap-3 py-3" data-testid={testId}>
      <div className="flex items-center justify-center w-9 h-9 rounded-md bg-accent/60 shrink-0">
        <Icon className="w-4 h-4 text-accent-foreground" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-0.5">
          {label}
        </p>
        {found ? (
          <p className="text-sm font-medium break-words" data-testid={`${testId}-value`}>{value}</p>
        ) : (
          <p className="text-sm text-muted-foreground italic" data-testid={`${testId}-empty`}>Not found</p>
        )}
      </div>
      {found ? (
        <CheckCircle2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400 mt-2.5 shrink-0" />
      ) : (
        <XCircle className="w-4 h-4 text-muted-foreground/50 mt-2.5 shrink-0" />
      )}
    </div>
  );
}

function ResultCard({ result }: { result: ScrapeResult }) {
  const fields = [
    { icon: Building2, label: "Business Name", value: result.business_name, testId: "field-business-name" },
    { icon: Briefcase, label: "Industry", value: result.industry, testId: "field-industry" },
    { icon: Phone, label: "Phone Number", value: result.phone_number, testId: "field-phone" },
  ];

  const foundCount = fields.filter((f) => f.value && f.value.trim().length > 0).length;

  return (
    <Card data-testid="card-result">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-1">
          <CardTitle className="text-base">Scrape Results</CardTitle>
          <Badge variant={foundCount === 3 ? "default" : "secondary"} data-testid="badge-found-count">
            {foundCount}/3 found
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="divide-y divide-border">
          {fields.map((f) => (
            <ResultField key={f.label} {...f} />
          ))}
        </div>

        {result.source_url && (
          <div className="mt-3 pt-3 border-t">
            <a
              href={result.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors"
              data-testid="link-source-url"
            >
              <Link2 className="w-3 h-3" />
              <span className="truncate max-w-[280px]">{result.source_url}</span>
              <ExternalLink className="w-3 h-3 shrink-0" />
            </a>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function LoadingCard() {
  return (
    <Card data-testid="card-loading">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-primary" />
          <CardTitle className="text-base">Scraping website...</CardTitle>
        </div>
        <p className="text-xs text-muted-foreground mt-1">
          Checking homepage, contact, and about pages for business information
        </p>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="w-9 h-9 rounded-md" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="w-20 h-3" />
                <Skeleton className="w-40 h-4" />
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function HistoryItem({ item }: { item: ScrapeHistoryItem }) {
  const foundCount = [
    item.result.business_name,
    item.result.industry,
    item.result.phone_number,
  ].filter((v) => v && v.trim().length > 0).length;

  const timeAgo = formatTimeAgo(item.scrapedAt);

  return (
    <div className="flex items-center gap-3 py-2.5 group" data-testid={`history-item-${item.id}`}>
      <div className="flex items-center justify-center w-8 h-8 rounded-md bg-accent/40 shrink-0">
        <Globe className="w-3.5 h-3.5 text-muted-foreground" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium truncate">
          {item.result.business_name || item.url}
        </p>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>{timeAgo}</span>
          <span className="opacity-30">|</span>
          <span>{foundCount}/3 found</span>
        </div>
      </div>
      <Badge
        variant={foundCount === 3 ? "default" : foundCount > 0 ? "secondary" : "outline"}
        className="text-xs"
      >
        {foundCount === 3 ? "Complete" : foundCount > 0 ? "Partial" : "Empty"}
      </Badge>
    </div>
  );
}

function formatTimeAgo(dateStr: string): string {
  const d = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffSec = Math.floor(diffMs / 1000);

  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export default function Home() {
  const [urlInput, setUrlInput] = useState("");
  const { toast } = useToast();

  const historyQuery = useQuery<ScrapeHistoryItem[]>({
    queryKey: ["/api/history"],
  });

  const scrapeMutation = useMutation({
    mutationFn: async (url: string) => {
      const res = await apiRequest("POST", "/api/scrape", { url });
      return (await res.json()) as ScrapeHistoryItem;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/history"] });
    },
    onError: (err: Error) => {
      toast({
        title: "Scrape failed",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const clearMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("DELETE", "/api/history");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/history"] });
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    scrapeMutation.mutate(urlInput.trim());
  };

  const latestResult = scrapeMutation.data?.result;
  const history = historyQuery.data || [];

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-2xl mx-auto px-4 py-12 sm:py-16">
        <div className="text-center mb-10">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-primary/10 mb-4">
            <Sparkles className="w-7 h-7 text-primary" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mb-2" data-testid="text-title">
            Contact Info Scraper
          </h1>
          <p className="text-muted-foreground text-sm sm:text-base max-w-md mx-auto" data-testid="text-subtitle">
            Enter a business website URL to extract their name, industry, and phone number automatically.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mb-8" data-testid="form-scrape">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Globe className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
              <Input
                type="text"
                placeholder="example.com or https://example.com"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                className="pl-9"
                disabled={scrapeMutation.isPending}
                data-testid="input-url"
              />
            </div>
            <Button
              type="submit"
              disabled={scrapeMutation.isPending || !urlInput.trim()}
              data-testid="button-scrape"
            >
              {scrapeMutation.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Search className="w-4 h-4" />
              )}
              <span className="ml-1.5 hidden sm:inline">Scrape</span>
            </Button>
          </div>
        </form>

        <div className="space-y-6">
          {scrapeMutation.isPending && <LoadingCard />}

          {!scrapeMutation.isPending && latestResult && (
            <ResultCard result={latestResult} />
          )}

          {historyQuery.isLoading && (
            <div className="space-y-2">
              {[1, 2].map((i) => (
                <Skeleton key={i} className="w-full h-14 rounded-md" />
              ))}
            </div>
          )}

          {history.length > 0 && (
            <div data-testid="section-history">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-muted-foreground" />
                  <h2 className="text-sm font-semibold">Recent Scrapes</h2>
                  <Badge variant="secondary" className="text-xs">
                    {history.length}
                  </Badge>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => clearMutation.mutate()}
                  disabled={clearMutation.isPending}
                  data-testid="button-clear-history"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="ml-1.5">Clear</span>
                </Button>
              </div>
              <Card>
                <CardContent className="py-1 px-4">
                  <div className="divide-y divide-border">
                    {history.map((item) => (
                      <HistoryItem key={item.id} item={item} />
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {!scrapeMutation.isPending && !latestResult && history.length === 0 && (
            <div className="text-center py-12" data-testid="section-empty">
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-accent/60 mb-3">
                <Search className="w-5 h-5 text-muted-foreground" />
              </div>
              <p className="text-sm text-muted-foreground">
                Enter a URL above to get started
              </p>
            </div>
          )}
        </div>

        <footer className="mt-16 text-center">
          <p className="text-xs text-muted-foreground/60">
            Reads homepage, contact, and about pages to extract business details via structured data and pattern matching.
          </p>
        </footer>
      </div>
    </div>
  );
}
