import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { evaluateRosterReadiness } from '../src/lib/rosterReadiness.ts';
import { buildRosterExportRows, buildDriverRouteSheetRows } from '../src/lib/exports.ts';
import type { Company, EmployeeFull, Office, Roster, Shift, Vehicle } from '../src/lib/types.ts';

const BASE = 'http://localhost:3000';
const DB_PATH = path.resolve(process.cwd(), '.smartcab_data/smartcab.db');

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

async function runTest(name: string, fn: () => Promise<string>) {
  try {
    const detail = await fn();
    results.push({ name, passed: true, detail });
    console.log(`PASS | ${name} — ${detail}`);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    results.push({ name, passed: false, detail });
    console.error(`FAIL | ${name} — ${detail}`);
  }
}

async function api(urlPath: string, init?: RequestInit) {
  const res = await fetch(`${BASE}${urlPath}`, init);
  const text = await res.text();
  let json: Record<string, any> = {};
  try {
    json = JSON.parse(text || '{}');
  } catch {
    json = { raw: text };
  }
  return { status: res.status, ok: res.ok, json };
}

function makeMinimalValidPdf(text: string): Buffer {
  const safe = text.replace(/[()\\]/g, ' ');
  const content = `BT /F1 12 Tf 40 720 Td (${safe}) Tj ET`;
  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >> endobj\n',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
    `5 0 obj << /Length ${Buffer.byteLength(content, 'utf8')} >> stream\n${content}\nendstream endobj\n`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += o;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

// Valid 1x1 PNG binary
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8cfc0f01f00050001ff89993d1d0000000049454e44ae426082',
  'hex'
);

async function main() {
  let tempCompanyId = '';
  let tempOffice: Office | null = null;
  let tempShift: Shift | null = null;
  let savedEmployees: EmployeeFull[] = [];
  let tempVehicle: Vehicle | null = null;
  let generatedRoster: Roster | null = null;

  try {
    // 0. Health & SQLite verification
    await runTest('Health Check & Persistent SQLite', async () => {
      const { ok, json } = await api('/api/health');
      assert.equal(ok, true, 'Health endpoint should be 200');
      assert.equal(json.database, 'sqlite_persistent');
      assert.equal(fs.existsSync(DB_PATH), true, 'SQLite DB file must exist on disk');
      return `database=${json.database}, ocrConfigured=${json.ocrConfigured}`;
    });

    // Test A: Default Canary Yellow Logistics (no Meridian/Kestrel) + Dynamic Company & Office creation
    await runTest('Test A: Clean Seed + Dynamic Company & Office Creation', async () => {
      const list = await api('/api/companies');
      assert.equal(list.ok, true);
      const companies: Company[] = list.json.companies || [];
      assert.ok(companies.some((c) => c.name === 'Canary Yellow Logistics'), 'Must include Canary Yellow Logistics');
      assert.equal(companies.some((c) => /Meridian|Kestrel/i.test(c.name)), false, 'Hardcoded demo companies must be gone');

      const canaryWs = await api('/api/companies/canary-yellow-logistics/workspace', {
        headers: { 'x-company-id': 'canary-yellow-logistics' },
      });
      assert.equal(canaryWs.ok, true);
      const mohaliHq = (canaryWs.json.offices as Office[]).find((o) => o.name === 'Mohali HQ');
      assert.ok(mohaliHq, 'Canary Yellow must have Mohali HQ office');
      assert.ok(mohaliHq.address.includes('Bestech Business Tower-A'), 'Mohali HQ must contain Bestech Business Tower-A');
      assert.ok(Math.abs(mohaliHq.lat - 30.675883) < 0.01 && Math.abs(mohaliHq.lng - 76.740344) < 0.01);

      const canaryShifts = canaryWs.json.shifts as Shift[];
      assert.equal(canaryShifts.length, 2, 'Canary Yellow must have 2 overnight shifts');
      assert.ok(canaryShifts.every((s) => s.crossesMidnight === true));

      // Create dynamic test company
      const created = await api('/api/companies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'E2E Verification Logistics',
          contactPerson: 'QA Lead',
          contactNumber: '9876500000',
          contactEmail: 'qa@e2e.local',
          country: 'India',
          state: 'Punjab',
          city: 'Mohali',
        }),
      });
      assert.equal(created.status, 201, `Expected 201 creating company, got ${created.status}`);
      tempCompanyId = created.json.company.id;

      // Test live address autocomplete endpoint
      const suggest = await api('/api/geocode/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: 'Bestech Business Tower Sector 66 Mohali' }),
      });
      assert.equal(suggest.ok, true);
      assert.ok(Array.isArray(suggest.json.suggestions));

      // Create dynamic office
      const officeRes = await api(`/api/companies/${tempCompanyId}/offices`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-company-id': tempCompanyId },
        body: JSON.stringify({
          name: 'E2E Sector 66 Depot',
          address: 'Bestech Business Tower-A, Sector 66, Mohali, Punjab',
          city: 'Mohali',
          state: 'Punjab',
          country: 'India',
          pinCode: '160062',
          lat: 30.675883,
          lng: 76.740344,
        }),
      });
      assert.equal(officeRes.status, 201);
      tempOffice = officeRes.json.office;
      return `company=${tempCompanyId}, office=${tempOffice?.id}, suggestions=${suggest.json.suggestions.length}`;
    });

    // Test B: Overnight shift creation & verification
    await runTest('Test B: Overnight Shift Persistence (17:30–02:30)', async () => {
      const shiftRes = await api(`/api/companies/${tempCompanyId}/shifts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-company-id': tempCompanyId },
        body: JSON.stringify({
          name: 'Shift 1 (Overnight)',
          type: 'evening',
          startTime: '17:30',
          endTime: '02:30',
          reportingTime: '17:15',
          pickupWindowMinutes: 60,
        }),
      });
      assert.equal(shiftRes.status, 201);
      tempShift = shiftRes.json.shift;
      assert.equal(tempShift?.crossesMidnight, true, '17:30-02:30 must auto-detect crossesMidnight=true');
      return `shift=${tempShift?.id}, crossesMidnight=${tempShift?.crossesMidnight}`;
    });

    // Test C: Multipart PDF Upload with application/octet-stream (1000283079.pdf case)
    await runTest('Test C: Multipart PDF Upload (octet-stream) + DB Recording', async () => {
      const pdfBuf = makeMinimalValidPdf('EMP-901 Aarti Verma 9876511111 Sector 70 Mohali Punjab 160071');
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(pdfBuf)], { type: 'application/octet-stream' }), '1000283079.pdf');
      form.append('companyId', tempCompanyId);
      form.append('uploadSessionId', 'e2e-session-1');
      form.append('consentConfirmed', 'true');
      form.append('mode', 'document');
      form.append('knownShifts', JSON.stringify(['Shift 1 (Overnight)']));
      form.append('knownOffices', JSON.stringify(['E2E Sector 66 Depot']));

      const res = await fetch(`${BASE}/api/smart-upload/extract`, {
        method: 'POST',
        headers: { 'x-company-id': tempCompanyId },
        body: form,
      });
      const json = await res.json();
      assert.equal(res.status, 200, `PDF upload failed with ${res.status}: ${JSON.stringify(json)}`);
      assert.ok(json.uploadId, 'Expected uploadId from DB recording');

      const db = new DatabaseSync(DB_PATH);
      const row = db.prepare('SELECT id, mime_type, status FROM uploaded_files WHERE id = ?').get(json.uploadId) as any;
      db.close();
      assert.ok(row, 'Uploaded PDF metadata must be persisted in uploaded_files table');
      return `uploadId=${json.uploadId}, mime=${row.mime_type}, extracted=${(json.records || []).length}`;
    });

    // Test D: Multipart PNG Image Upload
    await runTest('Test D: Multipart PNG Image Upload', async () => {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(TINY_PNG)], { type: 'image/png' }), 'roster_photo.png');
      form.append('companyId', tempCompanyId);
      form.append('uploadSessionId', 'e2e-session-1');
      form.append('consentConfirmed', 'true');
      form.append('mode', 'image');

      const res = await fetch(`${BASE}/api/smart-upload/extract`, {
        method: 'POST',
        headers: { 'x-company-id': tempCompanyId },
        body: form,
      });
      const json = await res.json();
      // Even a 1x1 blank PNG should be accepted cleanly (200 with 0 rows or clear OCR message, never 400 Invalid upload payload)
      assert.notEqual(json.error, 'Invalid upload payload', 'Must never return legacy Invalid upload payload');
      assert.ok(res.status === 200 || res.status === 422, `Unexpected status ${res.status}: ${JSON.stringify(json)}`);
      return `status=${res.status}, uploadId=${json.uploadId || 'n/a'}, records=${(json.records || []).length}`;
    });

    // Edge cases: spoofed PDF, empty file, missing consent, tenant mismatch
    await runTest('Edge Cases: Spoofed PDF, Empty File, Missing Consent, Tenant Guard', async () => {
      // Spoofed PDF
      const spoofForm = new FormData();
      spoofForm.append('file', new Blob([new Uint8Array(Buffer.from('NOT A PDF AT ALL'))], { type: 'application/pdf' }), 'fake.pdf');
      spoofForm.append('companyId', tempCompanyId);
      spoofForm.append('consentConfirmed', 'true');
      const spoofRes = await fetch(`${BASE}/api/smart-upload/extract`, {
        method: 'POST',
        headers: { 'x-company-id': tempCompanyId },
        body: spoofForm,
      });
      assert.equal(spoofRes.status, 400, 'Spoofed PDF must be rejected with 400');

      // Missing consent
      const noConsentForm = new FormData();
      noConsentForm.append('file', new Blob([new Uint8Array(TINY_PNG)], { type: 'image/png' }), 'ok.png');
      noConsentForm.append('companyId', tempCompanyId);
      noConsentForm.append('consentConfirmed', 'false');
      const noConsentRes = await fetch(`${BASE}/api/smart-upload/extract`, {
        method: 'POST',
        headers: { 'x-company-id': tempCompanyId },
        body: noConsentForm,
      });
      assert.equal(noConsentRes.status, 400, 'Missing consent must be rejected with 400');

      // Tenant isolation check
      const tenantRes = await api(`/api/companies/${tempCompanyId}/workspace`, {
        headers: { 'x-company-id': 'canary-yellow-logistics' },
      });
      assert.equal(tenantRes.status, 403, 'Cross-tenant header mismatch must return 403');
      return 'spoofedPDF=400, missingConsent=400, crossTenant=403';
    });

    // Test E: Transactional Save Verified Employees + duplicate detection + per-record error reporting
    await runTest('Test E: Save Verified Employees (Transaction, Duplicates, Errors)', async () => {
      assert.ok(tempOffice && tempShift);
      const save1 = await api(`/api/companies/${tempCompanyId}/employees/verify-save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-company-id': tempCompanyId },
        body: JSON.stringify({
          officeId: tempOffice!.id,
          shiftId: tempShift!.id,
          allowUpdateExisting: false,
          records: [
            {
              tempId: 't1',
              employeeCode: 'E2E-101',
              name: 'Aarti Verma',
              phone: '9876511111',
              addressLine: 'House 214, Sector 70, Mohali',
              city: 'Mohali',
              state: 'Punjab',
              pinCode: '160071',
              serviceType: 'both',
              lat: 30.7016,
              lng: 76.7209,
            },
            {
              tempId: 't2',
              employeeCode: 'E2E-102',
              name: 'Rohan Gill',
              phone: '9876522222',
              addressLine: 'House 45, Sector 45, Chandigarh',
              city: 'Chandigarh',
              state: 'Chandigarh',
              pinCode: '160047',
              serviceType: 'both',
              lat: 30.7069,
              lng: 76.7438,
            },
            {
              tempId: 't3',
              employeeCode: 'E2E-103',
              name: 'Simran Kaur',
              phone: '9876533333',
              addressLine: 'Phase 7, Mohali',
              city: 'Mohali',
              state: 'Punjab',
              pinCode: '160062',
              serviceType: 'both',
              lat: 30.7082,
              lng: 76.7042,
            },
            {
              tempId: 't-bad',
              employeeCode: 'E2E-BAD',
              name: '',
              addressLine: '',
              city: '',
            },
          ],
        }),
      });
      assert.equal(save1.ok, true, `verify-save failed: ${JSON.stringify(save1.json)}`);
      assert.equal(save1.json.saved.length, 3, 'Should save 3 valid records');
      assert.equal(save1.json.failed.length, 1, 'Should report 1 invalid record');
      savedEmployees = save1.json.saved;

      // Retry same valid record -> must report duplicate, NOT insert twice
      const save2 = await api(`/api/companies/${tempCompanyId}/employees/verify-save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-company-id': tempCompanyId },
        body: JSON.stringify({
          officeId: tempOffice!.id,
          shiftId: tempShift!.id,
          allowUpdateExisting: false,
          records: [
            {
              tempId: 't1-dup',
              employeeCode: 'E2E-101',
              name: 'Aarti Verma',
              addressLine: 'House 214, Sector 70, Mohali',
              city: 'Mohali',
            },
          ],
        }),
      });
      assert.equal(save2.ok, true);
      assert.equal(save2.json.saved.length, 0);
      assert.equal(save2.json.duplicates.length, 1, 'Duplicate employee code must be flagged');
      return `saved=3, failed=1, duplicatesOnRetry=1`;
    });

    // Draft persistence across refresh
    await runTest('Roster Draft Persistence (PUT/GET/DELETE)', async () => {
      const putRes = await api(`/api/companies/${tempCompanyId}/roster-draft`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-company-id': tempCompanyId },
        body: JSON.stringify({
          officeId: tempOffice!.id,
          shiftId: tempShift!.id,
          currentStep: 4,
          rosterDate: '2026-12-20',
          tripType: 'drop',
          maxRideMin: 60,
          drafts: savedEmployees.map((e) => ({ tempId: e.id, name: e.name, city: e.city })),
        }),
      });
      assert.equal(putRes.ok, true);
      const getRes = await api(`/api/companies/${tempCompanyId}/roster-draft`, {
        headers: { 'x-company-id': tempCompanyId },
      });
      assert.equal(getRes.ok, true);
      assert.equal(getRes.json.draft.currentStep, 4);
      return `draft step=${getRes.json.draft.currentStep}, drafts=${getRes.json.draft.drafts.length}`;
    });

    // Test F: Geocoding verification
    await runTest('Test F: Live Geocoding Endpoint', async () => {
      const geo = await api('/api/geocode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: 'Sector 70, Mohali, Punjab, India' }),
      });
      assert.equal(geo.ok, true, `Geocode failed: ${JSON.stringify(geo.json)}`);
      assert.equal(typeof geo.json.lat, 'number');
      assert.equal(typeof geo.json.lng, 'number');
      return `provider=${geo.json.provider}, lat=${geo.json.lat}, lng=${geo.json.lng}`;
    });

    // Test G: Centralized Readiness Check (allows route generation without vehicles, emits warning)
    await runTest('Test G: Roster Readiness Gate (No Vehicles Warning -> Ready With Fleet)', async () => {
      assert.ok(tempOffice && tempShift);
      const withoutVehicles = evaluateRosterReadiness({
        companyId: tempCompanyId,
        office: tempOffice!,
        shift: tempShift!,
        rosterDate: '2026-12-20',
        savedEmployees,
        selectedDraftCount: savedEmployees.length,
        unsavedDraftCount: 0,
        vehicles: [],
        hasGeneratedRoster: false,
      });
      assert.equal(withoutVehicles.ready, true);
      assert.ok(withoutVehicles.warnings.some((w) => w.code === 'no_vehicles_yet'));

      const vRes = await api(`/api/companies/${tempCompanyId}/vehicles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-company-id': tempCompanyId },
        body: JSON.stringify({
          vehicleNumber: 'PB-65-E2E-001',
          vehicleType: 'Sedan (4-Seater)',
          capacity: 4,
          vendorId: '',
          available: true,
          status: 'active',
        }),
      });
      assert.equal(vRes.ok, true);
      tempVehicle = vRes.json.vehicle;

      const ready = evaluateRosterReadiness({
        companyId: tempCompanyId,
        office: tempOffice!,
        shift: tempShift!,
        rosterDate: '2026-12-20',
        savedEmployees,
        selectedDraftCount: savedEmployees.length,
        unsavedDraftCount: 0,
        vehicles: [tempVehicle!],
        hasGeneratedRoster: false,
      });
      assert.equal(ready.ready, true, `Expected ready=true, got blockers: ${JSON.stringify(ready.blockers)}`);
      return `beforeWarnings=[${withoutVehicles.warnings.map((w) => w.code).join(',')}], afterReady=true`;
    });

    // Test H & I: Route Optimization + Overnight +1d Drop + DB Persistence
    await runTest('Test H & I: Real Route Optimization, Overnight (+1d), & DB Persistence', async () => {
      assert.ok(tempOffice && tempShift && tempVehicle);
      const vRes2 = await api(`/api/companies/${tempCompanyId}/vehicles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-company-id': tempCompanyId },
        body: JSON.stringify({
          vehicleNumber: 'PB-65-E2E-002',
          vehicleType: 'Sedan (4-Seater)',
          capacity: 4,
          vendorId: '',
          available: true,
          status: 'active',
        }),
      });
      assert.equal(vRes2.ok, true);
      const tempVehicle2: Vehicle = vRes2.json.vehicle;

      const optRes = await api('/api/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-company-id': tempCompanyId },
        body: JSON.stringify({
          office: tempOffice,
          shift: tempShift,
          rosterDate: '2026-12-20',
          tripType: 'drop',
          employees: savedEmployees.map(({ address: _a, ...rest }) => rest),
          vehicles: [tempVehicle, tempVehicle2],
          drivers: [],
          vendors: [],
          constraints: {
            maxRideDurationMin: 60,
            maxDetourRatio: 2.5,
            pickupWindowMinutes: 60,
            bufferBeforeReportingMin: 15,
            serviceTimePerStopMin: 2,
          },
          weights: { distanceWeight: 70, durationWeight: 80, detourWeight: 60, balanceWeight: 50 },
        }),
      });
      assert.equal(optRes.ok, true, `Optimize failed: ${JSON.stringify(optRes.json)}`);
      assert.ok(optRes.json.jobId, 'Expected persisted route_generation_jobs jobId');
      generatedRoster = optRes.json.roster;
      assert.ok(generatedRoster, 'Expected persisted roster returned from /api/optimize');
      assert.equal(generatedRoster.assignedEmployees, 3, `Expected 3 assigned, got ${generatedRoster.assignedEmployees} (unassigned: ${JSON.stringify(generatedRoster.unassigned)})`);
      assert.ok(generatedRoster.routes.length >= 1, 'Should generate at least 1 cab route');
      assert.equal(generatedRoster.shiftCrossesMidnight, true, 'Overnight flag must persist');

      const firstStop = generatedRoster.routes[0]?.stops[0];
      assert.ok(firstStop, 'Expected stop ETA in generated route');
      const nextDayRoll = String(firstStop.etaDate || '').startsWith('2026-12-21');
      assert.equal(nextDayRoll, true, `Expected overnight drop date 2026-12-21, got ${firstStop.etaDate}`);

      const ws = await api(`/api/companies/${tempCompanyId}/workspace`, {
        headers: { 'x-company-id': tempCompanyId },
      });
      assert.equal(ws.ok, true);
      assert.ok((ws.json.rosters as Roster[]).some((r) => r.id === generatedRoster!.id), 'Roster must persist in workspace');
      return `jobId=${optRes.json.jobId}, cabs=${generatedRoster.routes.length}, assigned=${generatedRoster.assignedEmployees}, nextDay=${firstStop.etaDate} ${firstStop.etaTime}, provider=${generatedRoster.routingProvider}`;
    });

    // Test J: Excel / Driver Route Sheet Export Row Builders
    await runTest('Test J: Roster & Driver Sheet Export Row Generation', async () => {
      assert.ok(generatedRoster);
      const rosterRows = buildRosterExportRows(generatedRoster!);
      const driverRows = buildDriverRouteSheetRows(generatedRoster!, 'E2E Verification Logistics');
      assert.equal(rosterRows.length, 3, 'Expected 3 employee rows in roster export');
      assert.equal(driverRows.length, 3, 'Expected 3 stop rows in driver route sheet');
      return `rosterRows=${rosterRows.length}, driverRows=${driverRows.length}`;
    });
  } finally {
    // Cleanup ONLY the temporary E2E company so Canary Yellow Logistics remains untouched and clean
    if (tempCompanyId) {
      try {
        const db = new DatabaseSync(DB_PATH);
        db.exec('PRAGMA foreign_keys = ON;');
        db.prepare('DELETE FROM companies WHERE id = ?').run(tempCompanyId);
        db.close();
      } catch (err) {
        console.error('Cleanup error:', err);
      }
      const uploadDir = path.resolve(process.cwd(), '.private_uploads', tempCompanyId);
      if (fs.existsSync(uploadDir)) {
        fs.rmSync(uploadDir, { recursive: true, force: true });
      }
    }
  }

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed out of ${results.length} tests`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
