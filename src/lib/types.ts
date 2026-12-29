export type UserRole =
  | 'super_admin'
  | 'company_admin'
  | 'vendor'
  | 'driver'
  | 'employee';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  companyId: string;
  linkedRecordId?: string;
  updatedAt: string;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  audience: string;
  monthlyPriceUsd: number;
  maxEmployees: number;
  maxVehicles: number;
  maxOffices: number;
  maxAdmins: number;
  maxOptimizationsPerMonth: number;
  features: string[];
}

export interface CompanySettings {
  maxRideDurationMin: number;
  maxDetourRatio: number;
  defaultPickupWindowMin: number;
  routingProvider: 'osrm' | 'google_routes' | 'mapbox';
  emailNotificationsEnabled: boolean;
  whatsappNotificationsEnabled: boolean;
  currency: string;
  timezone: string;
  language?: 'en' | 'hi';
  femaleFirstDropPolicy?: boolean;
  defaultCabPreference?: CabSelectionMode;
}

export interface Company {
  id: string;
  name: string;
  cin?: string;
  ownerUid: string;
  status: 'active' | 'pending' | 'suspended';
  planId: string;
  contactPerson?: string;
  contactNumber?: string;
  contactEmail: string;
  country: string;
  state?: string;
  city: string;
  optimizationsUsed: number;
  createdAt: string;
  updatedAt: string;
  settings?: CompanySettings;
  isDemoData?: boolean;
}

export type LocationVerificationStatus = 'verified' | 'needs_review' | 'failed';
export type EmployeeVerificationStatus =
  | 'auto_verified'
  | 'locality_verified'
  | 'manually_verified'
  | 'approximate'
  | 'needs_review'
  | 'failed';
export type GeocodePrecision = 'rooftop' | 'street' | 'locality' | 'city' | 'pin' | 'manual_pin' | 'unknown';
export type PinCodeStatus = 'verified' | 'verification_required' | 'missing';

export interface Office {
  id: string;
  companyId: string;
  name: string;
  address: string;
  buildingName?: string;
  unitFloorTower?: string;
  sectorLocality?: string;
  district?: string;
  country?: string;
  state?: string;
  city: string;
  pinCode?: string;
  pinCodeStatus?: PinCodeStatus;
  lat: number;
  lng: number;
  verificationStatus?: LocationVerificationStatus;
  verificationProvider?: string;
  verifiedDisplayName?: string;
  verifiedAt?: string;
}

export interface Shift {
  id: string;
  companyId: string;
  name: string;
  type: 'morning' | 'evening' | 'night' | 'general' | 'custom';
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  reportingTime: string; // HH:mm
  crossesMidnight: boolean;
  pickupWindowMinutes: number;
}

export type GeocodeStatus = 'verified' | 'needs_review' | 'invalid' | 'pending';

export interface Employee {
  id: string;
  companyId: string;
  employeeCode: string;
  name: string;
  officeId: string;
  shiftId: string;
  serviceType: 'pickup' | 'drop' | 'both';
  status: 'active' | 'inactive';
  city: string;
  locality?: string;
  lat?: number;
  lng?: number;
  geocodeStatus: GeocodeStatus;
  verificationStatus?: EmployeeVerificationStatus;
  verificationReason?: string;
  verificationConfidence?: 'high' | 'medium' | 'low';
  geocodePrecision?: GeocodePrecision;
  pinCodeStatus?: PinCodeStatus;
  verificationProvider?: string;
  verifiedDisplayName?: string;
  verifiedAt?: string;
  officeDistanceKm?: number;
  officeDurationMin?: number;
  officeDistanceProvider?: string;
  officeDistanceUpdatedAt?: string;
  preferredPickupWindow?: string;
  pickupTime?: string;
  dropTime?: string;
  gender?: 'male' | 'female' | 'other' | '';
  dropPriority?: EmployeeDropPriorityOverride;
  department?: string;
  specialInstructions?: string;
  deletedAt?: string;
  isDeleted?: boolean;
  isDemoData?: boolean;
}

export interface EmployeeAddress {
  employeeId: string;
  companyId: string;
  mobile: string;
  alternateMobile?: string;
  email: string;
  addressLine: string;
  houseNumber?: string;
  buildingName?: string;
  street?: string;
  sector?: string;
  district?: string;
  city: string;
  state: string;
  pinCode: string;
}

export interface EmployeeAddressHistory {
  id: string;
  companyId: string;
  employeeId: string;
  oldAddress: string;
  newAddress: string;
  oldCity: string;
  newCity: string;
  oldPinCode: string;
  newPinCode: string;
  oldLat?: number;
  oldLng?: number;
  oldVerificationStatus?: string;
  changedBy: string;
  changedAt: string;
  reason?: string;
}

export interface EmployeeFull extends Employee {
  address?: EmployeeAddress;
}

export interface Vendor {
  id: string;
  companyId: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  status: 'active' | 'inactive';
}

export interface Vehicle {
  id: string;
  companyId: string;
  vehicleNumber: string;
  vehicleModel?: string;
  vehicleType: string;
  capacity: number; // configured seat count
  includesDriverInCapacity?: boolean; // false = capacity is passenger seats only; true = driver takes 1 seat
  vendorId: string;
  assignedDriverId?: string;
  driverName?: string;
  driverMobile?: string;
  assignedShiftId?: string;
  available: boolean;
  status: 'active' | 'maintenance' | 'inactive';
}

export interface Driver {
  id: string;
  companyId: string;
  name: string;
  phone: string;
  licenseStatus: 'verified' | 'pending' | 'expired';
  vendorId: string;
  assignedVehicleId?: string;
  available: boolean;
  status: 'active' | 'inactive';
}

export type StopPickupStatus = 'pending' | 'reached_pickup' | 'picked_up' | 'no_show' | 'dropped';

export type DropPriorityGroup = 'female_first' | 'male_last' | 'unspecified';
export type EmployeeDropPriorityOverride = 'auto' | 'female_first' | 'male_last' | 'unspecified';
export type RouteSortMode = 'optimized' | 'locality' | 'direction' | 'gender_priority' | 'shift' | 'manual';

export interface RouteStop {
  sequence: number;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  gender?: 'male' | 'female' | 'other' | '';
  dropPriority?: DropPriorityGroup;
  needsGenderReview?: boolean;
  isLastDrop?: boolean;
  locality: string;
  originalAddress?: string;
  phone?: string;
  localityGroup?: string;
  locationSource?: 'exact_gps' | 'address_estimate' | 'manual';
  city: string;
  lat?: number | null;
  lng?: number | null;
  etaTime: string; // HH:mm
  etaDate: string; // YYYY-MM-DD
  legDistanceKm: number;
  legDurationMin: number;
  cumulativeRideMin: number;
  directDistanceKm?: number;
  directDurationMin: number;
  extraDetourKm?: number;
  extraDetourMin?: number;
  detourRatio: number;
  pickupStatus: StopPickupStatus;
  mobileMasked?: string;
}

export type CabCategoryName = 'Sedan' | 'SUV' | 'Tempo Traveller';
export type CabSelectionMode = '4-seater' | '6-seater' | 'auto';
export type CabAssignmentMode = 'fleet_vehicle' | 'cab_type_only' | 'unassigned';
export type RoutePlanningMode = 'gps' | 'address_provisional' | 'hybrid' | 'manual';
export type RouteSequenceMethod =
  | 'osrm_exact_tsp'
  | 'osrm_female_first_tsp'
  | 'locality_pickup'
  | 'locality_drop'
  | 'locality_drop_female_first'
  | 'manual';

export interface CabRoute {
  id: string;
  routeLabel: string;
  routeName?: string;
  zoneLabel?: string;
  routingMode?: RoutePlanningMode;
  color: string;
  vehicleId: string;
  vehicleNumber: string;
  vehicleType: string;
  capacity: number;
  recommendedCabType?: CabCategoryName;
  recommendedCabCapacity?: number;
  cabAssignmentMode?: CabAssignmentMode;
  approximateStopCount?: number;
  vendorId: string;
  vendorName: string;
  driverId: string;
  driverName: string;
  driverPhone: string;
  officeId: string;
  officeName: string;
  tripType: 'pickup' | 'drop';
  stops: RouteStop[];
  totalDistanceKm: number;
  totalDurationMin: number;
  officeArrivalTime: string;
  officeArrivalDate: string;
  utilizationPercent: number;
  tripStatus: 'scheduled' | 'in_progress' | 'completed';
  geometry: [number, number][]; // [lat, lng] road coordinates
  geometrySource: 'osrm' | 'google_routes' | 'straight_fallback' | 'address_estimate';
  optimizedStopIds?: string[];
  isManualOrder?: boolean;
  sequenceMethod?: RouteSequenceMethod;
  femaleCount?: number;
  maleCount?: number;
  unspecifiedGenderCount?: number;
  femaleFirstApplied?: boolean;
  hasPolicyViolation?: boolean;
  finalDropEmployeeName?: string;
}

export interface UnassignedEmployee {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  city: string;
  originalAddress?: string;
  reasonCode:
    | 'invalid_coordinates'
    | 'exceeds_max_ride_duration'
    | 'exceeds_fleet_capacity'
    | 'exceeds_max_detour'
    | 'outside_pickup_window'
    | 'manually_removed'
    | 'no_available_vehicle'
    | 'inactive'
    | 'outside_service_area'
    | 'search_failed'
    | 'missing_coordinates'
    | 'missing_address'
    | 'shift_mismatch'
    | 'approximate_excluded'
    | 'needs_review';
  reasonMessage: string;
}

export interface OptimizationConstraints {
  maxRideDurationMin: number;
  maxDetourRatio: number;
  pickupWindowMinutes: number;
  bufferBeforeReportingMin: number;
  serviceTimePerStopMin: number;
}

export interface OptimizationWeights {
  distanceWeight: number; // 0-100
  durationWeight: number; // 0-100
  detourWeight: number; // 0-100
  balanceWeight: number; // 0-100
}

export interface RosterAlternative {
  id: string;
  name: string;
  description: string;
  totalDistanceKm: number;
  totalDurationMin: number;
  totalCabs: number;
  avgUtilizationPercent: number;
  assignedEmployees: number;
  unassignedCount: number;
  maxEmployeeRideMin: number;
  routes: CabRoute[];
  unassigned: UnassignedEmployee[];
}

export interface DropPolicySummary {
  femaleFirstEnabled: boolean;
  compliantRoutes: number;
  violationRoutes: number;
  missingGenderCount: number;
  maleFinalDropVerifiedRoutes: number;
  femaleOnlyRoutes: number;
  maleOnlyRoutes: number;
  mixedRoutes: number;
}

export interface Roster {
  id: string;
  rosterNumber?: string;
  routingMode?: RoutePlanningMode;
  cabSelectionMode?: CabSelectionMode;
  femaleFirstPolicy?: boolean;
  policySummary?: DropPolicySummary;
  companyId: string;
  officeId: string;
  officeName: string;
  shiftId: string;
  shiftName: string;
  shiftCrossesMidnight: boolean;
  rosterDate: string; // YYYY-MM-DD
  tripType: 'pickup' | 'drop';
  status: 'draft' | 'approved' | 'locked';
  routingProvider: string;
  solverEngine: string;
  totalEmployees: number;
  assignedEmployees: number;
  totalDistanceKm: number;
  totalDurationMin: number;
  routes: CabRoute[];
  unassigned: UnassignedEmployee[];
  constraints: OptimizationConstraints;
  weights: OptimizationWeights;
  createdAt: string;
  updatedAt: string;
  approvedBy?: string;
  lockedAt?: string;
  versionNumber?: number;
  isDemoData?: boolean;
}

export interface Complaint {
  id: string;
  companyId: string;
  employeeId?: string;
  employeeName?: string;
  type:
    | 'address_correction'
    | 'missed_pickup'
    | 'vehicle_issue'
    | 'route_feedback'
    | 'replacement_request';
  summary: string;
  proposedAddress?: string;
  status: 'open' | 'in_review' | 'resolved';
  createdByUid: string;
  createdAt: string;
  resolutionNote?: string;
}

export interface AppNotification {
  id: string;
  companyId: string;
  title: string;
  message: string;
  category: 'roster' | 'fleet' | 'complaint' | 'trip' | 'system';
  read: boolean;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  companyId: string;
  actorEmail: string;
  action: string;
  target: string;
  details?: string;
  createdAt: string;
}

export interface SupportRequest {
  id: string;
  companyId: string;
  companyName: string;
  subject: string;
  priority: 'low' | 'normal' | 'high';
  status: 'open' | 'in_progress' | 'resolved';
  createdAt: string;
}

export interface IntegrationStatus {
  routingProvider: string;
  googleMapsConfigured: boolean;
  mapboxConfigured: boolean;
  orToolsConfigured: boolean;
  paymentsConfigured: boolean;
  emailConfigured: boolean;
  whatsappConfigured: boolean;
  ocrConfigured?: boolean;
}

export type UploadMode = 'image' | 'document' | 'spreadsheet';
export type RetentionPolicy = '7d' | '30d' | '90d' | 'manual';
export type ExtractionConfidence = 'high' | 'medium' | 'low';
export type ExtractionValidationStatus = 'valid' | 'needs_review' | 'duplicate' | 'rejected';

export interface DocumentUploadRecord {
  id: string;
  companyId: string;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  mode: UploadMode;
  uploadedAt: string;
  uploadedBy: string;
  status: 'processing' | 'completed' | 'partial' | 'failed';
  extractedCount: number;
  verifiedCount: number;
  rejectedCount: number;
  retentionPolicy: RetentionPolicy;
  linkedRosterId?: string;
  errorMessage?: string;
  pagesDetected?: number;
}

export interface ExtractedEmployeeDraft {
  tempId: string;
  sourceFileId: string;
  sourceFileName: string;
  pageNumber?: number;
  employeeCode: string;
  name: string;
  phone: string;
  email?: string;
  addressLine: string;
  city: string;
  state: string;
  pinCode: string;
  shiftName: string;
  pickupOrDrop: 'pickup' | 'drop' | 'both';
  officeName: string;
  confidence: ExtractionConfidence;
  uncertainFields: string[];
  issues: string[];
  validationStatus: ExtractionValidationStatus;
  isDuplicate: boolean;
  selected: boolean;
  lat?: number;
  lng?: number;
  geocodeStatus?: GeocodeStatus;
  verificationStatus?: EmployeeVerificationStatus;
  verificationReason?: string;
  verificationConfidence?: 'high' | 'medium' | 'low';
  geocodePrecision?: GeocodePrecision;
  geocodeDisplayName?: string;
  geocodeError?: string;
  pinCodeStatus?: PinCodeStatus;
  pinCodeMessage?: string;
  verificationProvider?: string;
  district?: string;
  sector?: string;
  houseNumber?: string;
  street?: string;
}

export interface SpreadsheetColumnMapping {
  employeeCode: string;
  name: string;
  phone: string;
  email: string;
  addressLine: string;
  city: string;
  state: string;
  pinCode: string;
  shiftName: string;
  pickupOrDrop: string;
  officeName: string;
  lat: string;
  lng: string;
}

export type AppView =
  | 'landing'
  | 'super_admin'
  | 'dashboard'
  | 'create_roster'
  | 'all_rosters'
  | 'employees'
  | 'add_employee'
  | 'address_verification'
  | 'import'
  | 'smart_upload'
  | 'offices'
  | 'shifts'
  | 'schedule'
  | 'vendors'
  | 'vehicles'
  | 'drivers'
  | 'fleet'
  | 'optimizer'
  | 'roster'
  | 'map'
  | 'employee_portal'
  | 'driver_portal'
  | 'vendor_portal'
  | 'reports'
  | 'subscriptions'
  | 'settings'
  | 'profile'
  | 'notifications'
  | 'audit_logs';
