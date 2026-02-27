# Lead Enricher + CRM Dialer

A full-stack lead enrichment tool with CRM and VAPI dialer integration. Features single/bulk URL enrichment, directory page scraping with pagination, named lists, SHA256 fingerprint-based deduplication, MVL (Minimum Viable Lead) gating, enrichment status tracking, owner assignment, follow-up scheduling, Gong-style call logs with analysis JSON, analytics dashboard, batch dialing with pause/resume, DNC enforcement, and mobile-first UI.

## Architecture

- **Frontend**: React + Vite + shadcn/ui + TailwindCSS + wouter routing
- **Backend**: Express.js with scraping logic + VAPI integration
- **Database**: PostgreSQL via Drizzle ORM (pg driver)
- **State Management**: TanStack React Query

## Key Files

- `shared/schema.ts` - DB schema (leads, directory_leads, scrape_lists, crm_leads, call_batches, call_attempts, dnc_list) + shared types + AnalyticsData interface
- `server/db.ts` - PostgreSQL connection via pg + drizzle
- `server/scraper.ts` - Single/bulk website enrichment (cheerio, libphonenumber-js)
- `server/scraper-directory.ts` - Directory page scraping with pagination
- `server/routes.ts` - All API endpoints (enrichment + CRM + VAPI + batches + ingest + queue + analytics + call logs)
- `server/storage.ts` - Database CRUD with SHA256 fingerprint dedup, enrichment auto-computation, queue, analytics
- `server/vapi.ts` - VAPI client wrapper, batch runner, webhook handler, demo mode
- `client/src/App.tsx` - Routes: /, /campaigns, /campaigns/:id, /lists, /lists/:id/leads, /lists/:id/batch, /analytics
- `client/src/pages/home.tsx` - Original enricher (single/bulk/directory tabs)
- `client/src/pages/campaigns.tsx` - Campaign dashboard (KPIs, new campaign form, campaign list, gamification bar)
- `client/src/pages/campaign-detail.tsx` - Campaign detail (review leads, calling with live transcript, results — tabbed)
- `client/src/pages/lists.tsx` - CRM Lists page (create, scrape, manage)
- `client/src/pages/crm-leads.tsx` - Leads within a list (search, filter, call, DNC, notes, status update, owner, follow-up)
- `client/src/pages/batch.tsx` - Dial batch setup + live progress + pause/resume/stop
- `client/src/pages/analytics.tsx` - Pipeline analytics dashboard (connect rate, meeting rate, breakdown)
- `client/src/lib/gamification.ts` - Client-side XP, levels, streaks, badges (localStorage)
- `client/src/components/confetti.tsx` - Confetti animation overlay for level-ups and badges

## Database Schema

### Existing tables (unchanged)
- `leads` - Single/bulk enrichment results
- `directory_leads` - Raw directory scrape results

### CRM tables
- `scrape_lists` - Named lists (id, name, source, source_url, pages_planned, pages_scraped, scrape_limit, status, timestamps)
- `crm_leads` - CRM leads with E.164 phones, fingerprint dedup, enrichment tracking (id, list_id, business_name, phone_e164, phone_raw, phone_secondary, listing_url, website, address, city, state, zip, category, tags, raw_source_url, raw_source_payload, fingerprint, enrichment_status, lead_status, owner, last_call_at, call_attempts, next_followup_at, notes, timestamps). Unique on (phone_e164, list_id)
- `call_batches` - Dial batches (id, list_id, name, status, batch_size, concurrency, cooldown_hours, total_leads, attempted, connected, timestamps)
- `call_attempts` - Individual call records (id, batch_id, lead_id, vapi_call_id, provider, status, disposition, started_at, ended_at, duration_sec, outcome_code, transcript, recording_url, notes, analysis_json, metadata)
- `campaigns` - Campaign workflow (id, name, industry, location, lead_target, status [draft/ready/calling/complete], calls_today, conversations, appointments, list_id, batch_id, timestamps)
- `dnc_list` - Do Not Call registry (id, phone_e164 unique, reason, source, timestamp)

## API Endpoints

### Website Enrichment
- `POST /api/enrich` - Enrich a single URL
- `POST /api/enrich/bulk` - Bulk enrich
- `GET /api/leads` - List enrichment leads
- `DELETE /api/leads/:id`
- `GET /api/export/csv` / `GET /api/export/json`

### Directory Scraping
- `POST /api/scrape_directory` - Scrape directory
- `POST /api/scrape_directory/test` - Test scrape (1 page, no save)
- `GET /api/directory_leads` - List directory leads
- `DELETE /api/directory_leads/:id` / `DELETE /api/directory_leads`
- `GET /api/export/directory/csv` / `GET /api/export/directory/json`

### CRM Lists
- `POST /api/lists` - Create list
- `GET /api/lists` - List all (with lead counts)
- `GET /api/lists/:id` - Get list detail
- `DELETE /api/lists/:id` - Delete list + its leads
- `POST /api/lists/:id/scrape/start` - Start background scrape
- `POST /api/lists/:id/scrape/stop` - Cancel scrape

### CRM Leads
- `GET /api/lists/:id/leads?q=&status=&limit=&offset=` - List leads with filtering
- `GET /api/lists/:id/stats` - Lead status stats
- `PATCH /api/crm-leads/:id` - Update lead (status, notes, tags, owner, next_followup_at)
- `POST /api/crm-leads/:id/status` - Update dial status with notes
- `POST /api/crm-leads/:id/dnc` - Mark as DNC
- `GET /api/crm-leads/:id/calls` - Call history for a lead
- `GET /api/lists/:id/export.csv` - Export list as CSV

### Ingest / Queue / Analytics (Blueprint endpoints)
- `POST /api/ingest` - Batch import leads with MVL gating (requires business_name + phone). Auto-creates list if list_name provided.
- `GET /api/queue?limit=&owner=` - Dial queue (new/queued leads, filterable by owner)
- `GET /api/analytics` - Pipeline analytics (connect_rate, meeting_rate, booked_meeting, follow_up, dnc counts)

### Call Logs (Gong-style)
- `POST /api/calls` - Create call log (disposition, notes, analysis_json, duration_sec, provider)

### Call Batches
- `POST /api/batches` - Create batch
- `GET /api/batches/:id` - Get batch with live status
- `GET /api/batches?list_id=` - List batches
- `POST /api/batches/:id/start` - Start dialing
- `POST /api/batches/:id/pause` - Pause batch
- `POST /api/batches/:id/resume` - Resume batch
- `POST /api/batches/:id/stop` - Stop/cancel batch

### VAPI / Calling
- `POST /api/vapi/call` - Single call (lead_id). Returns ok, call_id, attempt_id, status. Fails fast with 400 if env vars missing.
- `POST /api/vapi/webhook` - VAPI webhook receiver. Configure as Server URL in VAPI assistant settings. Handles status updates, end-of-call reports, transcripts, recordings, summaries, structured data, and auto-disposition.
- `GET /api/vapi/config` - Check VAPI configuration status
- `GET /api/vapi/diagnostics` - Full VAPI diagnostics (validates API key, lists assistants/phone counts)
- `GET /api/vapi/list_ids` - List all VAPI assistants and phone numbers (for setup)
- `GET /api/vapi/call_status?call_id=&attempt_id=` - Poll individual call status, transcript, recording, disposition
- `GET /api/call_analytics?list_name=&owner=&industry=&city=&zip=&start=&end=&cadence=` - Rich call analytics with filters (totals, by_status, by_ended_reason, time series, dropdown values for filters)

### Quick Dial
- `POST /api/dial` - Unified endpoint: creates lead + places call in one request. Accepts phone, business_name, list_name, territory, owner, industry, city, county, state, zip, notes. DNC enforcement.
- `POST /api/disposition` - Set call disposition with DNC enforcement. Accepts lead_id, call_id, disposition, notes, follow_up_at, dnc flag.

### Campaigns
- `GET /api/campaigns` - List all campaigns
- `POST /api/campaigns` - Create campaign (name, industry, location, leadTarget)
- `GET /api/campaigns/:id` - Get campaign + leads
- `POST /api/campaigns/:id/build` - Build lead list (stub data, creates scrape_list + crm_leads)
- `POST /api/campaigns/:id/leads/update` - Queue/remove leads
- `POST /api/campaigns/:id/call/start` - Start calling (uses real VAPI batch runner)
- `POST /api/campaigns/:id/call/stop` - Stop calling (stops batch runner too)
- `GET /api/campaigns/:id/call/status` - Polling endpoint for live calling state + transcript (reads from real batch runner logs)

### DNC
- `GET /api/dnc` - List DNC entries
- `DELETE /api/dnc/:phone` - Remove from DNC

## Blueprint Alignment

### Fingerprint Deduplication
- SHA256 of `normalized(phone)|normalized(business_name)` → fingerprint field on crm_leads
- Dedup is per-list: same lead can exist in different lists
- Falls back to phone_e164 + list_id, then listing_url, then business_name for phoneless leads

### Enrichment Status
- Auto-computed on upsert: none (no enrichment data), partial (1-2 fields), enriched (3+ fields), failed
- Fields checked: website, address, city, state, category

### MVL (Minimum Viable Lead) Gating
- POST /api/ingest requires `business_name` + `phone_primary` (with valid phone)
- Skips leads missing MVL fields

### Lead Statuses
new → queued → dialing → calling → (connected | no_answer | left_voicemail | voicemail | busy | failed | callback | follow_up | booked_meeting | not_interested | do_not_call | disqualified | wrong_number | invalid_phone)

### Callable Statuses
new, queued, no_answer, voicemail, left_voicemail, busy, failed, callback, follow_up

## VAPI Integration

- If VAPI_API_KEY is not set, runs in **Demo Mode** (simulated calls with random outcomes including follow_up, booked_meeting, left_voicemail)
- Supports: VAPI_API_KEY, VAPI_ASSISTANT_ID, OUTBOUND_CALLER_ID, VAPI_BASE_URL
- Webhook maps VAPI outcomes to lead statuses automatically (including follow_up, booked_meeting, left_voicemail, disqualified)
- Batch runner manages concurrency, cooldown, DNC exclusion

## Dependencies

- `cheerio` - HTML parsing
- `libphonenumber-js` - Phone normalization + validation
- `pg` - PostgreSQL driver
- `drizzle-orm` - ORM
- `react-icons` - Company logos
