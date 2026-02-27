import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import Home from "@/pages/home";
import ListsPage from "@/pages/lists";
import CrmLeadsPage from "@/pages/crm-leads";
import BatchPage from "@/pages/batch";
import AnalyticsPage from "@/pages/analytics";
import PipelinePage from "@/pages/pipeline";
import CallLogPage from "@/pages/call-log";
import CampaignsPage from "@/pages/campaigns";
import CampaignDetailPage from "@/pages/campaign-detail";
import DialerPage from "@/pages/dialer";
import AISearchPage from "@/pages/ai-search";

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/campaigns" component={CampaignsPage} />
      <Route path="/campaigns/:id" component={CampaignDetailPage} />
      <Route path="/lists" component={ListsPage} />
      <Route path="/lists/:id/leads" component={CrmLeadsPage} />
      <Route path="/lists/:id/batch" component={BatchPage} />
      <Route path="/dialer" component={DialerPage} />
      <Route path="/analytics" component={AnalyticsPage} />
      <Route path="/pipeline" component={PipelinePage} />
      <Route path="/call-log" component={CallLogPage} />
      <Route path="/ai-search" component={AISearchPage} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Router />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
