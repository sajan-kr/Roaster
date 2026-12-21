import type { EmployeeFull, IntegrationStatus, Office, Shift, Vehicle } from './types.ts';
import {
  isStrictVerifiedStatus,
  isUsableForRouting,
  resolveEmployeeVerificationStatus,
} from './locationStatus.ts';

export type StepStatus = 'not_started' | 'in_progress' | 'completed' | 'needs_attention' | 'ready_for_review';

export interface ReadinessBlocker {
  code:
    | 'missing_company'
    | 'missing_office'
    | 'invalid_office_coords'
    | 'missing_shift'
    | 'missing_date'
    | 'no_employees'
    | 'employees_unsaved'
    | 'no_usable_locations'
    | 'routing_unavailable';
  message: string;
  step: 1 | 2 | 3 | 4 | 5;
}

export interface ReadinessWarning {
  code: 'approximate_included' | 'excluded_unverified' | 'no_vehicles_yet' | 'fleet_smaller_than_demand';
  message: string;
  step: 4 | 5;
}

export interface RosterReadinessResult {
  ready: boolean;
  blockers: ReadinessBlocker[];
  warnings: ReadinessWarning[];
  primaryReason: string | null;
  verifiedCount: number;
  usableCount: number;
  unverifiedCount: number;
  autoVerifiedCount: number;
  manuallyVerifiedCount: number;
  approximateCount: number;
  needsReviewCount: number;
  failedCount: number;
  excludedCount: number;
  activeVehicleCount: number;
  totalVehicleSeats: number;
  stepStatuses: Record<1 | 2 | 3 | 4 | 5, StepStatus>;
}

export interface RosterReadinessInput {
  companyId: string;
  office?: Office;
  shift?: Shift;
  rosterDate: string;
  savedEmployees: EmployeeFull[];
  selectedDraftCount: number;
  unsavedDraftCount: number;
  vehicles: Vehicle[];
  integrations?: IntegrationStatus;
  hasGeneratedRoster: boolean;
  assignedCount?: number;
  unassignedCount?: number;
  routingAvailable?: boolean;
  includeApproximate?: boolean;
}

export function evaluateRosterReadiness(input: RosterReadinessInput): RosterReadinessResult {
  const blockers: ReadinessBlocker[] = [];
  const warnings: ReadinessWarning[] = [];
  const includeApprox = input.includeApproximate !== false;

  const hasCompany = Boolean(input.companyId && input.companyId.trim());
  const hasOffice = Boolean(input.office && input.office.id);
  const validOfficeCoords = Boolean(
    input.office &&
      typeof input.office.lat === 'number' &&
      typeof input.office.lng === 'number' &&
      Number.isFinite(input.office.lat) &&
      Number.isFinite(input.office.lng) &&
      Math.abs(input.office.lat) <= 90 &&
      Math.abs(input.office.lng) <= 180 &&
      !(input.office.lat === 0 && input.office.lng === 0) &&
      input.office.verificationStatus !== 'failed'
  );
  const hasShift = Boolean(input.shift && input.shift.id);
  const hasDate = /^\d{4}-\d{2}-\d{2}$/.test(input.rosterDate || '');

  const activeSaved = input.savedEmployees.filter((e) => e.status === 'active');
  let autoVerifiedCount = 0;
  let manuallyVerifiedCount = 0;
  let approximateCount = 0;
  let needsReviewCount = 0;
  let failedCount = 0;
  let verifiedCount = 0;
  let usableCount = 0;

  for (const e of activeSaved) {
    const st = resolveEmployeeVerificationStatus(e);
    if (st === 'auto_verified') autoVerifiedCount += 1;
    else if (st === 'manually_verified') manuallyVerifiedCount += 1;
    else if (st === 'approximate') approximateCount += 1;
    else if (st === 'failed') failedCount += 1;
    else needsReviewCount += 1;

    if (
      isStrictVerifiedStatus(st) &&
      typeof e.lat === 'number' &&
      typeof e.lng === 'number' &&
      Number.isFinite(e.lat) &&
      Number.isFinite(e.lng)
    ) {
      verifiedCount += 1;
    }
    if (isUsableForRouting(e, includeApprox)) {
      usableCount += 1;
    }
  }

  const unverifiedCount = activeSaved.length - verifiedCount;
  const excludedCount = activeSaved.length - usableCount;
  const usableApproxCount = Math.max(0, usableCount - verifiedCount);

  const activeVehicles = input.vehicles.filter((v) => v.available && v.status === 'active' && v.capacity >= 1);
  const totalVehicleSeats = activeVehicles.reduce(
    (sum, v) => sum + (v.includesDriverInCapacity ? Math.max(1, v.capacity - 1) : v.capacity),
    0
  );

  // Hard blockers (ONLY true prerequisites for route generation)
  if (!hasCompany) {
    blockers.push({ code: 'missing_company', message: 'Select or create a company first.', step: 1 });
  }
  if (!hasOffice) {
    blockers.push({ code: 'missing_office', message: 'Select or add an office location.', step: 1 });
  } else if (!validOfficeCoords) {
    blockers.push({
      code: 'invalid_office_coords',
      message: 'Office location is not verified. Search the office address or pin it on the map.',
      step: 1,
    });
  }

  if (!hasShift) {
    blockers.push({ code: 'missing_shift', message: 'Select an existing shift or create a new shift.', step: 2 });
  }
  if (!hasDate) {
    blockers.push({ code: 'missing_date', message: 'Choose a valid roster date.', step: 2 });
  }

  if (activeSaved.length === 0) {
    if (input.selectedDraftCount > 0) {
      blockers.push({
        code: 'employees_unsaved',
        message: `Click "Save Verified Employees" to save ${input.selectedDraftCount} employee record${input.selectedDraftCount === 1 ? '' : 's'} to the database.`,
        step: 3,
      });
    } else {
      blockers.push({
        code: 'no_employees',
        message: 'Add and save at least one employee before generating routes.',
        step: 3,
      });
    }
  } else if (usableCount === 0) {
    blockers.push({
      code: 'no_usable_locations',
      message: 'No employees have usable coordinates yet. Click "Verify All Employee Addresses" in Step 4 or pin at least one employee on the map.',
      step: 4,
    });
  }

  if (input.routingAvailable === false) {
    blockers.push({
      code: 'routing_unavailable',
      message: 'Road routing service is currently unreachable.',
      step: 5,
    });
  }

  // Non-blocking warnings (keep workflow unblocked and transparent!)
  if (usableApproxCount > 0) {
    warnings.push({
      code: 'approximate_included',
      message: `${usableApproxCount} approximate / locality-level location${usableApproxCount === 1 ? '' : 's'} will be included with a review flag.`,
      step: 4,
    });
  }
  if (excludedCount > 0 && usableCount > 0) {
    warnings.push({
      code: 'excluded_unverified',
      message: `${excludedCount} employee${excludedCount === 1 ? '' : 's'} have missing or unverified coordinates and will appear in Unassigned.`,
      step: 4,
    });
  }
  if (activeVehicles.length === 0) {
    warnings.push({
      code: 'no_vehicles_yet',
      message: 'Routes will be grouped by location first with recommended Sedan (4 pax), SUV (6 pax), or Tempo Traveller (12 pax) cab types — no vehicle registration needed.',
      step: 5,
    });
  } else if (usableCount > 0 && totalVehicleSeats < usableCount) {
    warnings.push({
      code: 'fleet_smaller_than_demand',
      message: `Current fleet (${totalVehicleSeats} passenger seats) is smaller than routable employees (${usableCount}). Routes will still be generated with cab-type recommendations for any extra routes.`,
      step: 5,
    });
  }

  const step1Status: StepStatus =
    hasCompany && hasOffice && validOfficeCoords
      ? 'completed'
      : hasCompany || hasOffice
      ? 'in_progress'
      : 'not_started';

  const step2Status: StepStatus =
    hasShift && hasDate
      ? 'completed'
      : hasShift || hasDate
      ? 'in_progress'
      : 'not_started';

  const step3Status: StepStatus =
    activeSaved.length > 0 && input.unsavedDraftCount === 0
      ? 'completed'
      : input.unsavedDraftCount > 0 || input.selectedDraftCount > 0
      ? 'needs_attention'
      : 'not_started';

  const step4Status: StepStatus =
    activeSaved.length === 0
      ? 'not_started'
      : unverifiedCount === 0
      ? 'completed'
      : usableCount > 0
      ? 'in_progress'
      : 'needs_attention';

  const step5Status: StepStatus = input.hasGeneratedRoster
    ? (input.unassignedCount ?? excludedCount) > 0
      ? 'needs_attention'
      : 'completed'
    : blockers.length === 0
    ? 'ready_for_review'
    : 'not_started';

  return {
    ready: blockers.length === 0,
    blockers,
    warnings,
    primaryReason: blockers[0]?.message ?? null,
    verifiedCount,
    usableCount,
    unverifiedCount,
    autoVerifiedCount,
    manuallyVerifiedCount,
    approximateCount,
    needsReviewCount,
    failedCount,
    excludedCount,
    activeVehicleCount: activeVehicles.length,
    totalVehicleSeats,
    stepStatuses: {
      1: step1Status,
      2: step2Status,
      3: step3Status,
      4: step4Status,
      5: step5Status,
    },
  };
}
