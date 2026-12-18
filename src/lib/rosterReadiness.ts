import type { EmployeeFull, IntegrationStatus, Office, Shift, Vehicle } from './types.ts';

export type StepStatus = 'not_started' | 'in_progress' | 'completed' | 'needs_attention';

export interface ReadinessBlocker {
  code:
    | 'missing_company'
    | 'missing_office'
    | 'invalid_office_coords'
    | 'missing_shift'
    | 'missing_date'
    | 'no_employees'
    | 'employees_unsaved'
    | 'unverified_locations'
    | 'no_vehicles'
    | 'insufficient_capacity'
    | 'routing_unavailable';
  message: string;
  step: 1 | 2 | 3 | 4 | 5;
}

export interface RosterReadinessResult {
  ready: boolean;
  blockers: ReadinessBlocker[];
  primaryReason: string | null;
  verifiedCount: number;
  unverifiedCount: number;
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
  routingAvailable?: boolean;
}

export function evaluateRosterReadiness(input: RosterReadinessInput): RosterReadinessResult {
  const blockers: ReadinessBlocker[] = [];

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
  const verifiedEmployees = activeSaved.filter(
    (e) =>
      e.geocodeStatus === 'verified' &&
      typeof e.lat === 'number' &&
      typeof e.lng === 'number' &&
      Number.isFinite(e.lat) &&
      Number.isFinite(e.lng)
  );
  const unverifiedCount = activeSaved.length - verifiedEmployees.length;

  const activeVehicles = input.vehicles.filter((v) => v.available && v.status === 'active' && v.capacity >= 1);
  const totalVehicleSeats = activeVehicles.reduce((sum, v) => sum + v.capacity, 0);

  if (!hasCompany) {
    blockers.push({ code: 'missing_company', message: 'Select or create a company first.', step: 1 });
  }
  if (!hasOffice) {
    blockers.push({ code: 'missing_office', message: 'Select or add an office location.', step: 1 });
  } else if (!validOfficeCoords) {
    blockers.push({ code: 'invalid_office_coords', message: 'Office location is not verified. Verify the office address or pin it on the map.', step: 1 });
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
  } else if (input.unsavedDraftCount > 0) {
    blockers.push({
      code: 'employees_unsaved',
      message: `${input.unsavedDraftCount} uploaded employee record${input.unsavedDraftCount === 1 ? '' : 's'} have not been saved yet.`,
      step: 3,
    });
  }

  if (activeSaved.length > 0 && unverifiedCount > 0) {
    blockers.push({
      code: 'unverified_locations',
      message: `${unverifiedCount} employee${unverifiedCount === 1 ? ' needs' : 's need'} address verification.`,
      step: 4,
    });
  }

  if (activeVehicles.length === 0) {
    blockers.push({
      code: 'no_vehicles',
      message: 'Please add vehicle capacity (no active available vehicles found).',
      step: 5,
    });
  } else if (verifiedEmployees.length > 0 && totalVehicleSeats < verifiedEmployees.length) {
    blockers.push({
      code: 'insufficient_capacity',
      message: `Total seat capacity (${totalVehicleSeats}) is less than verified employees (${verifiedEmployees.length}). Add more vehicles or seats.`,
      step: 5,
    });
  }

  if (input.routingAvailable === false) {
    blockers.push({
      code: 'routing_unavailable',
      message: 'Road routing API is not configured or unreachable.',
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
      : verifiedEmployees.length > 0
      ? 'needs_attention'
      : 'needs_attention';

  const step5Status: StepStatus = input.hasGeneratedRoster
    ? 'completed'
    : blockers.length === 0
    ? 'in_progress'
    : activeVehicles.length === 0 && activeSaved.length > 0
    ? 'needs_attention'
    : 'not_started';

  return {
    ready: blockers.length === 0,
    blockers,
    primaryReason: blockers[0]?.message ?? null,
    verifiedCount: verifiedEmployees.length,
    unverifiedCount,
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
