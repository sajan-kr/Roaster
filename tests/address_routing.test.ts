import assert from 'node:assert/strict';
import {
  buildAddressBasedRoster,
  computeCabGroupCapacities,
  computeRosterPolicySummary,
  computeRouteDropPolicyMeta,
  extractAddressLocation,
  getOriginalEmployeeAddress,
  normalizeResidentialAddress,
  optimizeStopSequenceExact,
  resolveEmployeeDropPriority,
  sortRouteStopsByMode,
  splitZoneIntoBalancedGroups,
} from '../src/lib/addressRouting.ts';
import {
  buildAllocationReportRows,
  buildDriverRouteSheetRows,
  buildEmployeeReportRows,
  buildRosterExportRows,
  getRouteModeLabel,
} from '../src/lib/exports.ts';
import type { EmployeeFull, Office, Roster, Shift } from '../src/lib/types.ts';

function makeEmp(overrides: Partial<EmployeeFull> & { id: string; name: string; addressLine: string }): EmployeeFull {
  const { addressLine, ...rest } = overrides;
  return {
    companyId: 'test-co',
    employeeCode: `AUTO-${overrides.id}`,
    officeId: 'off-1',
    shiftId: 'shift-2',
    serviceType: 'pickup',
    status: 'active',
    city: 'Mohali',
    locality: addressLine,
    geocodeStatus: 'pending',
    verificationStatus: 'needs_review',
    address: {
      employeeId: overrides.id,
      companyId: 'test-co',
      addressLine,
      city: overrides.city || 'Mohali',
      mobile: '9876543210',
      email: '',
      state: 'Punjab',
      pinCode: '',
    },
    ...rest,
  };
}

const office: Office = {
  id: 'off-1',
  companyId: 'test-co',
  name: 'Mohali HQ — Bestech Business Tower-A, Sector 66',
  address: 'Unit 203, 2nd Floor, Tower A, Bestech Business Towers, Sector 66, Mohali, Punjab, India',
  city: 'Mohali',
  country: 'India',
  state: 'Punjab',
  pinCode: '160062',
  lat: 30.675883,
  lng: 76.740344,
};

const shift1: Shift = {
  id: 'shift-1',
  companyId: 'test-co',
  name: 'Shift 1',
  type: 'evening',
  startTime: '17:30',
  endTime: '02:30',
  reportingTime: '17:15',
  crossesMidnight: true,
  pickupWindowMinutes: 60,
};

const shift2: Shift = {
  id: 'shift-2',
  companyId: 'test-co',
  name: 'Shift 2',
  type: 'night',
  startTime: '18:30',
  endTime: '03:30',
  reportingTime: '18:15',
  crossesMidnight: true,
  pickupWindowMinutes: 60,
};

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('address normalization handles Tricity spellings without mutating original', () => {
  const raw = 'H.No. 42, Sec-125, Sunny Enclave, Balogi, SAS Nagar';
  const norm = normalizeResidentialAddress(raw);
  assert.ok(norm.includes('sector 125'));
  assert.ok(norm.includes('balongi'));
  assert.ok(norm.includes('mohali'));
  assert.equal(raw, 'H.No. 42, Sec-125, Sunny Enclave, Balogi, SAS Nagar');
});

test('original residential address preserved verbatim', () => {
  const raw = 'Flat 302, Tower-B, AeroVista, Block G, Aerocity, Mohali';
  const emp = makeEmp({ id: 'a1', name: 'Test Rider', addressLine: raw, city: 'Mohali' });
  assert.equal(getOriginalEmployeeAddress(emp), raw);
});

test('locality extraction prevents false Tricity mixing', () => {
  const aerocity = extractAddressLocation(
    makeEmp({ id: 'l1', name: 'Rider A', addressLine: 'Block G, Aerocity, Mohali', city: 'Mohali' })
  );
  const zirakpur = extractAddressLocation(
    makeEmp({ id: 'l2', name: 'Rider B', addressLine: 'VIP Road, Zirakpur', city: 'Zirakpur' })
  );
  const sec123 = extractAddressLocation(
    makeEmp({ id: 'l3', name: 'Rider C', addressLine: 'Sector 123 New, Sunny Enclave', city: 'Kharar' })
  );
  const sec118 = extractAddressLocation(
    makeEmp({ id: 'l4', name: 'Rider D', addressLine: 'TDI City, Sector 118, Mohali', city: 'Mohali' })
  );
  const balongi = extractAddressLocation(
    makeEmp({ id: 'l5', name: 'Rider E', addressLine: 'Ekta Colony, Balogi, Mohali', city: 'Mohali' })
  );
  const sec70 = extractAddressLocation(
    makeEmp({ id: 'l6', name: 'Rider F', addressLine: 'House 214, Sector 70, Mohali', city: 'Mohali' })
  );
  const kharar = extractAddressLocation(
    makeEmp({ id: 'l7', name: 'Rider G', addressLine: 'Darpan City, Kharar', city: 'Kharar' })
  );
  const dhakouli = extractAddressLocation(
    makeEmp({ id: 'l8', name: 'Rider H', addressLine: 'Bollywood Heights, Peer Muchalla, Dhakouli', city: 'Dhakouli' })
  );
  const chd = extractAddressLocation(
    makeEmp({ id: 'l9', name: 'Rider I', addressLine: 'Sector 45 Burail, Chandigarh', city: 'Chandigarh' })
  );
  const pkl = extractAddressLocation(
    makeEmp({ id: 'l10', name: 'Rider J', addressLine: 'Sector 20, Panchkula', city: 'Panchkula' })
  );
  const ph5 = extractAddressLocation(
    makeEmp({ id: 'l11', name: 'Rider K', addressLine: 'Phase 5, Shahimajra, Mohali', city: 'Mohali' })
  );

  assert.equal(aerocity.zoneKey, 'aerocity');
  assert.notEqual(aerocity.zoneKey, zirakpur.zoneKey);
  assert.notEqual(aerocity.zoneKey, 'mohali_north_55_62');
  assert.equal(sec123.zoneKey, 'sunny_enclave_123_125');
  assert.equal(sec118.zoneKey, 'mohali_outer_110_119');
  assert.notEqual(sec123.zoneKey, sec118.zoneKey);
  assert.equal(balongi.zoneKey, 'balongi');
  assert.notEqual(balongi.zoneKey, sec70.zoneKey);
  assert.equal(kharar.zoneKey, 'kharar_town');
  assert.ok(!kharar.zoneLabel.toLowerCase().includes('banur'));
  assert.equal(dhakouli.zoneKey, 'zirakpur_dhakouli');
  assert.equal(chd.zoneKey, 'chandigarh_south');
  assert.equal(pkl.zoneKey, 'panchkula');
  assert.equal(ph5.zoneKey, 'mohali_north_55_62');
});

test('balanced grouping splits oversized zones evenly without singletons and respects capacity', () => {
  const riders = Array.from({ length: 7 }, (_, i) => {
    const emp = makeEmp({ id: `s-${i}`, name: `R${i}`, addressLine: `House ${i + 1}, Sector 70, Mohali` });
    return { emp, parsed: extractAddressLocation(emp) };
  });
  const groups6 = splitZoneIntoBalancedGroups(riders, 6);
  assert.equal(groups6.length, 2);
  assert.deepEqual(
    groups6.map((g) => g.length).sort(),
    [3, 4],
    '7 riders at cap 6 should split 4+3 instead of 6+1'
  );
  assert.ok(groups6.every((g) => g.length <= 6));

  const groups4 = splitZoneIntoBalancedGroups(riders, 4);
  assert.equal(groups4.length, 2);
  assert.ok(groups4.every((g) => g.length <= 4));

  const riders13 = Array.from({ length: 13 }, (_, i) => {
    const emp = makeEmp({ id: `t-${i}`, name: `T${i}`, addressLine: `House ${i + 1}, VIP Road, Zirakpur`, city: 'Zirakpur' });
    return { emp, parsed: extractAddressLocation(emp) };
  });
  const groupsAuto13 = splitZoneIntoBalancedGroups(riders13, 'auto');
  assert.equal(groupsAuto13.length, 3);
  assert.ok(groupsAuto13.every((g) => g.length <= 6));
  assert.deepEqual(groupsAuto13.map((g) => g.length).sort(), [4, 4, 5]);
});

test('Banur and Sante Majra stay separated from Kharar', () => {
  const kharar = extractAddressLocation(
    makeEmp({ id: 'k1', name: 'Kharar Rider', addressLine: 'Sunny Enclave, Kharar', city: 'Kharar' })
  );
  const banur = extractAddressLocation(
    makeEmp({ id: 'b1', name: 'Banur Rider', addressLine: 'Main Market, Banur', city: 'Banur' })
  );
  const sante = extractAddressLocation(
    makeEmp({ id: 'sm1', name: 'Sante Majra Rider', addressLine: 'Village Sante Majra, Mohali', city: 'Mohali' })
  );
  assert.notEqual(banur.zoneKey, kharar.zoneKey);
  assert.notEqual(sante.zoneKey, kharar.zoneKey);
  assert.notEqual(banur.zoneKey, 'kharar_town');
  assert.notEqual(sante.zoneKey, 'kharar_town');
});

test('computeCabGroupCapacities enforces 4-seater, 6-seater, and auto rules', () => {
  assert.deepEqual(computeCabGroupCapacities(3, '4-seater'), [3]);
  assert.deepEqual(computeCabGroupCapacities(5, '4-seater'), [3, 2]);
  assert.deepEqual(computeCabGroupCapacities(7, '4-seater'), [4, 3]);
  assert.deepEqual(computeCabGroupCapacities(9, '4-seater'), [3, 3, 3]);

  assert.deepEqual(computeCabGroupCapacities(6, '6-seater'), [6]);
  assert.deepEqual(computeCabGroupCapacities(7, '6-seater'), [4, 3]);
  assert.deepEqual(computeCabGroupCapacities(13, '6-seater'), [5, 4, 4]);

  assert.deepEqual(computeCabGroupCapacities(4, 'auto'), [4]);
  assert.deepEqual(computeCabGroupCapacities(5, 'auto'), [5]);
  assert.deepEqual(computeCabGroupCapacities(6, 'auto'), [6]);
  assert.deepEqual(computeCabGroupCapacities(7, 'auto'), [4, 3]);
  assert.deepEqual(computeCabGroupCapacities(8, 'auto'), [4, 4]);
  assert.deepEqual(computeCabGroupCapacities(11, 'auto'), [6, 5]);
  assert.deepEqual(computeCabGroupCapacities(12, 'auto'), [6, 6]);
});

test('optimizeStopSequenceExact computes independent drop order on asymmetric road matrix (NOT reversed pickup)', () => {
  // Index 0 = Office, 1 = A, 2 = B, 3 = C
  // One-way ring: Office->A=4, A->B=3, B->C=3, C->Office=4; reverse edges heavily penalized by flyover/U-turns!
  const durationsMin = [
    [0, 4, 18, 22],   // from Office
    [19, 0, 3, 20],   // from A
    [15, 21, 0, 3],   // from B
    [4, 24, 19, 0],   // from C
  ];
  const distancesKm = [
    [0, 2, 9, 11],
    [10, 0, 1.5, 10],
    [8, 11, 0, 1.5],
    [2, 12, 9, 0],
  ];
  const pickup = optimizeStopSequenceExact({ durationsMin, distancesKm }, 3, 'pickup', 2);
  const drop = optimizeStopSequenceExact({ durationsMin, distancesKm }, 3, 'drop', 2);

  // Pickup visits A -> B -> C -> Office (total drive: 3 + 3 + 4 = 10 + 4 svc = 14)
  assert.deepEqual(pickup.order, [0, 1, 2]);
  // Drop visits Office -> A -> B -> C (total drive: 4 + 3 + 3 = 10 + 4 svc = 14) — SAME direction A->B->C, NOT C->B->A!
  assert.deepEqual(drop.order, [0, 1, 2]);

  const reversedPickup = [...pickup.order].reverse();
  assert.notDeepEqual(drop.order, reversedPickup, 'drop must NOT simply reverse pickup on one-way roads');

  // Reversed pickup cost on drop edges would be Office->C (22) + C->B (19) + B->A (21) = 62 min drive vs 10 min!
  assert.ok(drop.totalDurationMin < 20, `expected optimal drop < 20 min, got ${drop.totalDurationMin}`);
});

test('strictShiftCheck defaults to true when omitted', () => {
  const emps = [
    makeEmp({ id: 'd1', name: 'Shift1', shiftId: shift1.id, addressLine: 'Sector 70, Mohali' }),
    makeEmp({ id: 'd2', name: 'Shift2', shiftId: shift2.id, addressLine: 'Sector 70, Mohali' }),
  ];
  const res = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: emps,
    rosterDate: '2026-12-28',
    tripType: 'pickup',
  });
  assert.equal(res.assignedEmployees, 1);
  assert.equal(res.unassigned.length, 1);
  assert.equal(res.unassigned[0].reasonCode, 'shift_mismatch');
});

test('buildAddressBasedRoster works with ZERO GPS coordinates, prevents duplicates, and leaves lat/lng null', () => {
  const emps = [
    makeEmp({ id: 'e1', name: 'E1', addressLine: 'House 10, Sector 68, Mohali' }),
    makeEmp({ id: 'e2', name: 'E2', addressLine: 'House 12, Sector 70, Mohali' }),
    makeEmp({ id: 'e3', name: 'E3', addressLine: 'Sector 125, Sunny Enclave, Kharar', city: 'Kharar' }),
    makeEmp({ id: 'e4', name: 'E4', addressLine: 'Khanpur, Kharar', city: 'Kharar' }),
    makeEmp({ id: 'e5', name: 'E5', addressLine: 'VIP Road, Zirakpur', city: 'Zirakpur' }),
    makeEmp({ id: 'e1', name: 'E1 Duplicate', addressLine: 'House 10, Sector 68, Mohali' }), // duplicate ID
  ];
  const res = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: emps,
    rosterDate: '2026-12-28',
    tripType: 'pickup',
    preferredMaxGroupSize: 4,
  });
  assert.equal(res.totalEmployees, 5);
  assert.equal(res.assignedEmployees, 5);
  assert.equal(res.unassigned.length, 0);
  assert.equal(res.routingMode, 'address_provisional');

  const assignedIds = res.routes.flatMap((r) => r.stops.map((s) => s.employeeId));
  assert.equal(new Set(assignedIds).size, 5, 'zero duplicate assignments');

  for (const rt of res.routes) {
    assert.ok(rt.stops.length <= 4);
    assert.equal(rt.geometry.length, 0, 'no fabricated route lines');
    assert.equal(rt.geometrySource, 'address_estimate');
    assert.equal(rt.totalDistanceKm, 0, 'no fake distance');
    assert.equal(rt.totalDurationMin, 0, 'no fake duration');
    for (const s of rt.stops) {
      assert.equal(s.lat, null);
      assert.equal(s.lng, null);
      assert.equal(s.locationSource, 'address_estimate');
      assert.ok(s.originalAddress && s.originalAddress.length > 0);
    }
  }
});

test('pickup orders farthest->closest and drop orders closest->farthest', () => {
  const emps = [
    makeEmp({ id: 'p1', name: 'Near', addressLine: 'Sector 68, Mohali' }),
    makeEmp({ id: 'p2', name: 'Mid', addressLine: 'Sector 70, Mohali' }),
  ];
  const pickup = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: emps,
    rosterDate: '2026-12-28',
    tripType: 'pickup',
    preferredMaxGroupSize: 6,
  });
  const drop = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: emps,
    rosterDate: '2026-12-28',
    tripType: 'drop',
    preferredMaxGroupSize: 6,
  });
  assert.equal(pickup.routes[0].stops[0].employeeName, 'Mid');
  assert.equal(pickup.routes[0].stops[1].employeeName, 'Near');
  assert.equal(drop.routes[0].stops[0].employeeName, 'Near');
  assert.equal(drop.routes[0].stops[1].employeeName, 'Mid');
});

test('strictShiftCheck separates Shift 1 from Shift 2 and midnight rollover sets next day on drop', () => {
  const emps = [
    makeEmp({ id: 's1', name: 'Shift1 Rider', shiftId: shift1.id, addressLine: 'Sector 70, Mohali' }),
    makeEmp({ id: 's2', name: 'Shift2 Rider', shiftId: shift2.id, addressLine: 'Sector 70, Mohali' }),
  ];
  const res = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: emps,
    rosterDate: '2026-12-28',
    tripType: 'drop',
    preferredMaxGroupSize: 6,
    strictShiftCheck: true,
  });
  assert.equal(res.assignedEmployees, 1);
  assert.equal(res.unassigned.length, 1);
  assert.equal(res.unassigned[0].reasonCode, 'shift_mismatch');
  // Drop after overnight shift 18:30-03:30 should roll onto next day 2026-12-29
  assert.equal(res.routes[0].officeArrivalDate, '2026-12-29');
  assert.equal(res.routes[0].stops[0].etaDate, '2026-12-29');
});

test('missing address becomes honestly unassigned with missing_address reason', () => {
  const emp = makeEmp({ id: 'm1', name: 'BlankAddr', addressLine: '', city: '', locality: '' });
  emp.address = { employeeId: 'm1', companyId: 'test-co', addressLine: '', city: '', mobile: '', email: '', state: '', pinCode: '' };
  const res = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: [emp],
    rosterDate: '2026-12-28',
    tripType: 'pickup',
  });
  assert.equal(res.assignedEmployees, 0);
  assert.equal(res.unassigned.length, 1);
  assert.equal(res.unassigned[0].reasonCode, 'missing_address');
});

test('export row builders produce honest labels, original addresses, phones, and pending vehicles', () => {
  const emp = makeEmp({ id: 'ex1', name: 'Export Rider', addressLine: 'House 5, Block A, Aerocity, Mohali' });
  const built = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: [emp],
    rosterDate: '2026-12-28',
    tripType: 'pickup',
  });
  const roster: Roster = {
    id: 'rst-test',
    rosterNumber: 'SC-20261228-SHIF-P-V1',
    companyId: 'test-co',
    officeId: office.id,
    officeName: office.name,
    shiftId: shift2.id,
    shiftName: shift2.name,
    shiftCrossesMidnight: true,
    rosterDate: '2026-12-28',
    tripType: 'pickup',
    status: 'draft',
    versionNumber: 1,
    routingMode: built.routingMode,
    routingProvider: 'Address-Based Provisional Routing',
    solverEngine: 'Test Engine',
    totalEmployees: built.totalEmployees,
    assignedEmployees: built.assignedEmployees,
    totalDistanceKm: 0,
    totalDurationMin: 0,
    routes: built.routes,
    unassigned: built.unassigned,
    constraints: {
      maxRideDurationMin: 75,
      maxDetourRatio: 2,
      pickupWindowMinutes: 60,
      bufferBeforeReportingMin: 10,
      serviceTimePerStopMin: 2,
    },
    weights: { distanceWeight: 40, durationWeight: 30, detourWeight: 20, balanceWeight: 10 },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const mainRows = buildRosterExportRows(roster);
  assert.equal(mainRows.length, 1);
  assert.equal(mainRows[0].RosterNumber, 'SC-20261228-SHIF-P-V1');
  assert.equal(mainRows[0].CabType, '4-Seater');
  assert.equal(mainRows[0].FinalDestination, office.name);
  assert.equal(mainRows[0].StartingPoint, 'House 5, Block A, Aerocity, Mohali');
  assert.equal(mainRows[0].OriginalAddress, 'House 5, Block A, Aerocity, Mohali');
  assert.equal(mainRows[0].EmployeePhone, '9876543210');
  assert.equal(mainRows[0].HomeToOfficeKm, 'Address-based estimate');
  assert.equal(mainRows[0].Driver, 'Pending Assignment');

  const driverRows = buildDriverRouteSheetRows(roster, 'Canary Yellow Logistics');
  assert.equal(driverRows[0].RoutePlanningStatus, getRouteModeLabel('address_provisional'));
  assert.equal(driverRows[0].CabType, '4-Seater');
  assert.equal(driverRows[0].FinalDestination, office.name);
  assert.equal(driverRows[0].PickupAddress, 'House 5, Block A, Aerocity, Mohali');

  const allocRows = buildAllocationReportRows(roster, [emp]);
  assert.equal(allocRows[0].HomeToOfficeRoadKm, 'Address-based estimate');
  assert.equal(allocRows[0].Phone, '9876543210');

  const empRows = buildEmployeeReportRows([emp], [roster]);
  assert.equal(empRows[0].HomeToOfficeRoadKm, 'Address-based estimate');
  assert.equal(empRows[0].RosterNumber, 'SC-20261228-SHIF-P-V1');
});

test('A: female-only drop route is compliant with zero violations', () => {
  const emps = [
    makeEmp({ id: 'fa1', name: 'Priya Sharma', gender: 'female', addressLine: 'House 11, Sector 68, Mohali' }),
    makeEmp({ id: 'fa2', name: 'Neha Verma', gender: 'female', addressLine: 'House 12, Sector 70, Mohali' }),
    makeEmp({ id: 'fa3', name: 'Simran Kaur', gender: 'female', addressLine: 'House 14, Sector 71, Mohali' }),
  ];
  const res = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: emps,
    rosterDate: '2026-12-28',
    tripType: 'drop',
    preferredMaxGroupSize: 4,
    femaleFirstPolicy: true,
  });
  assert.equal(res.routes.length, 1);
  const rt = res.routes[0];
  assert.equal(rt.femaleCount, 3);
  assert.equal(rt.maleCount, 0);
  assert.equal(rt.unspecifiedGenderCount, 0);
  assert.equal(rt.hasPolicyViolation, false);
  assert.equal(rt.femaleFirstApplied, true);
  assert.equal(rt.stops[rt.stops.length - 1].isLastDrop, true);
  const summary = computeRosterPolicySummary(res.routes, true);
  assert.equal(summary.femaleOnlyRoutes, 1);
  assert.equal(summary.violationRoutes, 0);
});

test('B: male-only drop route is compliant and final stop is male', () => {
  const emps = [
    makeEmp({ id: 'ma1', name: 'Rahul Singh', gender: 'male', addressLine: 'House 21, Sector 68, Mohali' }),
    makeEmp({ id: 'ma2', name: 'Amit Kumar', gender: 'male', addressLine: 'House 22, Sector 70, Mohali' }),
  ];
  const res = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: emps,
    rosterDate: '2026-12-28',
    tripType: 'drop',
    preferredMaxGroupSize: 4,
    femaleFirstPolicy: true,
  });
  assert.equal(res.routes.length, 1);
  const rt = res.routes[0];
  assert.equal(rt.maleCount, 2);
  assert.equal(rt.femaleCount, 0);
  assert.equal(rt.hasPolicyViolation, false);
  assert.equal(rt.stops[rt.stops.length - 1].dropPriority, 'male_last');
  assert.equal(rt.stops[rt.stops.length - 1].isLastDrop, true);
  const summary = computeRosterPolicySummary(res.routes, true);
  assert.equal(summary.maleOnlyRoutes, 1);
  assert.equal(summary.maleFinalDropVerifiedRoutes, 1);
});

test('C: mixed 4-seater drop drops ALL females before ALL males and ends with male', () => {
  const emps = [
    makeEmp({ id: 'm1', name: 'Male Near', gender: 'male', addressLine: 'House 1, Sector 68, Mohali' }),
    makeEmp({ id: 'f1', name: 'Female Far', gender: 'female', addressLine: 'House 2, Sector 71, Mohali' }),
    makeEmp({ id: 'm2', name: 'Male Mid', gender: 'male', addressLine: 'House 3, Sector 69, Mohali' }),
    makeEmp({ id: 'f2', name: 'Female Near', gender: 'female', addressLine: 'House 4, Sector 68, Mohali' }),
  ];
  const res = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: emps,
    rosterDate: '2026-12-28',
    tripType: 'drop',
    preferredMaxGroupSize: 4,
    femaleFirstPolicy: true,
  });
  assert.equal(res.routes.length, 1);
  const stops = res.routes[0].stops;
  assert.equal(stops.length, 4);
  assert.deepEqual(
    stops.map((s) => s.dropPriority),
    ['female_first', 'female_first', 'male_last', 'male_last']
  );
  assert.equal(stops[3].isLastDrop, true);
  assert.equal(stops[3].dropPriority, 'male_last');
  assert.equal(res.routes[0].hasPolicyViolation, false);
});

test('D: mixed 6-seater drop drops ALL females before ALL males and ends with male', () => {
  const emps = [
    makeEmp({ id: 'm1', name: 'M1', gender: 'male', addressLine: 'House 1, Sector 68, Mohali' }),
    makeEmp({ id: 'm2', name: 'M2', gender: 'male', addressLine: 'House 2, Sector 68, Mohali' }),
    makeEmp({ id: 'f1', name: 'F1', gender: 'female', addressLine: 'House 3, Sector 70, Mohali' }),
    makeEmp({ id: 'f2', name: 'F2', gender: 'female', addressLine: 'House 4, Sector 71, Mohali' }),
    makeEmp({ id: 'm3', name: 'M3', gender: 'male', addressLine: 'House 5, Sector 69, Mohali' }),
    makeEmp({ id: 'f3', name: 'F3', gender: 'female', addressLine: 'House 6, Sector 70, Mohali' }),
  ];
  const res = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: emps,
    rosterDate: '2026-12-28',
    tripType: 'drop',
    preferredMaxGroupSize: 6,
    femaleFirstPolicy: true,
  });
  assert.equal(res.routes.length, 1);
  const rt = res.routes[0];
  assert.deepEqual(
    rt.stops.map((s) => s.dropPriority),
    ['female_first', 'female_first', 'female_first', 'male_last', 'male_last', 'male_last']
  );
  assert.equal(rt.hasPolicyViolation, false);
  assert.equal(rt.stops[5].isLastDrop, true);
});

test('E: multi-vehicle split enforces female-first and male-last on every mixed cab', () => {
  const emps = Array.from({ length: 10 }, (_, i) =>
    makeEmp({
      id: `mv-${i}`,
      name: i % 2 === 0 ? `Male ${i}` : `Female ${i}`,
      gender: i % 2 === 0 ? 'male' : 'female',
      addressLine: `House ${i + 10}, Sector 70, Mohali`,
    })
  );
  const res = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: emps,
    rosterDate: '2026-12-28',
    tripType: 'drop',
    preferredMaxGroupSize: 4,
    femaleFirstPolicy: true,
  });
  assert.ok(res.routes.length >= 3);
  for (const rt of res.routes) {
    assert.ok(rt.stops.length <= 4);
    assert.equal(rt.hasPolicyViolation, false);
    const meta = computeRouteDropPolicyMeta(rt, true);
    if (meta.maleCount > 0) {
      assert.equal(rt.stops[rt.stops.length - 1].dropPriority, 'male_last');
    }
    let seenMale = false;
    for (const s of rt.stops) {
      if (s.dropPriority === 'male_last') seenMale = true;
      if (seenMale) assert.equal(s.dropPriority, 'male_last');
    }
  }
});

test('F: missing gender stays unspecified (never guessed from name) and is flagged for review', () => {
  const priya = makeEmp({ id: 'ug1', name: 'Priya Sharma', gender: '', addressLine: 'Sector 68, Mohali' });
  const rahul = makeEmp({ id: 'ug2', name: 'Rahul Verma', gender: undefined, addressLine: 'Sector 69, Mohali' });
  assert.equal(resolveEmployeeDropPriority(priya), 'unspecified');
  assert.equal(resolveEmployeeDropPriority(rahul), 'unspecified');

  const res = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: [priya, rahul],
    rosterDate: '2026-12-28',
    tripType: 'drop',
    preferredMaxGroupSize: 4,
    femaleFirstPolicy: true,
  });
  const rt = res.routes[0];
  assert.equal(rt.unspecifiedGenderCount, 2);
  assert.equal(rt.femaleCount, 0);
  assert.equal(rt.maleCount, 0);
  assert.ok(rt.stops.every((s) => s.needsGenderReview === true && s.dropPriority === 'unspecified'));
  const summary = computeRosterPolicySummary(res.routes, true);
  assert.equal(summary.missingGenderCount, 2);
});

test('G: missing GPS remains address_provisional with null coords and zero fake km/min', () => {
  const emps = [
    makeEmp({ id: 'ng1', name: 'No GPS Female', gender: 'female', lat: undefined, lng: undefined, addressLine: 'Sector 68, Mohali' }),
    makeEmp({ id: 'ng2', name: 'No GPS Male', gender: 'male', lat: undefined, lng: undefined, addressLine: 'Sector 70, Mohali' }),
  ];
  const res = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: emps,
    rosterDate: '2026-12-28',
    tripType: 'drop',
    preferredMaxGroupSize: 4,
    femaleFirstPolicy: true,
  });
  assert.equal(res.routingMode, 'address_provisional');
  const rt = res.routes[0];
  assert.equal(rt.totalDistanceKm, 0);
  assert.equal(rt.totalDurationMin, 0);
  assert.equal(rt.geometry.length, 0);
  assert.ok(rt.stops.every((s) => s.lat === null && s.lng === null));
  assert.deepEqual(rt.stops.map((s) => s.dropPriority), ['female_first', 'male_last']);
});

test('H: pickup route runs independently from drop route (does not apply drop F->M constraint)', () => {
  const emps = [
    makeEmp({ id: 'hp1', name: 'Male Far', gender: 'male', addressLine: 'Sector 71, Mohali' }),
    makeEmp({ id: 'hp2', name: 'Female Near', gender: 'female', addressLine: 'Sector 68, Mohali' }),
  ];
  const pickup = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: emps,
    rosterDate: '2026-12-28',
    tripType: 'pickup',
    femaleFirstPolicy: true,
  });
  const drop = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: emps,
    rosterDate: '2026-12-28',
    tripType: 'drop',
    femaleFirstPolicy: true,
  });
  // Pickup collects farthest (Male Far) then closest (Female Near) -> Office
  assert.equal(pickup.routes[0].stops[0].employeeName, 'Male Far');
  // Drop drops Female Near first, then Male Far last
  assert.equal(drop.routes[0].stops[0].employeeName, 'Female Near');
  assert.equal(drop.routes[0].stops[1].employeeName, 'Male Far');
});

test('I: midnight shift crossing 18:30-03:30 rolls drop ETA date to next day while keeping F->M order', () => {
  const emps = [
    makeEmp({ id: 'mi1', name: 'Male Rider', gender: 'male', shiftId: shift2.id, addressLine: 'Sector 68, Mohali' }),
    makeEmp({ id: 'mi2', name: 'Female Rider', gender: 'female', shiftId: shift2.id, addressLine: 'Sector 71, Mohali' }),
  ];
  const res = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: emps,
    rosterDate: '2026-12-28',
    tripType: 'drop',
    femaleFirstPolicy: true,
    strictShiftCheck: true,
  });
  const rt = res.routes[0];
  assert.equal(rt.officeArrivalDate, '2026-12-29');
  assert.equal(rt.stops[0].dropPriority, 'female_first');
  assert.equal(rt.stops[0].etaDate, '2026-12-29');
  assert.equal(rt.stops[1].dropPriority, 'male_last');
  assert.equal(rt.stops[1].etaDate, '2026-12-29');
});

test('J: constrained Held-Karp optimizes intra-group path and F->M boundary on asymmetric matrix', () => {
  // Nodes: 0 = Office, 1 = F0, 2 = F1, 3 = M0, 4 = M1
  // Constrained optimal F->M order: F1 -> F0 -> M0 -> M1
  //   Office->F1(3) + F1->F0(2) + F0->M0(3) + M0->M1(2) = 10 min drive (+ 6 min svc = 16 min)
  // Unconstrained optimal order: M0 -> M1 -> F1 -> F0
  //   Office->M0(2) + M0->M1(2) + M1->F1(2) + F1->F0(2) = 8 min drive (+ 6 min svc = 14 min)
  // Naive female-first order F0 -> F1 -> M1 -> M0: 12+14+20+16 = 62 min drive!
  const durationsMin = [
    [0, 12, 3, 2, 18],   // Office ->
    [15, 0, 14, 3, 19],  // F0 ->
    [16, 2, 0, 15, 20],  // F1 ->
    [15, 18, 17, 0, 2],  // M0 ->
    [19, 14, 2, 16, 0],  // M1 ->
  ];
  const distancesKm = [
    [0, 6, 1.5, 1, 9],
    [7, 0, 7, 1.5, 9],
    [8, 1, 0, 7, 10],
    [7, 9, 8, 0, 1],
    [9, 7, 1, 8, 0],
  ];
  const constrained = optimizeStopSequenceExact({ durationsMin, distancesKm }, 4, 'drop', 2, {
    dropPolicy: 'female_first_male_last',
    stopPriorities: ['female_first', 'female_first', 'male_last', 'male_last'],
  });
  assert.deepEqual(constrained.order, [1, 0, 2, 3], 'expected exact optimal F1->F0->M0->M1');
  assert.equal(constrained.totalDurationMin, 16);

  const unconstrained = optimizeStopSequenceExact({ durationsMin, distancesKm }, 4, 'drop', 2);
  assert.deepEqual(unconstrained.order, [2, 3, 1, 0], 'expected unconstrained M0->M1->F1->F0');
  assert.equal(unconstrained.totalDurationMin, 14);
  assert.notDeepEqual(constrained.order, unconstrained.order);
});

test('K: manual stop swap detects female-first violation and sortRouteStopsByMode restores priority order', () => {
  const emps = [
    makeEmp({ id: 'k1', name: 'Female A', gender: 'female', addressLine: 'Sector 68, Mohali' }),
    makeEmp({ id: 'k2', name: 'Male B', gender: 'male', addressLine: 'Sector 70, Mohali' }),
  ];
  const res = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: emps,
    rosterDate: '2026-12-28',
    tripType: 'drop',
    femaleFirstPolicy: true,
  });
  const rt = res.routes[0];
  assert.equal(computeRouteDropPolicyMeta(rt, true).hasPolicyViolation, false);

  // Simulate manual swap placing Male before Female
  rt.stops = [rt.stops[1], rt.stops[0]].map((s, idx) => ({ ...s, sequence: idx + 1 }));
  const violatedMeta = computeRouteDropPolicyMeta(rt, true);
  assert.equal(violatedMeta.hasPolicyViolation, true);
  assert.equal(computeRosterPolicySummary([rt], true).violationRoutes, 1);

  // Sort by gender_priority restores compliant sequence
  const items = rt.stops.map((stop) => ({
    stop,
    parsed: extractAddressLocation(emps.find((e) => e.id === stop.employeeId)!),
  }));
  const restored = sortRouteStopsByMode(items, 'gender_priority', 'drop', true);
  rt.stops = restored.map((it, idx) => ({ ...it.stop, sequence: idx + 1 }));
  const fixedMeta = computeRouteDropPolicyMeta(rt, true);
  assert.equal(fixedMeta.hasPolicyViolation, false);
  assert.equal(rt.stops[0].dropPriority, 'female_first');
  assert.equal(rt.stops[1].dropPriority, 'male_last');
  assert.equal(rt.stops[1].isLastDrop, true);
});

test('L: exports preserve exact saved drop sequence with DropGroup and LastDrop markers', () => {
  const emps = [
    makeEmp({ id: 'l1', name: 'Male Last', gender: 'male', addressLine: 'Sector 68, Mohali' }),
    makeEmp({ id: 'l2', name: 'Female First', gender: 'female', addressLine: 'Sector 71, Mohali' }),
    makeEmp({ id: 'l3', name: 'Unknown Gender', gender: '', addressLine: 'Sector 69, Mohali' }),
  ];
  const built = buildAddressBasedRoster({
    office,
    shift: shift2,
    employees: emps,
    rosterDate: '2026-12-28',
    tripType: 'drop',
    femaleFirstPolicy: true,
  });
  const roster: Roster = {
    id: 'rst-exp-policy',
    rosterNumber: 'SC-20261228-SHIF-D-V1',
    companyId: 'test-co',
    officeId: office.id,
    officeName: office.name,
    shiftId: shift2.id,
    shiftName: shift2.name,
    shiftCrossesMidnight: true,
    rosterDate: '2026-12-28',
    tripType: 'drop',
    femaleFirstPolicy: true,
    policySummary: computeRosterPolicySummary(built.routes, true),
    status: 'draft',
    versionNumber: 1,
    routingMode: built.routingMode,
    routingProvider: 'Address-Based Provisional Routing',
    solverEngine: 'Test Engine',
    totalEmployees: built.totalEmployees,
    assignedEmployees: built.assignedEmployees,
    totalDistanceKm: 0,
    totalDurationMin: 0,
    routes: built.routes,
    unassigned: built.unassigned,
    constraints: {
      maxRideDurationMin: 75,
      maxDetourRatio: 2,
      pickupWindowMinutes: 60,
      bufferBeforeReportingMin: 10,
      serviceTimePerStopMin: 2,
    },
    weights: { distanceWeight: 40, durationWeight: 30, detourWeight: 20, balanceWeight: 10 },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const mainRows = buildRosterExportRows(roster);
  assert.deepEqual(
    mainRows.map((r) => [r.StopSeq, r.EmployeeName, r.DropGroup, r.LastDrop]),
    [
      [1, 'Female First', 'FEMALE DROP', ''],
      [2, 'Unknown Gender', 'REVIEW NEEDED', ''],
      [3, 'Male Last', 'MALE DROP', 'LAST DROP'],
    ]
  );

  const driverRows = buildDriverRouteSheetRows(roster, 'Canary Yellow Logistics Private Limited');
  assert.deepEqual(
    driverRows.map((r) => [r.StopSequence, r.EmployeeName, r.DropGroup, r.LastDrop]),
    [
      [1, 'Female First', 'FEMALE DROP', ''],
      [2, 'Unknown Gender', 'REVIEW NEEDED', ''],
      [3, 'Male Last', 'MALE DROP', 'LAST DROP'],
    ]
  );
});

console.log(`\nALL ${passed} ADDRESS ROUTING UNIT TESTS PASSED`);
