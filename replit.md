# Contact Info Scraper

A web application that scrapes business contact information (name, industry, phone number) from websites.

## Architecture

- **Frontend**: React + Vite + shadcn/ui + TailwindCSS
- **Backend**: Express.js with scraping logic
- **Routing**: wouter for client-side routing
- **State Management**: TanStack React Query

## Key Files

- `shared/schema.ts` - Shared types (ScrapeRequest, ScrapeResult, ScrapeHistoryItem)
- `server/scraper.ts` - Web scraping logic (cheerio for HTML parsing, libphonenumber-js for phone validation)
- `server/routes.ts` - API endpoints (/api/scrape, /api/history)
- `server/storage.ts` - In-memory storage for scrape history
- `client/src/pages/home.tsx` - Main page with scrape form, results display, and history

## API Endpoints

- `POST /api/scrape` - Scrape a URL for business info (body: `{ url: string }`)
- `GET /api/history` - Get scrape history
- `DELETE /api/history` - Clear scrape history

## Dependencies

- `cheerio` - HTML parsing (BeautifulSoup equivalent)
- `libphonenumber-js` - Phone number parsing and validation

## How Scraping Works

1. Fetches homepage HTML
2. Also checks /contact, /contact-us, /about, /about-us, /locations, /location pages
3. Extracts business name from JSON-LD, og:site_name, title tag, or h1
4. Extracts industry from JSON-LD @type, category, or meta description keywords
5. Extracts phone from tel: links and regex patterns, validates with libphonenumber
