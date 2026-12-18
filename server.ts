import express from 'express';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import {
  buildHaversineFallbackMatrix,
  solveCVRPTWAlternatives,
  type MatrixResult,
} from './src/lib/optimizer.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

// Rate limiter for external-backed API routes
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please wait a moment and try again.' },
});

app.use('/api', apiLimiter);

// Simple bounded in-memory caches to reduce API calls and stay respectful of public OSM limits
const geocodeCache = new Map<string, { lat: number; lng: number; displayName: string; provider: string; confidence: string }>();
const matrixCache = new Map<string, MatrixResult>();
const routeGeoCache = new Map<string, { geometry: [number, number][]; distanceKm: number; durationMin: number; source: 'osrm' | 'google_routes' | 'straight_fallback' }>();

function boundedSet<K, V>(map: Map<K, V>, key: K, val: V, maxSize = 400) {
  if (map.size >= maxSize) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
  map.set(key, val);
}

const OSRM_BASE_URL = (process.env.OSRM_BASE_URL || 'https://router.project-osrm.org').replace(/\/$/, '');
const NOMINATIM_BASE_URL = (process.env.NOMINATIM_BASE_URL || 'https://nominatim.openstreetmap.org').replace(/\/$/, '');
const NOMINATIM_UA = process.env.NOMINATIM_USER_AGENT || 'SmartCabSaaS/1.0 (contact@smartcab.app)';

async function fetchWithTimeout(url: string, options: RequestInit = {}, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

async function fetchOsrmMatrix(points: { lat: number; lng: number }[]): Promise<MatrixResult> {
  if (points.length === 0) {
    return { distancesKm: [], durationsMin: [], provider: 'osrm' };
  }
  const cacheKey = points.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join('|');
  const cached = matrixCache.get(cacheKey);
  if (cached) return cached;

  // OSRM public server comfortably handles up to ~80 coordinates per request
  if (points.length <= 80) {
    try {
      const coords = points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
      const url = `${OSRM_BASE_URL}/table/v1/driving/${coords}?annotations=duration,distance`;
      const res = await fetchWithTimeout(url, { headers: { 'User-Agent': NOMINATIM_UA } }, 10000);
      if (res.ok) {
        const data = (await res.json()) as {
          code?: string;
          distances?: (number | null)[][];
          durations?: (number | null)[][];
        };
        if (data.code === 'Ok' && Array.isArray(data.distances) && Array.isArray(data.durations)) {
          const fallback = buildHaversineFallbackMatrix(points);
          const distancesKm = data.distances.map((row, i) =>
            row.map((val, j) => (typeof val === 'number' ? Number((val / 1000).toFixed(2)) : fallback.distancesKm[i][j]))
          );
          const durationsMin = data.durations.map((row, i) =>
            row.map((val, j) => (typeof val === 'number' ? Number((val / 60).toFixed(1)) : fallback.durationsMin[i][j]))
          );
          const result: MatrixResult = {
            distancesKm,
            durationsMin,
            provider: 'osrm',
            note: 'Real road distances & travel durations computed via OSRM.',
          };
          boundedSet(matrixCache, cacheKey, result);
          return result;
        }
      }
    } catch (err) {
      console.warn('OSRM matrix request failed, falling back to geometric estimate:', err instanceof Error ? err.message : String(err));
    }
  }

  return buildHaversineFallbackMatrix(points);
}

async function fetchOsrmRouteGeometry(
  waypoints: { lat: number; lng: number }[]
): Promise<{ geometry: [number, number][]; distanceKm: number; durationMin: number; source: 'osrm' | 'google_routes' | 'straight_fallback' }> {
  if (waypoints.length < 2) {
    return {
      geometry: waypoints.map((w) => [w.lat, w.lng]),
      distanceKm: 0,
      durationMin: 0,
      source: 'straight_fallback',
    };
  }
  const key = waypoints.map((w) => `${w.lat.toFixed(4)},${w.lng.toFixed(4)}`).join(';');
  const cached = routeGeoCache.get(key);
  if (cached && cached.source === 'osrm') return cached;

  try {
    const coords = waypoints.map((w) => `${w.lng.toFixed(6)},${w.lat.toFixed(6)}`).join(';');
    const url = `${OSRM_BASE_URL}/route/v1/driving/${coords}?overview=full&geometries=geojson`;
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': NOMINATIM_UA } }, 9000);
    if (res.ok) {
      const data = (await res.json()) as {
        code?: string;
        routes?: Array<{
          distance: number;
          duration: number;
          geometry: { coordinates: [number, number][] };
        }>;
      };
      const route = data.routes?.[0];
      if (data.code === 'Ok' && route?.geometry?.coordinates?.length) {
        const result = {
          geometry: route.geometry.coordinates.map(([lng, lat]) => [lat, lng] as [number, number]),
          distanceKm: Number((route.distance / 1000).toFixed(2)),
          durationMin: Math.round(route.duration / 60),
          source: 'osrm' as const,
        };
        boundedSet(routeGeoCache, key, result);
        return result;
      }
    }
  } catch (err) {
    console.warn('OSRM route geometry failed:', err instanceof Error ? err.message : String(err));
  }

  return {
    geometry: waypoints.map((w) => [w.lat, w.lng] as [number, number]),
    distanceKm: 0,
    durationMin: 0,
    source: 'straight_fallback',
  };
}

// --- API Routes ---

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    routingProvider: process.env.GOOGLE_MAPS_API_KEY
      ? 'Google Routes API + OSRM'
      : 'OSRM (OpenStreetMap Real Road Network)',
    googleMapsConfigured: Boolean(process.env.GOOGLE_MAPS_API_KEY),
    mapboxConfigured: Boolean(process.env.MAPBOX_ACCESS_TOKEN),
    orToolsConfigured: Boolean(process.env.OPTIMIZATION_SERVICE_URL),
    paymentsConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
    emailConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER),
    whatsappConfigured: Boolean(process.env.WHATSAPP_API_TOKEN),
  });
});

const geocodeSchema = z.object({
  query: z.string().min(3).max(300),
});

app.post('/api/geocode', async (req, res) => {
  const parsed = geocodeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid geocode query.' });
    return;
  }
  const q = parsed.data.query.trim();
  const normalized = q.toLowerCase();
  const cached = geocodeCache.get(normalized);
  if (cached) {
    res.json({ ...cached, cached: true });
    return;
  }

  // Optional Google Geocoding API when server secret is configured
  if (process.env.GOOGLE_MAPS_API_KEY) {
    try {
      const gUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(q)}&key=${encodeURIComponent(process.env.GOOGLE_MAPS_API_KEY)}`;
      const gRes = await fetchWithTimeout(gUrl);
      if (gRes.ok) {
        const gData = (await gRes.json()) as {
          status: string;
          results?: Array<{
            formatted_address: string;
            geometry: { location: { lat: number; lng: number }; location_type: string };
          }>;
        };
        const hit = gData.results?.[0];
        if (gData.status === 'OK' && hit) {
          const out = {
            lat: Number(hit.geometry.location.lat.toFixed(6)),
            lng: Number(hit.geometry.location.lng.toFixed(6)),
            displayName: hit.formatted_address,
            provider: 'google_geocoding',
            confidence: hit.geometry.location_type === 'ROOFTOP' ? 'high' : 'medium',
          };
          boundedSet(geocodeCache, normalized, out);
          res.json(out);
          return;
        }
      }
    } catch (err) {
      console.warn('Google Geocoding error, trying Nominatim:', err instanceof Error ? err.message : String(err));
    }
  }

  try {
    const url = `${NOMINATIM_BASE_URL}/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`;
    const r = await fetchWithTimeout(url, { headers: { 'User-Agent': NOMINATIM_UA } }, 8000);
    if (!r.ok) {
      res.status(502).json({ error: 'Geocoding service returned an error. Verify the address or pin manually.' });
      return;
    }
    const items = (await r.json()) as Array<{ lat: string; lon: string; display_name: string; importance?: number }>;
    if (!items.length) {
      res.status(404).json({ error: 'Address not found. Please refine the address or pin the location manually.' });
      return;
    }
    const best = items[0];
    const out = {
      lat: Number(Number(best.lat).toFixed(6)),
      lng: Number(Number(best.lon).toFixed(6)),
      displayName: best.display_name,
      provider: 'nominatim_osm',
      confidence: (best.importance ?? 0) >= 0.45 ? 'high' : 'medium',
    };
    boundedSet(geocodeCache, normalized, out);
    res.json(out);
  } catch (err) {
    console.error('Geocoding request error:', err);
    res.status(504).json({ error: 'Geocoding request timed out. Please try again or set coordinates on the map.' });
  }
});

const matrixSchema = z.object({
  points: z
    .array(
      z.object({
        id: z.string(),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
      })
    )
    .min(2)
    .max(100),
});

app.post('/api/routing/matrix', async (req, res) => {
  const parsed = matrixSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide between 2 and 100 valid coordinates.' });
    return;
  }
  const result = await fetchOsrmMatrix(parsed.data.points);
  res.json(result);
});

const routeSchema = z.object({
  waypoints: z
    .array(
      z.object({
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
      })
    )
    .min(2)
    .max(40),
});

app.post('/api/routing/route', async (req, res) => {
  const parsed = routeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide between 2 and 40 valid waypoints.' });
    return;
  }
  const result = await fetchOsrmRouteGeometry(parsed.data.waypoints);
  res.json(result);
});

const optimizeSchema = z.object({
  office: z.object({
    id: z.string(),
    companyId: z.string(),
    name: z.string(),
    address: z.string(),
    city: z.string(),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }),
  employees: z.array(
    z.object({
      id: z.string(),
      companyId: z.string(),
      employeeCode: z.string(),
      name: z.string(),
      officeId: z.string(),
      shiftId: z.string(),
      serviceType: z.enum(['pickup', 'drop', 'both']),
      status: z.enum(['active', 'inactive']),
      city: z.string(),
      locality: z.string().optional(),
      lat: z.number().min(-90).max(90).optional(),
      lng: z.number().min(-180).max(180).optional(),
      geocodeStatus: z.enum(['verified', 'needs_review', 'invalid', 'pending']),
    })
  ),
  vehicles: z.array(
    z.object({
      id: z.string(),
      companyId: z.string(),
      vehicleNumber: z.string(),
      vehicleType: z.string(),
      capacity: z.number().int().min(1).max(60),
      vendorId: z.string(),
      assignedDriverId: z.string().optional(),
      available: z.boolean(),
      status: z.enum(['active', 'maintenance', 'inactive']),
    })
  ),
  drivers: z.array(
    z.object({
      id: z.string(),
      companyId: z.string(),
      name: z.string(),
      phone: z.string(),
      licenseStatus: z.enum(['verified', 'pending', 'expired']),
      vendorId: z.string(),
      assignedVehicleId: z.string().optional(),
      available: z.boolean(),
      status: z.enum(['active', 'inactive']),
    })
  ),
  vendors: z.array(
    z.object({
      id: z.string(),
      companyId: z.string(),
      name: z.string(),
      contactPerson: z.string(),
      phone: z.string(),
      email: z.string(),
      status: z.enum(['active', 'inactive']),
    })
  ),
  shift: z.object({
    id: z.string(),
    companyId: z.string(),
    name: z.string(),
    type: z.enum(['morning', 'evening', 'night', 'general', 'custom']),
    startTime: z.string(),
    endTime: z.string(),
    reportingTime: z.string(),
    crossesMidnight: z.boolean(),
    pickupWindowMinutes: z.number().int().min(10).max(240),
  }),
  rosterDate: z.string(),
  tripType: z.enum(['pickup', 'drop']),
  constraints: z.object({
    maxRideDurationMin: z.number().min(15).max(180),
    maxDetourRatio: z.number().min(1.0).max(4.0),
    pickupWindowMinutes: z.number().min(10).max(240),
    bufferBeforeReportingMin: z.number().min(0).max(60),
    serviceTimePerStopMin: z.number().min(0).max(10),
  }),
  weights: z.object({
    distanceWeight: z.number().min(0).max(100),
    durationWeight: z.number().min(0).max(100),
    detourWeight: z.number().min(0).max(100),
    balanceWeight: z.number().min(0).max(100),
  }),
});

app.post('/api/optimize', async (req, res) => {
  const parsed = optimizeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid optimization request payload.', issues: parsed.error.issues });
    return;
  }

  const payload = parsed.data;
  const activeEmployees = payload.employees.filter((e) => e.status === 'active');
  const validEmployees = activeEmployees.filter(
    (e) =>
      typeof e.lat === 'number' &&
      typeof e.lng === 'number' &&
      isFinite(e.lat) &&
      isFinite(e.lng) &&
      e.geocodeStatus !== 'invalid'
  );

  // Build real road distance & duration matrix: index 0 = office, 1..N = valid employees
  const points = [
    { lat: payload.office.lat, lng: payload.office.lng },
    ...validEmployees.map((e) => ({ lat: e.lat!, lng: e.lng! })),
  ];

  const matrix = points.length >= 2 ? await fetchOsrmMatrix(points) : buildHaversineFallbackMatrix(points);

  // Compute 3 feasible alternatives (Balanced, Distance-First, Fastest Ride)
  const alternatives = solveCVRPTWAlternatives({
    ...payload,
    employees: activeEmployees,
    validEmployees,
    matrix,
  });

  // Enrich the recommended Balanced plan routes with real OSRM road polylines (up to 16 cabs in parallel batches of 4)
  const primary = alternatives[0];
  if (primary && primary.routes.length > 0 && matrix.provider === 'osrm') {
    const batchSize = 4;
    for (let i = 0; i < Math.min(primary.routes.length, 16); i += batchSize) {
      const slice = primary.routes.slice(i, i + batchSize);
      await Promise.all(
        slice.map(async (route) => {
          const waypoints =
            route.tripType === 'pickup'
              ? [
                  ...route.stops.map((s) => ({ lat: s.lat, lng: s.lng })),
                  { lat: payload.office.lat, lng: payload.office.lng },
                ]
              : [
                  { lat: payload.office.lat, lng: payload.office.lng },
                  ...route.stops.map((s) => ({ lat: s.lat, lng: s.lng })),
                ];
          const geo = await fetchOsrmRouteGeometry(waypoints);
          if (geo.geometry.length >= 2) {
            route.geometry = geo.geometry;
            route.geometrySource = geo.source;
          }
        })
      );
    }
  }

  res.json({
    routingProvider:
      matrix.provider === 'osrm'
        ? 'OSRM Road Matrix (OpenStreetMap)'
        : matrix.provider === 'google_routes'
        ? 'Google Routes API'
        : 'Geometric Fallback (1.32x road factor)',
    solverEngine: process.env.OPTIMIZATION_SERVICE_URL
      ? 'Google OR-Tools CVRPTW (External)'
      : 'SmartCab Multi-Objective CVRPTW Engine',
    matrixNote: matrix.note,
    alternatives,
  });
});

// Mount Vite dev server in development or static dist in production
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SmartCab server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SmartCab server:', err);
  process.exit(1);
});
