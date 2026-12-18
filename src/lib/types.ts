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
}

export interface Company {
  id: string;
  name: string;
  ownerUid: string;
  status: 'active' | 'pending' | 'suspended';
  planId: string;
  city: string;
  country: string;
  contactEmail: string;
  optimizationsUsed: number;
  createdAt: string;
  updatedAt: string;
  settings?: CompanySettings;
  isDemoData?: boolean;
}

export interface Office {
  id: string;
  companyId: string;
  name: string;
  address: string;
  city: string;
  pinCode?: string;
  lat: number;
  lng: number;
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
  preferredPickupWindow?: string;
  isDemoData?: boolean;
}

export interface EmployeeAddress {
  employeeId: string;
  companyId: string;
  mobile: string;
  email: string;
  addressLine: string;
  city: string;
  state: string;
  pinCode: string;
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
  vehicleType: string;
  capacity: number;
  vendorId: string;
  assignedDriverId?: string;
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

export type StopPickupStatus = 'pending' | 'picked_up' | 'no_show' | 'dropped';

export interface RouteStop {
  sequence: number;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  locality: string;
  city: string;
  lat: number;
  lng: number;
  etaTime: string; // HH:mm
  etaDate: string; // YYYY-MM-DD
  legDistanceKm: number;
  legDurationMin: number;
  cumulativeRideMin: number;
  directDurationMin: number;
  detourRatio: number;
  pickupStatus: StopPickupStatus;
  mobileMasked?: string;
}

export interface CabRoute {
  id: string;
  routeLabel: string;
  color: string;
  vehicleId: string;
  vehicleNumber: string;
  vehicleType: string;
  capacity: number;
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
  geometrySource: 'osrm' | 'google_routes' | 'straight_fallback';
}

export interface UnassignedEmployee {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  city: string;
  reasonCode:
    | 'invalid_coordinates'
    | 'exceeds_max_ride_duration'
    | 'exceeds_fleet_capacity'
    | 'exceeds_max_detour'
    | 'outside_pickup_window';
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

export interface Roster {
  id: string;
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
}

export type AppView =
  | 'landing'
  | 'super_admin'
  | 'dashboard'
  | 'employees'
  | 'import'
  | 'offices'
  | 'shifts'
  | 'vendors'
  | 'vehicles'
  | 'drivers'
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
