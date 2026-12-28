import type {
  CabCategoryName,
  CabRoute,
  Driver,
  Employee,
  Office,
  OptimizationConstraints,
  OptimizationWeights,
  RosterAlternative,
  RouteStop,
  Shift,
  UnassignedEmployee,
  Vehicle,
  Vendor,
} from './types.ts';
import { classifyUnroutableReason } from './locationStatus.ts';

export interface CabTypeSpec {
  id: 'sedan' | 'suv' | 'tempo';
  label: CabCategoryName;
  passengerSeats: number; // Always excluding driver
  description: string;
}

export const CAB_TYPES: CabTypeSpec[] = [
  { id: 'sedan', label: 'Sedan', passengerSeats: 4, description: '4 passengers (excluding driver)' },
  { id: 'suv', label: 'SUV', passengerSeats: 6, description: '6 passengers (excluding driver)' },
  { id: 'tempo', label: 'Tempo Traveller', passengerSeats: 12, description: '12 passengers (excluding driver)' },
];

export function recommendCabType(passengerCount: number): CabTypeSpec {
  if (passengerCount <= 4) return CAB_TYPES[0]; // Sedan (4 pax)
  if (passengerCount <= 6) return CAB_TYPES[1]; // SUV (6 pax)
  return CAB_TYPES[2]; // Tempo Traveller (12 pax)
}

export function getVehiclePassengerCapacity(v: Vehicle): number {
  return v.includesDriverInCapacity ? Math.max(1, v.capacity - 1) : Math.max(1, v.capacity);
}

export function deriveRouteDisplayName(stops: RouteStop[], routeNumber: number): string {
  if (stops.length === 0) return `Route ${routeNumber}`;
  const cityCounts = new Map<string, number>();
  const locCounts = new Map<string, number>();
  for (const s of stops) {
    const c = (s.city || '').trim();
    if (c) cityCounts.set(c, (cityCounts.get(c) || 0) + 1);
    // Extract concise locality/sector label if present (avoid huge street addresses)
    const secMatch = (s.locality || '').match(/\b(?:sector|phase)\s*[-]?\s*\d{1,3}[a-z]?\b/i);
    const shortLoc = secMatch
      ? secMatch[0].replace(/\s+/g, ' ').replace(/\bsector\b/i, 'Sector')
      : (s.locality || '').split(',')[0].trim();
    if (shortLoc && shortLoc.length >= 3 && shortLoc.length <= 28 && shortLoc.toLowerCase() !== c.toLowerCase()) {
      locCounts.set(shortLoc, (locCounts.get(shortLoc) || 0) + 1);
    }
  }
  const topCity = Array.from(cityCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const topLocs = Array.from(locCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([l]) => l);
  const parts = [topCity, topLocs.join(', ')].filter(Boolean);
  return parts.length > 0 ? `Route ${routeNumber} — ${parts.join(' · ')}` : `Route ${routeNumber}`;
}

export const ROUTE_COLORS = [
  '#0B1F3A', // Deep Navy
  '#D97706', // Amber
  '#0D9488', // Teal
  '#2563EB', // Royal Blue
  '#DC2626', // Crimson
  '#7C3AED', // Indigo Violet
  '#059669', // Emerald
  '#C026D3', // Magenta
  '#EA580C', // Burnt Orange
  '#4F46E5', // Slate Indigo
  '#0891B2', // Cyan Slate
  '#65A30D', // Olive Green
];

export interface MatrixResult {
  distancesKm: number[][];
  durationsMin: number[][];
  provider: 'osrm' | 'google_routes' | 'haversine_fallback';
  note?: string;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function buildHaversineFallbackMatrix(points: { lat: number; lng: number }[]): MatrixResult {
  const n = points.length;
  const distancesKm: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  const durationsMin: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  const roadFactor = 1.32;
  const avgSpeedKmh = 29;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const straight = haversineKm(points[i].lat, points[i].lng, points[j].lat, points[j].lng);
      const road = Number((straight * roadFactor).toFixed(2));
      distancesKm[i][j] = road;
      durationsMin[i][j] = Number(Math.max(2, (road / avgSpeedKmh) * 60).toFixed(1));
    }
  }
  return {
    distancesKm,
    durationsMin,
    provider: 'haversine_fallback',
    note: 'External road matrix temporarily unavailable; used road-adjusted geometric estimate (1.32x detour factor).',
  };
}

export function parseTimeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number);
  return (isNaN(h) ? 0 : h) * 60 + (isNaN(m) ? 0 : m);
}

/**
 * Returns today's calendar date (YYYY-MM-DD) in Asia/Kolkata (IST) timezone,
 * avoiding UTC off-by-one bugs between 00:00 and 05:30 IST.
 */
export function getKolkataTodayDate(now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function addMinutesToDateAndTime(
  baseDate: string,
  baseMinutesFromMidnight: number,
  deltaMinutes: number
): { date: string; time: string } {
  const total = Math.round(baseMinutesFromMidnight + deltaMinutes);
  const dayOffset = Math.floor(total / 1440);
  const minInDay = ((total % 1440) + 1440) % 1440;
  const hh = String(Math.floor(minInDay / 60)).padStart(2, '0');
  const mm = String(minInDay % 60).padStart(2, '0');

  const d = new Date(`${baseDate}T00:00:00Z`);
  if (!isNaN(d.getTime())) {
    d.setUTCDate(d.getUTCDate() + dayOffset);
    const outDate = d.toISOString().slice(0, 10);
    return { date: outDate, time: `${hh}:${mm}` };
  }
  return { date: baseDate, time: `${hh}:${mm}` };
}

export function detectCrossesMidnight(startTime: string, endTime: string): boolean {
  return parseTimeToMinutes(endTime) <= parseTimeToMinutes(startTime);
}

export interface OptimizeInput {
  office: Office;
  employees: Employee[];
  vehicles: Vehicle[];
  drivers: Driver[];
  vendors: Vendor[];
  shift: Shift;
  rosterDate: string;
  tripType: 'pickup' | 'drop';
  constraints: OptimizationConstraints;
  weights: OptimizationWeights;
  matrix: MatrixResult;
  validEmployees: Employee[]; // exact order corresponding to matrix indices 1..N (0 is office)
  preferredMaxGroupSize?: number; // 4, 6, or 12 when generating routes without fleet vehicles
}

interface InternalCluster {
  vehicle: Vehicle;
  driver: Driver;
  indices: number[]; // employee matrix indices (1..N)
}

function evaluateRouteMetrics(
  order: number[],
  tripType: 'pickup' | 'drop',
  matrix: MatrixResult,
  serviceTimeMin: number
) {
  let totalDist = 0;
  let totalDur = 0;
  let maxRideMin = 0;
  let maxDetourRatio = 1;

  if (order.length === 0) {
    return { totalDist: 0, totalDur: 0, maxRideMin: 0, maxDetourRatio: 1, validRide: true };
  }

  if (tripType === 'pickup') {
    // Visit order[0] -> order[1] -> ... -> last -> office (0)
    for (let k = 0; k < order.length - 1; k++) {
      totalDist += matrix.distancesKm[order[k]][order[k + 1]];
      totalDur += matrix.durationsMin[order[k]][order[k + 1]] + serviceTimeMin;
    }
    totalDist += matrix.distancesKm[order[order.length - 1]][0];
    totalDur += matrix.durationsMin[order[order.length - 1]][0];

    let remDur = matrix.durationsMin[order[order.length - 1]][0];
    for (let k = order.length - 1; k >= 0; k--) {
      const idx = order[k];
      const ride = remDur;
      const direct = Math.max(1, matrix.durationsMin[idx][0]);
      const ratio = ride / direct;
      if (ride > maxRideMin) maxRideMin = ride;
      if (ratio > maxDetourRatio) maxDetourRatio = ratio;
      if (k > 0) {
        remDur += matrix.durationsMin[order[k - 1]][idx] + serviceTimeMin;
      }
    }
  } else {
    // Drop: office (0) -> order[0] -> order[1] -> ... -> last
    let cumDur = matrix.durationsMin[0][order[0]];
    totalDist += matrix.distancesKm[0][order[0]];
    for (let k = 0; k < order.length; k++) {
      const idx = order[k];
      const direct = Math.max(1, matrix.durationsMin[0][idx]);
      const ratio = cumDur / direct;
      if (cumDur > maxRideMin) maxRideMin = cumDur;
      if (ratio > maxDetourRatio) maxDetourRatio = ratio;
      if (k < order.length - 1) {
        totalDist += matrix.distancesKm[idx][order[k + 1]];
        cumDur += matrix.durationsMin[idx][order[k + 1]] + serviceTimeMin;
      }
    }
    totalDur = cumDur;
  }

  return {
    totalDist,
    totalDur,
    maxRideMin,
    maxDetourRatio,
  };
}

function twoOptOrder(
  order: number[],
  tripType: 'pickup' | 'drop',
  matrix: MatrixResult,
  serviceTimeMin: number,
  objectiveCost: (m: ReturnType<typeof evaluateRouteMetrics>) => number
): number[] {
  if (order.length <= 2) return order;
  let best = [...order];
  let bestCost = objectiveCost(evaluateRouteMetrics(best, tripType, matrix, serviceTimeMin));
  let improved = true;
  let passes = 0;
  while (improved && passes < 8) {
    improved = false;
    passes++;
    for (let i = 0; i < best.length - 1; i++) {
      for (let j = i + 1; j < best.length; j++) {
        const candidate = [
          ...best.slice(0, i),
          ...best.slice(i, j + 1).reverse(),
          ...best.slice(j + 1),
        ];
        const cost = objectiveCost(
          evaluateRouteMetrics(candidate, tripType, matrix, serviceTimeMin)
        );
        if (cost + 1e-4 < bestCost) {
          best = candidate;
          bestCost = cost;
          improved = true;
        }
      }
    }
  }
  return best;
}

function bearingFromOffice(office: Office, emp: Employee): number {
  const dy = (emp.lat ?? office.lat) - office.lat;
  const dx = (emp.lng ?? office.lng) - office.lng;
  return Math.atan2(dy, dx);
}

function runSinglePlan(
  input: OptimizeInput,
  planId: string,
  planName: string,
  planDescription: string,
  weights: OptimizationWeights,
  sortMode: 'sweep' | 'farthest_first' | 'radial_cluster'
): RosterAlternative {
  const {
    office,
    employees,
    validEmployees,
    vehicles,
    drivers,
    vendors,
    shift,
    rosterDate,
    tripType,
    constraints,
    matrix,
  } = input;

  const unassigned: UnassignedEmployee[] = [];
  const validIdSet = new Set(validEmployees.map((e) => e.id));

  for (const emp of employees) {
    if (!validIdSet.has(emp.id)) {
      const info = classifyUnroutableReason(emp);
      unassigned.push({
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.name,
        city: emp.city,
        reasonCode: info.reasonCode,
        reasonMessage: `${info.label}: ${info.reasonMessage}`,
      });
    }
  }

  const getPassengerCapacity = (v: Vehicle): number =>
    v.includesDriverInCapacity ? Math.max(1, v.capacity - 1) : Math.max(1, v.capacity);

  const availableVehicles = vehicles
    .filter((v) => v.available && v.status === 'active')
    .filter((v) => !v.assignedShiftId || v.assignedShiftId === shift.id)
    .sort((a, b) => getPassengerCapacity(b) - getPassengerCapacity(a));

  const driverById = new Map(drivers.map((d) => [d.id, d]));
  const availableDrivers = drivers.filter((d) => d.available && d.status === 'active');
  const usedDriverIds = new Set<string>();
  const vendorById = new Map(vendors.map((v) => [v.id, v]));

  const pickDriver = (v: Vehicle): Driver => {
    if (v.assignedDriverId && driverById.has(v.assignedDriverId)) {
      const assigned = driverById.get(v.assignedDriverId)!;
      if (!usedDriverIds.has(assigned.id)) {
        usedDriverIds.add(assigned.id);
        return assigned;
      }
    }
    if (v.driverName && v.driverName.trim()) {
      return {
        id: `veh-drv-${v.id}`,
        companyId: v.companyId,
        name: v.driverName.trim(),
        phone: (v.driverMobile || '').trim() || 'Pending',
        licenseStatus: 'verified',
        vendorId: v.vendorId,
        available: true,
        status: 'active',
      };
    }
    const vendorDriver = availableDrivers.find(
      (d) => d.vendorId === v.vendorId && !usedDriverIds.has(d.id)
    );
    if (vendorDriver) {
      usedDriverIds.add(vendorDriver.id);
      return vendorDriver;
    }
    const anyDriver = availableDrivers.find((d) => !usedDriverIds.has(d.id));
    if (anyDriver) {
      usedDriverIds.add(anyDriver.id);
      return anyDriver;
    }
    return {
      id: `unassigned-drv-${v.id}`,
      companyId: v.companyId,
      name: 'Driver TBD',
      phone: 'Pending assignment',
      licenseStatus: 'pending',
      vendorId: v.vendorId,
      available: false,
      status: 'inactive',
    };
  };

  const clusters: InternalCluster[] = availableVehicles.map((v) => ({
    vehicle: v,
    driver: pickDriver(v),
    indices: [],
  }));

  const wSum = Math.max(
    1,
    weights.distanceWeight + weights.durationWeight + weights.detourWeight + weights.balanceWeight
  );
  const wD = weights.distanceWeight / wSum;
  const wT = weights.durationWeight / wSum;
  const wDet = weights.detourWeight / wSum;
  const wBal = weights.balanceWeight / wSum;

  const objCost = (m: ReturnType<typeof evaluateRouteMetrics>) =>
    wD * m.totalDist * 1.4 + wT * m.totalDur * 0.8 + wDet * (m.maxDetourRatio - 1) * 18;

  // Determine employee ordering strictly by geography (never sector numbers or city names!)
  const empIndices = validEmployees.map((emp, i) => ({
    matrixIdx: i + 1,
    emp,
    distFromOffice: matrix.distancesKm[i + 1][0],
    durFromOffice: matrix.durationsMin[i + 1][0],
    angle: bearingFromOffice(office, emp),
  }));

  if (sortMode === 'farthest_first') {
    empIndices.sort((a, b) => b.durFromOffice - a.durFromOffice);
  } else if (sortMode === 'sweep') {
    empIndices.sort((a, b) => a.angle - b.angle || b.distFromOffice - a.distFromOffice);
  } else {
    empIndices.sort(
      (a, b) => Math.floor((a.angle + Math.PI) / 0.52) - Math.floor((b.angle + Math.PI) / 0.52) || b.distFromOffice - a.distFromOffice
    );
  }

  for (const item of empIndices) {
    const emp = item.emp;
    const directDur =
      tripType === 'pickup'
        ? matrix.durationsMin[item.matrixIdx][0]
        : matrix.durationsMin[0][item.matrixIdx];

    // Check individual feasibility against max ride duration
    if (directDur > constraints.maxRideDurationMin) {
      unassigned.push({
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.name,
        city: emp.city,
        reasonCode: 'exceeds_max_ride_duration',
        reasonMessage: `Direct road drive time (${Math.round(directDur)} min) exceeds max ride limit (${constraints.maxRideDurationMin} min).`,
      });
      continue;
    }

    let bestClusterIdx = -1;
    let bestOrder: number[] = [];
    let bestScore = Infinity;
    let sawCapacityFull = true;
    let sawDetourViolation = false;
    let sawRideViolation = false;

    for (let c = 0; c < clusters.length; c++) {
      const cluster = clusters[c];
      const maxSeats = getPassengerCapacity(cluster.vehicle);
      if (cluster.indices.length >= maxSeats) continue;
      sawCapacityFull = false;

      const baseMetrics = evaluateRouteMetrics(
        cluster.indices,
        tripType,
        matrix,
        constraints.serviceTimePerStopMin
      );
      const baseCost = objCost(baseMetrics);

      // Try inserting employee at every valid stop position
      for (let pos = 0; pos <= cluster.indices.length; pos++) {
        const candidate = [
          ...cluster.indices.slice(0, pos),
          item.matrixIdx,
          ...cluster.indices.slice(pos),
        ];
        const m = evaluateRouteMetrics(
          candidate,
          tripType,
          matrix,
          constraints.serviceTimePerStopMin
        );

        if (m.maxRideMin > constraints.maxRideDurationMin) {
          sawRideViolation = true;
          continue;
        }
        // Only enforce maxDetourRatio strictly when sharing a cab with >1 passenger
        if (candidate.length > 1 && m.maxDetourRatio > constraints.maxDetourRatio) {
          sawDetourViolation = true;
          continue;
        }

        const utilPenalty =
          wBal * ((cluster.indices.length + 1) / Math.max(1, maxSeats)) * 6;
        const emptyCabPenalty = cluster.indices.length === 0 ? 12 : 0;
        const marginalScore = objCost(m) - baseCost + utilPenalty + emptyCabPenalty;

        if (marginalScore < bestScore) {
          bestScore = marginalScore;
          bestClusterIdx = c;
          bestOrder = candidate;
        }
      }
    }

    if (bestClusterIdx >= 0) {
      // Guard: ensure no employee index is ever inserted twice
      if (!clusters.some((cl) => cl.indices.includes(item.matrixIdx))) {
        clusters[bestClusterIdx].indices = bestOrder;
      }
    } else if (clusters.length === 0) {
      unassigned.push({
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.name,
        city: emp.city,
        reasonCode: 'no_available_vehicle',
        reasonMessage: 'No active available vehicle assigned to this shift.',
      });
    } else if (sawCapacityFull) {
      unassigned.push({
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.name,
        city: emp.city,
        reasonCode: 'exceeds_fleet_capacity',
        reasonMessage: 'All available active vehicles have reached seating capacity.',
      });
    } else if (sawDetourViolation) {
      unassigned.push({
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.name,
        city: emp.city,
        reasonCode: 'exceeds_max_detour',
        reasonMessage: `Adding to nearby cabs exceeds max detour ratio (${constraints.maxDetourRatio.toFixed(1)}x) for existing passengers.`,
      });
    } else if (sawRideViolation) {
      unassigned.push({
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.name,
        city: emp.city,
        reasonCode: 'exceeds_max_ride_duration',
        reasonMessage: `Cannot assign without exceeding max ride duration (${constraints.maxRideDurationMin} min).`,
      });
    } else {
      unassigned.push({
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.name,
        city: emp.city,
        reasonCode: 'outside_pickup_window',
        reasonMessage: 'No feasible route satisfies pickup time window constraints.',
      });
    }
  }

  // Local 2-opt improvement within every active cab route (verifying hard constraints remain intact!)
  for (const cluster of clusters) {
    if (cluster.indices.length > 2) {
      const optimized = twoOptOrder(
        cluster.indices,
        tripType,
        matrix,
        constraints.serviceTimePerStopMin,
        objCost
      );
      const m = evaluateRouteMetrics(
        optimized,
        tripType,
        matrix,
        constraints.serviceTimePerStopMin
      );
      if (
        m.maxRideMin <= constraints.maxRideDurationMin &&
        m.maxDetourRatio <= constraints.maxDetourRatio
      ) {
        cluster.indices = optimized;
      }
    }
  }

  // Build final CabRoute objects with exact midnight-safe ETAs
  const activeClusters = clusters.filter((c) => c.indices.length > 0);
  const reportingMin = parseTimeToMinutes(shift.reportingTime);
  const endMin = parseTimeToMinutes(shift.endTime);
  const dropStartMin = shift.crossesMidnight ? endMin + 1440 : endMin;

  let totalDistanceKm = 0;
  let totalDurationMin = 0;
  let maxEmployeeRideMin = 0;
  let sumUtil = 0;

  const routes: CabRoute[] = activeClusters.map((c, idx) => {
    const order = c.indices;
    const metrics = evaluateRouteMetrics(
      order,
      tripType,
      matrix,
      constraints.serviceTimePerStopMin
    );
    const stops: RouteStop[] = [];
    const targetOfficeArrivalMin = reportingMin - constraints.bufferBeforeReportingMin;

    if (tripType === 'pickup') {
      const firstPickupOffsetFromArrival = -metrics.totalDur;
      let cursorOffset = firstPickupOffsetFromArrival;
      let remDistKm = metrics.totalDist;

      for (let k = 0; k < order.length; k++) {
        const mIdx = order[k];
        const emp = validEmployees[mIdx - 1];
        const legDist =
          k < order.length - 1
            ? matrix.distancesKm[mIdx][order[k + 1]]
            : matrix.distancesKm[mIdx][0];
        const legDur =
          k < order.length - 1
            ? matrix.durationsMin[mIdx][order[k + 1]]
            : matrix.durationsMin[mIdx][0];

        const rideMin = Math.round(Math.abs(cursorOffset));
        const directDistKm = Number(matrix.distancesKm[mIdx][0].toFixed(2));
        const directMin = Math.max(1, Math.round(matrix.durationsMin[mIdx][0]));
        const extraDetourKm = Number(Math.max(0, remDistKm - directDistKm).toFixed(2));
        const extraDetourMin = Math.max(0, rideMin - directMin);
        const eta = addMinutesToDateAndTime(rosterDate, targetOfficeArrivalMin, cursorOffset);

        stops.push({
          sequence: k + 1,
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          employeeName: emp.name,
          locality: emp.locality || emp.city,
          city: emp.city,
          lat: emp.lat ?? office.lat,
          lng: emp.lng ?? office.lng,
          etaTime: eta.time,
          etaDate: eta.date,
          legDistanceKm: Number(legDist.toFixed(2)),
          legDurationMin: Math.round(legDur),
          cumulativeRideMin: rideMin,
          directDistanceKm: directDistKm,
          directDurationMin: directMin,
          extraDetourKm,
          extraDetourMin,
          detourRatio: Number((rideMin / directMin).toFixed(2)),
          pickupStatus: 'pending',
        });

        remDistKm = Math.max(0, remDistKm - legDist);
        cursorOffset += legDur + (k < order.length - 1 ? constraints.serviceTimePerStopMin : 0);
      }

      const arrival = addMinutesToDateAndTime(rosterDate, targetOfficeArrivalMin, 0);
      const maxPassengerSeats = getPassengerCapacity(c.vehicle);
      const util = Math.round((stops.length / Math.max(1, maxPassengerSeats)) * 100);
      sumUtil += util;
      totalDistanceKm += metrics.totalDist;
      totalDurationMin += metrics.totalDur;
      if (metrics.maxRideMin > maxEmployeeRideMin) maxEmployeeRideMin = metrics.maxRideMin;

      const vendor = vendorById.get(c.vehicle.vendorId);
      const rec = recommendCabType(stops.length);
      return {
        id: `${planId}-cab-${idx + 1}`,
        routeLabel: `ROUTE-${String(idx + 1).padStart(2, '0')}`,
        routeName: deriveRouteDisplayName(stops, idx + 1),
        color: ROUTE_COLORS[idx % ROUTE_COLORS.length],
        vehicleId: c.vehicle.id,
        vehicleNumber: c.vehicle.vehicleNumber,
        vehicleType: c.vehicle.vehicleType,
        capacity: maxPassengerSeats,
        recommendedCabType: rec.label,
        recommendedCabCapacity: rec.passengerSeats,
        cabAssignmentMode: 'fleet_vehicle',
        vendorId: c.vehicle.vendorId,
        vendorName: vendor?.name || 'Assigned Vendor',
        driverId: c.driver.id,
        driverName: c.driver.name,
        driverPhone: c.driver.phone,
        officeId: office.id,
        officeName: office.name,
        tripType,
        stops,
        totalDistanceKm: Number(metrics.totalDist.toFixed(2)),
        totalDurationMin: Math.round(metrics.totalDur),
        officeArrivalTime: arrival.time,
        officeArrivalDate: arrival.date,
        utilizationPercent: util,
        tripStatus: 'scheduled',
        geometry: [
          ...stops.map((s) => [s.lat, s.lng] as [number, number]),
          [office.lat, office.lng],
        ],
        geometrySource: 'straight_fallback',
      };
    } else {
      // Drop shift: leave office at dropStartMin
      let elapsed = 0;
      let elapsedDistKm = 0;
      for (let k = 0; k < order.length; k++) {
        const mIdx = order[k];
        const prevIdx = k === 0 ? 0 : order[k - 1];
        const emp = validEmployees[mIdx - 1];
        const legDist = matrix.distancesKm[prevIdx][mIdx];
        const legDur = matrix.durationsMin[prevIdx][mIdx];
        elapsed += legDur;
        elapsedDistKm += legDist;
        const directDistKm = Number(matrix.distancesKm[0][mIdx].toFixed(2));
        const directMin = Math.max(1, Math.round(matrix.durationsMin[0][mIdx]));
        const extraDetourKm = Number(Math.max(0, elapsedDistKm - directDistKm).toFixed(2));
        const extraDetourMin = Math.max(0, Math.round(elapsed) - directMin);
        const eta = addMinutesToDateAndTime(rosterDate, dropStartMin, elapsed);

        stops.push({
          sequence: k + 1,
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          employeeName: emp.name,
          locality: emp.locality || emp.city,
          city: emp.city,
          lat: emp.lat ?? office.lat,
          lng: emp.lng ?? office.lng,
          etaTime: eta.time,
          etaDate: eta.date,
          legDistanceKm: Number(legDist.toFixed(2)),
          legDurationMin: Math.round(legDur),
          cumulativeRideMin: Math.round(elapsed),
          directDistanceKm: directDistKm,
          directDurationMin: directMin,
          extraDetourKm,
          extraDetourMin,
          detourRatio: Number((elapsed / directMin).toFixed(2)),
          pickupStatus: 'pending',
        });

        elapsed += constraints.serviceTimePerStopMin;
      }

      const departure = addMinutesToDateAndTime(rosterDate, dropStartMin, 0);
      const maxPassengerSeats = getPassengerCapacity(c.vehicle);
      const util = Math.round((stops.length / Math.max(1, maxPassengerSeats)) * 100);
      sumUtil += util;
      totalDistanceKm += metrics.totalDist;
      totalDurationMin += metrics.totalDur;
      if (metrics.maxRideMin > maxEmployeeRideMin) maxEmployeeRideMin = metrics.maxRideMin;

      const vendor = vendorById.get(c.vehicle.vendorId);
      const rec = recommendCabType(stops.length);
      return {
        id: `${planId}-cab-${idx + 1}`,
        routeLabel: `ROUTE-${String(idx + 1).padStart(2, '0')}`,
        routeName: deriveRouteDisplayName(stops, idx + 1),
        color: ROUTE_COLORS[idx % ROUTE_COLORS.length],
        vehicleId: c.vehicle.id,
        vehicleNumber: c.vehicle.vehicleNumber,
        vehicleType: c.vehicle.vehicleType,
        capacity: maxPassengerSeats,
        recommendedCabType: rec.label,
        recommendedCabCapacity: rec.passengerSeats,
        cabAssignmentMode: 'fleet_vehicle',
        vendorId: c.vehicle.vendorId,
        vendorName: vendor?.name || 'Assigned Vendor',
        driverId: c.driver.id,
        driverName: c.driver.name,
        driverPhone: c.driver.phone,
        officeId: office.id,
        officeName: office.name,
        tripType,
        stops,
        totalDistanceKm: Number(metrics.totalDist.toFixed(2)),
        totalDurationMin: Math.round(metrics.totalDur),
        officeArrivalTime: departure.time,
        officeArrivalDate: departure.date,
        utilizationPercent: util,
        tripStatus: 'scheduled',
        geometry: [
          [office.lat, office.lng],
          ...stops.map((s) => [s.lat, s.lng] as [number, number]),
        ],
        geometrySource: 'straight_fallback',
      };
    }
  });

  const assignedCount = routes.reduce((acc, r) => acc + r.stops.length, 0);
  return {
    id: planId,
    name: planName,
    description: planDescription,
    totalDistanceKm: Number(totalDistanceKm.toFixed(2)),
    totalDurationMin: Math.round(totalDurationMin),
    totalCabs: routes.length,
    avgUtilizationPercent: routes.length ? Math.round(sumUtil / routes.length) : 0,
    assignedEmployees: assignedCount,
    unassignedCount: unassigned.length,
    maxEmployeeRideMin: Math.round(maxEmployeeRideMin),
    routes,
    unassigned,
  };
}

/**
 * Office-Centric Corridor-Savings VRP Grouping (Clarke-Wright adapted for home↔office journeys).
 *
 * For every pair of employees (i, j), calculates actual road-network saving relative to
 * traveling separately to/from the configured office (index 0):
 *   pickup saving(i, j) = d(i→O) + d(j→O) − d(i→j)
 *   drop   saving(i, j) = d(O→i) + d(O→j) − d(i→j)
 *
 * Employees on opposite sides of the office produce saving <= 0 and are NEVER merged.
 * No area names or city strings are hardcoded — grouping emerges strictly from road network journeys.
 */
export function buildOfficeCentricCorridorGroups(params: {
  eligibleIndices: number[];
  capLimit: number;
  tripType: 'pickup' | 'drop';
  matrix: MatrixResult;
  constraints: OptimizationConstraints;
  objCost: (m: ReturnType<typeof evaluateRouteMetrics>) => number;
  minSavingKm?: number;
}): number[][] {
  const {
    eligibleIndices,
    capLimit,
    tripType,
    matrix,
    constraints,
    objCost,
    minSavingKm = 0.75,
  } = params;

  if (eligibleIndices.length === 0) return [];

  // Initialize one office-bound solo route per employee
  const routes: number[][] = eligibleIndices.map((idx) => [idx]);
  const owner = new Map<number, number>();
  eligibleIndices.forEach((mIdx, rIdx) => owner.set(mIdx, rIdx));

  // Precompute office-centric road savings for all pairs (symmetric best direction)
  const pairs: Array<{ i: number; j: number; savingKm: number }> = [];
  for (let a = 0; a < eligibleIndices.length; a++) {
    for (let b = a + 1; b < eligibleIndices.length; b++) {
      const i = eligibleIndices[a];
      const j = eligibleIndices[b];
      const dIO = tripType === 'pickup' ? matrix.distancesKm[i][0] : matrix.distancesKm[0][i];
      const dJO = tripType === 'pickup' ? matrix.distancesKm[j][0] : matrix.distancesKm[0][j];
      const dBestLink = Math.min(matrix.distancesKm[i][j], matrix.distancesKm[j][i]);
      const savingKm = Number((dIO + dJO - dBestLink).toFixed(2));
      if (savingKm >= minSavingKm) {
        pairs.push({ i, j, savingKm });
      }
    }
  }
  // Highest road-network corridor saving first!
  pairs.sort((a, b) => b.savingKm - a.savingKm);

  const respectsPerStopDetour = (order: number[]): boolean => {
    let elapsedDur = 0;
    let elapsedDist = 0;
    const m = evaluateRouteMetrics(order, tripType, matrix, constraints.serviceTimePerStopMin);
    if (m.maxRideMin > constraints.maxRideDurationMin) return false;

    if (tripType === 'pickup') {
      let remDist = 0;
      let remDur = 0;
      for (let k = 0; k < order.length; k++) {
        remDist += k < order.length - 1 ? matrix.distancesKm[order[k]][order[k + 1]] : matrix.distancesKm[order[k]][0];
        remDur += k < order.length - 1
          ? matrix.durationsMin[order[k]][order[k + 1]] + constraints.serviceTimePerStopMin
          : matrix.durationsMin[order[k]][0];
      }
      for (let k = 0; k < order.length; k++) {
        const directDist = Math.max(0.1, matrix.distancesKm[order[k]][0]);
        const directDur = Math.max(1, matrix.durationsMin[order[k]][0]);
        const extraKm = remDist - directDist;
        const extraMin = remDur - directDur;
        const maxExtraKm = Math.max(6, directDist * (constraints.maxDetourRatio - 1) + 3.5);
        // Short-trip tolerance: neighbors 2–12 min from office won't be split into solo cabs
        // solely because of 2 min stop service time pushing ride/direct above maxDetourRatio.
        const withinDetour =
          remDur / directDur <= constraints.maxDetourRatio || (directDur <= 12 && extraMin <= 12);
        if (order.length > 1 && (!withinDetour || extraKm > maxExtraKm)) return false;
        if (remDur > constraints.maxRideDurationMin) return false;
        if (k < order.length - 1) {
          remDist -= matrix.distancesKm[order[k]][order[k + 1]];
          remDur -= matrix.durationsMin[order[k]][order[k + 1]] + constraints.serviceTimePerStopMin;
        }
      }
    } else {
      for (let k = 0; k < order.length; k++) {
        const prev = k === 0 ? 0 : order[k - 1];
        elapsedDist += matrix.distancesKm[prev][order[k]];
        elapsedDur += matrix.durationsMin[prev][order[k]];
        const directDist = Math.max(0.1, matrix.distancesKm[0][order[k]]);
        const directDur = Math.max(1, matrix.durationsMin[0][order[k]]);
        const extraKm = elapsedDist - directDist;
        const extraMin = elapsedDur - directDur;
        const maxExtraKm = Math.max(6, directDist * (constraints.maxDetourRatio - 1) + 3.5);
        const withinDetour =
          elapsedDur / directDur <= constraints.maxDetourRatio || (directDur <= 12 && extraMin <= 12);
        if (order.length > 1 && (!withinDetour || extraKm > maxExtraKm)) return false;
        if (elapsedDur > constraints.maxRideDurationMin) return false;
        elapsedDur += constraints.serviceTimePerStopMin;
      }
    }
    return true;
  };

  for (const pair of pairs) {
    const rA = owner.get(pair.i);
    const rB = owner.get(pair.j);
    if (rA === undefined || rB === undefined || rA === rB) continue;
    const routeA = routes[rA];
    const routeB = routes[rB];
    if (routeA.length === 0 || routeB.length === 0) continue;
    if (routeA.length + routeB.length > capLimit) continue;

    // Evaluate merging the two corridor chains (AB, BA, plus reversed variants) and optimize with 2-opt
    const candidates = [
      [...routeA, ...routeB],
      [...routeB, ...routeA],
      [...routeA, ...[...routeB].reverse()],
      [...routeB, ...[...routeA].reverse()],
    ];

    const soloCostSum =
      objCost(evaluateRouteMetrics(routeA, tripType, matrix, constraints.serviceTimePerStopMin)) +
      objCost(evaluateRouteMetrics(routeB, tripType, matrix, constraints.serviceTimePerStopMin));

    const soloDistSum =
      evaluateRouteMetrics(routeA, tripType, matrix, constraints.serviceTimePerStopMin).totalDist +
      evaluateRouteMetrics(routeB, tripType, matrix, constraints.serviceTimePerStopMin).totalDist;

    let bestMerged: number[] | null = null;
    let bestCost = Infinity;
    let bestDist = Infinity;

    for (const raw of candidates) {
      const ordered =
        raw.length > 2
          ? twoOptOrder(raw, tripType, matrix, constraints.serviceTimePerStopMin, objCost)
          : raw;
      if (!respectsPerStopDetour(ordered)) continue;
      const m = evaluateRouteMetrics(ordered, tripType, matrix, constraints.serviceTimePerStopMin);
      const c = objCost(m);
      if (c < bestCost) {
        bestCost = c;
        bestDist = m.totalDist;
        bestMerged = ordered;
      }
    }

    // Consolidate neighbors when the shared office-bound route genuinely saves road km
    // (avoiding two solo cabs picking up employees 100m apart due to stop service time penalty)
    // while strictly respecting capacity, max ride duration, and per-stop detour limits.
    const vehicleDispatchSavings = 6.5;
    if (bestMerged && bestDist <= soloDistSum - minSavingKm && bestCost < soloCostSum + vehicleDispatchSavings) {
      routes[rA] = bestMerged;
      routes[rB] = [];
      for (const mIdx of bestMerged) owner.set(mIdx, rA);
    }
  }

  return routes.filter((r) => r.length > 0);
}

export function solveRouteGroupsWithoutFleet(
  input: OptimizeInput,
  planId = 'plan-smart-groups',
  planName = 'Location-Based Route Groups',
  planDescription = 'Optimized strictly by road distance, travel time, and direction — no vehicle registration required.',
  maxGroupSize = 6
): RosterAlternative {
  const {
    office,
    employees,
    validEmployees,
    shift,
    rosterDate,
    tripType,
    constraints,
    weights,
    matrix,
  } = input;

  const capLimit = Math.max(2, Math.min(12, maxGroupSize));
  const unassigned: UnassignedEmployee[] = [];
  const validIdSet = new Set(validEmployees.map((e) => e.id));

  for (const emp of employees) {
    if (!validIdSet.has(emp.id)) {
      const info = classifyUnroutableReason(emp);
      unassigned.push({
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.name,
        city: emp.city,
        reasonCode: info.reasonCode,
        reasonMessage: `${info.label}: ${info.reasonMessage}`,
      });
    }
  }

  const wSum = Math.max(
    1,
    weights.distanceWeight + weights.durationWeight + weights.detourWeight + weights.balanceWeight
  );
  const wD = weights.distanceWeight / wSum;
  const wT = weights.durationWeight / wSum;
  const wDet = weights.detourWeight / wSum;

  const objCost = (m: ReturnType<typeof evaluateRouteMetrics>) =>
    wD * m.totalDist * 1.4 + wT * m.totalDur * 0.8 + wDet * (m.maxDetourRatio - 1) * 18;

  // Filter employees whose direct home-to-office road duration exceeds the configured limit
  const eligibleIndices: number[] = [];
  for (let i = 0; i < validEmployees.length; i++) {
    const mIdx = i + 1;
    const emp = validEmployees[i];
    const directDur =
      tripType === 'pickup'
        ? matrix.durationsMin[mIdx][0]
        : matrix.durationsMin[0][mIdx];

    if (directDur > constraints.maxRideDurationMin) {
      unassigned.push({
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.name,
        city: emp.city,
        reasonCode: 'exceeds_max_ride_duration',
        reasonMessage: `Exceeds Maximum Ride Time: Direct road drive (${Math.round(directDur)} min) exceeds max ride limit (${constraints.maxRideDurationMin} min).`,
      });
      continue;
    }
    eligibleIndices.push(mIdx);
  }

  const groups = buildOfficeCentricCorridorGroups({
    eligibleIndices,
    capLimit,
    tripType,
    matrix,
    constraints,
    objCost,
    minSavingKm: 0.75,
  });

  const reportingMin = parseTimeToMinutes(shift.reportingTime);
  const endMin = parseTimeToMinutes(shift.endTime);
  const dropStartMin = shift.crossesMidnight ? endMin + 1440 : endMin;

  let totalDistanceKm = 0;
  let totalDurationMin = 0;
  let maxEmployeeRideMin = 0;
  let sumUtil = 0;

  const routes: CabRoute[] = groups.map((order, idx) => {
    const metrics = evaluateRouteMetrics(order, tripType, matrix, constraints.serviceTimePerStopMin);
    const stops: RouteStop[] = [];
    const targetOfficeArrivalMin = reportingMin - constraints.bufferBeforeReportingMin;
    let approxCount = 0;

    if (tripType === 'pickup') {
      let cursorOffset = -metrics.totalDur;
      let remDistKm = metrics.totalDist;
      for (let k = 0; k < order.length; k++) {
        const mIdx = order[k];
        const emp = validEmployees[mIdx - 1];
        if (emp.verificationStatus === 'approximate' || emp.verificationStatus === 'needs_review') {
          approxCount += 1;
        }
        const legDist =
          k < order.length - 1 ? matrix.distancesKm[mIdx][order[k + 1]] : matrix.distancesKm[mIdx][0];
        const legDur =
          k < order.length - 1 ? matrix.durationsMin[mIdx][order[k + 1]] : matrix.durationsMin[mIdx][0];
        const rideMin = Math.round(Math.abs(cursorOffset));
        const directDistKm = Number(matrix.distancesKm[mIdx][0].toFixed(2));
        const directMin = Math.max(1, Math.round(matrix.durationsMin[mIdx][0]));
        const extraDetourKm = Number(Math.max(0, remDistKm - directDistKm).toFixed(2));
        const extraDetourMin = Math.max(0, rideMin - directMin);
        const eta = addMinutesToDateAndTime(rosterDate, targetOfficeArrivalMin, cursorOffset);

        stops.push({
          sequence: k + 1,
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          employeeName: emp.name,
          locality: emp.locality || emp.city,
          city: emp.city,
          lat: emp.lat ?? office.lat,
          lng: emp.lng ?? office.lng,
          etaTime: eta.time,
          etaDate: eta.date,
          legDistanceKm: Number(legDist.toFixed(2)),
          legDurationMin: Math.round(legDur),
          cumulativeRideMin: rideMin,
          directDistanceKm: directDistKm,
          directDurationMin: directMin,
          extraDetourKm,
          extraDetourMin,
          detourRatio: Number((rideMin / directMin).toFixed(2)),
          pickupStatus: 'pending',
        });
        remDistKm = Math.max(0, remDistKm - legDist);
        cursorOffset += legDur + (k < order.length - 1 ? constraints.serviceTimePerStopMin : 0);
      }

      const arrival = addMinutesToDateAndTime(rosterDate, targetOfficeArrivalMin, 0);
      const rec = recommendCabType(stops.length);
      const util = Math.round((stops.length / rec.passengerSeats) * 100);
      sumUtil += util;
      totalDistanceKm += metrics.totalDist;
      totalDurationMin += metrics.totalDur;
      if (metrics.maxRideMin > maxEmployeeRideMin) maxEmployeeRideMin = metrics.maxRideMin;

      return {
        id: `${planId}-rt-${idx + 1}`,
        routeLabel: `ROUTE-${String(idx + 1).padStart(2, '0')}`,
        routeName: deriveRouteDisplayName(stops, idx + 1),
        color: ROUTE_COLORS[idx % ROUTE_COLORS.length],
        vehicleId: '',
        vehicleNumber: 'Assign Cab',
        vehicleType: `${rec.label} (${rec.passengerSeats} pax)`,
        capacity: rec.passengerSeats,
        recommendedCabType: rec.label,
        recommendedCabCapacity: rec.passengerSeats,
        cabAssignmentMode: 'cab_type_only',
        approximateStopCount: approxCount,
        vendorId: '',
        vendorName: 'Cab Type Allocation',
        driverId: '',
        driverName: 'TBD',
        driverPhone: '',
        officeId: office.id,
        officeName: office.name,
        tripType,
        stops,
        totalDistanceKm: Number(metrics.totalDist.toFixed(2)),
        totalDurationMin: Math.round(metrics.totalDur),
        officeArrivalTime: arrival.time,
        officeArrivalDate: arrival.date,
        utilizationPercent: util,
        tripStatus: 'scheduled',
        geometry: [...stops.map((s) => [s.lat, s.lng] as [number, number]), [office.lat, office.lng]],
        geometrySource: 'straight_fallback',
      };
    } else {
      let elapsed = 0;
      let elapsedDistKm = 0;
      for (let k = 0; k < order.length; k++) {
        const mIdx = order[k];
        const prevIdx = k === 0 ? 0 : order[k - 1];
        const emp = validEmployees[mIdx - 1];
        if (emp.verificationStatus === 'approximate' || emp.verificationStatus === 'needs_review') {
          approxCount += 1;
        }
        const legDist = matrix.distancesKm[prevIdx][mIdx];
        const legDur = matrix.durationsMin[prevIdx][mIdx];
        elapsed += legDur;
        elapsedDistKm += legDist;
        const directDistKm = Number(matrix.distancesKm[0][mIdx].toFixed(2));
        const directMin = Math.max(1, Math.round(matrix.durationsMin[0][mIdx]));
        const extraDetourKm = Number(Math.max(0, elapsedDistKm - directDistKm).toFixed(2));
        const extraDetourMin = Math.max(0, Math.round(elapsed) - directMin);
        const eta = addMinutesToDateAndTime(rosterDate, dropStartMin, elapsed);

        stops.push({
          sequence: k + 1,
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          employeeName: emp.name,
          locality: emp.locality || emp.city,
          city: emp.city,
          lat: emp.lat ?? office.lat,
          lng: emp.lng ?? office.lng,
          etaTime: eta.time,
          etaDate: eta.date,
          legDistanceKm: Number(legDist.toFixed(2)),
          legDurationMin: Math.round(legDur),
          cumulativeRideMin: Math.round(elapsed),
          directDistanceKm: directDistKm,
          directDurationMin: directMin,
          extraDetourKm,
          extraDetourMin,
          detourRatio: Number((elapsed / directMin).toFixed(2)),
          pickupStatus: 'pending',
        });
        elapsed += constraints.serviceTimePerStopMin;
      }

      const departure = addMinutesToDateAndTime(rosterDate, dropStartMin, 0);
      const rec = recommendCabType(stops.length);
      const util = Math.round((stops.length / rec.passengerSeats) * 100);
      sumUtil += util;
      totalDistanceKm += metrics.totalDist;
      totalDurationMin += metrics.totalDur;
      if (metrics.maxRideMin > maxEmployeeRideMin) maxEmployeeRideMin = metrics.maxRideMin;

      return {
        id: `${planId}-rt-${idx + 1}`,
        routeLabel: `ROUTE-${String(idx + 1).padStart(2, '0')}`,
        routeName: deriveRouteDisplayName(stops, idx + 1),
        color: ROUTE_COLORS[idx % ROUTE_COLORS.length],
        vehicleId: '',
        vehicleNumber: 'Assign Cab',
        vehicleType: `${rec.label} (${rec.passengerSeats} pax)`,
        capacity: rec.passengerSeats,
        recommendedCabType: rec.label,
        recommendedCabCapacity: rec.passengerSeats,
        cabAssignmentMode: 'cab_type_only',
        approximateStopCount: approxCount,
        vendorId: '',
        vendorName: 'Cab Type Allocation',
        driverId: '',
        driverName: 'TBD',
        driverPhone: '',
        officeId: office.id,
        officeName: office.name,
        tripType,
        stops,
        totalDistanceKm: Number(metrics.totalDist.toFixed(2)),
        totalDurationMin: Math.round(metrics.totalDur),
        officeArrivalTime: departure.time,
        officeArrivalDate: departure.date,
        utilizationPercent: util,
        tripStatus: 'scheduled',
        geometry: [[office.lat, office.lng], ...stops.map((s) => [s.lat, s.lng] as [number, number])],
        geometrySource: 'straight_fallback',
      };
    }
  });

  const assignedCount = routes.reduce((acc, r) => acc + r.stops.length, 0);
  return {
    id: planId,
    name: planName,
    description: planDescription,
    totalDistanceKm: Number(totalDistanceKm.toFixed(2)),
    totalDurationMin: Math.round(totalDurationMin),
    totalCabs: routes.length,
    avgUtilizationPercent: routes.length ? Math.round(sumUtil / routes.length) : 0,
    assignedEmployees: assignedCount,
    unassignedCount: unassigned.length,
    maxEmployeeRideMin: Math.round(maxEmployeeRideMin),
    routes,
    unassigned,
  };
}

export function autoAssignCabsToRoutes(
  routes: CabRoute[],
  vehicles: Vehicle[],
  drivers: Driver[],
  vendors: Vendor[],
  shiftId: string,
  busyVehicleIds: Set<string> = new Set()
): { routes: CabRoute[]; warnings: string[]; fleetAssignedCount: number; typeOnlyCount: number } {
  const warnings: string[] = [];
  const eligibleVehicles = vehicles
    .filter((v) => v.available && v.status === 'active')
    .filter((v) => !v.assignedShiftId || v.assignedShiftId === shiftId)
    .filter((v) => !busyVehicleIds.has(v.id));
  const usedVehicleIds = new Set<string>();
  const driverById = new Map(drivers.map((d) => [d.id, d]));
  const vendorById = new Map(vendors.map((v) => [v.id, v]));

  // Assign largest routes first so SUVs/Tempos aren't consumed by tiny 2-person routes
  const order = routes
    .map((r, idx) => ({ r, idx }))
    .sort((a, b) => b.r.stops.length - a.r.stops.length);

  const out = [...routes];
  let fleetAssignedCount = 0;
  let typeOnlyCount = 0;

  for (const { r, idx } of order) {
    const pax = r.stops.length;
    const rec = recommendCabType(pax);
    // Pick smallest available fleet vehicle that fits all passengers (excluding driver)
    const suitable = eligibleVehicles
      .filter((v) => !usedVehicleIds.has(v.id) && getVehiclePassengerCapacity(v) >= pax)
      .sort((a, b) => getVehiclePassengerCapacity(a) - getVehiclePassengerCapacity(b))[0];

    if (suitable) {
      usedVehicleIds.add(suitable.id);
      const cap = getVehiclePassengerCapacity(suitable);
      const drv = suitable.assignedDriverId ? driverById.get(suitable.assignedDriverId) : undefined;
      const vnd = vendorById.get(suitable.vendorId);
      out[idx] = {
        ...r,
        vehicleId: suitable.id,
        vehicleNumber: suitable.vehicleNumber,
        vehicleType: suitable.vehicleType,
        capacity: cap,
        recommendedCabType: rec.label,
        recommendedCabCapacity: rec.passengerSeats,
        cabAssignmentMode: 'fleet_vehicle',
        vendorId: suitable.vendorId,
        vendorName: vnd?.name || 'Fleet Vehicle',
        driverId: drv?.id || '',
        driverName: suitable.driverName || drv?.name || 'Driver TBD',
        driverPhone: suitable.driverMobile || drv?.phone || '',
        utilizationPercent: Math.round((pax / Math.max(1, cap)) * 100),
      };
      fleetAssignedCount += 1;
    } else {
      out[idx] = {
        ...r,
        vehicleId: '',
        vehicleNumber: 'Assign Cab',
        vehicleType: `${rec.label} (${rec.passengerSeats} pax)`,
        capacity: rec.passengerSeats,
        recommendedCabType: rec.label,
        recommendedCabCapacity: rec.passengerSeats,
        cabAssignmentMode: 'cab_type_only',
        vendorId: '',
        vendorName: 'Cab Type Allocation',
        driverId: '',
        driverName: 'TBD',
        driverPhone: '',
        utilizationPercent: Math.round((pax / rec.passengerSeats) * 100),
      };
      typeOnlyCount += 1;
      if (eligibleVehicles.length > 0) {
        warnings.push(
          `${r.routeName || r.routeLabel} (${pax} pax): assigned recommended ${rec.label} (${rec.passengerSeats} pax) — no free fleet vehicle with sufficient seats.`
        );
      }
    }
  }

  return { routes: out, warnings, fleetAssignedCount, typeOnlyCount };
}

export function solveCVRPTWAlternatives(input: OptimizeInput): RosterAlternative[] {
  const activeFleet = input.vehicles.filter(
    (v) => v.available && v.status === 'active' && (!v.assignedShiftId || v.assignedShiftId === input.shift.id)
  );

  // When NO vehicles have been registered yet, generate optimal location-based route groups
  // across 3 practical cab-capacity presets (SUV 6 pax default, Sedan 4 pax, Tempo Traveller 12 pax)
  if (activeFleet.length === 0) {
    const preferredCap = input.preferredMaxGroupSize || 6;
    const primary = solveRouteGroupsWithoutFleet(
      input,
      'plan-smart-default',
      preferredCap === 4
        ? 'Compact Sedan Groups (4 pax)'
        : preferredCap === 12
        ? 'Shared Shuttle Groups (12 pax)'
        : 'Balanced Route Groups (Recommended)',
      `Optimized by real road proximity & direction (up to ${preferredCap} pax/route). Cabs auto-recommended afterward.`,
      preferredCap
    );
    const sedanPlan = solveRouteGroupsWithoutFleet(
      input,
      'plan-sedan-4',
      'Sedan Groups (Max 4 pax)',
      'Faster pickups with smaller 4-passenger Sedan groups.',
      4
    );
    const tempoPlan = solveRouteGroupsWithoutFleet(
      input,
      'plan-tempo-12',
      'High-Capacity Groups (Max 12 pax)',
      'Fewer total cabs using SUV / Tempo Traveller capacity where detour allows.',
      12
    );
    return [primary, sedanPlan, tempoPlan];
  }

  const balanced = runSinglePlan(
    input,
    'plan-balanced',
    'Balanced (Recommended)',
    'Optimizes weighted distance, commute duration, detour cap, and fleet utilization.',
    input.weights,
    'sweep'
  );

  const shortestDist = runSinglePlan(
    input,
    'plan-distance',
    'Minimum Road Distance',
    'Prioritizes minimal total fleet kilometers by clustering tight road corridors.',
    { distanceWeight: 70, durationWeight: 15, detourWeight: 10, balanceWeight: 5 },
    'radial_cluster'
  );

  const fastestRide = runSinglePlan(
    input,
    'plan-time',
    'Fastest Employee Ride',
    'Prioritizes shorter individual commute times and lowest detour ratios.',
    { distanceWeight: 15, durationWeight: 45, detourWeight: 35, balanceWeight: 5 },
    'farthest_first'
  );

  return [balanced, shortestDist, fastestRide];
}
