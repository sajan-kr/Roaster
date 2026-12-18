# SmartCab — Employee Transportation & Cab Roster Platform

SmartCab is a multi-tenant employee transportation SaaS platform featuring road-based route optimization, automatic cab roster generation, interactive OpenStreetMap route visualization, Excel/CSV import & validation, PDF/Excel/CSV reporting, and five role-based portals (Super Admin, Company Admin, Cab Vendor, Driver, and Employee).

## Project Structure

- `src/` — React + TypeScript + Tailwind CSS frontend with all portals, dashboards, Leaflet map, charts, and exports.
- `server.ts` — Express full-stack server exposing geocoding proxy (`/api/geocode`), real OSRM road distance matrix (`/api/routing/matrix`), road geometry (`/api/routing/route`), and CVRPTW optimization (`/api/optimize`).
- `firebase-blueprint.json` & `firestore.rules` — Multi-tenant Firestore blueprint and Zero-Trust RBAC security rules isolating company records and employee residential addresses.
- `optimization-service/` — Standalone Python **FastAPI + Google OR-Tools** CVRPTW microservice with `Dockerfile` and `requirements.txt` for dedicated container deployment.
- `supabase/migrations/001_initial_schema.sql` — Complete PostgreSQL + PostGIS schema with Row-Level Security policies for all 18 tables.

## Local Development

```bash
npm install
npm run dev
```

The server runs on `http://localhost:3000`.

## Running the External Python OR-Tools Service (Optional)

```bash
cd optimization-service
docker build -t smartcab-optimizer .
docker run -p 8080:8080 -e OSRM_BASE_URL=https://router.project-osrm.org smartcab-optimizer
```

Set `OPTIMIZATION_SERVICE_URL=http://localhost:8080` in your server environment.

## Environment Variables

Copy `.env.example` and configure only the providers you need. Private API keys (`GOOGLE_MAPS_API_KEY`, `STRIPE_SECRET_KEY`, `SMTP_PASSWORD`, `WHATSAPP_API_TOKEN`) must remain server-side only.

## Demo Data Notice

Sample Tricity data (Mohali, Chandigarh, Zirakpur, Panchkula, Kharar, Sunny Enclave) is clearly marked as **Sample Dataset**. SmartCab never hardcodes city names or sector numbering into its routing engine.

## Security & Backup Notes

- Review and tailor `firestore.rules` and `supabase/migrations/001_initial_schema.sql` policies before launching to broad production traffic.
- Enable scheduled daily backups in Firebase / Supabase console and retain immutable audit logs.
