# Lead Enricher

A full-stack lead enrichment tool that scrapes business contact information from websites. Features single and bulk URL enrichment, database persistence, search, and CSV/JSON export.

## Architecture

- **Frontend**: React + Vite + shadcn/ui + TailwindCSS
- **Backend**: Express.js with scraping logic
- **Database**: PostgreSQL via Drizzle ORM
- **Routing**: wouter for client-side routing
- **State Management**: TanStack React Query

## Key Files

- `shared/schema.ts` - DB schema (leads table) + shared types (EnrichResult, ScrapeRequest, BulkScrapeRequest)
- `server/db.ts` - PostgreSQL connection via pg + drizzle
- `server/scraper.ts` - Web scraping logic (cheerio, libphonenumber-js) with email, social, address, confidence scoring
- `server/routes.ts` - API endpoints
- `server/storage.ts` - Database CRUD with upsert, search, delete
- `client/src/pages/home.tsx` - Main page with single/bulk enrich, leads table, search, export

## API Endpoints

- `POST /api/enrich` - Enrich a single URL (body: `{ url: string }`)
- `POST /api/enrich/bulk` - Bulk enrich (body: `{ urls: string[], concurrency: number }`)
- `GET /api/leads` - List leads (query: `?q=search&limit=200`)
- `GET /api/leads/:id` - Get single lead
- `DELETE /api/leads/:id` - Delete a lead
- `GET /api/export/csv` - Export all leads as CSV
- `GET /api/export/json` - Export all leads as JSON

## Database Schema (leads table)

id, input_url, final_url, domain, business_name, industry, phone, emails, address, socials (JSON string), confidence (float 0-1), notes, created_at

## Dependencies

- `cheerio` - HTML parsing
- `libphonenumber-js` - Phone number validation
- `pg` - PostgreSQL driver
- `drizzle-orm` - ORM

## How Enrichment Works

1. Fetches homepage HTML
2. Discovers additional pages (contact, about, services, etc.) from navigation links
3. Extracts from each page: business name (JSON-LD, og tags, title, h1), industry (schema @type, meta description), phone (tel: links, regex + validation), emails (regex), address (JSON-LD), social media links
4. Assigns confidence scores per field and computes weighted overall confidence
5. Upserts lead into PostgreSQL (dedupes by domain)

## API Verification (all passing)

- `GET /api/health` - Returns `{ok: true, db: true, lead_count: N}`
- Single enrich returns real scraped data with name, phone, emails, socials, confidence
- Bulk enrich processes multiple URLs concurrently with bounded concurrency
- Leads persist in PostgreSQL across restarts, deduped by domain
- Search filters leads by name/industry/phone/domain/emails
- CSV export returns proper CSV with headers + data rows
- JSON export returns full lead array
- Bad URLs return 400 error, no crashes
