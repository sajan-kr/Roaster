import type { EmployeeVerificationStatus, GeocodePrecision, GeocodeStatus } from './types.ts';

export const VERIFICATION_STATUS_LABELS: Record<EmployeeVerificationStatus, string> = {
  auto_verified: 'Exact Verified',
  locality_verified: 'Locality Verified',
  manually_verified: 'Manually Confirmed',
  approximate: 'Approximate',
  needs_review: 'Needs Review',
  failed: 'Search Failed',
};

export const VERIFICATION_STATUS_STYLES: Record<EmployeeVerificationStatus, string> = {
  auto_verified: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  locality_verified: 'bg-teal-50 text-teal-800 border-teal-200',
  manually_verified: 'bg-blue-50 text-blue-800 border-blue-200',
  approximate: 'bg-amber-50 text-amber-800 border-amber-200',
  needs_review: 'bg-orange-50 text-orange-800 border-orange-200',
  failed: 'bg-red-50 text-red-800 border-red-200',
};

export const VERIFICATION_STATUS_TEXT_CLASSES: Record<EmployeeVerificationStatus, string> = {
  auto_verified: 'text-emerald-700',
  locality_verified: 'text-teal-700',
  manually_verified: 'text-blue-700',
  approximate: 'text-amber-700',
  needs_review: 'text-orange-700',
  failed: 'text-red-700',
};

export const PRECISION_LABELS: Record<GeocodePrecision, string> = {
  rooftop: 'Exact Building / Pin',
  street: 'Street Match',
  locality: 'Locality / Sector Match',
  city: 'City Center Only',
  pin: 'PIN Area Match',
  manual_pin: 'Manually Confirmed',
  unknown: 'Unknown Precision',
};

export function isAutoEmployeeCode(code?: string | null): boolean {
  const trimmed = (code || '').trim();
  if (!trimmed) return true;
  return /^(AUTO|IDP|PENDING)-[A-Z0-9]+$/i.test(trimmed);
}

export function formatEmployeeIdDisplay(code?: string | null): string {
  if (isAutoEmployeeCode(code)) return 'Not Assigned';
  return String(code || '').trim();
}

export function hasValidCoordinates(record: { lat?: number | null; lng?: number | null }): boolean {
  return (
    typeof record.lat === 'number' &&
    typeof record.lng === 'number' &&
    Number.isFinite(record.lat) &&
    Number.isFinite(record.lng) &&
    Math.abs(record.lat) <= 90 &&
    Math.abs(record.lng) <= 180 &&
    !(record.lat === 0 && record.lng === 0)
  );
}

export function getMatchTierLabel(
  status: EmployeeVerificationStatus,
  precision?: GeocodePrecision
): string {
  if (status === 'manually_verified') return 'Manually Confirmed';
  if (status === 'failed') return 'Search Failed';
  if (status === 'auto_verified') {
    if (precision === 'rooftop') return 'Exact Match';
    if (precision === 'street') return 'Street Match';
    return 'Building / Society Match';
  }
  if (status === 'locality_verified') return 'Locality / Sector Match';
  if (status === 'approximate') {
    if (precision === 'rooftop') return 'Building / Society Match';
    if (precision === 'street') return 'Street Match';
    if (precision === 'locality' || precision === 'pin') return 'Approximate Locality';
    return 'Approximate Match';
  }
  return 'Needs Review';
}

export function resolveEmployeeVerificationStatus(record: {
  verificationStatus?: EmployeeVerificationStatus;
  geocodeStatus?: GeocodeStatus;
  lat?: number;
  lng?: number;
}): EmployeeVerificationStatus {
  const validCoords = hasValidCoordinates(record);

  if (record.verificationStatus) {
    if (
      (record.verificationStatus === 'auto_verified' ||
        record.verificationStatus === 'locality_verified' ||
        record.verificationStatus === 'manually_verified') &&
      !validCoords
    ) {
      return 'needs_review';
    }
    return record.verificationStatus;
  }

  if (record.geocodeStatus === 'verified' && validCoords) return 'auto_verified';
  if (record.geocodeStatus === 'invalid') return 'failed';
  return 'needs_review';
}

export function isStrictVerifiedStatus(status: EmployeeVerificationStatus): boolean {
  return status === 'auto_verified' || status === 'manually_verified' || status === 'locality_verified';
}

/**
 * Determines whether an employee record has usable coordinates for automatic route generation.
 * Verified matches (`auto_verified`, `locality_verified`, `manually_verified`) are usable when
 * coordinates are valid and not city-center-only / unknown precision (unless manually confirmed).
 * `approximate` matches are usable when `includeApproximate` is true (with warning flag),
 * provided they are not city-center-only or unknown precision.
 * `needs_review`, `failed`, city-center-only, missing, or far-out-of-region records are NEVER routed silently.
 */
export function isUsableForRouting(
  record: {
    verificationStatus?: EmployeeVerificationStatus;
    geocodeStatus?: GeocodeStatus;
    geocodePrecision?: GeocodePrecision;
    lat?: number;
    lng?: number;
  },
  includeApproximate = true
): boolean {
  if (!hasValidCoordinates(record)) return false;
  const status = resolveEmployeeVerificationStatus(record);
  if (status === 'manually_verified') return true;
  if (status === 'auto_verified' || status === 'locality_verified') {
    return record.geocodePrecision !== 'city' && record.geocodePrecision !== 'unknown';
  }
  if (!includeApproximate) return false;
  if (
    status === 'approximate' &&
    record.geocodePrecision !== 'city' &&
    record.geocodePrecision !== 'unknown'
  ) {
    return true;
  }
  return false;
}

export type EmployeeAllocationLabel =
  | 'Assigned to Route'
  | 'Location Needs Review'
  | 'Search Failed'
  | 'Outside Service Area'
  | 'Exceeds Maximum Ride Time'
  | 'Inactive'
  | 'Excluded by Administrator';

export function classifyUnroutableReason(record: {
  status?: string;
  verificationStatus?: EmployeeVerificationStatus;
  geocodeStatus?: GeocodeStatus;
  geocodePrecision?: GeocodePrecision;
  verificationReason?: string;
  lat?: number;
  lng?: number;
}): {
  label: EmployeeAllocationLabel;
  reasonCode:
    | 'inactive'
    | 'outside_service_area'
    | 'search_failed'
    | 'missing_coordinates'
    | 'approximate_excluded'
    | 'needs_review';
  reasonMessage: string;
} {
  if (record.status && record.status !== 'active') {
    return {
      label: 'Inactive',
      reasonCode: 'inactive',
      reasonMessage: 'Employee is marked inactive.',
    };
  }
  const st = resolveEmployeeVerificationStatus(record);
  const vr = (record.verificationReason || '').trim();
  if (/outside.*service area|exceeds.*threshold|km from the selected office/i.test(vr)) {
    return {
      label: 'Outside Service Area',
      reasonCode: 'outside_service_area',
      reasonMessage: vr || 'Returned location is outside the configured service area.',
    };
  }
  if (st === 'failed') {
    return {
      label: 'Search Failed',
      reasonCode: 'search_failed',
      reasonMessage: vr || 'Automatic address search could not find a reliable match. Search again or pin on the map.',
    };
  }
  if (!hasValidCoordinates(record)) {
    return {
      label: 'Location Needs Review',
      reasonCode: 'missing_coordinates',
      reasonMessage: vr || 'No verified coordinates saved yet. Run automatic address search or drop a manual pin.',
    };
  }
  if (st === 'approximate') {
    return {
      label: 'Location Needs Review',
      reasonCode: 'approximate_excluded',
      reasonMessage:
        vr ||
        'Approximate locality match excluded because "Include approximate locations" is turned off. Confirm pin on map or enable approximate routing.',
    };
  }
  return {
    label: 'Location Needs Review',
    reasonCode: 'needs_review',
    reasonMessage:
      vr || 'Address match did not pass strict validation (city, sector, or society mismatch). Confirm pin on the map.',
  };
}

export function verificationToLegacyGeocodeStatus(status: EmployeeVerificationStatus): GeocodeStatus {
  if (status === 'auto_verified' || status === 'manually_verified' || status === 'locality_verified') return 'verified';
  if (status === 'failed') return 'invalid';
  return 'needs_review';
}

export function getVerificationBadgeLabel(status: EmployeeVerificationStatus): string {
  return VERIFICATION_STATUS_LABELS[status] || 'Needs Review';
}

export function formatCoords(lat?: number, lng?: number): string {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return 'Missing';
  }
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}
