import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Plus, FolderSearch, Phone, Users, Loader2, Trash2, ArrowRight,
  Settings, Sparkles, ChevronLeft,
} from "lucide-react";
import type { ScrapeList } from "@shared/schema";

type ListWithCount = ScrapeList & { lead_count: number };

function statusColor(s: string) {
  if (s === "ready") return "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400";
  if (s === "scraping") return "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400";
  if (s === "archived") return "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400";
  return "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400";
}

export default function ListsPage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [pages, setPages] = useState("3");
  const [limit, setLimit] = useState("");

  const listsQuery = useQuery<ListWithCount[]>({
    queryKey: ["/api/lists"],
  });

  const createMutation = useMutation({
    mutationFn: async (data: { name: string; source_url: string; pages_planned: number; scrape_limit?: number }) => {
      const res = await apiRequest("POST", "/api/lists", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/lists"] });
      setDialogOpen(false);
      setName("");
      setSourceUrl("");
      setPages("3");
      setLimit("");
      toast({ title: "List created" });
    },
    onError: (err: Error) => {
      toast({ title: "Failed", description: err.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/lists/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/lists"] });
      toast({ title: "List deleted" });
    },
  });

  const scrapeMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiRequest("POST", `/api/lists/${id}/scrape/start`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/lists"] });
      toast({ title: "Scrape started" });
    },
    onError: (err: Error) => {
      toast({ title: "Scrape failed", description: err.message, variant: "destructive" });
    },
  });

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !sourceUrl.trim()) return;
    createMutation.mutate({
      name: name.trim(),
      source_url: sourceUrl.trim(),
      pages_planned: parseInt(pages) || 3,
      scrape_limit: limit ? parseInt(limit) : undefined,
    });
  };

  const lists = listsQuery.data || [];

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-lg mx-auto px-4 py-6">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" onClick={() => setLocation("/")} data-testid="button-back-home">
              <ChevronLeft className="w-5 h-5" />
            </Button>
            <div>
              <h1 className="text-xl font-bold" data-testid="text-lists-title">My Lists</h1>
              <p className="text-xs text-muted-foreground">Scrape directories into named lists</p>
            </div>
          </div>
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button size="lg" className="rounded-xl h-12 px-5 text-base" data-testid="button-new-list">
                <Plus className="w-5 h-5 mr-2" />
                New List
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Create New List</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleCreate} className="space-y-4">
                <div>
                  <Label>List Name</Label>
                  <Input
                    placeholder='e.g. "LA Electricians"'
                    value={name}
                    onChange={e => setName(e.target.value)}
                    data-testid="input-list-name"
                  />
                </div>
                <div>
                  <Label>Directory URL</Label>
                  <Input
                    placeholder="https://www.yellowpages.com/search?..."
                    value={sourceUrl}
                    onChange={e => setSourceUrl(e.target.value)}
                    data-testid="input-list-url"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs">Pages to Scrape</Label>
                    <Input type="number" min="1" max="50" value={pages} onChange={e => setPages(e.target.value)} data-testid="input-list-pages" />
                  </div>
                  <div>
                    <Label className="text-xs">Max Leads (optional)</Label>
                    <Input type="number" min="1" value={limit} onChange={e => setLimit(e.target.value)} placeholder="No limit" data-testid="input-list-limit" />
                  </div>
                </div>
                <Button type="submit" className="w-full h-12 rounded-xl text-base" disabled={createMutation.isPending} data-testid="button-create-list">
                  {createMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Plus className="w-4 h-4 mr-2" />}
                  Create List
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        {listsQuery.isLoading && (
          <div className="space-y-3">
            {[1, 2, 3].map(i => <Skeleton key={i} className="h-24 rounded-xl" />)}
          </div>
        )}

        {!listsQuery.isLoading && lists.length === 0 && (
          <Card className="rounded-xl">
            <CardContent className="py-12 text-center">
              <FolderSearch className="w-10 h-10 mx-auto mb-3 text-muted-foreground/50" />
              <p className="text-sm text-muted-foreground mb-1">No lists yet</p>
              <p className="text-xs text-muted-foreground">Tap "New List" to scrape a directory into a callable list</p>
            </CardContent>
          </Card>
        )}

        <div className="space-y-3">
          {lists.map(list => (
            <Card
              key={list.id}
              className="rounded-xl cursor-pointer active:scale-[0.98] transition-transform"
              data-testid={`card-list-${list.id}`}
            >
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0" onClick={() => setLocation(`/lists/${list.id}/leads`)}>
                    <div className="flex items-center gap-2 mb-1">
                      <h3 className="font-semibold text-base truncate" data-testid={`text-list-name-${list.id}`}>{list.name}</h3>
                      <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${statusColor(list.status || "draft")}`}>
                        {list.status}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground truncate mb-2">{list.source_url}</p>
                    <div className="flex items-center gap-4 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        {list.lead_count} leads
                      </span>
                      <span>
                        {list.pages_scraped || 0}/{list.pages_planned || 0} pages
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5 shrink-0">
                    {list.status === "draft" || list.status === "ready" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 rounded-lg text-xs"
                        onClick={(e) => { e.stopPropagation(); scrapeMutation.mutate(list.id); }}
                        disabled={scrapeMutation.isPending}
                        data-testid={`button-scrape-${list.id}`}
                      >
                        {scrapeMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <FolderSearch className="w-3 h-3 mr-1" />}
                        Scrape
                      </Button>
                    ) : list.status === "scraping" ? (
                      <Badge className="bg-amber-100 text-amber-700 text-[10px] animate-pulse">
                        <Loader2 className="w-3 h-3 animate-spin mr-1" />
                        Scraping...
                      </Badge>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 rounded-lg text-xs text-muted-foreground"
                      onClick={(e) => { e.stopPropagation(); deleteMutation.mutate(list.id); }}
                      data-testid={`button-delete-list-${list.id}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="mt-6 flex items-center justify-center gap-3">
          <Button variant="outline" size="sm" onClick={() => setLocation("/")} className="rounded-lg text-xs" data-testid="link-enricher">
            <Sparkles className="w-3.5 h-3.5 mr-1.5" />
            Lead Enricher
          </Button>
          <Button variant="outline" size="sm" onClick={() => setLocation("/analytics")} className="rounded-lg text-xs" data-testid="link-analytics">
            <Settings className="w-3.5 h-3.5 mr-1.5" />
            Analytics
          </Button>
        </div>
      </div>
    </div>
  );
}
