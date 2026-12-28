import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import {
  buildAllocationReportRows,
  buildDriverRouteSheetRows,
  buildEmployeeReportRows,
  buildRosterExportRows,
} from '../src/lib/exports.ts';
import { formatTime12Hour } from '../src/lib/i18n.ts';
import {
  getKolkataTodayDate,
  getVehiclePassengerCapacity,
  recommendCabType,
} from '../src/lib/optimizer.ts';
import type { EmployeeFull, Office, Roster, Shift } from '../src/lib/types.ts';

const API_BASE = 'http://127.0.0.1:3000';
const DB_PATH = path.resolve('.smartcab_data/smartcab.db');

interface CleanupIds {
  companyId?: string;
}

function getLiveBaseline(): Record<string, number> {
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  try {
    const tables = ['companies', 'offices', 'shifts', 'employees', 'rosters', 'vehicles', 'drivers', 'vendors'];
    const out: Record<string, number> = {};
    for (const t of tables) {
      const row = db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get() as { c: number };
      out[t] = row.c;
    }
    const cylEmp = db
      .prepare(`SELECT COUNT(*) AS c FROM employees WHERE company_id = 'canary-yellow-logistics'`)
      .get() as { c: number };
    const cylRos = db
      .prepare(`SELECT COUNT(*) AS c FROM rosters WHERE company_id = 'canary-yellow-logistics'`)
      .get() as { c: number };
    out.cylEmployees = cylEmp.c;
    out.cylRosters = cylRos.c;
    return out;
  } finally {
    db.close();
  }
}

function cleanupTempCompany(companyId: string) {
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    const tableList = db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
      .all() as { name: string }[];
    for (const { name } of tableList) {
      if (name === 'companies') continue;
      const cols = db.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[];
      if (cols.some((c) => c.name === 'company_id')) {
        db.prepare(`DELETE FROM ${name} WHERE company_id = ?`).run(companyId);
      }
    }
    db.prepare(`DELETE FROM companies WHERE id = ?`).run(companyId);
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
    db.close();
  }
}

async function apiJson<T = Record<string, unknown>>(
  urlPath: string,
  init?: RequestInit
): Promise<{ status: number; data: T }> {
  const resp = await fetch(`${API_BASE}${urlPath}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = (await resp.json().catch(() => ({}))) as T;
  return { status: resp.status, data };
}

function runTimeAndExportUnitChecks() {
  console.log('--- UNIT: Timezone (Asia/Kolkata) & 12-Hour Formatter ---');
  assert.equal(formatTime12Hour('00:00'), '12:00 AM');
  assert.equal(formatTime12Hour('24:00'), '12:00 AM');
  assert.equal(formatTime12Hour('12:30'), '12:30 PM');
  assert.equal(formatTime12Hour('18:30'), '6:30 PM');
  assert.equal(formatTime12Hour('03:30'), '3:30 AM');
  assert.equal(formatTime12Hour('25:15'), '1:15 AM');
  assert.equal(formatTime12Hour('02:75'), '2:59 AM');
  const kolkataToday = getKolkataTodayDate();
  assert.match(kolkataToday, /^\d{4}-\d{2}-\d{2}$/);
  console.log(`PASS: formatTime12Hour edge cases & getKolkataTodayDate()=${kolkataToday}`);

  console.log('--- UNIT: Cab Capacity & Recommendations (excl. driver) ---');
  assert.equal(recommendCabType(1).label, 'Sedan');
  assert.equal(recommendCabType(4).label, 'Sedan');
  assert.equal(recommendCabType(4).passengerSeats, 4);
  assert.equal(recommendCabType(5).label, 'SUV');
  assert.equal(recommendCabType(6).passengerSeats, 6);
  assert.equal(recommendCabType(7).label, 'Tempo Traveller');
  assert.equal(recommendCabType(12).passengerSeats, 12);
  assert.equal(
    getVehiclePassengerCapacity({
      id: 'v1',
      companyId: 'c1',
      vendorId: 'vn1',
      vehicleNumber: 'PB65AB1234',
      vehicleType: 'Sedan',
      capacity: 5,
      includesDriverInCapacity: true,
      available: true,
      status: 'active',
    }),
    4
  );
  assert.equal(
    getVehiclePassengerCapacity({
      id: 'v2',
      companyId: 'c1',
      vendorId: 'vn1',
      vehicleNumber: 'PB65AB5678',
      vehicleType: 'SUV',
      capacity: 6,
      includesDriverInCapacity: false,
      available: true,
      status: 'active',
    }),
    6
  );
  console.log('PASS: Sedan(4), SUV(6), Tempo Traveller(12) & driver-exclusion capacity rules.');
}

async function runLiveE2E() {
  const baseline = getLiveBaseline();
  console.log('Live DB baseline before E2E:', JSON.stringify(baseline));

  const cleanup: CleanupIds = {};

  try {
    // 1. Health Check
    const health = await apiJson<{
      status: string;
      database: string;
      routingProvider: string;
      geocodingProvider: string;
    }>('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');
    assert.equal(health.data.database, 'sqlite_persistent');
    console.log(`PASS: /api/health (${health.data.database} | ${health.data.routingProvider})`);

    // 2. Create isolated temporary company
    const tempName = `SmartCab QA Verification ${Date.now()}`;
    const cResp = await apiJson<{ company: { id: string; name: string } }>('/api/companies', {
      method: 'POST',
      body: JSON.stringify({
        name: tempName,
        city: 'Mohali',
        state: 'Punjab',
        country: 'India',
      }),
    });
    assert.equal(cResp.status, 201, `Create company failed: ${JSON.stringify(cResp.data)}`);
    const companyId = cResp.data.company.id;
    cleanup.companyId = companyId;
    console.log(`PASS: Created isolated temp company ${companyId}`);

    // 3. Create office (Bestech Business Towers, Sector 66, Mohali)
    const oResp = await apiJson<{ office: Office }>(`/api/companies/${companyId}/offices`, {
      method: 'POST',
      body: JSON.stringify({
        name: 'QA Mohali Office',
        address: 'Unit 203, 2nd Floor, Tower A, Bestech Business Towers, Sector 66, Mohali, Punjab, India.',
        city: 'Mohali',
        state: 'Punjab',
        pinCode: '160062',
        country: 'India',
        lat: 30.675883,
        lng: 76.740344,
        geocodeStatus: 'verified',
        pinCodeStatus: 'verified',
      }),
    });
    assert.equal(oResp.status, 201, `Create office failed: ${JSON.stringify(oResp.data)}`);
    const office = oResp.data.office;

    // 4. Create overnight shift (18:30 – 03:30)
    const sResp = await apiJson<{ shift: Shift }>(`/api/companies/${companyId}/shifts`, {
      method: 'POST',
      body: JSON.stringify({
        name: 'QA Overnight Shift',
        officeId: office.id,
        startTime: '18:30',
        endTime: '03:30',
        isOvernight: true,
        tripDirection: 'both',
      }),
    });
    assert.equal(sResp.status, 201, `Create shift failed: ${JSON.stringify(sResp.data)}`);
    const shift = sResp.data.shift;

    // 5. Blank Employee ID -> auto-generated AUTO-XXXXXX + unique internal DB id
    const empBlankResp = await apiJson<{ employee: EmployeeFull }>(`/api/companies/${companyId}/employees`, {
      method: 'POST',
      body: JSON.stringify({
        officeId: office.id,
        shiftId: shift.id,
        employeeCode: '',
        name: 'Kiran Verma',
        city: 'Mohali',
        locality: 'Sector 70',
        address: {
          mobile: '9876500101',
          email: '',
          addressLine: 'House 210, Sector 70, Mohali, Punjab',
          houseNumber: '210',
          sector: 'Sector 70',
          city: 'Mohali',
          state: 'Punjab',
          pinCode: '160071',
        },
        lat: 30.7016,
        lng: 76.7209,
        verificationStatus: 'auto_verified',
        verificationConfidence: 'high',
        geocodePrecision: 'street',
        serviceType: 'both',
      }),
    });
    assert.equal(empBlankResp.status, 201, `Blank emp ID save failed: ${JSON.stringify(empBlankResp.data)}`);
    const empKiran = empBlankResp.data.employee;
    assert.match(empKiran.employeeCode, /^AUTO-/i, `Expected AUTO- code, got ${empKiran.employeeCode}`);
    assert.ok(empKiran.id.startsWith('emp-'), `Expected internal emp- id, got ${empKiran.id}`);
    console.log(`PASS: Blank Employee ID generated ${empKiran.employeeCode} (DB id=${empKiran.id})`);

    // 6. Duplicate prevention via verify-save
    const dupResp = await apiJson<{
      saved: EmployeeFull[];
      duplicates: unknown[];
      failed: unknown[];
    }>(`/api/companies/${companyId}/employees/verify-save`, {
      method: 'POST',
      body: JSON.stringify({
        officeId: office.id,
        shiftId: shift.id,
        allowUpdateExisting: false,
        records: [
          {
            employeeCode: empKiran.employeeCode,
            name: 'Kiran Verma',
            phone: '9876500101',
            addressLine: 'House 210, Sector 70, Mohali, Punjab',
            city: 'Mohali',
            state: 'Punjab',
            pinCode: '160071',
            lat: 30.7016,
            lng: 76.7209,
            verificationStatus: 'auto_verified',
            geocodePrecision: 'rooftop',
          },
          {
            employeeCode: 'QA-KHARAR-1',
            name: 'Harpreet Singh',
            phone: '9876500102',
            addressLine: 'Sunny Enclave, Sector 125, Kharar, Punjab',
            city: 'Kharar',
            state: 'Punjab',
            pinCode: '140301',
            lat: 30.7458,
            lng: 76.6471,
            verificationStatus: 'auto_verified',
            geocodePrecision: 'rooftop',
          },
          {
            employeeCode: 'QA-ZIRAK-1',
            name: 'Meera Nair',
            phone: '9876500103',
            addressLine: 'VIP Road, Zirakpur, Punjab',
            city: 'Zirakpur',
            state: 'Punjab',
            pinCode: '140603',
            lat: 30.6425,
            lng: 76.8173,
            verificationStatus: 'auto_verified',
            geocodePrecision: 'rooftop',
          },
          {
            employeeCode: 'QA-CHAND-1',
            name: 'Rohan Malhotra',
            phone: '9876500104',
            addressLine: 'Sector 45, Chandigarh',
            city: 'Chandigarh',
            state: 'Chandigarh',
            pinCode: '160047',
            lat: 30.7069,
            lng: 76.7438,
            verificationStatus: 'auto_verified',
            geocodePrecision: 'rooftop',
          },
          {
            employeeCode: 'QA-NOCORDS-1',
            name: 'Sonia Kapoor',
            phone: '9876500105',
            addressLine: 'Near Unknown Chowk',
            city: 'Mohali',
            state: 'Punjab',
            pinCode: '',
            verificationStatus: 'failed',
            verificationReason: 'Address could not be resolved to coordinates.',
          },
          {
            employeeCode: 'QA-REVIEW-1',
            name: 'Deepak Joshi',
            phone: '9876500106',
            addressLine: 'Near Market, Sector 80, Mohali',
            city: 'Mohali',
            state: 'Punjab',
            pinCode: '160062',
            lat: 30.6889,
            lng: 76.7165,
            verificationStatus: 'needs_review',
            verificationReason: 'Low confidence pin; requires operator confirmation.',
          },
        ],
      }),
    });
    assert.equal(dupResp.status, 200, `verify-save failed (${dupResp.status}): ${JSON.stringify(dupResp.data)}`);
    assert.equal(dupResp.data.duplicates.length, 1, `Expected 1 duplicate blocked, got ${JSON.stringify(dupResp.data)}`);
    assert.equal(dupResp.data.saved.length, 5, `Expected 5 new records saved, got ${dupResp.data.saved.length}`);
    console.log('PASS: Duplicate employee blocked; 5 unique records saved.');

    const byCode = new Map<string, EmployeeFull>();
    byCode.set(empKiran.employeeCode, empKiran);
    for (const e of dupResp.data.saved) byCode.set(e.employeeCode, e);

    // 7. Address edit invalidates verification & records history
    const editResp = await apiJson<{ employee: EmployeeFull; addressChanged: boolean }>(
      `/api/companies/${companyId}/employees`,
      {
        method: 'POST',
        body: JSON.stringify({
          ...empKiran,
          locality: 'Phase 7',
          address: {
            ...empKiran.address,
            addressLine: 'House 88, Phase 7, Mohali, Punjab',
            houseNumber: '88',
            sector: 'Phase 7',
            pinCode: '160062',
          },
          actorEmail: 'qa@test.local',
        }),
      }
    );
    assert.equal(editResp.status, 201);
    assert.equal(editResp.data.addressChanged, true, 'Expected addressChanged=true on address edit');
    assert.notEqual(
      editResp.data.employee.verificationStatus,
      'auto_verified',
      'Expected edited address to invalidate auto_verified status'
    );
    const histResp = await apiJson<{ history: unknown[] }>(
      `/api/companies/${companyId}/employees/${empKiran.id}/history`
    );
    assert.equal(histResp.status, 200);
    assert.ok(histResp.data.history.length >= 1, 'Expected address edit history entry');
    console.log(`PASS: Address edit invalidated verification (${editResp.data.employee.verificationStatus}) & logged ${histResp.data.history.length} history entry.`);

    // 8. Manual map pin override -> manually_verified + persists across reload
    const pinResp = await apiJson<{ employee: EmployeeFull }>(
      `/api/companies/${companyId}/employees/${empKiran.id}/verification`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          lat: 30.7042,
          lng: 76.7279,
          verificationStatus: 'manually_verified',
          geocodePrecision: 'manual_pin',
          verificationConfidence: 'high',
          verificationProvider: 'Manual Map Pin',
          verificationReason: 'Confirmed by QA on map',
        }),
      }
    );
    assert.equal(pinResp.status, 200);
    assert.equal(pinResp.data.employee.verificationStatus, 'manually_verified');

    const wsAfterPin = await apiJson<{ employees: EmployeeFull[] }>(`/api/companies/${companyId}/workspace`);
    assert.equal(wsAfterPin.status, 200);
    const kiranReloaded = wsAfterPin.data.employees.find((e) => e.id === empKiran.id);
    assert.equal(kiranReloaded?.verificationStatus, 'manually_verified');
    assert.equal(kiranReloaded?.lat, 30.7042);
    console.log('PASS: Manual map pin saved & persisted across workspace reload.');

    // 9. Deactivate & Reactivate employee
    const deactResp = await apiJson<{ employee: EmployeeFull }>(`/api/companies/${companyId}/employees`, {
      method: 'POST',
      body: JSON.stringify({ ...byCode.get('QA-REVIEW-1')!, status: 'inactive' }),
    });
    assert.equal(deactResp.status, 201);
    assert.equal(deactResp.data.employee.status, 'inactive');
    const reactResp = await apiJson<{ employee: EmployeeFull }>(`/api/companies/${companyId}/employees`, {
      method: 'POST',
      body: JSON.stringify({ ...deactResp.data.employee, status: 'active' }),
    });
    assert.equal(reactResp.status, 201);
    assert.equal(reactResp.data.employee.status, 'active');
    console.log('PASS: Employee deactivate and reactivate persisted.');

    // 10. Real Nominatim Geocoding checks across Tricity + false-match rejection
    const geoQueries = [
      { label: 'Mohali', address: 'Sector 70, Mohali, Punjab, India', pinCode: '160071', expectValid: true },
      { label: 'Kharar', address: 'Sunny Enclave, Kharar, Punjab, India', pinCode: '140301', expectValid: true },
      { label: 'Balongi', address: 'Balongi, Mohali, Punjab, India', pinCode: '160055', expectValid: true },
      { label: 'Chandigarh', address: 'Sector 45, Chandigarh, India', pinCode: '160047', expectValid: true },
      { label: 'Zirakpur', address: 'VIP Road, Zirakpur, Punjab, India', pinCode: '140603', expectValid: true },
      { label: 'Panchkula', address: 'Sector 15, Panchkula, Haryana, India', pinCode: '134113', expectValid: true },
      { label: 'Aerocity', address: 'Aerocity, Mohali, Punjab, India', pinCode: '140306', expectValid: true },
      { label: 'Invalid Out-of-Region', address: 'Sector 999, Nonexistent Township, Fakeville, Kerala, India', pinCode: '682001', expectValid: false },
    ];
    for (const q of geoQueries) {
      const gResp = await apiJson<{
        primary?: { lat?: number; lng?: number; displayName?: string } | null;
        strictStatus?: string;
        status?: string;
        provider?: string;
        error?: string;
      }>('/api/geocode/verify', {
        method: 'POST',
        body: JSON.stringify({
          query: q.address,
          expectedCity:
            q.label === 'Invalid Out-of-Region'
              ? 'Fakeville'
              : q.label === 'Aerocity' || q.label === 'Balongi'
              ? 'Mohali'
              : q.label,
          expectedState:
            q.label === 'Panchkula'
              ? 'Haryana'
              : q.label === 'Chandigarh'
              ? 'Chandigarh'
              : q.label === 'Invalid Out-of-Region'
              ? 'Kerala'
              : 'Punjab',
          expectedPinCode: q.pinCode,
        }),
      });
      if (q.expectValid) {
        assert.equal(gResp.status, 200, `Geocode failed for ${q.label}: ${JSON.stringify(gResp.data)}`);
        const lat = gResp.data.primary?.lat;
        const lng = gResp.data.primary?.lng;
        assert.ok(typeof lat === 'number' && typeof lng === 'number', `Expected valid coords for ${q.label}, got ${JSON.stringify(gResp.data)}`);
        console.log(`  Geocode ${q.label}: ${gResp.data.strictStatus || gResp.data.status} (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
      } else {
        const verifiedWrong = gResp.data.strictStatus === 'auto_verified';
        assert.equal(verifiedWrong, false, `Invalid address must never be auto_verified: ${JSON.stringify(gResp.data)}`);
        console.log(`  Geocode ${q.label}: honestly rejected/flagged (${gResp.data.strictStatus || gResp.data.status || `HTTP ${gResp.status}`})`);
      }
    }
    console.log('PASS: Tricity geocoding + false-match rejection verified.');

    // 11. Real OSRM office distances
    const distResp = await apiJson<{
      updated: number;
      skipped: number;
      provider: string;
    }>(`/api/companies/${companyId}/employees/calculate-office-distances`, {
      method: 'POST',
      body: JSON.stringify({ officeId: office.id }),
    });
    assert.equal(distResp.status, 200, `Office distances failed: ${JSON.stringify(distResp.data)}`);
    assert.ok(distResp.data.updated >= 4, `Expected >=4 OSRM distances updated, got ${JSON.stringify(distResp.data)}`);
    console.log(`PASS: OSRM calculate-office-distances updated ${distResp.data.updated} employees (${distResp.data.skipped} skipped, ${distResp.data.provider}).`);

    // 12. Real OSRM optimization — Pickup AND Drop on overnight shift (18:30–03:30)
    const rosterDate = getKolkataTodayDate();
    const wsForOpt = await apiJson<{ employees: EmployeeFull[] }>(`/api/companies/${companyId}/workspace`);
    const allEmps = wsForOpt.data.employees;

    const optConstraints = {
      maxRideDurationMin: 60,
      maxDetourRatio: 1.8,
      pickupWindowMinutes: 60,
      bufferBeforeReportingMin: 15,
      serviceTimePerStopMin: 2,
    };
    const optWeights = {
      distanceWeight: 40,
      durationWeight: 30,
      detourWeight: 20,
      balanceWeight: 10,
    };

    const pickupOpt = await apiJson<{ roster: Roster }>('/api/optimize', {
      method: 'POST',
      body: JSON.stringify({
        companyId,
        office,
        shift,
        employees: allEmps,
        vehicles: [],
        drivers: [],
        vendors: [],
        rosterDate,
        tripType: 'pickup',
        includeApproximate: false,
        requireRealRouting: true,
        preferredMaxGroupSize: 6,
        constraints: optConstraints,
        weights: optWeights,
      }),
    });
    assert.equal(pickupOpt.status, 200, `Pickup optimize failed: ${JSON.stringify(pickupOpt.data)}`);
    const pickupRoster = pickupOpt.data.roster;
    assert.equal(pickupRoster.assignedEmployees, 4, `Expected 4 assigned (verified/manual), got ${pickupRoster.assignedEmployees}`);
    assert.equal(pickupRoster.unassigned.length, 2, `Expected 2 unassigned (failed + needs_review), got ${pickupRoster.unassigned.length}`);
    assert.ok(pickupRoster.routes.length >= 2, `Expected opposite corridors split into >=2 routes, got ${pickupRoster.routes.length}`);
    console.log(`PASS: Pickup optimization (${pickupRoster.routingProvider}): ${pickupRoster.assignedEmployees} assigned, ${pickupRoster.unassigned.length} unassigned across ${pickupRoster.routes.length} routes.`);

    const dropOpt = await apiJson<{ roster: Roster }>('/api/optimize', {
      method: 'POST',
      body: JSON.stringify({
        companyId,
        office,
        shift,
        employees: allEmps,
        vehicles: [],
        drivers: [],
        vendors: [],
        rosterDate,
        tripType: 'drop',
        includeApproximate: false,
        requireRealRouting: true,
        preferredMaxGroupSize: 6,
        constraints: optConstraints,
        weights: optWeights,
      }),
    });
    assert.equal(dropOpt.status, 200, `Drop optimize failed: ${JSON.stringify(dropOpt.data)}`);
    const dropRoster = dropOpt.data.roster;
    const anyNextDay = dropRoster.routes.some((rt) => rt.stops.some((s) => s.etaDate > rosterDate));
    assert.equal(anyNextDay, true, `Expected overnight drop shift (18:30–03:30) ETAs on next day > ${rosterDate}`);
    console.log(`PASS: Drop overnight rollover verified (rosterDate=${rosterDate}, next-day drop ETA present).`);

    // 13. Export row builders verification (honest labels + 12-hour times)
    const rosterRows = buildRosterExportRows(pickupRoster);
    assert.equal(rosterRows.length, 4);
    assert.match(String(rosterRows[0].ETATime), /\b(AM|PM)\b/);

    const empRows = buildEmployeeReportRows(allEmps, [pickupRoster]);
    const kiranExport = empRows.find((r) => r.Name === 'Kiran Verma');
    assert.equal(kiranExport?.EmployeeCode, 'Not Assigned');
    assert.equal(kiranExport?.GeocodeStatus, 'Manually Confirmed');
    const reviewExport = empRows.find((r) => r.EmployeeCode === 'QA-REVIEW-1');
    assert.equal(reviewExport?.GeocodeStatus, 'Needs Review');
    const failedExport = empRows.find((r) => r.EmployeeCode === 'QA-NOCORDS-1');
    assert.equal(failedExport?.GeocodeStatus, 'Search Failed');

    const allocRows = buildAllocationReportRows(pickupRoster, allEmps);
    assert.equal(allocRows.length, 6);
    const driverRows = buildDriverRouteSheetRows(pickupRoster, 'QA Logistics');
    assert.equal(driverRows.length, 4);
    assert.match(String(driverRows[0].PickupTime), /\b(AM|PM)\b/);
    console.log('PASS: Export row builders emit honest verification labels and 12-hour AM/PM times.');

    // 14. Save -> Approve -> Lock + HTTP 409 immutability
    const saveRos = await apiJson<{ roster: Roster }>(`/api/companies/${companyId}/rosters`, {
      method: 'POST',
      body: JSON.stringify(pickupRoster),
    });
    assert.equal(saveRos.status, 201, `Save roster failed: ${JSON.stringify(saveRos.data)}`);
    const rosId = saveRos.data.roster.id;

    const appRos = await apiJson<{ roster: Roster }>(`/api/companies/${companyId}/rosters/${rosId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'approved', approvedBy: 'qa@test.local' }),
    });
    assert.equal(appRos.status, 200);
    assert.equal(appRos.data.roster.status, 'approved');

    const editApproved = await apiJson(`/api/companies/${companyId}/rosters/${rosId}`, {
      method: 'PUT',
      body: JSON.stringify({ ...appRos.data.roster, assignedEmployees: 0 }),
    });
    assert.equal(editApproved.status, 409, `Expected 409 editing approved roster, got ${editApproved.status}`);

    const delApproved = await apiJson(`/api/companies/${companyId}/rosters/${rosId}`, {
      method: 'DELETE',
    });
    assert.equal(delApproved.status, 409, `Expected 409 deleting approved roster, got ${delApproved.status}`);

    const lockRos = await apiJson<{ roster: Roster }>(`/api/companies/${companyId}/rosters/${rosId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'locked' }),
    });
    assert.equal(lockRos.status, 200);
    assert.equal(lockRos.data.roster.status, 'locked');

    const editLocked = await apiJson(`/api/companies/${companyId}/rosters/${rosId}`, {
      method: 'PUT',
      body: JSON.stringify({ ...lockRos.data.roster, assignedEmployees: 0 }),
    });
    assert.equal(editLocked.status, 409, `Expected 409 editing locked roster, got ${editLocked.status}`);

    const delLocked = await apiJson(`/api/companies/${companyId}/rosters/${rosId}`, {
      method: 'DELETE',
    });
    assert.equal(delLocked.status, 409, `Expected 409 deleting locked roster, got ${delLocked.status}`);
    console.log('PASS: Save -> Approve -> Lock workflow and HTTP 409 immutability verified.');
  } finally {
    if (cleanup.companyId) {
      cleanupTempCompany(cleanup.companyId);
      console.log(`Cleaned up isolated temp company ${cleanup.companyId}`);
    }
    const after = getLiveBaseline();
    assert.deepEqual(after, baseline, `Live DB state drifted! Before=${JSON.stringify(baseline)} After=${JSON.stringify(after)}`);
    console.log('PASS: Live Canary Yellow Logistics DB state 100% preserved.');
  }
}

runTimeAndExportUnitChecks();
runLiveE2E().catch((err) => {
  console.error('FULL SYSTEM VERIFICATION FAILED:', err);
  process.exit(1);
});
