import express from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import crypto from 'crypto';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { GoogleGenAI } from '@google/genai';
import {
  autoAssignCabsToRoutes,
  buildHaversineFallbackMatrix,
  detectCrossesMidnight,
  solveCVRPTWAlternatives,
  type MatrixResult,
} from './src/lib/optimizer.ts';
import { isUsableForRouting } from './src/lib/locationStatus.ts';
import {
  MAX_UPLOAD_BYTES,
  parseConsentFlag,
  sanitizeFilename,
  sanitizeTenantId,
  validateUploadedBinary,
} from './src/lib/uploadValidation.ts';
import {
  auditEmployeeCoordinates,
  getActiveGeocodingProviderLabel,
  reverseGeocode,
  suggestAddresses,
  verifyAddress,
} from './server/geocoding.ts';
import {
  addComplaintDb,
  addNotificationDb,
  bulkUpdateEmployeeShiftDb,
  clearRosterDraftDb,
  completeRouteJobDb,
  createCompany,
  createRouteJobDb,
  deleteDriverDb,
  deleteEmployeeDb,
  deleteOfficeDb,
  deleteRosterDb,
  deleteShiftDb,
  deleteVehicleDb,
  deleteVendorDb,
  getCompany,
  getCompanyWorkspace,
  getEmployeeAddressHistoryDb,
  getRosterDraftDb,
  listCompanies,
  listEmployeesDb,
  markAllNotificationsReadDb,
  markNotificationReadDb,
  recordUploadedFileDb,
  restoreEmployeeDb,
  saveOcrExtractionRecordsDb,
  saveRosterDb,
  saveRosterDraftDb,
  saveVerifiedEmployeesTransaction,
  updateCompany,
  updateComplaintStatusDb,
  updateEmployeeVerificationDb,
  updateRosterStatusDb,
  upsertDriverDb,
  upsertEmployeeDb,
  upsertOfficeDb,
  upsertShiftDb,
  upsertVehicleDb,
  upsertVendorDb,
} from './server/db.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.set('trust proxy', 1);

// Configurable CORS allowlist for split deployments (e.g. GitHub Pages frontend calling hosted Express API)
const ALLOWED_ORIGINS = new Set(
  (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    const cleanOrigin = origin.replace(/\/+$/, '');
    const isAllowed =
      ALLOWED_ORIGINS.has('*') ||
      ALLOWED_ORIGINS.has(cleanOrigin) ||
      cleanOrigin.startsWith('http://localhost:') ||
      cleanOrigin.startsWith('http://127.0.0.1:');
    if (isAllowed) {
      res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGINS.has('*') ? '*' : origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,x-company-id');
    }
  }
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

// Mount JSON parser with 16mb only for legacy base64 callers; primary uploads use multipart/form-data binary streaming
app.use('/api/smart-upload/extract', (req, res, next) => {
  const ct = (req.headers['content-type'] || '').toLowerCase();
  if (ct.includes('multipart/form-data')) {
    next();
    return;
  }
  express.json({ limit: '16mb' })(req, res, next);
});
app.use(express.json({ limit: '4mb' }));

// Private server-side tenant-isolated upload storage (never exposed via express.static)
const PRIVATE_UPLOAD_ROOT = path.resolve(__dirname, '.private_uploads');
fs.mkdirSync(PRIVATE_UPLOAD_ROOT, { recursive: true });

interface StoredUploadMeta {
  uploadId: string;
  companyId: string;
  uploadSessionId: string;
  originalName: string;
  safeFileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  retentionDays: number;
  createdAt: string;
  expiresAt: string;
  relativePath: string;
}

function getTenantDir(companyId: string): string {
  const safeTenant = sanitizeTenantId(companyId);
  const dir = path.resolve(PRIVATE_UPLOAD_ROOT, safeTenant);
  if (!dir.startsWith(PRIVATE_UPLOAD_ROOT + path.sep)) {
    throw new Error('Invalid tenant storage path.');
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function readTenantMeta(companyId: string): StoredUploadMeta[] {
  const metaPath = path.join(getTenantDir(companyId), '.meta.json');
  if (!fs.existsSync(metaPath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeTenantMeta(companyId: string, items: StoredUploadMeta[]) {
  const metaPath = path.join(getTenantDir(companyId), '.meta.json');
  fs.writeFileSync(metaPath, JSON.stringify(items, null, 2), 'utf8');
}

function cleanupExpiredTenantFiles(companyId: string) {
  try {
    const now = Date.now();
    const tenantDir = getTenantDir(companyId);
    const items = readTenantMeta(companyId);
    const kept: StoredUploadMeta[] = [];
    for (const item of items) {
      if (new Date(item.expiresAt).getTime() <= now) {
        const target = path.resolve(tenantDir, path.basename(item.relativePath));
        if (target.startsWith(tenantDir + path.sep) && fs.existsSync(target)) {
          fs.unlinkSync(target);
        }
      } else {
        kept.push(item);
      }
    }
    if (kept.length !== items.length) {
      writeTenantMeta(companyId, kept);
    }
  } catch (err) {
    console.warn('Retention cleanup note:', err instanceof Error ? err.message : String(err));
  }
}

function savePrivateUpload(params: {
  companyId: string;
  uploadSessionId: string;
  buffer: Buffer;
  originalName: string;
  safeFileName: string;
  mimeType: string;
  retentionDays?: number;
}): StoredUploadMeta {
  const safeCompanyId = sanitizeTenantId(params.companyId);
  cleanupExpiredTenantFiles(safeCompanyId);
  const tenantDir = getTenantDir(safeCompanyId);
  const uploadId = `upl_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const storedName = `${uploadId}_${sanitizeFilename(params.safeFileName)}`;
  const fullPath = path.resolve(tenantDir, storedName);
  if (!fullPath.startsWith(tenantDir + path.sep)) {
    throw new Error('Blocked unsafe upload path.');
  }
  fs.writeFileSync(fullPath, params.buffer, { mode: 0o600 });

  const retentionDays = params.retentionDays ?? 30;
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + retentionDays * 86400 * 1000);
  const sha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');

  const meta: StoredUploadMeta = {
    uploadId,
    companyId: safeCompanyId,
    uploadSessionId: sanitizeTenantId(params.uploadSessionId || 'default-session'),
    originalName: params.originalName,
    safeFileName: params.safeFileName,
    mimeType: params.mimeType,
    sizeBytes: params.buffer.length,
    sha256,
    retentionDays,
    createdAt: createdAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    relativePath: storedName,
  };

  const existing = readTenantMeta(safeCompanyId);
  writeTenantMeta(safeCompanyId, [meta, ...existing].slice(0, 500));
  return meta;
}

// Configure multer in-memory storage (exact 10 MB binary limit per file)
const uploadSingle = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
    fields: 20,
    fieldSize: 2 * 1024 * 1024,
  },
}).single('file');

const uploadBatch = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 10,
    fields: 20,
  },
}).array('files', 10);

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
const ROUTING_UA = process.env.NOMINATIM_USER_AGENT || 'SmartCabSaaS/1.0 (contact@smartcab.app)';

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
      const res = await fetchWithTimeout(url, { headers: { 'User-Agent': ROUTING_UA } }, 10000);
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
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': ROUTING_UA } }, 9000);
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
    database: 'sqlite_persistent',
    geocodingProvider: getActiveGeocodingProviderLabel(),
    routingProvider: process.env.GOOGLE_MAPS_API_KEY
      ? 'Google Routes API + OSRM'
      : 'OSRM (OpenStreetMap Real Road Network)',
    googleMapsConfigured: Boolean(process.env.GOOGLE_MAPS_API_KEY),
    mapboxConfigured: Boolean(process.env.MAPBOX_ACCESS_TOKEN),
    orToolsConfigured: Boolean(process.env.OPTIMIZATION_SERVICE_URL),
    paymentsConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
    emailConfigured: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER),
    whatsappConfigured: Boolean(process.env.WHATSAPP_API_TOKEN),
    ocrConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
});

// --- Multi-Tenant Relational REST APIs (SQLite) ---
function assertTenant(req: express.Request, res: express.Response, companyId: string): boolean {
  const headerCompany = req.headers['x-company-id'];
  if (headerCompany && sanitizeTenantId(String(headerCompany)) !== sanitizeTenantId(companyId)) {
    res.status(403).json({ error: 'Tenant access denied for this company workspace.' });
    return false;
  }
  return true;
}

app.get('/api/companies', (_req, res) => {
  res.json({ companies: listCompanies() });
});

const createCompanySchema = z.object({
  name: z.string().trim().min(2, 'Company name must be at least 2 characters.').max(160),
  contactPerson: z.string().trim().max(120).optional().default(''),
  contactNumber: z.string().trim().max(40).optional().default(''),
  contactEmail: z.string().trim().max(200).optional().default(''),
  country: z.string().trim().min(1).max(100).optional().default('India'),
  state: z.string().trim().max(100).optional().default(''),
  city: z.string().trim().max(100).optional().default(''),
  planId: z.string().trim().max(64).optional().default('growth'),
  status: z.enum(['active', 'pending', 'suspended']).optional().default('active'),
});

app.post('/api/companies', (req, res) => {
  const parsed = createCompanySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid company details.' });
    return;
  }
  const company = createCompany(parsed.data);
  res.status(201).json({ company });
});

app.patch('/api/companies/:companyId', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  const updated = updateCompany(companyId, req.body || {});
  if (!updated) {
    res.status(404).json({ error: 'Company not found.' });
    return;
  }
  res.json({ company: updated });
});

app.get('/api/companies/:companyId/workspace', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  const ws = getCompanyWorkspace(companyId);
  if (!ws) {
    res.status(404).json({ error: 'Company not found.' });
    return;
  }
  res.json(ws);
});

// Offices
app.post('/api/companies/:companyId/offices', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  if (!getCompany(companyId)) {
    res.status(404).json({ error: 'Company not found.' });
    return;
  }
  const body = req.body || {};
  if (!String(body.name || '').trim() || !String(body.address || '').trim() || !String(body.city || '').trim()) {
    res.status(400).json({ error: 'Office name, complete address, and city are required.' });
    return;
  }
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    res.status(400).json({ error: 'Valid GPS coordinates (latitude/longitude) are required.' });
    return;
  }
  const office = upsertOfficeDb(companyId, {
    id: body.id || '',
    companyId,
    name: String(body.name),
    address: String(body.address),
    buildingName: String(body.buildingName || ''),
    unitFloorTower: String(body.unitFloorTower || ''),
    sectorLocality: String(body.sectorLocality || ''),
    district: String(body.district || ''),
    country: String(body.country || 'India'),
    state: String(body.state || ''),
    city: String(body.city),
    pinCode: String(body.pinCode || ''),
    pinCodeStatus: body.pinCodeStatus,
    lat,
    lng,
    verificationStatus: body.verificationStatus,
    verificationProvider: String(body.verificationProvider || ''),
    verifiedDisplayName: String(body.verifiedDisplayName || ''),
    verifiedAt: body.verifiedAt ? String(body.verifiedAt) : undefined,
  });
  res.status(201).json({ office });
});

app.delete('/api/companies/:companyId/offices/:officeId', (req, res) => {
  if (!assertTenant(req, res, req.params.companyId)) return;
  const deleted = deleteOfficeDb(req.params.companyId, req.params.officeId);
  res.json({ deleted });
});

// Shifts
app.post('/api/companies/:companyId/shifts', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  if (!getCompany(companyId)) {
    res.status(404).json({ error: 'Company not found.' });
    return;
  }
  const body = req.body || {};
  if (!String(body.name || '').trim() || !String(body.startTime || '').trim() || !String(body.endTime || '').trim()) {
    res.status(400).json({ error: 'Shift name, start time, and end time are required.' });
    return;
  }
  const startTime = String(body.startTime);
  const endTime = String(body.endTime);
  const shift = upsertShiftDb(companyId, {
    id: body.id || '',
    companyId,
    name: String(body.name),
    type: body.type || 'custom',
    startTime,
    endTime,
    reportingTime: String(body.reportingTime || startTime),
    crossesMidnight:
      typeof body.crossesMidnight === 'boolean'
        ? body.crossesMidnight || detectCrossesMidnight(startTime, endTime)
        : detectCrossesMidnight(startTime, endTime),
    pickupWindowMinutes: Number(body.pickupWindowMinutes || 60),
  });
  res.status(201).json({ shift });
});

app.delete('/api/companies/:companyId/shifts/:shiftId', (req, res) => {
  if (!assertTenant(req, res, req.params.companyId)) return;
  res.json({ deleted: deleteShiftDb(req.params.companyId, req.params.shiftId) });
});

// Vendors, Vehicles, Drivers
app.post('/api/companies/:companyId/vendors', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  if (!String(req.body?.name || '').trim()) {
    res.status(400).json({ error: 'Vendor name is required.' });
    return;
  }
  const vendor = upsertVendorDb(companyId, { ...req.body, companyId });
  res.status(201).json({ vendor });
});

app.delete('/api/companies/:companyId/vendors/:id', (req, res) => {
  if (!assertTenant(req, res, req.params.companyId)) return;
  res.json({ deleted: deleteVendorDb(req.params.companyId, req.params.id) });
});

app.post('/api/companies/:companyId/vehicles', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  const capacity = Number(req.body?.capacity);
  if (!String(req.body?.vehicleNumber || '').trim() || !Number.isFinite(capacity) || capacity < 1 || capacity > 60) {
    res.status(400).json({ error: 'Vehicle number and valid seating capacity (1–60) are required.' });
    return;
  }
  const vehicle = upsertVehicleDb(companyId, { ...req.body, capacity, companyId });
  res.status(201).json({ vehicle });
});

app.delete('/api/companies/:companyId/vehicles/:id', (req, res) => {
  if (!assertTenant(req, res, req.params.companyId)) return;
  res.json({ deleted: deleteVehicleDb(req.params.companyId, req.params.id) });
});

app.post('/api/companies/:companyId/drivers', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  if (!String(req.body?.name || '').trim()) {
    res.status(400).json({ error: 'Driver name is required.' });
    return;
  }
  const driver = upsertDriverDb(companyId, { ...req.body, companyId });
  res.status(201).json({ driver });
});

app.delete('/api/companies/:companyId/drivers/:id', (req, res) => {
  if (!assertTenant(req, res, req.params.companyId)) return;
  res.json({ deleted: deleteDriverDb(req.params.companyId, req.params.id) });
});

// Employees (single & transactional Save Verified Employees)
app.post('/api/companies/:companyId/employees', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  const actorEmail = typeof req.body?.actorEmail === 'string' ? req.body.actorEmail : 'admin';
  const result = upsertEmployeeDb(companyId, { ...req.body, companyId }, actorEmail);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.status(201).json({ employee: result.employee, addressChanged: Boolean(result.addressChanged) });
});

app.post('/api/companies/:companyId/employees/verify-save', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  const body = req.body || {};
  const records = Array.isArray(body.records) ? body.records : [];
  if (records.length === 0) {
    res.status(400).json({ error: 'Provide at least one employee record to save.' });
    return;
  }
  try {
    const result = saveVerifiedEmployeesTransaction(
      companyId,
      String(body.officeId || ''),
      String(body.shiftId || ''),
      records,
      String(body.verifiedBy || 'admin'),
      Boolean(body.allowUpdateExisting)
    );
    const statusCode = result.saved.length > 0 ? 200 : result.duplicates.length > 0 && result.failed.length === 0 ? 200 : 400;
    res.status(statusCode).json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Database transaction failed while saving employees.' });
  }
});

app.post('/api/companies/:companyId/employees/bulk-shift', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
  const shiftId = String(req.body?.shiftId || '');
  if (!ids.length || !shiftId) {
    res.status(400).json({ error: 'Employee IDs and shiftId are required.' });
    return;
  }
  const updated = bulkUpdateEmployeeShiftDb(companyId, ids, shiftId);
  res.json({ updated });
});

app.delete('/api/companies/:companyId/employees/:employeeId', (req, res) => {
  if (!assertTenant(req, res, req.params.companyId)) return;
  const actorEmail = typeof req.query?.actorEmail === 'string' ? req.query.actorEmail : 'admin';
  const result = deleteEmployeeDb(req.params.companyId, req.params.employeeId, actorEmail);
  if (!result.deleted) {
    res.status(404).json({ error: 'Employee not found or already deleted.' });
    return;
  }
  res.json({ deleted: true, softDeleted: true, affectedRosters: result.affectedRosters });
});

app.post('/api/companies/:companyId/employees/:employeeId/restore', (req, res) => {
  if (!assertTenant(req, res, req.params.companyId)) return;
  const actorEmail = typeof req.body?.actorEmail === 'string' ? req.body.actorEmail : 'admin';
  const restored = restoreEmployeeDb(req.params.companyId, req.params.employeeId, actorEmail);
  if (!restored) {
    res.status(404).json({ error: 'Deleted employee not found.' });
    return;
  }
  res.json({ employee: restored });
});

app.get('/api/companies/:companyId/employees/:employeeId/history', (req, res) => {
  if (!assertTenant(req, res, req.params.companyId)) return;
  const history = getEmployeeAddressHistoryDb(req.params.companyId, req.params.employeeId);
  res.json({ history });
});

// Roster Drafts (persisted across refresh)
app.get('/api/companies/:companyId/roster-draft', (req, res) => {
  if (!assertTenant(req, res, req.params.companyId)) return;
  res.json({ draft: getRosterDraftDb(req.params.companyId) });
});

app.put('/api/companies/:companyId/roster-draft', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  if (!getCompany(companyId)) {
    res.status(404).json({ error: 'Company not found.' });
    return;
  }
  const b = req.body || {};
  const draft = saveRosterDraftDb({
    companyId,
    officeId: String(b.officeId || ''),
    shiftId: String(b.shiftId || ''),
    rosterDate: String(b.rosterDate || ''),
    tripType: b.tripType === 'drop' ? 'drop' : 'pickup',
    maxRideMin: Number(b.maxRideMin || 60),
    currentStep: Math.min(5, Math.max(1, Number(b.currentStep || 1))) as 1 | 2 | 3 | 4 | 5,
    drafts: Array.isArray(b.drafts) ? b.drafts : [],
  });
  res.json({ draft });
});

app.delete('/api/companies/:companyId/roster-draft', (req, res) => {
  if (!assertTenant(req, res, req.params.companyId)) return;
  clearRosterDraftDb(req.params.companyId);
  res.json({ cleared: true });
});

// Rosters
app.post('/api/companies/:companyId/rosters', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  try {
    const saved = saveRosterDb({ ...req.body, companyId });
    res.status(201).json({ roster: saved });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save roster.' });
  }
});

app.put('/api/companies/:companyId/rosters/:rosterId', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  try {
    const saved = saveRosterDb({ ...req.body, id: req.params.rosterId, companyId });
    res.json({ roster: saved });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to update roster.' });
  }
});

app.patch('/api/companies/:companyId/rosters/:rosterId/status', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  const status = req.body?.status;
  if (!['draft', 'approved', 'locked'].includes(status)) {
    res.status(400).json({ error: 'Invalid roster status.' });
    return;
  }
  const updated = updateRosterStatusDb(companyId, req.params.rosterId, status, req.body?.actorEmail || 'admin');
  if (!updated) {
    res.status(404).json({ error: 'Roster not found.' });
    return;
  }
  res.json({ roster: updated });
});

app.delete('/api/companies/:companyId/rosters/:rosterId', (req, res) => {
  if (!assertTenant(req, res, req.params.companyId)) return;
  const actorEmail = typeof req.query?.actorEmail === 'string' ? req.query.actorEmail : 'admin';
  const deleted = deleteRosterDb(req.params.companyId, req.params.rosterId, actorEmail);
  if (!deleted) {
    res.status(404).json({ error: 'Roster not found.' });
    return;
  }
  res.json({ deleted: true });
});

app.post('/api/companies/:companyId/rosters/:rosterId/auto-assign-cabs', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  const ws = getCompanyWorkspace(companyId);
  if (!ws) {
    res.status(404).json({ error: 'Company not found.' });
    return;
  }
  const roster = ws.rosters.find((r) => r.id === req.params.rosterId);
  if (!roster) {
    res.status(404).json({ error: 'Roster not found.' });
    return;
  }
  // Detect vehicles already booked on overlapping trips (same date + shift + tripType)
  const busyVehicleIds = new Set<string>();
  for (const other of ws.rosters) {
    if (other.id === roster.id) continue;
    if (
      other.rosterDate === roster.rosterDate &&
      other.shiftId === roster.shiftId &&
      other.tripType === roster.tripType
    ) {
      for (const rt of other.routes) {
        if (rt.vehicleId) busyVehicleIds.add(rt.vehicleId);
      }
    }
  }
  const assigned = autoAssignCabsToRoutes(
    roster.routes,
    ws.vehicles,
    ws.drivers,
    ws.vendors,
    roster.shiftId,
    busyVehicleIds
  );
  const saved = saveRosterDb({
    ...roster,
    routes: assigned.routes,
    updatedAt: new Date().toISOString(),
  });
  res.json({
    roster: saved,
    warnings: assigned.warnings,
    fleetAssignedCount: assigned.fleetAssignedCount,
    typeOnlyCount: assigned.typeOnlyCount,
  });
});

// Complaints & Notifications
app.post('/api/companies/:companyId/complaints', (req, res) => {
  if (!assertTenant(req, res, req.params.companyId)) return;
  const complaint = addComplaintDb(req.params.companyId, req.body);
  res.status(201).json({ complaint });
});

app.patch('/api/companies/:companyId/complaints/:id', (req, res) => {
  if (!assertTenant(req, res, req.params.companyId)) return;
  updateComplaintStatusDb(req.params.companyId, req.params.id, req.body?.status || 'open', req.body?.resolutionNote);
  res.json({ ok: true });
});

app.post('/api/companies/:companyId/notifications', (req, res) => {
  if (!assertTenant(req, res, req.params.companyId)) return;
  const notification = addNotificationDb(req.params.companyId, String(req.body?.title || ''), String(req.body?.message || ''), req.body?.category || 'system');
  res.status(201).json({ notification });
});

app.patch('/api/companies/:companyId/notifications/:id/read', (req, res) => {
  if (!assertTenant(req, res, req.params.companyId)) return;
  markNotificationReadDb(req.params.companyId, req.params.id);
  res.json({ ok: true });
});

app.post('/api/companies/:companyId/notifications/read-all', (req, res) => {
  if (!assertTenant(req, res, req.params.companyId)) return;
  markAllNotificationsReadDb(req.params.companyId);
  res.json({ ok: true });
});

// --- Server-Side Binary Upload, Private Storage & AI OCR Extraction ---
interface RawExtractedRecord {
  pageNumber?: number;
  employeeCode?: string;
  name?: string;
  phone?: string;
  email?: string;
  addressLine?: string;
  city?: string;
  state?: string;
  pinCode?: string;
  shiftName?: string;
  pickupOrDrop?: string;
  officeName?: string;
  confidence?: string;
  uncertainFields?: string[];
  notes?: string;
}

function normalizePhoneDigits(phone: string): string {
  return phone.replace(/[^\d]/g, '');
}

function parseJsonStringArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.map(String).slice(0, 30);
  if (typeof val === 'string' && val.trim()) {
    try {
      const parsed = JSON.parse(val);
      if (Array.isArray(parsed)) return parsed.map(String).slice(0, 30);
    } catch {
      return val.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 30);
    }
  }
  return [];
}

function runMulterSingle(req: express.Request, res: express.Response): Promise<void> {
  return new Promise((resolve, reject) => {
    uploadSingle(req, res, (err: unknown) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function runMulterBatch(req: express.Request, res: express.Response): Promise<void> {
  return new Promise((resolve, reject) => {
    uploadBatch(req, res, (err: unknown) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

// Multi-file binary upload into private tenant storage (validates every file independently)
app.post('/api/uploads/batch', async (req, res) => {
  try {
    await runMulterBatch(req, res);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'One or more files exceed the 10 MB per-file limit.' });
      return;
    }
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to parse multipart upload.' });
    return;
  }

  const consentConfirmed = parseConsentFlag(req.body?.consentConfirmed ?? req.body?.privacyConsent);
  const companyId = sanitizeTenantId(String(req.body?.companyId || req.headers['x-company-id'] || 'canary-yellow-logistics'));
  const uploadSessionId = sanitizeTenantId(String(req.body?.uploadSessionId || `sess_${Date.now()}`));
  const files = (req.files as Express.Multer.File[]) || [];

  if (!consentConfirmed) {
    res.status(400).json({
      error: 'Privacy authorization is required before uploading employee files.',
    });
    return;
  }
  if (!files.length) {
    res.status(400).json({ error: 'Select at least one PDF, JPG, JPEG, PNG, or WEBP file to upload.' });
    return;
  }

  const results = files.map((file) => {
    const check = validateUploadedBinary({
      buffer: file.buffer,
      originalName: file.originalname,
      declaredMimeType: file.mimetype,
      consentConfirmed,
    });
    if (!check.valid || !check.detected) {
      return {
        fileName: check.safeFileName,
        ok: false,
        status: check.status,
        error: check.error,
      };
    }
    const stored = savePrivateUpload({
      companyId,
      uploadSessionId,
      buffer: file.buffer,
      originalName: file.originalname,
      safeFileName: check.safeFileName,
      mimeType: check.detected.mimeType,
    });
    return {
      ok: true,
      uploadId: stored.uploadId,
      companyId: stored.companyId,
      uploadSessionId: stored.uploadSessionId,
      fileName: stored.safeFileName,
      mimeType: stored.mimeType,
      sizeBytes: stored.sizeBytes,
      sha256: stored.sha256,
      privateFileUrl: `/api/uploads/${stored.companyId}/${stored.uploadId}/file?companyId=${encodeURIComponent(stored.companyId)}`,
    };
  });

  res.status(200).json({ companyId, uploadSessionId, files: results });
});

// List tenant-scoped private upload metadata
app.get('/api/uploads/:companyId', (req, res) => {
  const companyId = sanitizeTenantId(req.params.companyId);
  const callerCompany = sanitizeTenantId(String(req.headers['x-company-id'] || req.query.companyId || companyId));
  if (callerCompany !== companyId) {
    res.status(403).json({ error: 'Access denied for this company workspace.' });
    return;
  }
  cleanupExpiredTenantFiles(companyId);
  const items = readTenantMeta(companyId).map(({ relativePath: _rel, ...pub }) => pub);
  res.json({ companyId, uploads: items });
});

// Secure private file access (tenant-isolated, path-confined, never public static)
app.get('/api/uploads/:companyId/:uploadId/file', (req, res) => {
  const companyId = sanitizeTenantId(req.params.companyId);
  const callerCompanyRaw = req.headers['x-company-id'] || req.query.companyId;
  if (!callerCompanyRaw || sanitizeTenantId(String(callerCompanyRaw)) !== companyId) {
    res.status(403).json({ error: 'Tenant authorization required to access private employee documents.' });
    return;
  }

  const uploadId = String(req.params.uploadId || '').trim();
  const items = readTenantMeta(companyId);
  const hit = items.find((item) => item.uploadId === uploadId);
  if (!hit) {
    res.status(404).json({ error: 'Uploaded document not found or expired.' });
    return;
  }

  const tenantDir = getTenantDir(companyId);
  const fullPath = path.resolve(tenantDir, path.basename(hit.relativePath));
  if (!fullPath.startsWith(tenantDir + path.sep) || !fs.existsSync(fullPath)) {
    res.status(404).json({ error: 'Stored file missing on server.' });
    return;
  }

  res.setHeader('Content-Type', hit.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', `inline; filename="${hit.safeFileName}"`);
  fs.createReadStream(fullPath).pipe(res);
});

// Secure delete from private tenant storage
app.delete('/api/uploads/:companyId/:uploadId', (req, res) => {
  const companyId = sanitizeTenantId(req.params.companyId);
  const callerCompanyRaw = req.headers['x-company-id'] || req.query.companyId;
  if (!callerCompanyRaw || sanitizeTenantId(String(callerCompanyRaw)) !== companyId) {
    res.status(403).json({ error: 'Tenant authorization required to delete employee documents.' });
    return;
  }

  const uploadId = String(req.params.uploadId || '').trim();
  const items = readTenantMeta(companyId);
  const hit = items.find((item) => item.uploadId === uploadId);
  if (!hit) {
    res.status(404).json({ error: 'Upload record not found.' });
    return;
  }

  const tenantDir = getTenantDir(companyId);
  const fullPath = path.resolve(tenantDir, path.basename(hit.relativePath));
  if (fullPath.startsWith(tenantDir + path.sep) && fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
  }
  writeTenantMeta(
    companyId,
    items.filter((i) => i.uploadId !== uploadId)
  );
  res.json({ deleted: true, uploadId });
});

app.post('/api/smart-upload/extract', async (req, res) => {
  const contentType = (req.headers['content-type'] || '').toLowerCase();
  const isMultipart = contentType.includes('multipart/form-data');

  let rawBuffer: Buffer | null = null;
  let originalName = 'upload.bin';
  let declaredMimeType = '';
  let consentConfirmed = false;
  let companyId = 'canary-yellow-logistics';
  let uploadSessionId = `sess_${Date.now()}`;
  let knownShifts: string[] = [];
  let knownOffices: string[] = [];
  let skipOcrForValidationTest = false;

  if (isMultipart) {
    try {
      await runMulterSingle(req, res);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'File exceeds the 10 MB per-file upload limit.' });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to parse uploaded file.' });
      return;
    }

    const file = req.file;
    consentConfirmed = parseConsentFlag(req.body?.consentConfirmed ?? req.body?.privacyConsent);
    companyId = sanitizeTenantId(String(req.body?.companyId || req.headers['x-company-id'] || 'canary-yellow-logistics'));
    uploadSessionId = sanitizeTenantId(String(req.body?.uploadSessionId || `sess_${Date.now()}`));
    knownShifts = parseJsonStringArray(req.body?.knownShifts);
    knownOffices = parseJsonStringArray(req.body?.knownOffices);
    skipOcrForValidationTest = parseConsentFlag(req.body?.validateOnly);

    if (!consentConfirmed) {
      res.status(400).json({
        error: 'Privacy authorization is required. Confirm permission to process employee details before uploading.',
      });
      return;
    }
    if (!file) {
      res.status(400).json({
        error: 'No file received in upload field "file". Choose a valid PDF, JPG, JPEG, PNG, or WEBP file.',
      });
      return;
    }

    rawBuffer = file.buffer;
    originalName = file.originalname;
    declaredMimeType = file.mimetype;
  } else {
    // Backwards-compatible JSON path (normalizes both base64Data and dataBase64)
    const body = (req.body || {}) as Record<string, unknown>;
    originalName = String(body.fileName || '').trim();
    declaredMimeType = String(body.mimeType || '').trim();
    consentConfirmed = parseConsentFlag(body.consentConfirmed ?? body.privacyConsent);
    companyId = sanitizeTenantId(String(body.companyId || req.headers['x-company-id'] || 'canary-yellow-logistics'));
    uploadSessionId = sanitizeTenantId(String(body.uploadSessionId || `sess_${Date.now()}`));
    knownShifts = parseJsonStringArray(body.knownShifts);
    knownOffices = parseJsonStringArray(body.knownOffices);
    skipOcrForValidationTest = parseConsentFlag(body.validateOnly);

    if (!consentConfirmed) {
      res.status(400).json({
        error: 'Privacy authorization is required. Confirm permission to process employee details before uploading.',
      });
      return;
    }
    const rawB64 = String(body.base64Data ?? body.dataBase64 ?? '').trim();
    if (!originalName || rawB64.length < 4) {
      res.status(400).json({
        error: 'Missing file name or file data. Upload a valid PDF, JPG, JPEG, PNG, or WEBP file under 10 MB.',
      });
      return;
    }
    const cleaned = rawB64.includes(',') ? rawB64.split(',')[1].trim() : rawB64;
    rawBuffer = Buffer.from(cleaned, 'base64');
  }

  const check = validateUploadedBinary({
    buffer: rawBuffer,
    originalName,
    declaredMimeType,
    consentConfirmed,
  });

  if (!check.valid || !check.detected) {
    res.status(check.status).json({ error: check.error || 'Invalid uploaded file.' });
    return;
  }

  const stored = savePrivateUpload({
    companyId,
    uploadSessionId,
    buffer: rawBuffer,
    originalName,
    safeFileName: check.safeFileName,
    mimeType: check.detected.mimeType,
  });

  const mimeType = check.detected.mimeType;
  const mode = check.detected.mode;
  const fileName = check.safeFileName;
  const privateFileUrl = `/api/uploads/${stored.companyId}/${stored.uploadId}/file?companyId=${encodeURIComponent(stored.companyId)}`;

  recordUploadedFileDb({
    id: stored.uploadId,
    companyId: stored.companyId,
    uploadSessionId: stored.uploadSessionId,
    fileName,
    mimeType,
    mode,
    fileSizeBytes: stored.sizeBytes,
    sha256: stored.sha256,
    privatePath: stored.relativePath,
    status: skipOcrForValidationTest ? 'completed' : 'processing',
    consentConfirmed,
  });

  if (skipOcrForValidationTest) {
    res.json({
      uploadId: stored.uploadId,
      companyId: stored.companyId,
      uploadSessionId: stored.uploadSessionId,
      fileName,
      detectedMimeType: mimeType,
      sizeBytes: stored.sizeBytes,
      storageSaved: true,
      privateFileUrl,
      mode,
      validatedOnly: true,
      records: [],
      warnings: [],
      pagesDetected: 0,
    });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error:
        'File uploaded and stored securely, but OCR credentials are missing. Configure GEMINI_API_KEY on the server (or use Excel / CSV Upload for local parsing).',
      uploadId: stored.uploadId,
      privateFileUrl,
      storageSaved: true,
    });
    return;
  }

  const cleanedBase64 = rawBuffer.toString('base64');
  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const systemInstruction = [
    'You are an enterprise OCR and structured employee transportation data extraction engine.',
    'Extract EVERY employee record visible across all tables, WhatsApp screenshots, handwritten lists, scanned documents, or multi-page PDFs.',
    'For PDFs: read embedded text and visual scanned content across EVERY page and set pageNumber accurately for each record.',
    'CRITICAL INTEGRITY RULES:',
    '1. NEVER invent, guess, or fabricate missing employee names, phone numbers, employee IDs, addresses, PIN codes, or GPS coordinates.',
    '2. If a field is missing, leave it as an empty string "".',
    '3. If a field is blurry, partially occluded, ambiguous, or uncertain (e.g., handwritten digit), provide your best literal reading AND include the exact field key in uncertainFields.',
    '4. Set confidence to "high" only when all key fields are clearly legible, "medium" if minor uncertainty exists, or "low" if handwriting/image quality makes key fields uncertain.',
    '5. Valid keys for uncertainFields: employeeCode, name, phone, email, addressLine, city, state, pinCode, shiftName, pickupOrDrop, officeName.',
    '6. Normalize pickupOrDrop strictly to "pickup", "drop", or "both" (default "" if not specified).',
    knownShifts.length ? `Known company shifts (match only if clearly referenced): ${knownShifts.join(', ')}` : '',
    knownOffices.length ? `Known company offices (match only if clearly referenced): ${knownOffices.join(', ')}` : '',
    'If the document contains no readable employee records, return records: [] and explain why in warnings.',
  ]
    .filter(Boolean)
    .join('\n');

  const contentBlock =
    mimeType === 'application/pdf'
      ? { type: 'document' as const, mime_type: mimeType, data: cleanedBase64 }
      : { type: 'image' as const, mime_type: mimeType, data: cleanedBase64 };

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'low' },
      input: [
        contentBlock,
        {
          type: 'text',
          text: `Extract all employee transportation records from "${fileName}" (mode: ${mode}). Return structured JSON following the required schema.`,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            pagesDetected: { type: 'integer', description: 'Number of pages or distinct image panels detected.' },
            warnings: {
              type: 'array',
              items: { type: 'string' },
              description: 'Document-level legibility or formatting warnings.',
            },
            records: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  pageNumber: { type: 'integer' },
                  employeeCode: { type: 'string' },
                  name: { type: 'string' },
                  phone: { type: 'string' },
                  email: { type: 'string' },
                  addressLine: { type: 'string' },
                  city: { type: 'string' },
                  state: { type: 'string' },
                  pinCode: { type: 'string' },
                  shiftName: { type: 'string' },
                  pickupOrDrop: { type: 'string' },
                  officeName: { type: 'string' },
                  confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
                  uncertainFields: { type: 'array', items: { type: 'string' } },
                  notes: { type: 'string' },
                },
                required: ['name', 'addressLine', 'confidence', 'uncertainFields'],
              },
            },
          },
          required: ['pagesDetected', 'warnings', 'records'],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({
        error: 'The OCR engine returned an empty response. Please retry or check image clarity.',
      });
      return;
    }

    let parsedJson: { pagesDetected?: number; warnings?: string[]; records?: RawExtractedRecord[] };
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      res.status(502).json({
        error: 'Could not parse structured output from the OCR engine. Please retry with a clearer scan.',
      });
      return;
    }

    const rawRecords = Array.isArray(parsedJson.records) ? parsedJson.records : [];
    const seenCodes = new Set<string>();
    const seenPhones = new Set<string>();
    const seenNameAddr = new Set<string>();

    const normalized = rawRecords.map((rec, idx) => {
      const employeeCode = (rec.employeeCode || '').trim();
      const name = (rec.name || '').trim();
      const phone = (rec.phone || '').trim();
      const email = (rec.email || '').trim();
      const addressLine = (rec.addressLine || '').trim();
      const city = (rec.city || '').trim();
      const state = (rec.state || '').trim();
      const pinCode = (rec.pinCode || '').trim();
      const shiftName = (rec.shiftName || '').trim();
      const officeName = (rec.officeName || '').trim();
      const rawPd = (rec.pickupOrDrop || '').trim().toLowerCase();
      const pickupOrDrop: 'pickup' | 'drop' | 'both' =
        rawPd === 'pickup' ? 'pickup' : rawPd === 'drop' ? 'drop' : 'both';
      const confidence: 'high' | 'medium' | 'low' =
        rec.confidence === 'high' || rec.confidence === 'low' ? rec.confidence : 'medium';

      const uncertainFields = Array.isArray(rec.uncertainFields)
        ? rec.uncertainFields.map((f) => String(f).trim()).filter(Boolean)
        : [];
      const issues: string[] = [];

      if (!name) issues.push('Missing employee name');
      if (!addressLine) issues.push('Missing residential address');
      const digits = normalizePhoneDigits(phone);
      if (phone && (digits.length < 7 || digits.length > 15)) {
        issues.push('Check mobile number format');
        if (!uncertainFields.includes('phone')) uncertainFields.push('phone');
      } else if (!phone) {
        issues.push('Missing mobile number');
      }
      if (!city) issues.push('Missing city');
      if (pinCode && !/^[A-Za-z0-9\s-]{4,10}$/.test(pinCode)) {
        issues.push('Check PIN / postal code');
        if (!uncertainFields.includes('pinCode')) uncertainFields.push('pinCode');
      }
      if (rec.notes) issues.push(rec.notes);

      let isDuplicate = false;
      const codeKey = employeeCode.toLowerCase();
      const nameAddrKey = `${name.toLowerCase()}|${addressLine.toLowerCase()}`;
      if (codeKey && seenCodes.has(codeKey)) {
        isDuplicate = true;
        issues.push(`Duplicate Employee ID (${employeeCode})`);
      } else if (digits.length >= 7 && seenPhones.has(digits)) {
        isDuplicate = true;
        issues.push('Duplicate mobile number in uploaded batch');
      } else if (name && addressLine && seenNameAddr.has(nameAddrKey)) {
        isDuplicate = true;
        issues.push('Duplicate name & address');
      }
      if (codeKey) seenCodes.add(codeKey);
      if (digits.length >= 7) seenPhones.add(digits);
      if (name && addressLine) seenNameAddr.add(nameAddrKey);

      const validationStatus: 'valid' | 'needs_review' | 'duplicate' = isDuplicate
        ? 'duplicate'
        : confidence === 'low' || uncertainFields.length > 0 || !name || !addressLine || !city
        ? 'needs_review'
        : 'valid';

      return {
        tempId: `ext-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
        sourceFileName: fileName,
        pageNumber: typeof rec.pageNumber === 'number' && rec.pageNumber > 0 ? rec.pageNumber : 1,
        employeeCode,
        name,
        phone,
        email,
        addressLine,
        city,
        state,
        pinCode,
        shiftName,
        pickupOrDrop,
        officeName,
        confidence,
        uncertainFields,
        issues,
        validationStatus,
        isDuplicate,
        selected: validationStatus !== 'duplicate',
      };
    });

    const pagesDetected = typeof parsedJson.pagesDetected === 'number' ? parsedJson.pagesDetected : 1;
    recordUploadedFileDb({
      id: stored.uploadId,
      companyId: stored.companyId,
      uploadSessionId: stored.uploadSessionId,
      fileName,
      mimeType,
      mode,
      fileSizeBytes: stored.sizeBytes,
      sha256: stored.sha256,
      privatePath: stored.relativePath,
      status: normalized.length > 0 ? 'completed' : 'partial',
      extractedCount: normalized.length,
      pagesDetected,
      consentConfirmed,
    });
    if (normalized.length > 0) {
      saveOcrExtractionRecordsDb(stored.companyId, stored.uploadId, normalized);
    }

    res.json({
      uploadId: stored.uploadId,
      companyId: stored.companyId,
      uploadSessionId: stored.uploadSessionId,
      fileName,
      detectedMimeType: mimeType,
      sizeBytes: stored.sizeBytes,
      storageSaved: true,
      privateFileUrl,
      records: normalized,
      warnings: Array.isArray(parsedJson.warnings) ? parsedJson.warnings : [],
      pagesDetected,
      provider: 'gemini_helium_ocr',
    });
  } catch (err: unknown) {
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const message = err instanceof Error ? err.message : 'Unexpected OCR processing error.';
    console.error('Smart Upload OCR error:', status, message);

    if (status === 400 || status === 403 || message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
      res.status(status === 403 ? 403 : 400).json({
        error: 'OCR API authentication failed. Please verify the API key in Settings > Secrets.',
      });
      return;
    }
    if (status === 429 || message.includes('RESOURCE_EXHAUSTED')) {
      res.status(429).json({
        error: 'OCR quota limit reached. Wait a moment and retry, or check your billing tier in Settings > Secrets.',
      });
      return;
    }
    res.status(status >= 400 && status < 600 ? status : 502).json({
      error: `Document extraction failed: ${message.slice(0, 220)}`,
    });
  }
});

const geocodeSchema = z.object({
  query: z.string().min(3).max(400),
  expectedCity: z.string().max(120).optional(),
  expectedState: z.string().max(120).optional(),
  expectedPinCode: z.string().max(12).optional(),
  expectedLocality: z.string().max(200).optional(),
  referenceLat: z.number().min(-90).max(90).optional(),
  referenceLng: z.number().min(-180).max(180).optional(),
  maxDistanceFromOfficeKm: z.number().min(5).max(500).optional(),
});

const reverseGeocodeSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

app.post('/api/geocode', async (req, res) => {
  const parsed = geocodeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid geocode query.' });
    return;
  }
  try {
    const { query, ...opts } = parsed.data;
    const result = await verifyAddress(query.trim(), opts);
    if (!result.primary) {
      res.status(404).json({
        error: result.error || 'Address not found. Please refine the address or pin the location manually.',
        status: 'failed',
        strictStatus: 'failed',
        verificationReason: result.verificationReason,
        parsed: result.parsed,
        provider: result.provider,
        candidates: [],
      });
      return;
    }
    res.json({
      ...result.primary,
      status: result.status,
      strictStatus: result.strictStatus,
      verificationReason: result.verificationReason,
      parsed: result.parsed,
      candidates: result.candidates,
    });
  } catch (err) {
    console.error('Geocoding request error:', err);
    res.status(504).json({ error: 'Geocoding request timed out. Please try again or set coordinates on the map.' });
  }
});

app.post('/api/geocode/verify', async (req, res) => {
  const parsed = geocodeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter at least 3 characters to verify an address.' });
    return;
  }
  try {
    const { query, ...opts } = parsed.data;
    const result = await verifyAddress(query.trim(), opts);
    if (!result.primary) {
      res.status(404).json({
        ...result,
        error: result.error || 'Address could not be verified. Check spelling or select the building pin on the map.',
      });
      return;
    }
    res.json(result);
  } catch (err) {
    console.error('Verify address error:', err);
    res.status(504).json({
      status: 'failed',
      strictStatus: 'failed',
      verificationReason: 'Location verification timed out. Please retry.',
      provider: getActiveGeocodingProviderLabel(),
      error: 'Location verification timed out. Please retry.',
      candidates: [],
      primary: null,
    });
  }
});

// Live Address Autocomplete (Google -> Mapbox -> Photon OSM + India Post PIN verification)
app.post('/api/geocode/suggest', async (req, res) => {
  const parsed = geocodeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter at least 3 characters to search addresses.' });
    return;
  }
  try {
    const { query, ...opts } = parsed.data;
    const result = await suggestAddresses(query.trim(), opts);
    res.json(result);
  } catch (err) {
    console.error('Address suggest error:', err);
    res.status(504).json({ error: 'Address search timed out. Try a shorter query or pin manually.' });
  }
});

app.post('/api/geocode/reverse', async (req, res) => {
  const parsed = reverseGeocodeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid latitude and longitude are required.' });
    return;
  }
  try {
    const match = await reverseGeocode(parsed.data.lat, parsed.data.lng);
    if (!match) {
      res.status(404).json({ error: 'No address found for this map pin.' });
      return;
    }
    res.json({ match });
  } catch {
    res.status(504).json({ error: 'Reverse geocoding timed out.' });
  }
});

// Coordinate consistency audit (detects missing, outside-India, far-from-office, city-only, and duplicate generic coords)
app.post('/api/companies/:companyId/employees/audit', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  const ws = getCompanyWorkspace(companyId);
  if (!ws) {
    res.status(404).json({ error: 'Company not found.' });
    return;
  }
  const officeId = typeof req.body?.officeId === 'string' ? req.body.officeId : '';
  const office = ws.offices.find((o) => o.id === officeId) || ws.offices[0];
  const employees = listEmployeesDb(companyId);
  const issuesMap = auditEmployeeCoordinates(
    employees.map((e) => ({
      id: e.id,
      name: e.name,
      addressLine: e.address?.addressLine || e.locality || '',
      city: e.city,
      lat: e.lat,
      lng: e.lng,
      verificationStatus: e.verificationStatus,
      geocodePrecision: e.geocodePrecision,
    })),
    office ? { lat: office.lat, lng: office.lng } : undefined
  );
  const issues: Record<string, ReturnType<typeof issuesMap.get>> = {};
  for (const [id, list] of issuesMap.entries()) {
    issues[id] = list;
  }
  res.json({ total: employees.length, flaggedCount: issuesMap.size, issues });
});

app.patch('/api/companies/:companyId/employees/:employeeId/verification', (req, res) => {
  const companyId = req.params.companyId;
  if (!assertTenant(req, res, companyId)) return;
  const schema = z.object({
    lat: z.number().min(-90).max(90).nullable().optional(),
    lng: z.number().min(-180).max(180).nullable().optional(),
    verificationStatus: z.enum(['auto_verified', 'manually_verified', 'approximate', 'needs_review', 'failed']),
    verificationReason: z.string().max(400).optional(),
    verificationConfidence: z.enum(['high', 'medium', 'low']).optional(),
    geocodePrecision: z.enum(['rooftop', 'street', 'locality', 'city', 'pin', 'manual_pin', 'unknown']).optional(),
    pinCode: z.string().max(12).optional(),
    pinCodeStatus: z.enum(['verified', 'verification_required', 'missing']).optional(),
    verificationProvider: z.string().max(100).optional(),
    verifiedDisplayName: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid verification payload.' });
    return;
  }
  const updated = updateEmployeeVerificationDb(companyId, req.params.employeeId, parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'Employee not found.' });
    return;
  }
  res.json({ employee: updated });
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
      verificationStatus: z.enum(['auto_verified', 'manually_verified', 'approximate', 'needs_review', 'failed']).optional(),
      geocodePrecision: z.enum(['rooftop', 'street', 'locality', 'city', 'pin', 'manual_pin', 'unknown']).optional(),
    })
  ),
  vehicles: z.array(
    z.object({
      id: z.string(),
      companyId: z.string(),
      vehicleNumber: z.string(),
      vehicleModel: z.string().optional(),
      vehicleType: z.string(),
      capacity: z.number().int().min(1).max(60),
      includesDriverInCapacity: z.boolean().optional(),
      vendorId: z.string(),
      assignedDriverId: z.string().optional(),
      driverName: z.string().optional(),
      driverMobile: z.string().optional(),
      assignedShiftId: z.string().optional(),
      available: z.boolean(),
      status: z.enum(['active', 'maintenance', 'inactive']),
    })
  ).optional().default([]),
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
  ).optional().default([]),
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
  ).optional().default([]),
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
  includeApproximate: z.boolean().optional().default(true),
  preferredMaxGroupSize: z.number().int().min(2).max(12).optional().default(6),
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
  const includeApprox = payload.includeApproximate !== false;
  const validEmployees = activeEmployees.filter((e) => isUsableForRouting(e, includeApprox));

  const companyExists = Boolean(getCompany(payload.office.companyId));
  const jobId = companyExists
    ? createRouteJobDb({
        companyId: payload.office.companyId,
        officeId: payload.office.id,
        shiftId: payload.shift.id,
        rosterDate: payload.rosterDate,
        tripType: payload.tripType,
        employeeCount: validEmployees.length,
        vehicleCount: payload.vehicles.length,
      })
    : `job-ephemeral-${Date.now()}`;

  try {
    // Build real road distance & duration matrix: index 0 = office, 1..N = valid employees
    const points = [
      { lat: payload.office.lat, lng: payload.office.lng },
      ...validEmployees.map((e) => ({ lat: e.lat!, lng: e.lng! })),
    ];

    const matrix = points.length >= 2 ? await fetchOsrmMatrix(points) : buildHaversineFallbackMatrix(points);

    // Compute 3 feasible alternatives (works WITH or WITHOUT registered fleet vehicles!)
    const alternatives = solveCVRPTWAlternatives({
      ...payload,
      employees: activeEmployees,
      validEmployees,
      matrix,
      preferredMaxGroupSize: payload.preferredMaxGroupSize,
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

    const routingProvider =
      matrix.provider === 'osrm'
        ? 'OSRM Road Matrix (OpenStreetMap)'
        : matrix.provider === 'google_routes'
        ? 'Google Routes API'
        : 'Geometric Fallback (1.32x road factor)';

    const solverEngine = process.env.OPTIMIZATION_SERVICE_URL
      ? 'Google OR-Tools CVRPTW (External)'
      : 'SmartCab Multi-Objective CVRPTW Engine';

    let savedRoster = null;
    if (companyExists && primary) {
      const now = new Date().toISOString();
      savedRoster = saveRosterDb({
        id: `rst-${Date.now()}`,
        companyId: payload.office.companyId,
        officeId: payload.office.id,
        officeName: payload.office.name,
        shiftId: payload.shift.id,
        shiftName: payload.shift.name,
        shiftCrossesMidnight: payload.shift.crossesMidnight,
        rosterDate: payload.rosterDate,
        tripType: payload.tripType,
        status: 'draft',
        routingProvider,
        solverEngine,
        totalEmployees: activeEmployees.length,
        assignedEmployees: primary.assignedEmployees,
        totalDistanceKm: primary.totalDistanceKm,
        totalDurationMin: primary.totalDurationMin,
        routes: primary.routes,
        unassigned: primary.unassigned,
        constraints: payload.constraints,
        weights: payload.weights,
        createdAt: now,
        updatedAt: now,
      });
      completeRouteJobDb(jobId, {
        status: 'completed',
        routingProvider,
        solverEngine,
        rosterId: savedRoster.id,
      });
    }

    res.json({
      jobId,
      roster: savedRoster,
      routingProvider,
      solverEngine,
      matrixNote: matrix.note,
      alternatives,
    });
  } catch (err) {
    if (companyExists) {
      completeRouteJobDb(jobId, {
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : 'Optimization failed.',
      });
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Route optimization failed.' });
  }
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
