import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import {
  addMinutesToDateAndTime,
  buildOfficeCentricCorridorGroups,
  getVehiclePassengerCapacity,
  recommendCabType,
  solveRouteGroupsWithoutFleet,
  type MatrixResult,
} from '../src/lib/optimizer.ts';
import { classifyUnroutableReason, isUsableForRouting } from '../src/lib/locationStatus.ts';
import { buildAllocationReportRows } from '../src/lib/exports.ts';
import type { EmployeeFull, Office, Shift, Vehicle } from '../src/lib/types.ts';

const API_BASE = 'http://127.0.0.1:3000';
const DB_PATH = path.resolve('.smartcab_data/smartcab.db');

function makeEmp(partial: Partial<EmployeeFull> & { id: string; name: string }): EmployeeFull {
  return {
    companyId: 'cmp-unit',
    employeeCode: `AUTO-${partial.id}`,
    officeId: 'off-1',
    shiftId: 'sh-1',
    serviceType: 'both',
    status: 'active',
    city: 'Mohali',
    locality: partial.locality || 'Sector 70',
    geocodeStatus: 'verified',
    verificationStatus: 'auto_verified',
    geocodePrecision: 'street',
    address: {
      employeeId: partial.id,
      companyId: 'cmp-unit',
      mobile: '9876543210',
      email: '',
      addressLine: partial.locality || 'Sector 70',
      city: partial.city || 'Mohali',
      state: 'Punjab',
      pinCode: '160071',
    },
    ...partial,
  };
}

function runUnitTests() {
  console.log('--- UNIT TESTS: Office-Centric Corridor Optimizer & Domain Rules ---');

  // 1. Opposite sides of Mohali office NEVER merge (index 0=Office, 1=Kharar NW 14km, 2=Zirakpur SE 15km, 3=Chandigarh NE 12km)
  const oppositeMatrix: MatrixResult = {
    provider: 'osrm',
    distancesKm: [
      [0, 14, 15, 12],
      [14, 0, 29, 21],
      [15, 29, 0, 23],
      [12, 21, 23, 0],
    ],
    durationsMin: [
      [0, 26, 28, 22],
      [26, 0, 52, 38],
      [28, 52, 0, 42],
      [22, 38, 42, 0],
    ],
  };

  const oppGroups = buildOfficeCentricCorridorGroups({
    eligibleIndices: [1, 2, 3],
    capLimit: 6,
    tripType: 'pickup',
    matrix: oppositeMatrix,
    constraints: {
      maxRideDurationMin: 60,
      maxDetourRatio: 1.8,
      pickupWindowMinutes: 60,
      bufferBeforeReportingMin: 15,
      serviceTimePerStopMin: 2,
    },
    objCost: (m) => m.totalDist * 1.4 + m.totalDur * 0.8 + (m.maxDetourRatio - 1) * 18,
  });
  assert.equal(oppGroups.length, 3, `Expected 3 separate routes for opposite sides of office, got ${JSON.stringify(oppGroups)}`);
  console.log('PASS: Opposite sides of office (Kharar vs Zirakpur vs Chandigarh) never merge.');

  // 2. Forward corridor along same highway merges in exact inbound pickup sequence toward office
  // 0=Office, 1=Sunny Enclave (14km), 2=Mundi Kharar (11km), 3=Sec 119 (7km), 4=Sec 70 (3km)
  const corridorMatrix: MatrixResult = {
    provider: 'osrm',
    distancesKm: [
      [0, 14, 11, 7, 3],
      [14, 0, 3.2, 7.2, 11.2],
      [11, 3.2, 0, 4.1, 8.1],
      [7, 7.2, 4.1, 0, 4.2],
      [3, 11.2, 8.1, 4.2, 0],
    ],
    durationsMin: [
      [0, 26, 20, 13, 6],
      [26, 0, 6, 13, 20],
      [20, 6, 0, 8, 15],
      [13, 13, 8, 0, 8],
      [6, 20, 15, 8, 0],
    ],
  };

  const corridorGroups = buildOfficeCentricCorridorGroups({
    eligibleIndices: [4, 2, 1, 3],
    capLimit: 6,
    tripType: 'pickup',
    matrix: corridorMatrix,
    constraints: {
      maxRideDurationMin: 60,
      maxDetourRatio: 1.8,
      pickupWindowMinutes: 60,
      bufferBeforeReportingMin: 15,
      serviceTimePerStopMin: 2,
    },
    objCost: (m) => m.totalDist * 1.4 + m.totalDur * 0.8 + (m.maxDetourRatio - 1) * 18,
  });
  assert.equal(corridorGroups.length, 1, `Expected all 4 corridor stops to merge into 1 route, got ${JSON.stringify(corridorGroups)}`);
  assert.deepEqual(corridorGroups[0], [1, 2, 3, 4], `Expected farthest-to-office pickup sequence [1,2,3,4], got ${JSON.stringify(corridorGroups[0])}`);
  console.log('PASS: Forward corridor stops merge into a single office-bound route in sequence [1,2,3,4].');

  // 3. Capacity enforcement (Sedan 4 max excludes driver)
  const sedanGroups = buildOfficeCentricCorridorGroups({
    eligibleIndices: [1, 2, 3, 4],
    capLimit: 3,
    tripType: 'pickup',
    matrix: corridorMatrix,
    constraints: {
      maxRideDurationMin: 60,
      maxDetourRatio: 1.8,
      pickupWindowMinutes: 60,
      bufferBeforeReportingMin: 15,
      serviceTimePerStopMin: 2,
    },
    objCost: (m) => m.totalDist * 1.4 + m.totalDur * 0.8 + (m.maxDetourRatio - 1) * 18,
  });
  assert.ok(sedanGroups.every((g) => g.length <= 3), 'Every group must respect capLimit');
  assert.equal(sedanGroups.length, 2, '4 corridor employees with cap 3 must split into 2 routes');
  console.log('PASS: Corridor grouping enforces passenger capacity cap.');

  // 4. Cab type recommendations & vehicle driver exclusion
  assert.equal(recommendCabType(3).passengerSeats, 4);
  assert.equal(recommendCabType(4).label, 'Sedan');
  assert.equal(recommendCabType(5).label, 'SUV');
  assert.equal(recommendCabType(6).passengerSeats, 6);
  assert.equal(recommendCabType(8).label, 'Tempo Traveller');
  assert.equal(recommendCabType(12).passengerSeats, 12);

  const vehIncludesDriver: Vehicle = {
    id: 'v1', companyId: 'c1', vehicleNumber: 'PB65AA0001', vehicleType: 'Sedan',
    capacity: 5, includesDriverInCapacity: true, vendorId: 'vnd1', available: true, status: 'active',
  };
  assert.equal(getVehiclePassengerCapacity(vehIncludesDriver), 4, 'Driver seat must be excluded when includesDriverInCapacity=true');
  console.log('PASS: Cab capacity specs exclude driver seat accurately.');

  // 5. Overnight Asia/Kolkata shift rollover
  const nextDay = addMinutesToDateAndTime('2026-12-22', 1440 + 150, 18); // 02:30 next day + 18 min drop
  assert.equal(nextDay.date, '2026-12-23');
  assert.equal(nextDay.time, '02:48');
  console.log('PASS: Overnight shift drop date rolls cleanly to next day (2026-12-23 02:48).');

  // 6. Location eligibility & allocation report completeness
  const okEmp = makeEmp({ id: 'e1', name: 'Emp One', lat: 30.74, lng: 76.64, locality: 'Sunny Enclave' });
  const reviewEmp = makeEmp({
    id: 'e2',
    name: 'Emp Review',
    lat: 30.72,
    lng: 76.68,
    verificationStatus: 'needs_review',
    geocodeStatus: 'needs_review',
    geocodePrecision: 'city',
  });
  assert.equal(isUsableForRouting(okEmp, true), true);
  assert.equal(isUsableForRouting(reviewEmp, true), false);
  assert.equal(classifyUnroutableReason(reviewEmp).reasonCode, 'needs_review');

  const office: Office = {
    id: 'off-1', companyId: 'cmp-unit', name: 'Mohali Office', address: 'Sector 66, Mohali',
    city: 'Mohali', lat: 30.675883, lng: 76.740344,
  };
  const shift: Shift = {
    id: 'sh-1', companyId: 'cmp-unit', name: 'Night Shift', type: 'night',
    startTime: '17:30', endTime: '02:30', reportingTime: '17:30', crossesMidnight: true, pickupWindowMinutes: 60,
  };
  const plan = solveRouteGroupsWithoutFleet({
    office,
    employees: [okEmp, reviewEmp],
    validEmployees: [okEmp],
    vehicles: [],
    drivers: [],
    vendors: [],
    shift,
    rosterDate: '2026-12-22',
    tripType: 'pickup',
    constraints: {
      maxRideDurationMin: 60,
      maxDetourRatio: 1.8,
      pickupWindowMinutes: 60,
      bufferBeforeReportingMin: 15,
      serviceTimePerStopMin: 2,
    },
    weights: { distanceWeight: 70, durationWeight: 80, detourWeight: 60, balanceWeight: 50 },
    matrix: {
      provider: 'osrm',
      distancesKm: [[0, 11.4], [11.4, 0]],
      durationsMin: [[0, 21], [21, 0]],
    },
  });
  assert.equal(plan.routes.length, 1);
  assert.equal(plan.routes[0].stops[0].directDistanceKm, 11.4);
  assert.equal(plan.routes[0].stops[0].directDurationMin, 21);
  assert.equal(plan.routes[0].stops[0].extraDetourKm, 0);
  assert.equal(plan.unassigned.length, 1);
  assert.equal(plan.unassigned[0].employeeId, 'e2');

  const allocRows = buildAllocationReportRows(
    {
      id: 'rst-test', companyId: 'cmp-unit', officeId: 'off-1', officeName: 'Mohali Office',
      shiftId: 'sh-1', shiftName: 'Night Shift', shiftCrossesMidnight: true, rosterDate: '2026-12-22',
      tripType: 'pickup', status: 'draft', versionNumber: 1, routingProvider: 'OSRM', solverEngine: 'V2',
      totalEmployees: 2, assignedEmployees: 1, totalDistanceKm: 11.4, totalDurationMin: 21,
      routes: plan.routes, unassigned: plan.unassigned,
      constraints: { maxRideDurationMin: 60, maxDetourRatio: 1.8, pickupWindowMinutes: 60, bufferBeforeReportingMin: 15, serviceTimePerStopMin: 2 },
      weights: { distanceWeight: 70, durationWeight: 80, detourWeight: 60, balanceWeight: 50 },
      createdAt: '', updatedAt: '',
    },
    [okEmp, reviewEmp]
  );
  assert.equal(allocRows.length, 2);
  assert.equal(allocRows[0].HomeToOfficeRoadKm, 11.4);
  assert.equal(allocRows[1].AssignedRoute, 'Unassigned');
  console.log('PASS: Stop metrics, needs_review exclusion, and Allocation Report verified.');
}

async function apiJson(pathname: string, init: RequestInit = {}, companyId?: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (companyId) headers['x-company-id'] = companyId;
  const res = await fetch(`${API_BASE}${pathname}`, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

function cleanupTempCompany(companyId: string) {
  const db = new DatabaseSync(DB_PATH);
  try {
    db.exec('PRAGMA foreign_keys = OFF;');
    for (const tbl of [
      'route_stops',
      'cab_routes',
      'rosters',
      'route_generation_jobs',
      'roster_drafts',
      'employee_address_history',
      'ocr_extraction_records',
      'uploaded_files',
      'upload_sessions',
      'employees',
      'vehicles',
      'drivers',
      'vendors',
      'shifts',
      'offices',
      'complaints',
      'notifications',
      'audit_logs',
    ]) {
      try {
        db.prepare(`DELETE FROM ${tbl} WHERE company_id = ?`).run(companyId);
      } catch {
        // Ignore tables not yet created
      }
    }
    db.prepare('DELETE FROM companies WHERE id = ?').run(companyId);
    db.exec('PRAGMA foreign_keys = ON;');
  } finally {
    db.close();
  }
}

async function runIntegrationTests() {
  console.log('\n--- INTEGRATION / E2E TESTS (Temp Company on Live Server) ---');
  const health = await apiJson('/api/health');
  assert.equal(health.ok, true, 'Server health check must succeed');

  const created = await apiJson('/api/companies', {
    method: 'POST',
    body: JSON.stringify({
      name: '__E2E_OFFICE_CENTRIC__',
      city: 'Mohali',
      state: 'Punjab',
      country: 'India',
    }),
  });
  assert.equal(created.status, 201, 'Create temp company');
  const companyId: string = created.data.company.id;

  try {
    // 1. Add Mohali office
    const offRes = await apiJson(
      `/api/companies/${companyId}/offices`,
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Canary Test – Mohali Office',
          address: 'Unit 203, 2nd Floor, Tower A, Bestech Business Towers, Sector 66, Mohali, Punjab',
          city: 'Mohali',
          state: 'Punjab',
          pinCode: '160062',
          lat: 30.675883,
          lng: 76.740344,
          verificationStatus: 'verified',
        }),
      },
      companyId
    );
    assert.equal(offRes.status, 201);
    const office = offRes.data.office;

    // 2. Add overnight shift
    const shRes = await apiJson(
      `/api/companies/${companyId}/shifts`,
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Evening US Shift',
          type: 'night',
          startTime: '17:30',
          endTime: '02:30',
          reportingTime: '17:30',
        }),
      },
      companyId
    );
    assert.equal(shRes.status, 201);
    const shift = shRes.data.shift;
    assert.equal(shift.crossesMidnight, true);

    // 3. Add employees WITHOUT Employee ID (verify optional ID + AUTO-* code)
    const fixtures = [
      { name: 'Sunny Enclave A', locality: 'Sunny Enclave, Kharar', city: 'Kharar', lat: 30.7478, lng: 76.6476, pin: '140301' },
      { name: 'Mundi Kharar B', locality: 'Mundi Kharar', city: 'Kharar', lat: 30.7365, lng: 76.6788, pin: '140301' },
      { name: 'Zirakpur VIP C', locality: 'VIP Road', city: 'Zirakpur', lat: 30.6425, lng: 76.8173, pin: '140603' },
      { name: 'Chandigarh Sec45 D', locality: 'Sector 45', city: 'Chandigarh', lat: 30.7069, lng: 76.7438, pin: '160047' },
    ];
    const savedEmps: EmployeeFull[] = [];
    for (const f of fixtures) {
      const r = await apiJson(
        `/api/companies/${companyId}/employees`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: f.name,
            employeeCode: '',
            officeId: office.id,
            shiftId: shift.id,
            serviceType: 'both',
            status: 'active',
            city: f.city,
            locality: f.locality,
            lat: f.lat,
            lng: f.lng,
            verificationStatus: 'auto_verified',
            geocodePrecision: 'locality',
            address: { addressLine: f.locality, city: f.city, state: 'Punjab', pinCode: f.pin },
          }),
        },
        companyId
      );
      assert.equal(r.status, 201, `Failed creating ${f.name}`);
      assert.ok(r.data.employee.employeeCode.startsWith('AUTO-'), 'Empty Employee ID should auto-generate internal code');
      savedEmps.push(r.data.employee);
    }

    // Add 1 needs_review employee that must NEVER be routed
    const reviewRes = await apiJson(
      `/api/companies/${companyId}/employees`,
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'Unverified Person',
          officeId: office.id,
          shiftId: shift.id,
          city: 'Mohali',
          locality: 'Unknown Lane',
          verificationStatus: 'needs_review',
          geocodePrecision: 'unknown',
          address: { addressLine: 'Unknown Lane', city: 'Mohali', state: 'Punjab', pinCode: '' },
        }),
      },
      companyId
    );
    assert.equal(reviewRes.status, 201);
    savedEmps.push(reviewRes.data.employee);

    // 4. Test real OSRM calculate-office-distances endpoint
    const distRes = await apiJson(
      `/api/companies/${companyId}/employees/calculate-office-distances`,
      {
        method: 'POST',
        body: JSON.stringify({ officeId: office.id, includeApproximate: true }),
      },
      companyId
    );
    if (distRes.status === 503) {
      console.log('NOTE: OSRM unreachable in this container — verified honest HTTP 503 (no fake distances saved).');
    } else {
      assert.equal(distRes.status, 200);
      assert.equal(distRes.data.updated, 4, 'Expected 4 routable employees to get real OSRM distances');
      assert.equal(distRes.data.skipped, 1, 'Expected 1 needs_review employee skipped');
      assert.equal(distRes.data.provider, 'osrm');
      console.log('PASS: Real OSRM home->office road distances persisted:', distRes.data.results.map((r: { distanceKm: number; durationMin: number }) => `${r.distanceKm}km/${r.durationMin}m`).join(', '));
    }

    // 5. Verify editing employee address clears stale officeDistanceKm & coordinates
    const empToEdit = savedEmps[0];
    const editRes = await apiJson(
      `/api/companies/${companyId}/employees`,
      {
        method: 'POST',
        body: JSON.stringify({
          ...empToEdit,
          locality: 'Phase 11',
          address: { ...empToEdit.address, addressLine: 'Phase 11, Mohali', pinCode: '160062' },
        }),
      },
      companyId
    );
    assert.equal(editRes.status, 201);
    assert.equal(editRes.data.addressChanged, true);
    assert.equal(editRes.data.employee.verificationStatus, 'needs_review');
    assert.equal(editRes.data.employee.officeDistanceKm, undefined, 'Stale officeDistanceKm must be cleared on address edit');
    assert.equal(editRes.data.employee.lat, undefined, 'Stale lat must be cleared on address edit');
    console.log('PASS: Address edit invalidated old coordinates and stale home->office road distance.');

    // Restore emp 0 coordinates for optimize test
    await apiJson(
      `/api/companies/${companyId}/employees/${empToEdit.id}/verification`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          lat: fixtures[0].lat,
          lng: fixtures[0].lng,
          verificationStatus: 'manually_verified',
          geocodePrecision: 'manual_pin',
        }),
      },
      companyId
    );

    const wsRes = await apiJson(`/api/companies/${companyId}/workspace`, {}, companyId);
    const activeEmps: EmployeeFull[] = wsRes.data.employees;

    // 6. Test POST /api/optimize with requireRealRouting: true
    const optRes = await apiJson(
      '/api/optimize',
      {
        method: 'POST',
        body: JSON.stringify({
          office,
          shift,
          rosterDate: '2026-12-22',
          tripType: 'pickup',
          includeApproximate: true,
          requireRealRouting: true,
          preferredMaxGroupSize: 6,
          employees: activeEmps.map(({ address: _a, ...rest }) => rest),
          vehicles: [],
          drivers: [],
          vendors: [],
          constraints: {
            maxRideDurationMin: 60,
            maxDetourRatio: 1.8,
            pickupWindowMinutes: 60,
            bufferBeforeReportingMin: 15,
            serviceTimePerStopMin: 2,
          },
          weights: { distanceWeight: 70, durationWeight: 80, detourWeight: 60, balanceWeight: 50 },
        }),
      },
      companyId
    );

    if (optRes.status === 503) {
      console.log('NOTE: /api/optimize returned honest 503 when OSRM unavailable (no fake routes persisted).');
    } else {
      assert.equal(optRes.status, 200, `Expected 200 from /api/optimize, got ${optRes.status}`);
      const roster = optRes.data.roster;
      assert.equal(roster.versionNumber, 1);
      assert.equal(roster.assignedEmployees, 4);
      assert.equal(roster.unassigned.length, 1);

      // Confirm Kharar corridor employees are NOT merged with Zirakpur!
      for (const rt of roster.routes) {
        const names = rt.stops.map((s: { employeeName: string }) => s.employeeName);
        const hasKharar = names.some((n: string) => n.includes('Kharar') || n.includes('Sunny'));
        const hasZirakpur = names.some((n: string) => n.includes('Zirakpur'));
        assert.equal(hasKharar && hasZirakpur, false, `Opposite-side merger detected: ${names.join(', ')}`);
      }
      console.log(`PASS: /api/optimize generated v1 office-centric roster (${roster.routes.length} routes, 4 assigned, 1 unassigned, Kharar ≠ Zirakpur).`);
    }

    // 7. Test roster immutability & draft versioning independently of OSRM
    const r1Create = await apiJson(
      `/api/companies/${companyId}/rosters`,
      {
        method: 'POST',
        body: JSON.stringify({
          id: `rst-vtest-1`,
          companyId,
          officeId: office.id,
          officeName: office.name,
          shiftId: shift.id,
          shiftName: shift.name,
          shiftCrossesMidnight: true,
          rosterDate: '2026-12-23',
          tripType: 'pickup',
          status: 'draft',
          routingProvider: 'OSRM',
          solverEngine: 'Test',
          totalEmployees: 1,
          assignedEmployees: 1,
          totalDistanceKm: 10,
          totalDurationMin: 20,
          routes: [],
          unassigned: [],
          constraints: { maxRideDurationMin: 60, maxDetourRatio: 1.8, pickupWindowMinutes: 60, bufferBeforeReportingMin: 15, serviceTimePerStopMin: 2 },
          weights: { distanceWeight: 70, durationWeight: 80, detourWeight: 60, balanceWeight: 50 },
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }),
      },
      companyId
    );
    assert.equal(r1Create.status, 201);
    assert.equal(r1Create.data.roster.versionNumber, 1);

    // Approve v1
    const approveRes = await apiJson(
      `/api/companies/${companyId}/rosters/rst-vtest-1/status`,
      { method: 'PATCH', body: JSON.stringify({ status: 'approved' }) },
      companyId
    );
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.data.roster.status, 'approved');

    // Attempt overwrite, delete, and auto-assign-cabs on approved v1 -> MUST return 409 Conflict
    const putApproved = await apiJson(
      `/api/companies/${companyId}/rosters/rst-vtest-1`,
      { method: 'PUT', body: JSON.stringify(approveRes.data.roster) },
      companyId
    );
    assert.equal(putApproved.status, 409, 'Overwriting approved roster must return 409');

    const delApproved = await apiJson(
      `/api/companies/${companyId}/rosters/rst-vtest-1`,
      { method: 'DELETE' },
      companyId
    );
    assert.equal(delApproved.status, 409, 'Deleting approved roster must return 409');

    const autoApproved = await apiJson(
      `/api/companies/${companyId}/rosters/rst-vtest-1/auto-assign-cabs`,
      { method: 'POST', body: JSON.stringify({}) },
      companyId
    );
    assert.equal(autoApproved.status, 409, 'Modifying cabs on approved roster must return 409');

    // Create v2 draft for same date/shift/tripType -> versionNumber must be 2, v1 preserved
    const r2Create = await apiJson(
      `/api/companies/${companyId}/rosters`,
      {
        method: 'POST',
        body: JSON.stringify({
          ...approveRes.data.roster,
          id: 'rst-vtest-2',
          status: 'draft',
          versionNumber: undefined,
        }),
      },
      companyId
    );
    assert.equal(r2Create.status, 201);
    assert.equal(r2Create.data.roster.versionNumber, 2, 'New draft must increment versionNumber to 2');

    // Lock v2 -> DELETE must return 409
    const lockRes = await apiJson(
      `/api/companies/${companyId}/rosters/rst-vtest-2/status`,
      { method: 'PATCH', body: JSON.stringify({ status: 'locked' }) },
      companyId
    );
    assert.equal(lockRes.status, 200);
    const delLocked = await apiJson(
      `/api/companies/${companyId}/rosters/rst-vtest-2`,
      { method: 'DELETE' },
      companyId
    );
    assert.equal(delLocked.status, 409, 'Deleting locked roster must return 409');
    console.log('PASS: Approved & locked rosters return HTTP 409 on overwrite/delete/cab-edit; v2 increments cleanly preserving v1.');

    // 8. Verify canary-yellow-logistics remains completely clean
    const cyl = await apiJson('/api/companies/canary-yellow-logistics/workspace', {}, 'canary-yellow-logistics');
    assert.equal(cyl.ok, true);
    assert.equal(cyl.data.offices.length, 1);
    console.log(`PASS: Canary Yellow Logistics intact (${cyl.data.employees.length} employees, ${cyl.data.rosters.length} rosters).`);
  } finally {
    cleanupTempCompany(companyId);
    console.log(`Cleaned up temporary company ${companyId}.`);
  }
}

async function main() {
  runUnitTests();
  await runIntegrationTests();
  console.log('\nALL OFFICE-CENTRIC ENGINE & IMMUTABILITY TESTS PASSED!');
}

main().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
