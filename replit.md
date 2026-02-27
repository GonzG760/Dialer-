# Lead Enricher + CRM Dialer

A full-stack lead enrichment tool with CRM and VAPI dialer integration. Features single/bulk URL enrichment, directory page scraping with pagination, named lists, phone normalization, DNC enforcement, batch dialing with pause/resume, and mobile-first UI.

## Architecture

- **Frontend**: React + Vite + shadcn/ui + TailwindCSS + wouter routing
- **Backend**: Express.js with scraping logic + VAPI integration
- **Database**: PostgreSQL via Drizzle ORM (pg driver)
- **State Management**: TanStack React Query

## Key Files

- `shared/schema.ts` - DB schema (leads, directory_leads, scrape_lists, crm_leads, call_batches, call_attempts, dnc_list) + shared types
- `server/db.ts` - PostgreSQL connection via pg + drizzle
- `server/scraper.ts` - Single/bulk website enrichment (cheerio, libphonenumber-js)
- `server/scraper-directory.ts` - Directory page scraping with pagination
- `server/routes.ts` - All API endpoints (enrichment + CRM + VAPI + batches)
- `server/storage.ts` - Database CRUD for all tables
- `server/vapi.ts` - VAPI client wrapper, batch runner, webhook handler, demo mode
- `client/src/App.tsx` - Routes: /, /lists, /lists/:id/leads, /lists/:id/batch
- `client/src/pages/home.tsx` - Original enricher (single/bulk/directory tabs)
- `client/src/pages/lists.tsx` - CRM Lists page (create, scrape, manage)
- `client/src/pages/crm-leads.tsx` - Leads within a list (search, filter, call, DNC, notes)
- `client/src/pages/batch.tsx` - Dial batch setup + live progress + pause/resume/stop

## Database Schema

### Existing tables (unchanged)
- `leads` - Single/bulk enrichment results
- `directory_leads` - Raw directory scrape results

### CRM tables (new)
- `scrape_lists` - Named lists (id, name, source_url, pages_planned, pages_scraped, scrape_limit, status, timestamps)
- `crm_leads` - CRM leads with E.164 phones (id, list_id, business_name, phone_e164, phone_raw, listing_url, website, address, city, state, category, tags, lead_status, last_call_at, call_attempts, notes, timestamps). Unique on (phone_e164, list_id)
- `call_batches` - Dial batches (id, list_id, name, status, batch_size, concurrency, cooldown_hours, total_leads, attempted, connected, timestamps)
- `call_attempts` - Individual call records (id, batch_id, lead_id, vapi_call_id, status, timestamps, outcome_code, transcript, recording_url, metadata)
- `dnc_list` - Do Not Call registry (id, phone_e164 unique, reason, source, timestamp)

## API Endpoints

### Website Enrichment (existing)
- `POST /api/enrich` - Enrich a single URL
- `POST /api/enrich/bulk` - Bulk enrich
- `GET /api/leads` - List enrichment leads
- `DELETE /api/leads/:id`
- `GET /api/export/csv` / `GET /api/export/json`

### Directory Scraping (existing)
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
- `PATCH /api/crm-leads/:id` - Update lead (status, notes, tags)
- `POST /api/crm-leads/:id/dnc` - Mark as DNC
- `POST /api/lists/:id/export.csv` - Export list as CSV

### Call Batches
- `POST /api/batches` - Create batch
- `GET /api/batches/:id` - Get batch with live status
- `GET /api/batches?list_id=` - List batches
- `POST /api/batches/:id/start` - Start dialing
- `POST /api/batches/:id/pause` - Pause batch
- `POST /api/batches/:id/resume` - Resume batch
- `POST /api/batches/:id/stop` - Stop/cancel batch

### VAPI / Calling
- `POST /api/vapi/call` - Single call (lead_id)
- `POST /api/vapi/webhook` - VAPI webhook receiver
- `GET /api/vapi/config` - Check VAPI configuration

### DNC
- `GET /api/dnc` - List DNC entries
- `DELETE /api/dnc/:phone` - Remove from DNC

## VAPI Integration

- If VAPI_API_KEY is not set, runs in **Demo Mode** (simulated calls with random outcomes)
- Supports: VAPI_API_KEY, VAPI_ASSISTANT_ID, OUTBOUND_CALLER_ID, VAPI_BASE_URL
- Webhook maps VAPI outcomes to lead statuses automatically
- Batch runner manages concurrency, cooldown, DNC exclusion

## Lead Status Flow
new → queued → calling → (connected | no_answer | voicemail | busy | failed | callback | not_interested | do_not_call | wrong_number)

## Dependencies

- `cheerio` - HTML parsing
- `libphonenumber-js` - Phone normalization + validation
- `pg` - PostgreSQL driver
- `drizzle-orm` - ORM
- `react-icons` - Company logos
