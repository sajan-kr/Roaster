import type {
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
      unassigned.push({
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        employeeName: emp.name,
        city: emp.city,
        reasonCode: 'invalid_coordinates',
        reasonMessage: 'Missing or unverified GPS coordinates. Geocode or pin location on map.',
      });
    }
  }

  const availableVehicles = vehicles
    .filter((v) => v.available && v.status === 'active')
    .sort((a, b) => b.capacity - a.capacity);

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
      if (cluster.indices.length >= cluster.vehicle.capacity) continue;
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
          wBal * ((cluster.indices.length + 1) / Math.max(1, cluster.vehicle.capacity)) * 6;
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
      clusters[bestClusterIdx].indices = bestOrder;
    } else if (clusters.length === 0 || sawCapacityFull) {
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
        const directMin = Math.max(1, Math.round(matrix.durationsMin[mIdx][0]));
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
          directDurationMin: directMin,
          detourRatio: Number((rideMin / directMin).toFixed(2)),
          pickupStatus: 'pending',
        });

        cursorOffset += legDur + (k < order.length - 1 ? constraints.serviceTimePerStopMin : 0);
      }

      const arrival = addMinutesToDateAndTime(rosterDate, targetOfficeArrivalMin, 0);
      const util = Math.round((stops.length / Math.max(1, c.vehicle.capacity)) * 100);
      sumUtil += util;
      totalDistanceKm += metrics.totalDist;
      totalDurationMin += metrics.totalDur;
      if (metrics.maxRideMin > maxEmployeeRideMin) maxEmployeeRideMin = metrics.maxRideMin;

      const vendor = vendorById.get(c.vehicle.vendorId);
      return {
        id: `${planId}-cab-${idx + 1}`,
        routeLabel: `CAB-${String(idx + 1).padStart(2, '0')}`,
        color: ROUTE_COLORS[idx % ROUTE_COLORS.length],
        vehicleId: c.vehicle.id,
        vehicleNumber: c.vehicle.vehicleNumber,
        vehicleType: c.vehicle.vehicleType,
        capacity: c.vehicle.capacity,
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
      for (let k = 0; k < order.length; k++) {
        const mIdx = order[k];
        const prevIdx = k === 0 ? 0 : order[k - 1];
        const emp = validEmployees[mIdx - 1];
        const legDist = matrix.distancesKm[prevIdx][mIdx];
        const legDur = matrix.durationsMin[prevIdx][mIdx];
        elapsed += legDur;
        const directMin = Math.max(1, Math.round(matrix.durationsMin[0][mIdx]));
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
          directDurationMin: directMin,
          detourRatio: Number((elapsed / directMin).toFixed(2)),
          pickupStatus: 'pending',
        });

        elapsed += constraints.serviceTimePerStopMin;
      }

      const departure = addMinutesToDateAndTime(rosterDate, dropStartMin, 0);
      const util = Math.round((stops.length / Math.max(1, c.vehicle.capacity)) * 100);
      sumUtil += util;
      totalDistanceKm += metrics.totalDist;
      totalDurationMin += metrics.totalDur;
      if (metrics.maxRideMin > maxEmployeeRideMin) maxEmployeeRideMin = metrics.maxRideMin;

      const vendor = vendorById.get(c.vehicle.vendorId);
      return {
        id: `${planId}-cab-${idx + 1}`,
        routeLabel: `CAB-${String(idx + 1).padStart(2, '0')}`,
        color: ROUTE_COLORS[idx % ROUTE_COLORS.length],
        vehicleId: c.vehicle.id,
        vehicleNumber: c.vehicle.vehicleNumber,
        vehicleType: c.vehicle.vehicleType,
        capacity: c.vehicle.capacity,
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

export function solveCVRPTWAlternatives(input: OptimizeInput): RosterAlternative[] {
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
