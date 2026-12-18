import type {
  AppNotification,
  AuditLog,
  Company,
  Complaint,
  Driver,
  EmployeeFull,
  Office,
  Shift,
  SubscriptionPlan,
  SupportRequest,
  Vehicle,
  Vendor,
} from './types.ts';

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: 'starter',
    name: 'Starter Fleet',
    audience: 'For single-office pilot teams',
    monthlyPriceUsd: 199,
    maxEmployees: 150,
    maxVehicles: 25,
    maxOffices: 2,
    maxAdmins: 3,
    maxOptimizationsPerMonth: 60,
    features: [
      'Real road distance matrix routing',
      'Shift management incl. midnight crossing',
      'Excel & CSV employee import',
      'PDF, Excel & CSV roster export',
    ],
  },
  {
    id: 'growth',
    name: 'Growth Operations',
    audience: 'For scaling multi-shift operations',
    monthlyPriceUsd: 499,
    maxEmployees: 750,
    maxVehicles: 120,
    maxOffices: 8,
    maxAdmins: 12,
    maxOptimizationsPerMonth: 300,
    features: [
      'All Starter Fleet capabilities',
      'Vendor, driver & employee mobile portals',
      'Alternative route comparison',
      'Address correction & complaint workflow',
    ],
  },
  {
    id: 'enterprise',
    name: 'Enterprise Mobility',
    audience: 'For multi-company & regional operators',
    monthlyPriceUsd: 1199,
    maxEmployees: 5000,
    maxVehicles: 800,
    maxOffices: 40,
    maxAdmins: 50,
    maxOptimizationsPerMonth: 2500,
    features: [
      'Dedicated OR-Tools solver cluster option',
      'Custom SLA & audit log retention',
      'Multi-office depot optimization',
      'SSO, webhooks & priority support',
    ],
  },
];

// Real GPS coordinates across the Tricity demonstration region (Mohali, Chandigarh, Zirakpur, Panchkula, Kharar, Sunny Enclave)
// NOTE: SmartCab never hardcodes city/sector rules in its optimizer — these are strictly test data records.
export const TRICITY_LOCALITIES: Array<{
  locality: string;
  city: string;
  state: string;
  pinCode: string;
  lat: number;
  lng: number;
}> = [
  // Cross-city neighbors: Mohali Sector 70 & Chandigarh Sector 45 are geographically close across the boundary!
  { locality: 'Sector 70', city: 'Mohali', state: 'Punjab', pinCode: '160071', lat: 30.7016, lng: 76.7209 },
  { locality: 'Sector 45', city: 'Chandigarh', state: 'Chandigarh', pinCode: '160047', lat: 30.7069, lng: 76.7438 },
  { locality: 'Phase 7 (Sector 61)', city: 'Mohali', state: 'Punjab', pinCode: '160062', lat: 30.7052, lng: 76.7164 },
  { locality: 'Sector 67', city: 'Mohali', state: 'Punjab', pinCode: '160062', lat: 30.6926, lng: 76.7294 },
  { locality: 'Sector 68', city: 'Mohali', state: 'Punjab', pinCode: '160062', lat: 30.6889, lng: 76.7176 },
  { locality: 'Sector 69', city: 'Mohali', state: 'Punjab', pinCode: '160062', lat: 30.6961, lng: 76.7118 },
  { locality: 'Sector 44', city: 'Chandigarh', state: 'Chandigarh', pinCode: '160047', lat: 30.7138, lng: 76.7465 },
  { locality: 'Sector 43', city: 'Chandigarh', state: 'Chandigarh', pinCode: '160043', lat: 30.7192, lng: 76.7421 },
  { locality: 'Sector 34', city: 'Chandigarh', state: 'Chandigarh', pinCode: '160022', lat: 30.7235, lng: 76.7685 },
  { locality: 'Sector 22', city: 'Chandigarh', state: 'Chandigarh', pinCode: '160022', lat: 30.7333, lng: 76.7747 },
  { locality: 'Sector 17', city: 'Chandigarh', state: 'Chandigarh', pinCode: '160017', lat: 30.7405, lng: 76.7826 },
  { locality: 'Sector 38', city: 'Chandigarh', state: 'Chandigarh', pinCode: '160036', lat: 30.7445, lng: 76.7396 },
  { locality: 'Sector 47', city: 'Chandigarh', state: 'Chandigarh', pinCode: '160047', lat: 30.6979, lng: 76.7717 },
  { locality: 'Sector 48', city: 'Chandigarh', state: 'Chandigarh', pinCode: '160047', lat: 30.6902, lng: 76.7595 },
  // Distant despite similar city name: Mohali Sector 125 (Sunny Enclave) & Kharar
  { locality: 'Sector 125 (Sunny Enclave)', city: 'Mohali', state: 'Punjab', pinCode: '140301', lat: 30.7448, lng: 76.6788 },
  { locality: 'Sunny Enclave East', city: 'Kharar', state: 'Punjab', pinCode: '140301', lat: 30.7495, lng: 76.6662 },
  { locality: 'Sector 115', city: 'Kharar', state: 'Punjab', pinCode: '140307', lat: 30.7351, lng: 76.6531 },
  { locality: 'Kharar Bus Stand Rd', city: 'Kharar', state: 'Punjab', pinCode: '140301', lat: 30.7463, lng: 76.6476 },
  { locality: 'Aerocity Block G', city: 'Mohali', state: 'Punjab', pinCode: '140306', lat: 30.6535, lng: 76.7438 },
  { locality: 'Phase 11 (Sector 65)', city: 'Mohali', state: 'Punjab', pinCode: '160062', lat: 30.6844, lng: 76.7366 },
  // Zirakpur corridor
  { locality: 'VIP Road', city: 'Zirakpur', state: 'Punjab', pinCode: '140603', lat: 30.6424, lng: 76.8152 },
  { locality: 'Ambala-Chandigarh Hwy', city: 'Zirakpur', state: 'Punjab', pinCode: '140603', lat: 30.6562, lng: 76.8201 },
  { locality: 'Dhakoli', city: 'Zirakpur', state: 'Punjab', pinCode: '160104', lat: 30.6648, lng: 76.8355 },
  { locality: 'Baltana', city: 'Zirakpur', state: 'Punjab', pinCode: '140604', lat: 30.6749, lng: 76.8211 },
  // Panchkula corridor
  { locality: 'Sector 11', city: 'Panchkula', state: 'Haryana', pinCode: '134109', lat: 30.6914, lng: 76.8482 },
  { locality: 'Sector 14', city: 'Panchkula', state: 'Haryana', pinCode: '134113', lat: 30.6998, lng: 76.8404 },
  { locality: 'Sector 20', city: 'Panchkula', state: 'Haryana', pinCode: '134117', lat: 30.6762, lng: 76.8629 },
  { locality: 'Sector 9', city: 'Panchkula', state: 'Haryana', pinCode: '134109', lat: 30.6992, lng: 76.8548 },
];

const FIRST_NAMES = [
  'Aarav', 'Ananya', 'Rohan', 'Priya', 'Vikram', 'Neha', 'Karan', 'Simran',
  'Harsh', 'Pooja', 'Manpreet', 'Kavita', 'Siddharth', 'Ritu', 'Arjun', 'Meera',
  'Gurpreet', 'Divya', 'Nikhil', 'Sonia', 'Jaspreet', 'Shruti', 'Deepak', 'Tanvi',
  'Varun', 'Nisha', 'Rahul', 'Aditi', 'Gaurav', 'Komal', 'Sahil', 'Bhavna',
  'Tarun', 'Ishita', 'Aman', 'Swati', 'Pranav', 'Payal', 'Yash', 'Rhea',
];

const LAST_NAMES = [
  'Sharma', 'Gill', 'Verma', 'Sandhu', 'Kapoor', 'Grewal', 'Mehta', 'Bhatia',
  'Malhotra', 'Dhillon', 'Nair', 'Singh', 'Arora', 'Saini', 'Kaur', 'Chawla',
  'Bansal', 'Rana', 'Tandon', 'Khanna', 'Joshi', 'Ahuja', 'Gupta', 'Thakur',
];

export const DEMO_COMPANY_ID = 'demo-northstar-tricity';

export function buildDemoSeedState() {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  const companies: Company[] = [
    {
      id: DEMO_COMPANY_ID,
      name: 'Northstar Tech Systems (Demo)',
      ownerUid: 'demo-owner',
      status: 'active',
      planId: 'growth',
      city: 'Mohali',
      country: 'India',
      contactEmail: 'transport@northstar-demo.example',
      optimizationsUsed: 18,
      createdAt: '2026-09-12T08:00:00.000Z',
      updatedAt: now,
      isDemoData: true,
      settings: {
        maxRideDurationMin: 60,
        maxDetourRatio: 1.8,
        defaultPickupWindowMin: 45,
        routingProvider: 'osrm',
        emailNotificationsEnabled: false,
        whatsappNotificationsEnabled: false,
        currency: 'INR',
        timezone: 'Asia/Kolkata',
      },
    },
    {
      id: 'demo-meridian-bpo',
      name: 'Meridian Business Ops (Demo)',
      ownerUid: 'demo-owner-2',
      status: 'active',
      planId: 'enterprise',
      city: 'Chandigarh',
      country: 'India',
      contactEmail: 'fleet@meridian-demo.example',
      optimizationsUsed: 94,
      createdAt: '2026-07-04T09:30:00.000Z',
      updatedAt: now,
      isDemoData: true,
    },
    {
      id: 'demo-kestrel-labs',
      name: 'Kestrel Analytics Pvt Ltd (Demo)',
      ownerUid: 'demo-owner-3',
      status: 'pending',
      planId: 'starter',
      city: 'Panchkula',
      country: 'India',
      contactEmail: 'admin@kestrel-demo.example',
      optimizationsUsed: 0,
      createdAt: '2026-12-10T11:15:00.000Z',
      updatedAt: now,
      isDemoData: true,
    },
  ];

  const offices: Office[] = [
    {
      id: 'off-mohali-itpark',
      companyId: DEMO_COMPANY_ID,
      name: 'Mohali Quark City Campus',
      address: 'Plot A-40A, Industrial Area Phase 8B, Mohali',
      city: 'Mohali',
      pinCode: '160071',
      lat: 30.7082,
      lng: 76.6889,
    },
    {
      id: 'off-chd-itpark',
      companyId: DEMO_COMPANY_ID,
      name: 'Rajiv Gandhi IT Park Tower B',
      address: 'Kishangarh Road, Chandigarh Technology Park',
      city: 'Chandigarh',
      pinCode: '160101',
      lat: 30.7279,
      lng: 76.8431,
    },
  ];

  const shifts: Shift[] = [
    {
      id: 'shift-morning',
      companyId: DEMO_COMPANY_ID,
      name: 'Morning Shift',
      type: 'morning',
      startTime: '08:30',
      endTime: '17:30',
      reportingTime: '08:15',
      crossesMidnight: false,
      pickupWindowMinutes: 60,
    },
    {
      id: 'shift-general',
      companyId: DEMO_COMPANY_ID,
      name: 'General Shift',
      type: 'general',
      startTime: '09:30',
      endTime: '18:30',
      reportingTime: '09:15',
      crossesMidnight: false,
      pickupWindowMinutes: 60,
    },
    {
      id: 'shift-evening',
      companyId: DEMO_COMPANY_ID,
      name: 'Evening Shift',
      type: 'evening',
      startTime: '15:00',
      endTime: '00:00',
      reportingTime: '14:45',
      crossesMidnight: true,
      pickupWindowMinutes: 60,
    },
    {
      id: 'shift-night',
      companyId: DEMO_COMPANY_ID,
      name: 'Night Shift (Overnight)',
      type: 'night',
      startTime: '22:00',
      endTime: '07:00',
      reportingTime: '21:45',
      crossesMidnight: true,
      pickupWindowMinutes: 75,
    },
  ];

  const vendors: Vendor[] = [
    {
      id: 'vnd-shivalik',
      companyId: DEMO_COMPANY_ID,
      name: 'Shivalik Fleet Services',
      contactPerson: 'Rajesh Kumar',
      phone: '+91 98140 11223',
      email: 'dispatch@shivalikfleet.example',
      status: 'active',
    },
    {
      id: 'vnd-tricity-cabs',
      companyId: DEMO_COMPANY_ID,
      name: 'Tricity Corporate Mobility',
      contactPerson: 'Harpreet Singh',
      phone: '+91 98760 44556',
      email: 'ops@tricitymobility.example',
      status: 'active',
    },
  ];

  const drivers: Driver[] = [
    { id: 'drv-1', companyId: DEMO_COMPANY_ID, name: 'Kuldeep Singh', phone: '+91 98150 00101', licenseStatus: 'verified', vendorId: 'vnd-shivalik', assignedVehicleId: 'veh-1', available: true, status: 'active' },
    { id: 'drv-2', companyId: DEMO_COMPANY_ID, name: 'Ramesh Verma', phone: '+91 98150 00102', licenseStatus: 'verified', vendorId: 'vnd-shivalik', assignedVehicleId: 'veh-2', available: true, status: 'active' },
    { id: 'drv-3', companyId: DEMO_COMPANY_ID, name: 'Baljinder Kaur', phone: '+91 98150 00103', licenseStatus: 'verified', vendorId: 'vnd-shivalik', assignedVehicleId: 'veh-3', available: true, status: 'active' },
    { id: 'drv-4', companyId: DEMO_COMPANY_ID, name: 'Suresh Thakur', phone: '+91 98150 00104', licenseStatus: 'verified', vendorId: 'vnd-tricity-cabs', assignedVehicleId: 'veh-4', available: true, status: 'active' },
    { id: 'drv-5', companyId: DEMO_COMPANY_ID, name: 'Devender Sharma', phone: '+91 98150 00105', licenseStatus: 'verified', vendorId: 'vnd-tricity-cabs', assignedVehicleId: 'veh-5', available: true, status: 'active' },
    { id: 'drv-6', companyId: DEMO_COMPANY_ID, name: 'Parminder Gill', phone: '+91 98150 00106', licenseStatus: 'verified', vendorId: 'vnd-tricity-cabs', assignedVehicleId: 'veh-6', available: true, status: 'active' },
    { id: 'drv-7', companyId: DEMO_COMPANY_ID, name: 'Anil Kumar', phone: '+91 98150 00107', licenseStatus: 'verified', vendorId: 'vnd-shivalik', assignedVehicleId: 'veh-7', available: true, status: 'active' },
    { id: 'drv-8', companyId: DEMO_COMPANY_ID, name: 'Jasbir Singh', phone: '+91 98150 00108', licenseStatus: 'verified', vendorId: 'vnd-tricity-cabs', assignedVehicleId: 'veh-8', available: true, status: 'active' },
    { id: 'drv-9', companyId: DEMO_COMPANY_ID, name: 'Mohit Rana', phone: '+91 98150 00109', licenseStatus: 'pending', vendorId: 'vnd-shivalik', assignedVehicleId: 'veh-9', available: true, status: 'active' },
    { id: 'drv-10', companyId: DEMO_COMPANY_ID, name: 'Ravinder Saini', phone: '+91 98150 00110', licenseStatus: 'verified', vendorId: 'vnd-tricity-cabs', assignedVehicleId: 'veh-10', available: true, status: 'active' },
  ];

  const vehicles: Vehicle[] = [
    { id: 'veh-1', companyId: DEMO_COMPANY_ID, vehicleNumber: 'PB-65-AB-2104', vehicleType: 'Sedan (4-Seater)', capacity: 4, vendorId: 'vnd-shivalik', assignedDriverId: 'drv-1', available: true, status: 'active' },
    { id: 'veh-2', companyId: DEMO_COMPANY_ID, vehicleNumber: 'PB-65-AB-2119', vehicleType: 'SUV (6-Seater)', capacity: 6, vendorId: 'vnd-shivalik', assignedDriverId: 'drv-2', available: true, status: 'active' },
    { id: 'veh-3', companyId: DEMO_COMPANY_ID, vehicleNumber: 'CH-01-TB-4410', vehicleType: 'Sedan (4-Seater)', capacity: 4, vendorId: 'vnd-shivalik', assignedDriverId: 'drv-3', available: true, status: 'active' },
    { id: 'veh-4', companyId: DEMO_COMPANY_ID, vehicleNumber: 'CH-01-TB-5822', vehicleType: 'SUV (6-Seater)', capacity: 6, vendorId: 'vnd-tricity-cabs', assignedDriverId: 'drv-4', available: true, status: 'active' },
    { id: 'veh-5', companyId: DEMO_COMPANY_ID, vehicleNumber: 'HR-68-C-8921', vehicleType: 'SUV (6-Seater)', capacity: 6, vendorId: 'vnd-tricity-cabs', assignedDriverId: 'drv-5', available: true, status: 'active' },
    { id: 'veh-6', companyId: DEMO_COMPANY_ID, vehicleNumber: 'PB-65-CD-3310', vehicleType: 'Tempo Traveller (12)', capacity: 12, vendorId: 'vnd-tricity-cabs', assignedDriverId: 'drv-6', available: true, status: 'active' },
    { id: 'veh-7', companyId: DEMO_COMPANY_ID, vehicleNumber: 'CH-01-TA-7102', vehicleType: 'Sedan (4-Seater)', capacity: 4, vendorId: 'vnd-shivalik', assignedDriverId: 'drv-7', available: true, status: 'active' },
    { id: 'veh-8', companyId: DEMO_COMPANY_ID, vehicleNumber: 'PB-65-CE-9045', vehicleType: 'SUV (6-Seater)', capacity: 6, vendorId: 'vnd-tricity-cabs', assignedDriverId: 'drv-8', available: true, status: 'active' },
    { id: 'veh-9', companyId: DEMO_COMPANY_ID, vehicleNumber: 'HR-68-D-1144', vehicleType: 'Sedan (4-Seater)', capacity: 4, vendorId: 'vnd-shivalik', assignedDriverId: 'drv-9', available: true, status: 'active' },
    { id: 'veh-10', companyId: DEMO_COMPANY_ID, vehicleNumber: 'PB-65-CF-6020', vehicleType: 'MUV (7-Seater)', capacity: 7, vendorId: 'vnd-tricity-cabs', assignedDriverId: 'drv-10', available: true, status: 'active' },
  ];

  // Initial 28 diverse Tricity employees across all 6 localities
  const employees: EmployeeFull[] = TRICITY_LOCALITIES.map((loc, idx) => {
    const fn = FIRST_NAMES[idx % FIRST_NAMES.length];
    const ln = LAST_NAMES[(idx * 3) % LAST_NAMES.length];
    const empId = `emp-${idx + 1}`;
    const empCode = `NS-${String(1001 + idx)}`;
    const shiftId = idx % 5 === 0 ? 'shift-night' : idx % 3 === 0 ? 'shift-evening' : 'shift-morning';
    const isInvalid = idx === 27; // 1 flagged address to demonstrate validation workflow
    return {
      id: empId,
      companyId: DEMO_COMPANY_ID,
      employeeCode: empCode,
      name: `${fn} ${ln}`,
      officeId: 'off-mohali-itpark',
      shiftId,
      serviceType: 'both',
      status: 'active',
      city: loc.city,
      locality: loc.locality,
      lat: isInvalid ? undefined : Number((loc.lat + ((idx % 5) - 2) * 0.0012).toFixed(6)),
      lng: isInvalid ? undefined : Number((loc.lng + ((idx % 4) - 1.5) * 0.0014).toFixed(6)),
      geocodeStatus: isInvalid ? 'needs_review' : 'verified',
      isDemoData: true,
      address: {
        employeeId: empId,
        companyId: DEMO_COMPANY_ID,
        mobile: `+91 98765 ${String(10000 + idx * 137).slice(0, 5)}`,
        email: `${fn.toLowerCase()}.${ln.toLowerCase()}${idx + 1}@northstar-demo.example`,
        addressLine: `House ${12 + idx * 7}, ${loc.locality}, ${loc.city}`,
        city: loc.city,
        state: loc.state,
        pinCode: loc.pinCode,
      },
    };
  });

  const complaints: Complaint[] = [
    {
      id: 'cmp-1',
      companyId: DEMO_COMPANY_ID,
      employeeId: 'emp-15',
      employeeName: employees[14].name,
      type: 'address_correction',
      summary: 'Moved to Tower B in Sunny Enclave East; request pin update before next night roster.',
      proposedAddress: 'Flat 402, Tower B, Sunny Enclave East, Kharar 140301',
      status: 'open',
      createdByUid: 'demo-emp',
      createdAt: now,
    },
    {
      id: 'cmp-2',
      companyId: DEMO_COMPANY_ID,
      employeeId: 'emp-21',
      employeeName: employees[20].name,
      type: 'route_feedback',
      summary: 'Morning pickup near VIP Road intersection prefers 100m forward stop due to one-way barrier.',
      status: 'in_review',
      createdByUid: 'demo-emp',
      createdAt: now,
    },
  ];

  const notifications: AppNotification[] = [
    {
      id: 'ntf-1',
      companyId: DEMO_COMPANY_ID,
      title: 'Demo dataset loaded',
      message: '28 sample Tricity employees (Mohali, Chandigarh, Zirakpur, Panchkula, Kharar, Sunny Enclave) are ready for routing tests.',
      category: 'system',
      read: false,
      createdAt: now,
    },
    {
      id: 'ntf-2',
      companyId: DEMO_COMPANY_ID,
      title: '1 employee address needs review',
      message: `${employees[27].employeeCode} (${employees[27].name}) is missing GPS coordinates and will be flagged as unassigned until geocoded.`,
      category: 'roster',
      read: false,
      createdAt: now,
    },
  ];

  const auditLogs: AuditLog[] = [
    {
      id: 'aud-1',
      companyId: DEMO_COMPANY_ID,
      actorEmail: 'sajan@purplehires.com',
      action: 'workspace.initialized',
      target: 'Northstar Tech Systems (Demo)',
      details: `Initialized Tricity pilot sample workspace on ${today}.`,
      createdAt: now,
    },
  ];

  const supportRequests: SupportRequest[] = [
    {
      id: 'sup-1',
      companyId: 'demo-meridian-bpo',
      companyName: 'Meridian Business Ops (Demo)',
      subject: 'Request dedicated OR-Tools worker capacity for 9 PM shift peak',
      priority: 'high',
      status: 'open',
      createdAt: now,
    },
  ];

  return {
    companies,
    offices,
    shifts,
    vendors,
    drivers,
    vehicles,
    employees,
    complaints,
    notifications,
    auditLogs,
    supportRequests,
  };
}

export function generate100SampleEmployees(
  companyId: string,
  officeId: string,
  shiftId: string
): EmployeeFull[] {
  const list: EmployeeFull[] = [];
  for (let i = 0; i < 100; i++) {
    const loc = TRICITY_LOCALITIES[i % TRICITY_LOCALITIES.length];
    const fn = FIRST_NAMES[(i * 7 + 3) % FIRST_NAMES.length];
    const ln = LAST_NAMES[(i * 5 + 1) % LAST_NAMES.length];
    const id = `emp-bulk-${Date.now()}-${i + 1}`;
    const employeeCode = `BLK-${String(2001 + i)}`;
    const invalidCoord = i === 19 || i === 57 || i === 88;
    const jitterLat = (((i * 37) % 100) / 100 - 0.5) * 0.008;
    const jitterLng = (((i * 53) % 100) / 100 - 0.5) * 0.008;
    list.push({
      id,
      companyId,
      employeeCode,
      name: `${fn} ${ln}`,
      officeId,
      shiftId,
      serviceType: 'both',
      status: 'active',
      city: loc.city,
      locality: loc.locality,
      lat: invalidCoord ? undefined : Number((loc.lat + jitterLat).toFixed(6)),
      lng: invalidCoord ? undefined : Number((loc.lng + jitterLng).toFixed(6)),
      geocodeStatus: invalidCoord ? 'invalid' : 'verified',
      isDemoData: true,
      address: {
        employeeId: id,
        companyId,
        mobile: `+91 98100 ${String(20000 + i * 71).slice(0, 5)}`,
        email: `${fn.toLowerCase()}.${ln.toLowerCase()}.b${i + 1}@northstar-demo.example`,
        addressLine: `Plot ${10 + i * 3}, ${loc.locality}, ${loc.city}`,
        city: loc.city,
        state: loc.state,
        pinCode: loc.pinCode,
      },
    });
  }
  return list;
}
