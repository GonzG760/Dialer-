# Lead Enricher

A full-stack lead enrichment tool that scrapes business contact information from websites. Features single URL enrichment, bulk URL enrichment, directory page scraping with pagination, PostgreSQL persistence, search, and CSV/JSON export.

## Architecture

- **Frontend**: React + Vite + shadcn/ui + TailwindCSS
- **Backend**: Express.js with scraping logic
- **Database**: PostgreSQL via Drizzle ORM
- **Routing**: wouter for client-side routing
- **State Management**: TanStack React Query

## Key Files

- `shared/schema.ts` - DB schema (leads + directory_leads tables) + shared types
- `server/db.ts` - PostgreSQL connection via pg + drizzle
- `server/scraper.ts` - Single/bulk website enrichment (cheerio, libphonenumber-js)
- `server/scraper-directory.ts` - Directory page scraping with pagination, robots.txt, multiple extraction strategies
- `server/routes.ts` - API endpoints
- `server/storage.ts` - Database CRUD for leads and directory_leads
- `client/src/pages/home.tsx` - Main page with single/bulk/directory tabs, leads tables, search, export

## API Endpoints

### Website Enrichment
- `POST /api/enrich` - Enrich a single URL (body: `{ url: string }`)
- `POST /api/enrich/bulk` - Bulk enrich (body: `{ urls: string[], concurrency: number }`)
- `GET /api/leads` - List leads (query: `?q=search&limit=200`)
- `GET /api/leads/:id` - Get single lead
- `DELETE /api/leads/:id` - Delete a lead
- `GET /api/export/csv` - Export all leads as CSV
- `GET /api/export/json` - Export all leads as JSON

### Directory Scraping
- `POST /api/scrape_directory` - Scrape a directory page with pagination (body: `{ url, max_pages, max_listings, delay_seconds, save }`)
- `POST /api/scrape_directory/test` - Test scrape (1 page, no save, returns verification report + 3 sample records)
- `GET /api/directory_leads` - List directory leads (query: `?q=search&limit=500`)
- `DELETE /api/directory_leads/:id` - Delete a directory lead
- `DELETE /api/directory_leads` - Clear all directory leads
- `GET /api/export/directory/csv` - Export directory leads as CSV
- `GET /api/export/directory/json` - Export directory leads as JSON

## Database Schema

### leads table
id, input_url, final_url, domain, business_name, industry, phone, emails, address, socials (JSON string), confidence (float 0-1), notes, created_at

### directory_leads table
id, business_name, phone, industry, address, website, listing_url, source_page_url, domain, confidence (float 0-1), notes, created_at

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

## How Directory Scraping Works

1. Checks robots.txt before scraping
2. Fetches directory/search results page with retry + backoff
3. Runs 3 extraction strategies: card/listing pattern detection, JSON-LD structured data, heuristic phone-name pairing
4. Detects pagination ("Next" links, rel="next", pagination containers) and follows
5. Deduplicates by phone (or name+listing_url if no phone)
6. Stops on: max pages, max listings, page loop detection, or stagnation
7. Rate-limits requests with configurable delay between pages
