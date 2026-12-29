import type {
  CabCategoryName,
  CabRoute,
  CabSelectionMode,
  Driver,
  DropPolicySummary,
  DropPriorityGroup,
  EmployeeFull,
  Office,
  OptimizationConstraints,
  RoutePlanningMode,
  RouteSortMode,
  RouteStop,
  Shift,
  UnassignedEmployee,
  Vehicle,
  Vendor,
} from './types.ts';
import { addMinutesToDateAndTime, parseTimeToMinutes, ROUTE_COLORS } from './optimizer.ts';
import { formatEmployeeIdDisplay, hasValidCoordinates, isStrictVerifiedStatus, resolveEmployeeVerificationStatus } from './locationStatus.ts';

export interface ParsedLocalityInfo {
  originalAddress: string;
  normalizedAddress: string;
  city: string;
  zoneKey: string;
  zoneLabel: string;
  subAreaKey: string;
  subAreaLabel: string;
  sectorNumber: number | null;
  houseGroupKey: string;
  /** Ordinal corridor rank from Sector 66 Mohali office (lower = closer to office). */
  corridorOrderFromOffice: number;
  hasExactGps: boolean;
  matchBasis: 'exact_gps' | 'locality_match' | 'area_match' | 'insufficient_address';
}

export interface AddressRosterResult {
  routes: CabRoute[];
  unassigned: UnassignedEmployee[];
  assignedEmployees: number;
  totalEmployees: number;
  routingMode: RoutePlanningMode;
  gpsEmployeeCount: number;
  addressEstimateCount: number;
  femaleFirstPolicy: boolean;
  policySummary: DropPolicySummary;
}

/**
 * Resolves drop priority strictly from explicit saved employee fields.
 * NEVER infers or guesses gender from employee names.
 */
export function resolveEmployeeDropPriority(
  emp: Pick<EmployeeFull, 'gender' | 'dropPriority'>
): DropPriorityGroup {
  if (emp.dropPriority === 'female_first') return 'female_first';
  if (emp.dropPriority === 'male_last') return 'male_last';
  const g = String(emp.gender || '').trim().toLowerCase();
  if (g === 'female' || g === 'f') return 'female_first';
  if (g === 'male' || g === 'm') return 'male_last';
  return 'unspecified';
}

export function resolveStopDropPriority(
  stop: Pick<RouteStop, 'gender' | 'dropPriority'>
): DropPriorityGroup {
  if (stop.dropPriority === 'female_first') return 'female_first';
  if (stop.dropPriority === 'male_last') return 'male_last';
  const g = String(stop.gender || '').trim().toLowerCase();
  if (g === 'female' || g === 'f') return 'female_first';
  if (g === 'male' || g === 'm') return 'male_last';
  return 'unspecified';
}

/**
 * Recomputes drop-policy counts, `isLastDrop`, `femaleFirstApplied`, `hasPolicyViolation`,
 * and `finalDropEmployeeName` strictly from the route's actual saved stop sequence.
 */
export function computeRouteDropPolicyMeta(
  route: CabRoute,
  femaleFirstEnabled: boolean
): {
  femaleCount: number;
  maleCount: number;
  unspecifiedGenderCount: number;
  femaleFirstApplied: boolean;
  hasPolicyViolation: boolean;
  finalDropEmployeeName?: string;
} {
  const stops = route.stops;
  let femaleCount = 0;
  let maleCount = 0;
  let unspecifiedGenderCount = 0;
  const ranks: number[] = [];

  for (let i = 0; i < stops.length; i++) {
    const s = stops[i];
    const dp = resolveStopDropPriority(s);
    s.dropPriority = dp;
    s.needsGenderReview = dp === 'unspecified';
    s.isLastDrop = route.tripType === 'drop' && stops.length > 0 && i === stops.length - 1;

    if (dp === 'female_first') {
      femaleCount += 1;
      ranks.push(0);
    } else if (dp === 'male_last') {
      maleCount += 1;
      ranks.push(2);
    } else {
      unspecifiedGenderCount += 1;
      ranks.push(1);
    }
  }

  let hasPolicyViolation = false;
  if (route.tripType === 'drop' && femaleFirstEnabled && stops.length > 0) {
    // Stage monotonicity check: 0 (female_first) -> 1 (unspecified) -> 2 (male_last)
    let maxSeen = -1;
    for (const r of ranks) {
      if (r < maxSeen) {
        hasPolicyViolation = true;
        break;
      }
      if (r > maxSeen) maxSeen = r;
    }
    // Whenever any male is assigned to the drop vehicle, the final stop MUST be male_last
    if (maleCount > 0 && ranks[ranks.length - 1] !== 2) {
      hasPolicyViolation = true;
    }
  }

  const finalStop = stops.length > 0 ? stops[stops.length - 1] : undefined;
  const finalDropEmployeeName = route.tripType === 'drop' ? finalStop?.employeeName : undefined;
  const femaleFirstApplied = route.tripType === 'drop' && femaleFirstEnabled && !hasPolicyViolation;

  route.femaleCount = femaleCount;
  route.maleCount = maleCount;
  route.unspecifiedGenderCount = unspecifiedGenderCount;
  route.femaleFirstApplied = femaleFirstApplied;
  route.hasPolicyViolation = hasPolicyViolation;
  route.finalDropEmployeeName = finalDropEmployeeName;

  return {
    femaleCount,
    maleCount,
    unspecifiedGenderCount,
    femaleFirstApplied,
    hasPolicyViolation,
    finalDropEmployeeName,
  };
}

export function computeRosterPolicySummary(
  routes: CabRoute[],
  femaleFirstEnabled: boolean
): DropPolicySummary {
  let compliantRoutes = 0;
  let violationRoutes = 0;
  let missingGenderCount = 0;
  let maleFinalDropVerifiedRoutes = 0;
  let femaleOnlyRoutes = 0;
  let maleOnlyRoutes = 0;
  let mixedRoutes = 0;

  for (const rt of routes) {
    const meta = computeRouteDropPolicyMeta(rt, femaleFirstEnabled);
    missingGenderCount += meta.unspecifiedGenderCount;
    if (meta.hasPolicyViolation) violationRoutes += 1;
    else compliantRoutes += 1;

    if (meta.femaleCount > 0 && meta.maleCount > 0) mixedRoutes += 1;
    else if (meta.femaleCount > 0 && meta.maleCount === 0 && meta.unspecifiedGenderCount === 0) femaleOnlyRoutes += 1;
    else if (meta.maleCount > 0 && meta.femaleCount === 0 && meta.unspecifiedGenderCount === 0) maleOnlyRoutes += 1;

    if (rt.tripType === 'drop' && meta.maleCount > 0 && rt.stops.length > 0) {
      const lastDp = resolveStopDropPriority(rt.stops[rt.stops.length - 1]);
      if (lastDp === 'male_last') maleFinalDropVerifiedRoutes += 1;
    }
  }

  return {
    femaleFirstEnabled,
    compliantRoutes,
    violationRoutes,
    missingGenderCount,
    maleFinalDropVerifiedRoutes,
    femaleOnlyRoutes,
    maleOnlyRoutes,
    mixedRoutes,
  };
}

export function getCabSeatLabel(seats: number): string {
  return seats <= 4 ? '4-Seater' : seats <= 6 ? '6-Seater' : `${seats}-Seater`;
}

export function getCabCategoryForSeats(seats: number): CabCategoryName {
  return seats <= 4 ? 'Sedan' : seats <= 6 ? 'SUV' : 'Tempo Traveller';
}

/**
 * Computes balanced cab group sizes strictly respecting the chosen cab mode (driver excluded):
 * - '4-seater': every group <= 4, evenly balanced (e.g. 5 -> [3, 2], 7 -> [4, 3], 9 -> [3, 3, 3])
 * - '6-seater': every group <= 6, evenly balanced (e.g. 7 -> [4, 3], 8 -> [4, 4], 13 -> [5, 4, 4])
 * - 'auto':
 *     1–4  -> single 4-Seater ([n])
 *     5–6  -> single 6-Seater ([n])
 *     7–8  -> balanced 4-Seaters ([4, 3] or [4, 4])
 *     9–12 -> balanced cabs (9 -> [5, 4], 10 -> [5, 5], 11 -> [6, 5], 12 -> [6, 6])
 *     >12  -> ceil(n/6) balanced groups <= 6
 */
export function computeCabGroupCapacities(count: number, mode: CabSelectionMode): number[] {
  if (count <= 0) return [];
  if (mode === '4-seater') {
    const numCabs = Math.ceil(count / 4);
    const base = Math.floor(count / numCabs);
    const rem = count % numCabs;
    return Array.from({ length: numCabs }, (_, i) => base + (i < rem ? 1 : 0));
  }
  if (mode === '6-seater') {
    const numCabs = Math.ceil(count / 6);
    const base = Math.floor(count / numCabs);
    const rem = count % numCabs;
    return Array.from({ length: numCabs }, (_, i) => base + (i < rem ? 1 : 0));
  }
  // 'auto' mode
  if (count <= 4) return [count];
  if (count <= 6) return [count];
  if (count === 7) return [4, 3];
  if (count === 8) return [4, 4];
  const numCabs = Math.ceil(count / 6);
  const base = Math.floor(count / numCabs);
  const rem = count % numCabs;
  return Array.from({ length: numCabs }, (_, i) => base + (i < rem ? 1 : 0));
}

export interface ExactSequenceResult {
  /** 0-based stop indices (referring to matrix indices `idx + 1`). */
  order: number[];
  totalDurationMin: number;
  totalDistanceKm: number;
}

export interface ExactSequenceOptions {
  dropPolicy?: 'standard' | 'female_first_male_last';
  stopPriorities?: DropPriorityGroup[];
}

function priorityToRank(dp?: DropPriorityGroup): number {
  if (dp === 'female_first') return 0;
  if (dp === 'male_last') return 2;
  return 1;
}

/**
 * Exact asymmetric open-path TSP optimizer (Held-Karp dynamic programming for n <= 12;
 * staged greedy + directed relocation fallback for larger groups).
 *
 * Matrix convention: index 0 = Company Office; indices 1..n = employee stops.
 * - Pickup (`stop_0 -> stop_1 -> ... -> stop_{n-1} -> office`): minimizes total directed road
 *   duration + distance from the picked sequence ending at the office.
 * - Drop (`office -> stop_0 -> stop_1 -> ... -> stop_{n-1}`): independently minimizes total
 *   directed road duration + distance starting at the office.
 *   When `dropPolicy === 'female_first_male_last'` and `stopPriorities` are provided:
 *   enforces exact stage order `female_first (0) -> unspecified (1) -> male_last (2)` so ALL
 *   female stops precede ALL unspecified/male stops, the FINAL stop is ALWAYS male whenever
 *   any male is present, AND road duration/distance is globally minimized across both
 *   intra-group ordering and the group boundary transition (preventing unnecessary backtracking).
 *
 * NEVER reverses pickup order to compute drop order!
 */
export function optimizeStopSequenceExact(
  matrix: { distancesKm: number[][]; durationsMin: number[][] },
  stopCount: number,
  tripType: 'pickup' | 'drop',
  serviceTimePerStopMin = 2,
  options?: ExactSequenceOptions
): ExactSequenceResult {
  if (stopCount <= 0) {
    return { order: [], totalDurationMin: 0, totalDistanceKm: 0 };
  }
  if (stopCount === 1) {
    const dur = tripType === 'pickup' ? (matrix.durationsMin[1]?.[0] ?? 0) : (matrix.durationsMin[0]?.[1] ?? 0);
    const dist = tripType === 'pickup' ? (matrix.distancesKm[1]?.[0] ?? 0) : (matrix.distancesKm[0]?.[1] ?? 0);
    return { order: [0], totalDurationMin: Number(dur.toFixed(1)), totalDistanceKm: Number(dist.toFixed(2)) };
  }

  const edgeDur = (u: number, v: number) => Number(matrix.durationsMin[u]?.[v] ?? 0);
  const edgeDist = (u: number, v: number) => Number(matrix.distancesKm[u]?.[v] ?? 0);
  const edgeCost = (u: number, v: number) => edgeDur(u, v) * 1000 + edgeDist(u, v);

  const enforceFemaleFirst =
    tripType === 'drop' &&
    options?.dropPolicy === 'female_first_male_last' &&
    Array.isArray(options.stopPriorities) &&
    options.stopPriorities.length === stopCount;

  const ranks = enforceFemaleFirst
    ? options!.stopPriorities!.map((p) => priorityToRank(p))
    : new Array<number>(stopCount).fill(0);

  let stage0Mask = 0;
  let stage1Mask = 0;
  if (enforceFemaleFirst) {
    for (let i = 0; i < stopCount; i++) {
      if (ranks[i] === 0) stage0Mask |= 1 << i;
      else if (ranks[i] === 1) stage1Mask |= 1 << i;
    }
  }
  const stage01Mask = stage0Mask | stage1Mask;

  const scorePath = (order: number[]) => {
    let dur = 0;
    let dist = 0;
    if (tripType === 'pickup') {
      for (let i = 0; i < order.length - 1; i++) {
        dur += edgeDur(order[i] + 1, order[i + 1] + 1) + serviceTimePerStopMin;
        dist += edgeDist(order[i] + 1, order[i + 1] + 1);
      }
      dur += edgeDur(order[order.length - 1] + 1, 0);
      dist += edgeDist(order[order.length - 1] + 1, 0);
    } else {
      dur += edgeDur(0, order[0] + 1);
      dist += edgeDist(0, order[0] + 1);
      for (let i = 0; i < order.length - 1; i++) {
        dur += edgeDur(order[i] + 1, order[i + 1] + 1) + serviceTimePerStopMin;
        dist += edgeDist(order[i] + 1, order[i + 1] + 1);
      }
    }
    return { dur, dist, cost: dur * 1000 + dist };
  };

  if (stopCount <= 12) {
    const n = stopCount;
    const totalMasks = 1 << n;
    const INF = 1e18;
    const dp = new Float64Array(totalMasks * n);
    const parent = new Int16Array(totalMasks * n);
    dp.fill(INF);
    parent.fill(-1);

    if (tripType === 'drop') {
      // Base: office (0) -> stop i (only lowest non-empty priority stage can start!)
      const minRank = enforceFemaleFirst ? Math.min(...ranks) : 0;
      for (let i = 0; i < n; i++) {
        if (enforceFemaleFirst && ranks[i] !== minRank) continue;
        dp[(1 << i) * n + i] = edgeCost(0, i + 1);
      }
    } else {
      // Base: start at any outer stop i (open path ending at office)
      for (let i = 0; i < n; i++) {
        dp[(1 << i) * n + i] = 0;
      }
    }

    for (let mask = 1; mask < totalMasks; mask++) {
      for (let last = 0; last < n; last++) {
        if ((mask & (1 << last)) === 0) continue;
        const curCost = dp[mask * n + last];
        if (curCost >= INF) continue;
        for (let next = 0; next < n; next++) {
          if ((mask & (1 << next)) !== 0) continue;
          if (enforceFemaleFirst) {
            const nr = ranks[next];
            if (nr === 1 && (mask & stage0Mask) !== stage0Mask) continue;
            if (nr === 2 && (mask & stage01Mask) !== stage01Mask) continue;
          }
          const nextMask = mask | (1 << next);
          const candidate = curCost + edgeCost(last + 1, next + 1);
          const idx = nextMask * n + next;
          if (candidate < dp[idx]) {
            dp[idx] = candidate;
            parent[idx] = last;
          }
        }
      }
    }

    const fullMask = totalMasks - 1;
    let bestLast = -1;
    let bestCost = INF;
    for (let last = 0; last < n; last++) {
      const base = dp[fullMask * n + last];
      if (base >= INF) continue;
      const total = tripType === 'pickup' ? base + edgeCost(last + 1, 0) : base;
      if (total < bestCost) {
        bestCost = total;
        bestLast = last;
      }
    }
    if (bestLast === -1) bestLast = 0;

    const order: number[] = [];
    let curMask = fullMask;
    let curNode = bestLast;
    while (curNode !== -1) {
      order.push(curNode);
      const prev = parent[curMask * n + curNode];
      curMask &= ~(1 << curNode);
      curNode = prev;
    }
    order.reverse();
    const finalScore = scorePath(order);
    return {
      order,
      totalDurationMin: Number(finalScore.dur.toFixed(1)),
      totalDistanceKm: Number(finalScore.dist.toFixed(2)),
    };
  }

  // Fallback for >12 stops: if female-first is active, optimize each stage sequentially
  if (enforceFemaleFirst) {
    const stages: number[][] = [
      Array.from({ length: stopCount }, (_, i) => i).filter((i) => ranks[i] === 0),
      Array.from({ length: stopCount }, (_, i) => i).filter((i) => ranks[i] === 1),
      Array.from({ length: stopCount }, (_, i) => i).filter((i) => ranks[i] === 2),
    ].filter((s) => s.length > 0);

    const combinedOrder: number[] = [];
    let curNode = 0; // office
    for (const stage of stages) {
      const remaining = new Set(stage);
      const stageOrder: number[] = [];
      while (remaining.size > 0) {
        let pick = -1;
        let pickCost = Infinity;
        for (const r of remaining) {
          const c = edgeCost(curNode, r + 1);
          if (c < pickCost) {
            pickCost = c;
            pick = r;
          }
        }
        stageOrder.push(pick);
        remaining.delete(pick);
        curNode = pick + 1;
      }
      // Directed single-stop relocation strictly within this priority stage
      const startOffset = combinedOrder.length;
      combinedOrder.push(...stageOrder);
      let improved = true;
      while (improved) {
        improved = false;
        for (let i = startOffset; i < combinedOrder.length; i++) {
          const node = combinedOrder[i];
          const curScore = scorePath(combinedOrder);
          for (let j = startOffset; j < combinedOrder.length; j++) {
            if (i === j) continue;
            const cand = [...combinedOrder];
            cand.splice(i, 1);
            cand.splice(j, 0, node);
            const sc = scorePath(cand);
            if (sc.cost + 1e-6 < curScore.cost) {
              combinedOrder.splice(0, combinedOrder.length, ...cand);
              improved = true;
              break;
            }
          }
          if (improved) break;
        }
      }
      curNode = combinedOrder[combinedOrder.length - 1] + 1;
    }
    const finalScore = scorePath(combinedOrder);
    return {
      order: combinedOrder,
      totalDurationMin: Number(finalScore.dur.toFixed(1)),
      totalDistanceKm: Number(finalScore.dist.toFixed(2)),
    };
  }

  // Standard fallback for >12 stops: multi-start greedy + directed relocation improvement
  let bestOrder = Array.from({ length: stopCount }, (_, i) => i);
  let bestScore = scorePath(bestOrder);

  for (let start = 0; start < stopCount; start++) {
    const remaining = new Set(Array.from({ length: stopCount }, (_, i) => i));
    const order: number[] = [];
    if (tripType === 'drop') {
      let cur = 0;
      while (remaining.size > 0) {
        let pick = -1;
        let pickCost = Infinity;
        for (const r of remaining) {
          const c = edgeCost(cur, r + 1);
          if (c < pickCost) {
            pickCost = c;
            pick = r;
          }
        }
        order.push(pick);
        remaining.delete(pick);
        cur = pick + 1;
      }
    } else {
      order.push(start);
      remaining.delete(start);
      let cur = start + 1;
      while (remaining.size > 0) {
        let pick = -1;
        let pickCost = Infinity;
        for (const r of remaining) {
          const c = edgeCost(cur, r + 1);
          if (c < pickCost) {
            pickCost = c;
            pick = r;
          }
        }
        order.push(pick);
        remaining.delete(pick);
        cur = pick + 1;
      }
    }
    const sc = scorePath(order);
    if (sc.cost < bestScore.cost) {
      bestOrder = order;
      bestScore = sc;
    }
  }

  // Directed single-stop relocation pass
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < bestOrder.length; i++) {
      const node = bestOrder[i];
      for (let j = 0; j < bestOrder.length; j++) {
        if (i === j) continue;
        const cand = [...bestOrder];
        cand.splice(i, 1);
        cand.splice(j, 0, node);
        const sc = scorePath(cand);
        if (sc.cost + 1e-6 < bestScore.cost) {
          bestOrder = cand;
          bestScore = sc;
          improved = true;
          break;
        }
      }
      if (improved) break;
    }
  }

  return {
    order: bestOrder,
    totalDurationMin: Number(bestScore.dur.toFixed(1)),
    totalDistanceKm: Number(bestScore.dist.toFixed(2)),
  };
}

/**
 * Normalizes residential addresses for comparison and locality extraction
 * WITHOUT ever mutating the employee's original address string.
 */
export function normalizeResidentialAddress(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\bsec(?:tor)?\s*[-–.]?\s*(\d{1,3}[a-z]?)\b/gi, 'sector $1')
    .replace(/\bph(?:ase)?\s*[-–.]?\s*(\d{1,2})\b/gi, 'phase $1')
    .replace(/\bh\.?\s*no\.?\s*[-–:]?\s*/gi, 'house ')
    .replace(/\bbalogi\b/gi, 'balongi')
    .replace(/\bbadmajra\b/gi, 'barmajra')
    .replace(/\bshahimajra\b/gi, 'shahi majra')
    .replace(/\bpeermuchalla\b/gi, 'peer muchalla')
    .replace(/\bdhakouli\b/gi, 'dhakoli')
    .replace(/\bsahibzada\s+ajit\s+singh\s+nagar\b/gi, 'mohali')
    .replace(/\bs\.?\s*a\.?\s*s\.?\s*nagar\b/gi, 'mohali')
    .replace(/\baero\s*city\b/gi, 'aerocity')
    .replace(/\bsector\s+123\s+new\b/gi, 'sector 123')
    .replace(/[(),.;:#/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getOriginalEmployeeAddress(emp: Pick<EmployeeFull, 'locality' | 'city' | 'address'>): string {
  const line = (emp.address?.addressLine || '').trim();
  if (line) return line;
  const parts = [
    emp.address?.houseNumber,
    emp.address?.buildingName,
    emp.address?.street,
    emp.address?.sector,
    emp.locality,
    emp.city,
    emp.address?.pinCode,
  ]
    .map((p) => (p || '').trim())
    .filter(Boolean);
  return Array.from(new Set(parts)).join(', ');
}

/**
 * Rule-based Tricity & general Indian locality extractor.
 * Never hardcodes employee names or fabricates coordinates.
 */
export function extractAddressLocation(emp: EmployeeFull): ParsedLocalityInfo {
  const originalAddress = getOriginalEmployeeAddress(emp);
  const rawCombined = [
    originalAddress,
    emp.address?.sector || '',
    emp.locality || '',
    emp.city || '',
    emp.address?.district || '',
    emp.address?.pinCode || '',
  ]
    .filter(Boolean)
    .join(', ');

  const norm = normalizeResidentialAddress(rawCombined);
  const stripped = norm.replace(/[^a-z0-9]/g, '');

  const hasExactGps = Boolean(
    hasValidCoordinates(emp) &&
      (isStrictVerifiedStatus(resolveEmployeeVerificationStatus(emp)) ||
        (resolveEmployeeVerificationStatus(emp) === 'approximate' &&
          emp.geocodePrecision !== 'city' &&
          emp.geocodePrecision !== 'unknown')) &&
      emp.geocodePrecision !== 'city' &&
      emp.geocodePrecision !== 'unknown'
  );

  if (stripped.length < 3) {
    return {
      originalAddress,
      normalizedAddress: norm,
      city: (emp.city || '').trim() || 'Unknown',
      zoneKey: 'unparsed',
      zoneLabel: 'Address Missing',
      subAreaKey: 'missing',
      subAreaLabel: 'Address Missing',
      sectorNumber: null,
      houseGroupKey: '',
      corridorOrderFromOffice: 99,
      hasExactGps: false,
      matchBasis: 'insufficient_address',
    };
  }

  // Extract sector and phase numbers
  const secMatch = norm.match(/\bsector\s+(\d{1,3})([a-z]?)\b/i);
  const sectorNumber = secMatch ? Number(secMatch[1]) : null;
  const sectorSuffix = secMatch ? (secMatch[2] || '').toUpperCase() : '';
  const phaseMatch = norm.match(/\bphase\s+(\d{1,2})\b/i);
  const phaseNumber = phaseMatch ? Number(phaseMatch[1]) : null;

  // Detect society / house grouping key so roommates / same-building employees always sit together
  const houseMatch = norm.match(/\bhouse\s+(\d{1,5}[a-z]?)\b/i);
  const societyMatch = norm.match(
    /\b(apna ghar tricity|mannat enclave \d*|krishna enclave|shivalik homes \d*|shivalik green|shivalik city|riverdale aerovista|aerovista|savitr?y greens \d*|bollywood heights|darpan city|paradise palms|guru homez|jtpl city|sawali enclave|posh city|wave estate|sivanta greens|toronto towers|pancham society|kendriya vihar|jalvayu towers|sunny view complex|gold city|ansal api|tdi city|imperial heights|raman enclave|green valley|lic colony|ekta colony|barmajra|gulmohar meadows|chb flats)\b/i
  );
  const blockMatch = norm.match(/\b(?:block\s+([a-z0-9]{1,3})|([a-z])\s+block)\b/i);
  const blockLabel = blockMatch ? (blockMatch[1] || blockMatch[2] || '').toUpperCase() : '';
  const societyLabel = societyMatch ? toTitleCase(societyMatch[1]) : '';
  const houseGroupKey = [societyLabel.toLowerCase(), houseMatch ? `h${houseMatch[1]}` : '', blockLabel ? `b${blockLabel}` : '']
    .filter(Boolean)
    .join('|');

  // Determine canonical city label
  let city = (emp.city || '').trim();
  if (/\b(?:zirakpur|bhabat)\b/.test(norm)) city = 'Zirakpur';
  else if (/\b(?:dhakoli|peer muchalla)\b/.test(norm)) city = 'Dhakouli';
  else if (/\bchandigarh\b/.test(norm)) city = 'Chandigarh';
  else if (/\bpanchkula\b/.test(norm)) city = 'Panchkula';
  else if (/\bbalongi\b/.test(norm)) city = 'Balongi';
  else if (/\b(?:kharar|mundi kharar|sunny enclave|khanpur|kurali road)\b/.test(norm) && !/\bsector 123\b/.test(norm)) {
    city = 'Kharar';
  } else if (/\blandran\b/.test(norm)) city = 'Landran';
  else if (/\bmohali\b/.test(norm) || !city) city = 'Mohali';

  // --- Non-overlapping, Tricity-accurate locality zones ---
  // Ordered carefully so Sector 123 NEVER becomes Sector 118, Aerocity NEVER becomes Zirakpur/Sec 57,
  // Balongi NEVER mixes with unrelated Mohali sectors, and Kharar NEVER becomes Banur or Santemarja.

  if (/\b(?:aerocity|it city|aerovista|gmada aerocity)\b/.test(norm) || (sectorNumber === 66 && sectorSuffix === 'B')) {
    const sub = sectorNumber === 66 && sectorSuffix === 'B'
      ? 'Sector 66B / IT City'
      : blockLabel
      ? `Aerocity Block ${blockLabel}`
      : 'Aerocity';
    return {
      originalAddress,
      normalizedAddress: norm,
      city: 'Mohali',
      zoneKey: 'aerocity',
      zoneLabel: 'Mohali · Aerocity / IT City',
      subAreaKey: `aerocity:${sub.toLowerCase()}`,
      subAreaLabel: sub,
      sectorNumber,
      houseGroupKey,
      corridorOrderFromOffice: 2,
      hasExactGps,
      matchBasis: hasExactGps ? 'exact_gps' : 'locality_match',
    };
  }

  if (/\b(?:zirakpur|bhabat|vip road|ambala highway|dhakoli|peer muchalla|bollywood heights|mannat enclave|savitr?y greens)\b/.test(norm)) {
    const isDhakoli = /\b(?:dhakoli|peer muchalla|bollywood heights)\b/.test(norm);
    const isBhabat = /\bbhabat\b/.test(norm);
    const sub = isDhakoli
      ? societyLabel || 'Peer Muchalla / Dhakouli'
      : isBhabat
      ? societyLabel || 'Bhabat'
      : /\bvip road\b/.test(norm)
      ? societyLabel || 'VIP Road, Zirakpur'
      : societyLabel || 'Ambala Highway, Zirakpur';
    return {
      originalAddress,
      normalizedAddress: norm,
      city: isDhakoli ? 'Dhakouli' : 'Zirakpur',
      zoneKey: 'zirakpur_dhakouli',
      zoneLabel: 'Zirakpur / Dhakouli',
      subAreaKey: isDhakoli ? 'zirakpur:dhakoli' : isBhabat ? 'zirakpur:bhabat' : 'zirakpur:vip',
      subAreaLabel: sub,
      sectorNumber,
      houseGroupKey,
      corridorOrderFromOffice: isBhabat ? 5 : isDhakoli ? 7 : 6,
      hasExactGps,
      matchBasis: hasExactGps ? 'exact_gps' : 'locality_match',
    };
  }

  if (/\b(?:chandigarh|burail|behlana|tribune chowk|ordnance cable)\b/.test(norm)) {
    const sub = /\bbehlana\b/.test(norm)
      ? 'Behlana'
      : /\bburail\b/.test(norm) || sectorNumber === 45
      ? `Sector 45${sectorSuffix || ''} Burail`
      : /\btribune chowk\b/.test(norm)
      ? 'Tribune Chowk'
      : sectorNumber
      ? `Sector ${sectorNumber}${sectorSuffix}`
      : 'Chandigarh';
    const order = sectorNumber === 45 ? 3 : /\btribune chowk\b/.test(norm) || sectorNumber === 29 ? 4 : /\bbehlana\b/.test(norm) ? 5 : 4;
    return {
      originalAddress,
      normalizedAddress: norm,
      city: 'Chandigarh',
      zoneKey: 'chandigarh_south',
      zoneLabel: 'Chandigarh',
      subAreaKey: `chd:${sub.toLowerCase()}`,
      subAreaLabel: sub,
      sectorNumber,
      houseGroupKey,
      corridorOrderFromOffice: order,
      hasExactGps,
      matchBasis: hasExactGps ? 'exact_gps' : 'locality_match',
    };
  }

  if (/\bpanchkula\b/.test(norm)) {
    const sub = sectorNumber ? `Sector ${sectorNumber}${sectorSuffix}` : 'Panchkula';
    return {
      originalAddress,
      normalizedAddress: norm,
      city: 'Panchkula',
      zoneKey: 'panchkula',
      zoneLabel: 'Panchkula',
      subAreaKey: `pkl:${sub.toLowerCase()}`,
      subAreaLabel: sub,
      sectorNumber,
      houseGroupKey,
      corridorOrderFromOffice: 8,
      hasExactGps,
      matchBasis: hasExactGps ? 'exact_gps' : 'locality_match',
    };
  }

  // Explicit Banur / Santemarja separation so they NEVER accidentally fall into Kharar
  if (/\b(?:banur|santemarja|sante majra)\b/.test(norm)) {
    const isBanur = /\bbanur\b/.test(norm);
    return {
      originalAddress,
      normalizedAddress: norm,
      city: isBanur ? 'Banur' : 'Mohali',
      zoneKey: isBanur ? 'banur' : 'santemajra',
      zoneLabel: isBanur ? 'Banur' : 'Sante Majra',
      subAreaKey: isBanur ? 'banur:main' : 'santemajra:main',
      subAreaLabel: isBanur ? 'Banur' : 'Sante Majra',
      sectorNumber,
      houseGroupKey,
      corridorOrderFromOffice: isBanur ? 11 : 7,
      hasExactGps,
      matchBasis: hasExactGps ? 'exact_gps' : 'locality_match',
    };
  }

  if (/\bbalongi\b|\bbarmajra\b/.test(norm)) {
    const sub = /\bbarmajra\b/.test(norm)
      ? 'Barmajra / Balongi'
      : /\bekta colony\b/.test(norm)
      ? 'Ekta Colony, Balongi'
      : sectorNumber
      ? `Sector ${sectorNumber}, Balongi`
      : 'Balongi';
    return {
      originalAddress,
      normalizedAddress: norm,
      city: sectorNumber === 119 ? 'Mohali' : 'Balongi',
      zoneKey: 'balongi',
      zoneLabel: 'Balongi / Barmajra',
      subAreaKey: /\bekta colony\b/.test(norm)
        ? 'balongi:ekta'
        : /\bbarmajra\b/.test(norm)
        ? 'balongi:barmajra'
        : sectorNumber === 119
        ? 'balongi:sec119'
        : 'balongi:main',
      subAreaLabel: sub,
      sectorNumber,
      houseGroupKey,
      corridorOrderFromOffice: 5,
      hasExactGps,
      matchBasis: hasExactGps ? 'exact_gps' : 'locality_match',
    };
  }

  // Sunny Enclave / Sector 123-125 (explicitly separated from Sector 118!)
  if ((sectorNumber !== null && sectorNumber >= 123 && sectorNumber <= 125) || /\bsunny enclave\b/.test(norm)) {
    const sub = sectorNumber
      ? `Sector ${sectorNumber}${sectorSuffix}${societyLabel ? ` · ${societyLabel}` : ''}`
      : societyLabel || 'Sunny Enclave';
    return {
      originalAddress,
      normalizedAddress: norm,
      city: sectorNumber === 123 && /\bmohali\b/.test(norm) ? 'Mohali' : 'Kharar',
      zoneKey: 'sunny_enclave_123_125',
      zoneLabel: 'Sunny Enclave (Sec 123–125)',
      subAreaKey: sectorNumber === 123 ? 'sunny:123' : sectorNumber === 124 ? 'sunny:124' : sectorNumber === 125 ? 'sunny:125' : 'sunny:main',
      subAreaLabel: sub,
      sectorNumber,
      houseGroupKey,
      corridorOrderFromOffice: sectorNumber === 123 ? 6 : 7,
      hasExactGps,
      matchBasis: hasExactGps ? 'exact_gps' : 'locality_match',
    };
  }

  // Kharar Sector 126–127 & Mundi Kharar / Shivalik City
  if (
    (sectorNumber !== null && (sectorNumber === 126 || sectorNumber === 127)) ||
    /\b(?:mundi kharar|shivalik city|shivalik homes|shivalik green|green valley|gillco)\b/.test(norm)
  ) {
    const sub = sectorNumber === 127
      ? `Sector 127${societyLabel ? ` · ${societyLabel}` : ''}`
      : sectorNumber === 126 || /\bmundi kharar\b/.test(norm)
      ? `Sector 126 · Mundi Kharar`
      : societyLabel || 'Mundi Kharar';
    return {
      originalAddress,
      normalizedAddress: norm,
      city: 'Kharar',
      zoneKey: 'kharar_sec_126_127',
      zoneLabel: 'Kharar (Sec 126–127 / Shivalik)',
      subAreaKey: sectorNumber === 127 ? 'kharar:127' : 'kharar:126',
      subAreaLabel: sub,
      sectorNumber,
      houseGroupKey,
      corridorOrderFromOffice: sectorNumber === 126 ? 7 : 8,
      hasExactGps,
      matchBasis: hasExactGps ? 'exact_gps' : 'locality_match',
    };
  }

  // Mohali Outer Sectors 110–119 (TDI City, Ansal API, Imperial Heights, Raman Enclave)
  if (sectorNumber !== null && sectorNumber >= 110 && sectorNumber <= 122) {
    const sub = `Sector ${sectorNumber}${sectorSuffix}${societyLabel ? ` · ${societyLabel}` : ''}`;
    return {
      originalAddress,
      normalizedAddress: norm,
      city: /\bkharar\b/.test(norm) ? 'Kharar' : 'Mohali',
      zoneKey: 'mohali_outer_110_119',
      zoneLabel: 'Mohali / Kharar (Sec 110–119)',
      subAreaKey: `outer:${sectorNumber}`,
      subAreaLabel: sub,
      sectorNumber,
      houseGroupKey,
      corridorOrderFromOffice: sectorNumber <= 114 ? 5 : 6,
      hasExactGps,
      matchBasis: hasExactGps ? 'exact_gps' : 'locality_match',
    };
  }

  // Kharar Town / Kurali Road / Khanpur / Darpan City / Krishna Enclave / JTPL City
  if (/\b(?:kharar|darpan city|krishna enclave|sawali enclave|paradise palms|guru homez|jtpl city|khanpur|kurali road|amra city)\b/.test(norm)) {
    const sub = societyLabel || (/\bkhanpur\b/.test(norm) ? 'Khanpur, Kharar' : 'Kharar Town');
    return {
      originalAddress,
      normalizedAddress: norm,
      city: 'Kharar',
      zoneKey: 'kharar_town',
      zoneLabel: 'Kharar Town',
      subAreaKey: `kharartown:${sub.toLowerCase()}`,
      subAreaLabel: sub,
      sectorNumber,
      houseGroupKey,
      corridorOrderFromOffice: /\b(?:khanpur|kurali road)\b/.test(norm) ? 10 : 9,
      hasExactGps,
      matchBasis: hasExactGps ? 'exact_gps' : 'locality_match',
    };
  }

  // Mohali West / Landran corridor (Sectors 78–99, Wave Estate, JLPL, Lakhnaur)
  if (
    (sectorNumber !== null && sectorNumber >= 78 && sectorNumber <= 99) ||
    /\b(?:landran|wave estate|jlpl|lakhnaur|posh city|sivanta greens|toronto towers)\b/.test(norm)
  ) {
    const sub = sectorNumber
      ? `Sector ${sectorNumber}${sectorSuffix}${societyLabel ? ` · ${societyLabel}` : ''}`
      : /\blakhnaur\b/.test(norm)
      ? 'Lakhnaur'
      : 'Landran';
    const order =
      sectorNumber !== null && sectorNumber <= 80 ? 2 : sectorNumber === 85 || /\blakhnaur\b/.test(norm) ? 3 : 4;
    return {
      originalAddress,
      normalizedAddress: norm,
      city: /\blandran\b/.test(norm) ? 'Landran' : 'Mohali',
      zoneKey: 'mohali_west_78_94',
      zoneLabel: 'Mohali West / Landran (Sec 78–94)',
      subAreaKey: sectorNumber ? `mwest:${sectorNumber}` : /\blakhnaur\b/.test(norm) ? 'mwest:lakhnaur' : 'mwest:landran',
      subAreaLabel: sub,
      sectorNumber,
      houseGroupKey,
      corridorOrderFromOffice: order,
      hasExactGps,
      matchBasis: hasExactGps ? 'exact_gps' : 'locality_match',
    };
  }

  // Mohali South Core (closest to Bestech Business Tower-A, Sector 66: Sec 63–72, Phase 9–11, Kumbra)
  if (
    (sectorNumber !== null && sectorNumber >= 63 && sectorNumber <= 77) ||
    (phaseNumber !== null && phaseNumber >= 8 && phaseNumber <= 11) ||
    /\bkumbra\b/.test(norm)
  ) {
    const sub = sectorNumber
      ? `Sector ${sectorNumber}${sectorSuffix}`
      : phaseNumber
      ? `Phase ${phaseNumber}`
      : 'Kumbra';
    return {
      originalAddress,
      normalizedAddress: norm,
      city: 'Mohali',
      zoneKey: 'mohali_south_66_70',
      zoneLabel: 'Mohali Central (Sec 63–71)',
      subAreaKey: sectorNumber ? `msouth:${sectorNumber}` : phaseNumber ? `msouth:ph${phaseNumber}` : 'msouth:kumbra',
      subAreaLabel: sub,
      sectorNumber,
      houseGroupKey,
      corridorOrderFromOffice: sectorNumber === 68 || /\bkumbra\b/.test(norm) || sectorNumber === 64 ? 1 : 2,
      hasExactGps,
      matchBasis: hasExactGps ? 'exact_gps' : 'locality_match',
    };
  }

  // Mohali North / Phases 1–7 (Sec 55–62, Shahi Majra, 3B2)
  if (
    (sectorNumber !== null && sectorNumber >= 53 && sectorNumber <= 62) ||
    (phaseNumber !== null && phaseNumber >= 1 && phaseNumber <= 7) ||
    /\b(?:shahi majra|3b2)\b/.test(norm)
  ) {
    const sub = /\bshahi majra\b/.test(norm)
      ? 'Phase 5 · Shahi Majra'
      : /\b3b2\b/.test(norm)
      ? 'Phase 3B2'
      : sectorNumber
      ? `Sector ${sectorNumber}${sectorSuffix}`
      : `Phase ${phaseNumber}`;
    return {
      originalAddress,
      normalizedAddress: norm,
      city: 'Mohali',
      zoneKey: 'mohali_north_55_62',
      zoneLabel: 'Mohali Phases 1–7 (Sec 55–62)',
      subAreaKey: /\bshahi majra\b/.test(norm) ? 'mnorth:shahimajra' : /\b3b2\b/.test(norm) ? 'mnorth:3b2' : `mnorth:${sectorNumber || phaseNumber}`,
      subAreaLabel: sub,
      sectorNumber,
      houseGroupKey,
      corridorOrderFromOffice: 3,
      hasExactGps,
      matchBasis: hasExactGps ? 'exact_gps' : 'locality_match',
    };
  }

  // General city-level fallback for any other city/address (never rejects an address!)
  const citySlug = city.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'general';
  return {
    originalAddress,
    normalizedAddress: norm,
    city: city || 'Unknown',
    zoneKey: `city_${citySlug}`,
    zoneLabel: sectorNumber ? `${city} · Sector ${sectorNumber}` : city || 'Supplied Address Area',
    subAreaKey: `city:${citySlug}:${sectorNumber || 'general'}`,
    subAreaLabel: sectorNumber ? `Sector ${sectorNumber}${sectorSuffix}` : (emp.locality || city || 'General'),
    sectorNumber,
    houseGroupKey,
    corridorOrderFromOffice: 6,
    hasExactGps,
    matchBasis: hasExactGps ? 'exact_gps' : 'area_match',
  };
}

function toTitleCase(s: string): string {
  return s
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function maskPhone(phone?: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length < 4) return phone || '';
  return `••••${digits.slice(-4)}`;
}

/**
 * Splits a sorted list of employees into balanced, capacity-respecting cab groups
 * according to cabSelectionMode ('4-seater' | '6-seater' | 'auto'), keeping
 * same-house/same-society riders together and NEVER merging distant zones.
 */
export function splitZoneIntoBalancedGroups<T extends { parsed: ParsedLocalityInfo }>(
  items: T[],
  maxCapacityOrMode: number | CabSelectionMode
): T[][] {
  if (items.length === 0) return [];
  const mode: CabSelectionMode =
    typeof maxCapacityOrMode === 'string'
      ? maxCapacityOrMode
      : maxCapacityOrMode <= 4
      ? '4-seater'
      : maxCapacityOrMode <= 6
      ? '6-seater'
      : 'auto';

  const targetSizes = computeCabGroupCapacities(items.length, mode);
  if (targetSizes.length <= 1) return [items];
  const hardCap = mode === '4-seater' ? 4 : 6;

  // Keep employees sharing an exact house/society together whenever possible
  const clusters: T[][] = [];
  const byHouse = new Map<string, T[]>();
  const singles: T[] = [];

  for (const item of items) {
    if (item.parsed.houseGroupKey) {
      const k = `${item.parsed.subAreaKey}|${item.parsed.houseGroupKey}`;
      const list = byHouse.get(k) || [];
      list.push(item);
      byHouse.set(k, list);
    } else {
      singles.push(item);
    }
  }
  for (const list of byHouse.values()) clusters.push(list);
  for (const s of singles) clusters.push([s]);

  // Sort clusters by corridor order then subAreaKey so geographically adjacent riders stay together
  clusters.sort((a, b) => {
    const ao = a[0].parsed.corridorOrderFromOffice;
    const bo = b[0].parsed.corridorOrderFromOffice;
    if (ao !== bo) return ao - bo;
    return a[0].parsed.subAreaKey.localeCompare(b[0].parsed.subAreaKey);
  });

  const groups: T[][] = [];
  let current: T[] = [];
  let gIdx = 0;

  for (const cluster of clusters) {
    const desiredSize = targetSizes[gIdx] ?? hardCap;
    const maxForCurrent = Math.min(hardCap, Math.max(desiredSize, mode === '4-seater' ? 4 : 6));
    if (cluster.length > hardCap) {
      for (const member of cluster) {
        if (current.length >= desiredSize && gIdx < targetSizes.length - 1) {
          groups.push(current);
          current = [];
          gIdx += 1;
        } else if (current.length >= hardCap) {
          groups.push(current);
          current = [];
          gIdx = Math.min(targetSizes.length - 1, gIdx + 1);
        }
        current.push(member);
      }
      continue;
    }
    if (
      current.length > 0 &&
      (current.length + cluster.length > maxForCurrent ||
        (current.length >= desiredSize && gIdx < targetSizes.length - 1))
    ) {
      groups.push(current);
      current = [];
      gIdx = Math.min(targetSizes.length - 1, gIdx + 1);
    }
    current.push(...cluster);
  }
  if (current.length > 0) groups.push(current);

  // Rebalance strictly if any group accidentally exceeded hardCap
  const flatSafe: T[][] = [];
  for (const g of groups) {
    if (g.length <= hardCap) {
      flatSafe.push(g);
    } else {
      for (let i = 0; i < g.length; i += hardCap) {
        flatSafe.push(g.slice(i, i + hardCap));
      }
    }
  }

  return flatSafe.filter((g) => g.length > 0);
}

/**
 * Computes an independent, direction-aware stop order for address-based provisional routes
 * (when full GPS road matrix is unavailable). NEVER simply reverses pickup order for drop:
 * - Pickup collects outer feeder pockets first and funnels inward toward the Sector 66 office.
 * - Drop exits the office onto the closest trunk corridor and clears the largest shared drop cluster
 *   on each outward ring before branching into secondary side pockets.
 */
function sortDropPartitionProvisional<T extends { parsed: ParsedLocalityInfo; emp: EmployeeFull }>(
  partition: T[]
): T[] {
  if (partition.length <= 1) return [...partition];
  const subCounts = new Map<string, number>();
  for (const item of partition) {
    subCounts.set(item.parsed.subAreaKey, (subCounts.get(item.parsed.subAreaKey) || 0) + 1);
  }
  return [...partition].sort((a, b) => {
    const ringDiff = a.parsed.corridorOrderFromOffice - b.parsed.corridorOrderFromOffice;
    if (ringDiff !== 0) return ringDiff;
    const densityDiff = (subCounts.get(b.parsed.subAreaKey) || 0) - (subCounts.get(a.parsed.subAreaKey) || 0);
    if (densityDiff !== 0) return densityDiff;
    const hCmp = b.parsed.houseGroupKey.localeCompare(a.parsed.houseGroupKey);
    if (hCmp !== 0) return hCmp;
    return a.parsed.subAreaKey.localeCompare(b.parsed.subAreaKey);
  });
}

export function orderProvisionalStopsForTrip<T extends { parsed: ParsedLocalityInfo; emp: EmployeeFull }>(
  group: T[],
  tripType: 'pickup' | 'drop',
  options?: { femaleFirst?: boolean }
): T[] {
  if (group.length <= 1) return [...group];
  if (tripType === 'pickup') {
    return [...group].sort((a, b) => {
      const diff = b.parsed.corridorOrderFromOffice - a.parsed.corridorOrderFromOffice;
      if (diff !== 0) return diff;
      const subCmp = a.parsed.subAreaKey.localeCompare(b.parsed.subAreaKey);
      if (subCmp !== 0) return subCmp;
      const hCmp = a.parsed.houseGroupKey.localeCompare(b.parsed.houseGroupKey);
      if (hCmp !== 0) return hCmp;
      return a.emp.name.localeCompare(b.emp.name);
    });
  }

  if (options?.femaleFirst) {
    const females: T[] = [];
    const unspecified: T[] = [];
    const males: T[] = [];
    for (const item of group) {
      const dp = resolveEmployeeDropPriority(item.emp);
      if (dp === 'female_first') females.push(item);
      else if (dp === 'male_last') males.push(item);
      else unspecified.push(item);
    }
    return [
      ...sortDropPartitionProvisional(females),
      ...sortDropPartitionProvisional(unspecified),
      ...sortDropPartitionProvisional(males),
    ];
  }

  // Independent Drop heuristic: count cluster sizes per sub-area so the cab serves the
  // highest-density trunk drop inside the closest ring first, minimizing backtracking.
  return sortDropPartitionProvisional(group);
}

/**
 * Shared deterministic sorter for the interactive Route Sorting Panel.
 * Modes:
 * - 'locality': zone -> sub-area -> house/society -> employee name
 * - 'direction': outer-to-inner for pickup; inner-to-outer for drop
 * - 'gender_priority': female_first -> unspecified -> male_last (relative/direction order within each stage)
 * - 'shift': shift-aligned reporting sequence (code/name) respecting corridor direction
 */
export function sortRouteStopsByMode<T extends { stop: RouteStop; parsed: ParsedLocalityInfo }>(
  items: T[],
  mode: Exclude<RouteSortMode, 'optimized' | 'manual'>,
  tripType: 'pickup' | 'drop',
  femaleFirstEnabled: boolean
): T[] {
  if (items.length <= 1) return [...items];
  const copy = [...items];
  if (mode === 'locality') {
    return copy.sort((a, b) => {
      const z = a.parsed.zoneLabel.localeCompare(b.parsed.zoneLabel);
      if (z !== 0) return z;
      const s = a.parsed.subAreaLabel.localeCompare(b.parsed.subAreaLabel);
      if (s !== 0) return s;
      const h = a.parsed.houseGroupKey.localeCompare(b.parsed.houseGroupKey);
      if (h !== 0) return h;
      return a.stop.employeeName.localeCompare(b.stop.employeeName);
    });
  }
  if (mode === 'direction') {
    return copy.sort((a, b) => {
      const diff =
        tripType === 'pickup'
          ? b.parsed.corridorOrderFromOffice - a.parsed.corridorOrderFromOffice
          : a.parsed.corridorOrderFromOffice - b.parsed.corridorOrderFromOffice;
      if (diff !== 0) return diff;
      const s = a.parsed.subAreaKey.localeCompare(b.parsed.subAreaKey);
      if (s !== 0) return s;
      return a.stop.employeeName.localeCompare(b.stop.employeeName);
    });
  }
  if (mode === 'gender_priority') {
    return copy.sort((a, b) => {
      const rA = priorityToRank(resolveStopDropPriority(a.stop));
      const rB = priorityToRank(resolveStopDropPriority(b.stop));
      if (rA !== rB) return rA - rB;
      const dir =
        tripType === 'pickup'
          ? b.parsed.corridorOrderFromOffice - a.parsed.corridorOrderFromOffice
          : a.parsed.corridorOrderFromOffice - b.parsed.corridorOrderFromOffice;
      if (dir !== 0) return dir;
      return a.stop.employeeName.localeCompare(b.stop.employeeName);
    });
  }
  // 'shift': sort by corridor + employee code/name (preserving female-first when enabled on drop)
  return copy.sort((a, b) => {
    if (tripType === 'drop' && femaleFirstEnabled) {
      const rA = priorityToRank(resolveStopDropPriority(a.stop));
      const rB = priorityToRank(resolveStopDropPriority(b.stop));
      if (rA !== rB) return rA - rB;
    }
    const dir =
      tripType === 'pickup'
        ? b.parsed.corridorOrderFromOffice - a.parsed.corridorOrderFromOffice
        : a.parsed.corridorOrderFromOffice - b.parsed.corridorOrderFromOffice;
    if (dir !== 0) return dir;
    return (a.stop.employeeCode || '').localeCompare(b.stop.employeeCode || '') || a.stop.employeeName.localeCompare(b.stop.employeeName);
  });
}

/**
 * Generates a complete, honest, shift-separated, capacity-respecting cab roster
 * directly from supplied employee residential addresses — NO mandatory geocoding!
 *
 * - Never invents GPS coordinates (`lat`/`lng` remain `null` when unavailable).
 * - Never fabricates road distances/durations for address-based provisional routes.
 * - Preserves every employee's original residential address verbatim.
 * - Prevents duplicate assignments and silently dropped employees.
 */
export function buildAddressBasedRoster(params: {
  office: Office;
  shift: Shift;
  employees: EmployeeFull[];
  vehicles?: Vehicle[];
  drivers?: Driver[];
  vendors?: Vendor[];
  rosterDate: string;
  tripType: 'pickup' | 'drop';
  cabSelectionMode?: CabSelectionMode;
  preferredMaxGroupSize?: number;
  strictShiftCheck?: boolean;
  femaleFirstPolicy?: boolean;
  constraints?: OptimizationConstraints;
}): AddressRosterResult {
  const {
    office,
    shift,
    employees,
    vehicles = [],
    drivers = [],
    vendors = [],
    rosterDate,
    tripType,
    preferredMaxGroupSize,
    strictShiftCheck = true,
    femaleFirstPolicy = true,
  } = params;

  const cabSelectionMode: CabSelectionMode =
    params.cabSelectionMode || (preferredMaxGroupSize !== undefined && preferredMaxGroupSize <= 4 ? '4-seater' : 'auto');
  const serviceTimePerStopMin = params.constraints?.serviceTimePerStopMin ?? 2;

  const seenIds = new Set<string>();
  const unassigned: UnassignedEmployee[] = [];
  const eligible: Array<{ emp: EmployeeFull; parsed: ParsedLocalityInfo }> = [];

  for (const emp of employees) {
    if (seenIds.has(emp.id)) continue;
    seenIds.add(emp.id);

    if (emp.status !== 'active') {
      unassigned.push({
        employeeId: emp.id,
        employeeCode: formatEmployeeIdDisplay(emp.employeeCode),
        employeeName: emp.name,
        city: emp.city,
        originalAddress: getOriginalEmployeeAddress(emp),
        reasonCode: 'inactive',
        reasonMessage: 'Employee is marked inactive.',
      });
      continue;
    }

    if (strictShiftCheck && emp.shiftId && emp.shiftId !== shift.id) {
      unassigned.push({
        employeeId: emp.id,
        employeeCode: formatEmployeeIdDisplay(emp.employeeCode),
        employeeName: emp.name,
        city: emp.city,
        originalAddress: getOriginalEmployeeAddress(emp),
        reasonCode: 'shift_mismatch',
        reasonMessage: `Assigned to a different shift than ${shift.name}.`,
      });
      continue;
    }

    const parsed = extractAddressLocation(emp);
    if (parsed.matchBasis === 'insufficient_address') {
      unassigned.push({
        employeeId: emp.id,
        employeeCode: formatEmployeeIdDisplay(emp.employeeCode),
        employeeName: emp.name,
        city: emp.city,
        originalAddress: parsed.originalAddress,
        reasonCode: 'missing_address',
        reasonMessage: 'No residential address or locality provided. Add an address to include in routing.',
      });
      continue;
    }

    eligible.push({ emp, parsed });
  }

  // Group strictly by locality zone first (never mix Kharar with Zirakpur, Balongi with Sec 70, etc.)
  const zoneBuckets = new Map<string, { label: string; items: Array<{ emp: EmployeeFull; parsed: ParsedLocalityInfo }> }>();
  for (const item of eligible) {
    const existing = zoneBuckets.get(item.parsed.zoneKey) || { label: item.parsed.zoneLabel, items: [] };
    existing.items.push(item);
    zoneBuckets.set(item.parsed.zoneKey, existing);
  }

  // Sort zones consistently by corridor direction / name
  const orderedZones = Array.from(zoneBuckets.entries()).sort((a, b) => a[1].label.localeCompare(b[1].label));

  // Pool of available active fleet vehicles (optional!)
  const usedVehicleIds = new Set<string>();
  const availVehicles = vehicles
    .filter((v) => v.available && v.status === 'active' && v.capacity >= 1)
    .sort((a, b) => a.capacity - b.capacity);
  const driverMap = new Map(drivers.map((d) => [d.id, d]));
  const vendorMap = new Map(vendors.map((v) => [v.id, v]));

  // Shift anchor time in Asia/Kolkata (supports overnight shifts like 18:30–03:30!)
  const startMin = parseTimeToMinutes(shift.startTime);
  const endMin = parseTimeToMinutes(shift.endTime);
  const reportingMin = shift.reportingTime ? parseTimeToMinutes(shift.reportingTime) : startMin - 15;
  const shiftEndFromStart = shift.crossesMidnight || endMin <= startMin ? endMin + 1440 : endMin;

  const routes: CabRoute[] = [];
  let routeCounter = 1;
  let gpsEmployeeCount = 0;
  let addressEstimateCount = 0;

  for (const [, bucket] of orderedZones) {
    // Sort within zone by sub-area and house/society so neighbors land together
    bucket.items.sort((a, b) => {
      const subCmp = a.parsed.subAreaKey.localeCompare(b.parsed.subAreaKey);
      if (subCmp !== 0) return subCmp;
      const houseCmp = a.parsed.houseGroupKey.localeCompare(b.parsed.houseGroupKey);
      if (houseCmp !== 0) return houseCmp;
      return a.parsed.corridorOrderFromOffice - b.parsed.corridorOrderFromOffice;
    });

    const groups = splitZoneIntoBalancedGroups(bucket.items, cabSelectionMode);

    for (const rawGroup of groups) {
      // Independent pickup vs drop ordering (female-first, male-last when enabled on drop!)
      const group = orderProvisionalStopsForTrip(rawGroup, tripType, { femaleFirst: femaleFirstPolicy });

      const paxCount = group.length;
      const cabSeats =
        cabSelectionMode === '4-seater' ? 4 : cabSelectionMode === '6-seater' ? 6 : paxCount <= 4 ? 4 : 6;
      const cabCat = getCabCategoryForSeats(cabSeats);
      const seatLabel = getCabSeatLabel(cabSeats);
      const rec = {
        id: cabSeats <= 4 ? 'sedan' : 'suv',
        label: cabCat,
        passengerSeats: cabSeats,
      };

      // Optional fleet vehicle match (strictly matches passenger capacity excl. driver!)
      const matchedVehicle = availVehicles.find((v) => {
        if (usedVehicleIds.has(v.id)) return false;
        const paxCap = v.includesDriverInCapacity ? Math.max(1, v.capacity - 1) : v.capacity;
        return paxCap >= paxCount && paxCap <= cabSeats;
      }) || availVehicles.find((v) => {
        if (usedVehicleIds.has(v.id)) return false;
        const paxCap = v.includesDriverInCapacity ? Math.max(1, v.capacity - 1) : v.capacity;
        return paxCap >= paxCount;
      });
      if (matchedVehicle) usedVehicleIds.add(matchedVehicle.id);

      const drv = matchedVehicle?.assignedDriverId ? driverMap.get(matchedVehicle.assignedDriverId) : undefined;
      const vnd = matchedVehicle?.vendorId ? vendorMap.get(matchedVehicle.vendorId) : undefined;
      const capacity = matchedVehicle
        ? matchedVehicle.includesDriverInCapacity
          ? Math.max(1, matchedVehicle.capacity - 1)
          : matchedVehicle.capacity
        : cabSeats;

      const allHaveGps = group.every((g) => g.parsed.hasExactGps);
      const anyHaveGps = group.some((g) => g.parsed.hasExactGps);
      const routeMode: RoutePlanningMode = allHaveGps ? 'gps' : 'address_provisional';

      const anchor =
        tripType === 'pickup'
          ? addMinutesToDateAndTime(rosterDate, reportingMin, 0)
          : addMinutesToDateAndTime(rosterDate, shiftEndFromStart, 0);

      const stops: RouteStop[] = group.map((g, idx) => {
        if (g.parsed.hasExactGps) gpsEmployeeCount += 1;
        else addressEstimateCount += 1;
        const phone = g.emp.address?.mobile || '';
        // Provisional routes do NOT fabricate pickup clock ETAs or fake road km/min —
        // they anchor cleanly to the shift reporting/departure window + stop sequence marker.
        const stopTime =
          tripType === 'pickup'
            ? addMinutesToDateAndTime(rosterDate, reportingMin, -(group.length - idx) * serviceTimePerStopMin)
            : addMinutesToDateAndTime(rosterDate, shiftEndFromStart, (idx + 1) * serviceTimePerStopMin);
        return {
          sequence: idx + 1,
          employeeId: g.emp.id,
          employeeCode: formatEmployeeIdDisplay(g.emp.employeeCode),
          employeeName: g.emp.name,
          locality: g.parsed.subAreaLabel,
          originalAddress: g.parsed.originalAddress,
          phone,
          localityGroup: bucket.label,
          locationSource: g.parsed.hasExactGps ? 'exact_gps' : 'address_estimate',
          city: g.parsed.city,
          lat: g.parsed.hasExactGps ? Number(g.emp.lat) : null,
          lng: g.parsed.hasExactGps ? Number(g.emp.lng) : null,
          etaTime: stopTime.time,
          etaDate: stopTime.date,
          legDistanceKm: 0,
          legDurationMin: 0,
          cumulativeRideMin: 0,
          directDistanceKm: g.parsed.hasExactGps ? g.emp.officeDistanceKm : undefined,
          directDurationMin: g.parsed.hasExactGps ? Math.round(g.emp.officeDurationMin || 0) : 0,
          extraDetourKm: undefined,
          extraDetourMin: undefined,
          detourRatio: 0,
          pickupStatus: 'pending',
          mobileMasked: maskPhone(phone),
          gender: g.emp.gender,
          dropPriority: resolveEmployeeDropPriority(g.emp),
          needsGenderReview: resolveEmployeeDropPriority(g.emp) === 'unspecified',
          isLastDrop: tripType === 'drop' && idx === group.length - 1,
        };
      });

      const uniqueSubs = Array.from(new Set(group.map((g) => g.parsed.subAreaLabel))).slice(0, 2);
      const routeName = `Route ${routeCounter} — ${bucket.label}${
        uniqueSubs.length > 0 && !bucket.label.includes(uniqueSubs[0]) ? ` (${uniqueSubs.join(', ')})` : ''
      }`;

      const builtRoute: CabRoute = {
        id: `addr-rt-${routeCounter}`,
        routeLabel: `ROUTE-${String(routeCounter).padStart(2, '0')}`,
        routeName,
        zoneLabel: bucket.label,
        routingMode: routeMode,
        color: ROUTE_COLORS[(routeCounter - 1) % ROUTE_COLORS.length],
        vehicleId: matchedVehicle ? matchedVehicle.id : `type:${rec.id}`,
        vehicleNumber: matchedVehicle ? matchedVehicle.vehicleNumber : `Vehicle ${routeCounter} (${seatLabel} — Pending Reg.)`,
        vehicleType: matchedVehicle ? matchedVehicle.vehicleType : `${seatLabel} (${rec.label})`,
        capacity,
        recommendedCabType: rec.label,
        recommendedCabCapacity: cabSeats,
        cabAssignmentMode: matchedVehicle ? 'fleet_vehicle' : 'cab_type_only',
        approximateStopCount: anyHaveGps && !allHaveGps ? group.filter((g) => !g.parsed.hasExactGps).length : allHaveGps ? 0 : paxCount,
        vendorId: vnd?.id || '',
        vendorName: vnd?.name || 'Pending Assignment',
        driverId: drv?.id || '',
        driverName: matchedVehicle?.driverName || drv?.name || 'Pending Assignment',
        driverPhone: matchedVehicle?.driverMobile || drv?.phone || '',
        officeId: office.id,
        officeName: office.name,
        tripType,
        stops,
        totalDistanceKm: 0,
        totalDurationMin: 0,
        officeArrivalTime: anchor.time,
        officeArrivalDate: anchor.date,
        utilizationPercent: capacity > 0 ? Math.min(100, Math.round((paxCount / capacity) * 100)) : 0,
        tripStatus: 'scheduled',
        geometry: [],
        geometrySource: 'address_estimate',
        optimizedStopIds: stops.map((s) => s.employeeId),
        isManualOrder: false,
        sequenceMethod:
          tripType === 'pickup'
            ? 'locality_pickup'
            : femaleFirstPolicy
            ? 'locality_drop_female_first'
            : 'locality_drop',
      };
      computeRouteDropPolicyMeta(builtRoute, femaleFirstPolicy);
      routes.push(builtRoute);
      routeCounter += 1;
    }
  }

  const routingMode: RoutePlanningMode =
    routes.length > 0 && routes.every((r) => r.routingMode === 'gps')
      ? 'gps'
      : routes.some((r) => r.routingMode === 'gps')
      ? 'hybrid'
      : 'address_provisional';

  const policySummary = computeRosterPolicySummary(routes, femaleFirstPolicy);

  return {
    routes,
    unassigned,
    assignedEmployees: routes.reduce((s, r) => s + r.stops.length, 0),
    totalEmployees: seenIds.size,
    routingMode,
    gpsEmployeeCount,
    addressEstimateCount,
    femaleFirstPolicy,
    policySummary,
  };
}
