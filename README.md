# SmartCab — Employee Transportation & Cab Roster Platform

SmartCab is a multi-tenant employee transportation SaaS platform featuring strict address-level location verification (with India Post PIN cross-checking), real OSRM road-matrix optimization, automatic cab roster generation, interactive OpenStreetMap route visualization, Excel/CSV/PDF/image upload & OCR extraction, PDF/Excel/CSV reporting, and five role-based portals.

## Project Structure

- `src/` — React + TypeScript + Tailwind CSS frontend with all portals, dashboards, Leaflet map, charts, and exports.
- `server.ts` — Express full-stack server exposing SQLite persistence, file upload/OCR (`/api/smart-upload/extract`), strict geocoding & India Post PIN verification (`/api/geocode/verify`, `/api/geocode/suggest`, `/api/geocode/reverse`), coordinate audits (`/api/companies/:companyId/employees/audit`), OSRM road matrices (`/api/routing/matrix`), road geometry (`/api/routing/route`), and CVRPTW optimization (`/api/optimize`).
- `server/geocoding.ts` — Multi-provider geocoding chain (Google Maps Geocoding → Mapbox Geocoding → Photon OpenStreetMap) paired with official India Post PIN verification (`api.postalpincode.in`).
- `server/db.ts` — Persistent SQLite schema (`node:sqlite`) with safe additive migrations.
- `optimization-service/` — Standalone Python FastAPI + Google OR-Tools microservice (optional).
- `supabase/migrations/001_initial_schema.sql` — Optional PostgreSQL + PostGIS schema.

## Local Development

```bash
npm install
npm run dev
```

The server runs on `http://localhost:3000`.

## Production Deployment

> **Important about GitHub Pages:** GitHub Pages serves **static files only**. It **cannot** run the Express backend (`server.ts`), SQLite database, multipart PDF/image uploads, OCR extraction, or server-side geocoding proxies. Deploying only `dist/` to GitHub Pages without a running backend causes all `/api/*` data requests (employees, offices, shifts, routes) to return 404.

### Option A — Full-Stack Single Host (Recommended)
Deploy this repository directly to a Node.js host that supports persistent storage (e.g., **Google Cloud Run**, **Render**, **Railway**, or a VPS):

- **Build command:** `npm run build`
- **Start command:** `npm start` (runs `tsx server.ts` on `PORT`, default `3000`)
- **Persistent disk:** Mount a volume and set `SMARTCAB_DB_PATH=/data/smartcab.db` so SQLite records survive redeploys.
- **Same-origin:** Leave `VITE_API_BASE_URL` empty; Express serves both `/api/*` and the built `dist/` SPA.

### Option B — Split Deployment (GitHub Pages Frontend + Hosted Express Backend)
1. Deploy the Express backend (`server.ts`) to Render, Railway, or Cloud Run first.
2. On the backend, set `CORS_ALLOWED_ORIGINS=https://<your-username>.github.io` (comma-separated if you use a custom domain).
3. In your GitHub repository settings (**Settings → Secrets and variables → Actions → Variables**), set:
   - `VITE_API_BASE_URL` = `https://<your-backend-domain>` (no trailing slash)
4. Enable **Settings → Pages → Source: GitHub Actions**. The included `.github/workflows/deploy-pages.yml` automatically sets `VITE_BASE_PATH=/<repo>/`, builds `dist/`, copies `index.html` to `404.html` for SPA routing, and deploys to GitHub Pages.

## Environment Variables

Copy `.env.example` and configure only the providers you need. Private API keys (`GEMINI_API_KEY`, `GOOGLE_MAPS_API_KEY`, `MAPBOX_ACCESS_TOKEN`, `STRIPE_SECRET_KEY`, `SMTP_PASSWORD`, `WHATSAPP_API_TOKEN`) must remain **server-side only** — never put secrets in `VITE_*` variables.

## Notes on Location Verification

SmartCab classifies employee locations into five strict statuses:
1. **Automatically Verified** — exact building/street-level match with matching city, state, locality, and verified PIN code.
2. **Manually Verified** — administrator placed and explicitly confirmed the pickup pin on the map.
3. **Approximate Location** — sector/locality-level match (or building match awaiting PIN confirmation). Confirm before routing.
4. **Needs Verification** — city-level-only match, city/state/PIN mismatch, duplicate generic coordinate, or >80 km from office.
5. **Failed Geocoding** — address not found, outside India, or missing required fields.
