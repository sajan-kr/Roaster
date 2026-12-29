import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AppNotification,
  AuditLog,
  CabRoute,
  Company,
  Complaint,
  DocumentUploadRecord,
  Driver,
  EmployeeAddressHistory,
  EmployeeFull,
  ExtractedEmployeeDraft,
  Office,
  Roster,
  Shift,
  Vehicle,
  Vendor,
} from '../src/lib/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '..', '.smartcab_data');
const DB_PATH = process.env.SMARTCAB_DB_PATH || path.join(DATA_DIR, 'smartcab.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

function runSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS companies (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      owner_uid TEXT NOT NULL DEFAULT 'local-admin',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','pending','suspended')),
      plan_id TEXT NOT NULL DEFAULT 'growth',
      contact_person TEXT NOT NULL DEFAULT '',
      contact_number TEXT NOT NULL DEFAULT '',
      contact_email TEXT NOT NULL DEFAULT '',
      country TEXT NOT NULL DEFAULT 'India',
      state TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      optimizations_used INTEGER NOT NULL DEFAULT 0,
      settings_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS offices (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      address TEXT NOT NULL,
      building_name TEXT NOT NULL DEFAULT '',
      unit_floor_tower TEXT NOT NULL DEFAULT '',
      sector_locality TEXT NOT NULL DEFAULT '',
      district TEXT NOT NULL DEFAULT '',
      country TEXT NOT NULL DEFAULT 'India',
      state TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL,
      pin_code TEXT NOT NULL DEFAULT '',
      pin_code_status TEXT NOT NULL DEFAULT 'missing',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'needs_review',
      verification_provider TEXT NOT NULL DEFAULT '',
      verified_display_name TEXT NOT NULL DEFAULT '',
      verified_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_offices_company ON offices(company_id);

    CREATE TABLE IF NOT EXISTS users (
      uid TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('super_admin','company_admin','vendor','driver','employee')),
      company_id TEXT REFERENCES companies(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shifts (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'custom' CHECK (type IN ('morning','evening','night','general','custom')),
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      reporting_time TEXT NOT NULL,
      crosses_midnight INTEGER NOT NULL DEFAULT 0,
      pickup_window_minutes INTEGER NOT NULL DEFAULT 60,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_shifts_company ON shifts(company_id);

    CREATE TABLE IF NOT EXISTS vendors (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      contact_person TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_vendors_company ON vendors(company_id);

    CREATE TABLE IF NOT EXISTS drivers (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      license_status TEXT NOT NULL DEFAULT 'verified' CHECK (license_status IN ('verified','pending','expired')),
      vendor_id TEXT NOT NULL DEFAULT '',
      assigned_vehicle_id TEXT,
      available INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_drivers_company ON drivers(company_id);

    CREATE TABLE IF NOT EXISTS vehicles (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      vehicle_number TEXT NOT NULL,
      vehicle_type TEXT NOT NULL,
      capacity INTEGER NOT NULL CHECK (capacity >= 1 AND capacity <= 60),
      vendor_id TEXT NOT NULL DEFAULT '',
      assigned_driver_id TEXT,
      available INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','maintenance','inactive')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_vehicles_company ON vehicles(company_id);

    CREATE TABLE IF NOT EXISTS employees (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      employee_code TEXT NOT NULL,
      full_name TEXT NOT NULL,
      mobile TEXT NOT NULL DEFAULT '',
      alternate_mobile TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address_line TEXT NOT NULL DEFAULT '',
      house_number TEXT NOT NULL DEFAULT '',
      street TEXT NOT NULL DEFAULT '',
      sector TEXT NOT NULL DEFAULT '',
      locality TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL,
      district TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT '',
      pin_code TEXT NOT NULL DEFAULT '',
      lat REAL,
      lng REAL,
      geocode_status TEXT NOT NULL DEFAULT 'pending' CHECK (geocode_status IN ('verified','needs_review','invalid','pending')),
      office_id TEXT NOT NULL DEFAULT '',
      shift_id TEXT NOT NULL DEFAULT '',
      service_type TEXT NOT NULL DEFAULT 'both' CHECK (service_type IN ('pickup','drop','both')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
      preferred_pickup_window TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(company_id, employee_code)
    );
    CREATE INDEX IF NOT EXISTS idx_employees_company ON employees(company_id);
    CREATE INDEX IF NOT EXISTS idx_employees_shift ON employees(company_id, shift_id);
    CREATE INDEX IF NOT EXISTS idx_employees_office ON employees(company_id, office_id);

    CREATE TABLE IF NOT EXISTS upload_sessions (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      created_by TEXT NOT NULL DEFAULT 'admin',
      consent_confirmed INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_upload_sessions_company ON upload_sessions(company_id);

    CREATE TABLE IF NOT EXISTS uploaded_files (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      upload_session_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('image','document','spreadsheet')),
      file_size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL DEFAULT '',
      private_path TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('processing','completed','partial','failed')),
      extracted_count INTEGER NOT NULL DEFAULT 0,
      verified_count INTEGER NOT NULL DEFAULT 0,
      rejected_count INTEGER NOT NULL DEFAULT 0,
      pages_detected INTEGER NOT NULL DEFAULT 1,
      retention_policy TEXT NOT NULL DEFAULT '30d',
      error_message TEXT,
      uploaded_by TEXT NOT NULL DEFAULT 'admin',
      uploaded_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_uploaded_files_company ON uploaded_files(company_id);

    CREATE TABLE IF NOT EXISTS ocr_extraction_records (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      upload_id TEXT NOT NULL REFERENCES uploaded_files(id) ON DELETE CASCADE,
      page_number INTEGER NOT NULL DEFAULT 1,
      raw_json TEXT NOT NULL,
      confidence TEXT NOT NULL DEFAULT 'medium',
      validation_status TEXT NOT NULL DEFAULT 'needs_review',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ocr_records_upload ON ocr_extraction_records(upload_id);

    CREATE TABLE IF NOT EXISTS verified_employee_records (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      source_file_name TEXT NOT NULL DEFAULT '',
      verified_by TEXT NOT NULL DEFAULT 'admin',
      verified_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_verified_emp_company ON verified_employee_records(company_id);

    CREATE TABLE IF NOT EXISTS roster_drafts (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      office_id TEXT NOT NULL DEFAULT '',
      shift_id TEXT NOT NULL DEFAULT '',
      roster_date TEXT NOT NULL DEFAULT '',
      trip_type TEXT NOT NULL DEFAULT 'pickup' CHECK (trip_type IN ('pickup','drop')),
      max_ride_min INTEGER NOT NULL DEFAULT 60,
      current_step INTEGER NOT NULL DEFAULT 1,
      drafts_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_roster_drafts_company ON roster_drafts(company_id);

    CREATE TABLE IF NOT EXISTS route_generation_jobs (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      office_id TEXT NOT NULL,
      shift_id TEXT NOT NULL,
      roster_date TEXT NOT NULL,
      trip_type TEXT NOT NULL,
      employee_count INTEGER NOT NULL DEFAULT 0,
      vehicle_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL CHECK (status IN ('pending','running','completed','failed')),
      routing_provider TEXT NOT NULL DEFAULT '',
      solver_engine TEXT NOT NULL DEFAULT '',
      roster_id TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_route_jobs_company ON route_generation_jobs(company_id);

    CREATE TABLE IF NOT EXISTS rosters (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      office_id TEXT NOT NULL,
      office_name TEXT NOT NULL,
      shift_id TEXT NOT NULL,
      shift_name TEXT NOT NULL,
      shift_crosses_midnight INTEGER NOT NULL DEFAULT 0,
      roster_date TEXT NOT NULL,
      trip_type TEXT NOT NULL CHECK (trip_type IN ('pickup','drop')),
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','locked')),
      routing_provider TEXT NOT NULL,
      solver_engine TEXT NOT NULL,
      total_employees INTEGER NOT NULL DEFAULT 0,
      assigned_employees INTEGER NOT NULL DEFAULT 0,
      total_distance_km REAL NOT NULL DEFAULT 0,
      total_duration_min REAL NOT NULL DEFAULT 0,
      unassigned_json TEXT NOT NULL DEFAULT '[]',
      constraints_json TEXT NOT NULL DEFAULT '{}',
      weights_json TEXT NOT NULL DEFAULT '{}',
      approved_by TEXT,
      locked_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rosters_company ON rosters(company_id);

    CREATE TABLE IF NOT EXISTS cab_routes (
      id TEXT PRIMARY KEY,
      roster_id TEXT NOT NULL REFERENCES rosters(id) ON DELETE CASCADE,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      route_label TEXT NOT NULL,
      color TEXT NOT NULL,
      vehicle_id TEXT NOT NULL,
      vehicle_number TEXT NOT NULL,
      vehicle_type TEXT NOT NULL,
      capacity INTEGER NOT NULL,
      vendor_id TEXT NOT NULL,
      vendor_name TEXT NOT NULL,
      driver_id TEXT NOT NULL,
      driver_name TEXT NOT NULL,
      driver_phone TEXT NOT NULL,
      office_id TEXT NOT NULL,
      office_name TEXT NOT NULL,
      trip_type TEXT NOT NULL,
      total_distance_km REAL NOT NULL,
      total_duration_min REAL NOT NULL,
      office_arrival_time TEXT NOT NULL,
      office_arrival_date TEXT NOT NULL,
      utilization_percent INTEGER NOT NULL,
      trip_status TEXT NOT NULL DEFAULT 'scheduled',
      geometry_json TEXT NOT NULL DEFAULT '[]',
      geometry_source TEXT NOT NULL DEFAULT 'osrm',
      sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_cab_routes_roster ON cab_routes(roster_id);

    CREATE TABLE IF NOT EXISTS route_stops (
      id TEXT PRIMARY KEY,
      route_id TEXT NOT NULL REFERENCES cab_routes(id) ON DELETE CASCADE,
      roster_id TEXT NOT NULL REFERENCES rosters(id) ON DELETE CASCADE,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      sequence INTEGER NOT NULL,
      employee_id TEXT NOT NULL,
      employee_code TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      locality TEXT NOT NULL,
      city TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      eta_time TEXT NOT NULL,
      eta_date TEXT NOT NULL,
      leg_distance_km REAL NOT NULL,
      leg_duration_min REAL NOT NULL,
      cumulative_ride_min REAL NOT NULL,
      direct_duration_min REAL NOT NULL,
      detour_ratio REAL NOT NULL,
      pickup_status TEXT NOT NULL DEFAULT 'pending',
      mobile_masked TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_route_stops_route ON route_stops(route_id);

    CREATE TABLE IF NOT EXISTS complaints (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      employee_id TEXT,
      employee_name TEXT,
      type TEXT NOT NULL,
      summary TEXT NOT NULL,
      proposed_address TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      created_by_uid TEXT NOT NULL,
      resolution_note TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL,
      read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT NOT NULL,
      details TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_company ON audit_logs(company_id);

    CREATE TABLE IF NOT EXISTS employee_address_history (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
      employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      old_address TEXT NOT NULL DEFAULT '',
      new_address TEXT NOT NULL DEFAULT '',
      old_city TEXT NOT NULL DEFAULT '',
      new_city TEXT NOT NULL DEFAULT '',
      old_pin_code TEXT NOT NULL DEFAULT '',
      new_pin_code TEXT NOT NULL DEFAULT '',
      old_lat REAL,
      old_lng REAL,
      old_verification_status TEXT NOT NULL DEFAULT '',
      changed_by TEXT NOT NULL DEFAULT 'admin',
      reason TEXT NOT NULL DEFAULT '',
      changed_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_emp_addr_hist_emp ON employee_address_history(company_id, employee_id);
  `);
}

function seedInitialCompanyIfEmpty() {
  const row = db.prepare('SELECT COUNT(*) as cnt FROM companies').get() as { cnt: number };
  if (row.cnt > 0) return;

  const now = new Date().toISOString();
  const companyId = 'canary-yellow-logistics';

  db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare(`
      INSERT INTO companies (
        id, name, owner_uid, status, plan_id, contact_person, contact_number, contact_email,
        country, state, city, optimizations_used, settings_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      companyId,
      'Canary Yellow Logistics',
      'system-initial',
      'active',
      'growth',
      '',
      '',
      '',
      'India',
      'Punjab',
      'Mohali',
      0,
      JSON.stringify({
        maxRideDurationMin: 60,
        maxDetourRatio: 1.8,
        defaultPickupWindowMin: 60,
        routingProvider: 'osrm',
        emailNotificationsEnabled: false,
        whatsappNotificationsEnabled: false,
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        language: 'en',
        femaleFirstDropPolicy: true,
      }),
      now,
      now
    );

    db.prepare(`
      INSERT INTO offices (
        id, company_id, name, address, building_name, unit_floor_tower, sector_locality, district,
        country, state, city, pin_code, pin_code_status, lat, lng,
        verification_status, verification_provider, verified_display_name, verified_at, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'off-mohali-hq',
      companyId,
      'Canary Yellow Logistics Private Limited – Mohali Office',
      'Unit A-203, 2nd Floor, Tower A, Bestech Business Towers, Plot No. 1, Sector 66, SAS Nagar, Mohali, Punjab 160062, India.',
      'Bestech Business Towers, Plot No. 1',
      'Unit A-203, 2nd Floor, Tower A',
      'Sector 66',
      'SAS Nagar (Mohali)',
      'India',
      'Punjab',
      'Mohali',
      '160062',
      'verified',
      30.675883,
      76.740344,
      'verified',
      'photon_osm_indiapost',
      'Bestech Business Tower, Sector 66 A, Mohali, Punjab, 160062, India',
      now,
      now,
      now
    );

    db.prepare(`
      INSERT INTO shifts (id, company_id, name, type, start_time, end_time, reporting_time, crosses_midnight, pickup_window_minutes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('shift-cyl-1', companyId, 'Shift 1', 'night', '17:30', '02:30', '17:15', 1, 60, now);

    db.prepare(`
      INSERT INTO shifts (id, company_id, name, type, start_time, end_time, reporting_time, crosses_midnight, pickup_window_minutes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run('shift-cyl-2', companyId, 'Shift 2', 'night', '18:30', '03:30', '18:15', 1, 60, now);

    db.prepare(`
      INSERT INTO audit_logs (id, company_id, actor_email, action, target, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      `aud-init-${Date.now()}`,
      companyId,
      'system',
      'workspace.initialized',
      'Canary Yellow Logistics',
      'Created initial company record with Canary Yellow Logistics – Mohali Office and overnight shifts (Shift 1: 5:30 PM – 2:30 AM, Shift 2: 6:30 PM – 3:30 AM, Asia/Kolkata).',
      now
    );

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

function ensureColumn(table: string, column: string, definition: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function runMigrations() {
  ensureColumn('offices', 'building_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('offices', 'unit_floor_tower', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('offices', 'sector_locality', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('offices', 'district', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('offices', 'pin_code_status', "TEXT NOT NULL DEFAULT 'missing'");
  ensureColumn('offices', 'verification_status', "TEXT NOT NULL DEFAULT 'needs_review'");
  ensureColumn('offices', 'verification_provider', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('offices', 'verified_display_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('offices', 'verified_at', 'TEXT');

  ensureColumn('employees', 'pin_code_status', "TEXT NOT NULL DEFAULT 'missing'");
  ensureColumn('employees', 'verification_status', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('employees', 'verification_reason', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('employees', 'verification_confidence', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('employees', 'geocode_precision', "TEXT NOT NULL DEFAULT 'unknown'");
  ensureColumn('employees', 'verification_provider', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('employees', 'verified_display_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('employees', 'verified_at', 'TEXT');
  ensureColumn('employees', 'building_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('employees', 'pickup_time', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('employees', 'drop_time', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('employees', 'gender', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('companies', 'cin', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('employees', 'drop_priority', "TEXT NOT NULL DEFAULT 'auto'");
  ensureColumn('employees', 'department', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('employees', 'special_instructions', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('employees', 'deleted_at', 'TEXT');

  ensureColumn('vehicles', 'vehicle_model', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('vehicles', 'includes_driver_in_capacity', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('vehicles', 'driver_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('vehicles', 'driver_mobile', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('vehicles', 'assigned_shift_id', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('cab_routes', 'route_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('cab_routes', 'recommended_cab_type', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('cab_routes', 'recommended_cab_capacity', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('cab_routes', 'cab_assignment_mode', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('employees', 'office_distance_km', 'REAL');
  ensureColumn('employees', 'office_duration_min', 'REAL');
  ensureColumn('employees', 'office_distance_provider', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('employees', 'office_distance_updated_at', 'TEXT');

  ensureColumn('route_stops', 'direct_distance_km', 'REAL');
  ensureColumn('route_stops', 'extra_detour_km', 'REAL');
  ensureColumn('route_stops', 'extra_detour_min', 'REAL');

  ensureColumn('rosters', 'version_number', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('rosters', 'roster_number', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('rosters', 'routing_mode', "TEXT NOT NULL DEFAULT 'gps'");
  ensureColumn('rosters', 'cab_capacity_mode', "TEXT NOT NULL DEFAULT 'auto'");
  ensureColumn('rosters', 'female_first_policy', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('rosters', 'policy_summary_json', "TEXT NOT NULL DEFAULT '{}'");

  ensureColumn('cab_routes', 'routing_mode', "TEXT NOT NULL DEFAULT 'gps'");
  ensureColumn('cab_routes', 'zone_label', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('cab_routes', 'optimized_stop_ids_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('cab_routes', 'is_manual_order', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('cab_routes', 'sequence_method', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('cab_routes', 'female_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('cab_routes', 'male_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('cab_routes', 'unspecified_gender_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('cab_routes', 'female_first_applied', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('cab_routes', 'has_policy_violation', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('cab_routes', 'final_drop_employee_name', "TEXT NOT NULL DEFAULT ''");

  // Safely migrate route_stops so lat/lng are nullable (provisional address-based routes never store fake coords!)
  const stopCols = db.prepare('PRAGMA table_info(route_stops)').all() as { name: string; notnull: number }[];
  const latCol = stopCols.find((c) => c.name === 'lat');
  if (latCol && latCol.notnull === 1) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        CREATE TABLE route_stops_new (
          id TEXT PRIMARY KEY,
          route_id TEXT NOT NULL REFERENCES cab_routes(id) ON DELETE CASCADE,
          roster_id TEXT NOT NULL REFERENCES rosters(id) ON DELETE CASCADE,
          company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
          sequence INTEGER NOT NULL,
          employee_id TEXT NOT NULL,
          employee_code TEXT NOT NULL,
          employee_name TEXT NOT NULL,
          locality TEXT NOT NULL,
          city TEXT NOT NULL,
          lat REAL,
          lng REAL,
          eta_time TEXT NOT NULL,
          eta_date TEXT NOT NULL,
          leg_distance_km REAL NOT NULL,
          leg_duration_min REAL NOT NULL,
          cumulative_ride_min REAL NOT NULL,
          direct_distance_km REAL,
          direct_duration_min REAL NOT NULL,
          extra_detour_km REAL,
          extra_detour_min REAL,
          detour_ratio REAL NOT NULL,
          pickup_status TEXT NOT NULL DEFAULT 'pending',
          mobile_masked TEXT,
          original_address TEXT NOT NULL DEFAULT '',
          phone TEXT NOT NULL DEFAULT '',
          locality_group TEXT NOT NULL DEFAULT '',
          location_source TEXT NOT NULL DEFAULT 'exact_gps'
        );
        INSERT INTO route_stops_new (
          id, route_id, roster_id, company_id, sequence, employee_id, employee_code, employee_name,
          locality, city, lat, lng, eta_time, eta_date, leg_distance_km, leg_duration_min,
          cumulative_ride_min, direct_distance_km, direct_duration_min, extra_detour_km, extra_detour_min,
          detour_ratio, pickup_status, mobile_masked
        ) SELECT
          id, route_id, roster_id, company_id, sequence, employee_id, employee_code, employee_name,
          locality, city, lat, lng, eta_time, eta_date, leg_distance_km, leg_duration_min,
          cumulative_ride_min, direct_distance_km, direct_duration_min, extra_detour_km, extra_detour_min,
          detour_ratio, pickup_status, mobile_masked
        FROM route_stops;
        DROP TABLE route_stops;
        ALTER TABLE route_stops_new RENAME TO route_stops;
        CREATE INDEX IF NOT EXISTS idx_route_stops_route ON route_stops(route_id);
      `);
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  ensureColumn('route_stops', 'original_address', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('route_stops', 'phone', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('route_stops', 'locality_group', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('route_stops', 'location_source', "TEXT NOT NULL DEFAULT 'exact_gps'");
  ensureColumn('route_stops', 'gender', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('route_stops', 'drop_priority', "TEXT NOT NULL DEFAULT 'unspecified'");
  ensureColumn('route_stops', 'needs_gender_review', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('route_stops', 'is_last_drop', 'INTEGER NOT NULL DEFAULT 0');

  // Ensure Canary Yellow Logistics carries exact legal name, CIN, default female-first policy,
  // and official Bestech Business Towers Plot No. 1 Sector 66 Mohali office address.
  const cyl = db
    .prepare("SELECT id, name, cin, settings_json FROM companies WHERE id = 'canary-yellow-logistics'")
    .get() as { id: string; name: string; cin?: string; settings_json?: string } | undefined;
  if (cyl) {
    let settingsObj: Record<string, unknown> = {};
    try {
      settingsObj = JSON.parse(String(cyl.settings_json || '{}'));
    } catch {
      settingsObj = {};
    }
    const needsPolicyDefault = settingsObj.femaleFirstDropPolicy === undefined;
    const needsNameUpdate = cyl.name === 'Canary Yellow Logistics';
    const needsCinUpdate = !String(cyl.cin || '').trim();
    if (needsPolicyDefault || needsNameUpdate || needsCinUpdate) {
      if (needsPolicyDefault) settingsObj.femaleFirstDropPolicy = true;
      if (!settingsObj.timezone) settingsObj.timezone = 'Asia/Kolkata';
      db.prepare('UPDATE companies SET name = ?, cin = ?, settings_json = ?, updated_at = ? WHERE id = ?').run(
        needsNameUpdate ? 'Canary Yellow Logistics Private Limited' : cyl.name,
        needsCinUpdate ? 'U52293DL2023PTC414387' : String(cyl.cin),
        JSON.stringify(settingsObj),
        new Date().toISOString(),
        'canary-yellow-logistics'
      );
    }
  }

  // Upgrade the default Canary Yellow office row ONLY if it still carries an earlier default address (never overwrite custom admin edits)
  const existingHq = db
    .prepare("SELECT id, name, address FROM offices WHERE id = 'off-mohali-hq' AND company_id = 'canary-yellow-logistics'")
    .get() as { id: string; name: string; address: string } | undefined;

  if (
    existingHq &&
    (existingHq.name === 'Mohali HQ' ||
      existingHq.address.startsWith('Unit-203') ||
      existingHq.address.startsWith('Unit 203, 2nd Floor, Tower A, Bestech Business Towers, Sector 66,'))
  ) {
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE offices SET
        name = ?,
        address = ?,
        building_name = ?,
        unit_floor_tower = ?,
        sector_locality = ?,
        district = ?,
        country = 'India',
        state = 'Punjab',
        city = 'Mohali',
        pin_code = '160062',
        pin_code_status = 'verified',
        lat = 30.675883,
        lng = 76.740344,
        verification_status = 'verified',
        verification_provider = 'photon_osm_indiapost',
        verified_display_name = ?,
        verified_at = ?,
        updated_at = ?
      WHERE id = 'off-mohali-hq' AND company_id = 'canary-yellow-logistics'
    `).run(
      'Canary Yellow Logistics Private Limited – Mohali Office',
      'Unit A-203, 2nd Floor, Tower A, Bestech Business Towers, Plot No. 1, Sector 66, SAS Nagar, Mohali, Punjab 160062, India.',
      'Bestech Business Towers, Plot No. 1',
      'Unit A-203, 2nd Floor, Tower A',
      'Sector 66',
      'SAS Nagar (Mohali)',
      'Bestech Business Tower, Sector 66 A, Mohali, Punjab, 160062, India',
      now,
      now
    );
  }
}

runSchema();
runMigrations();
seedInitialCompanyIfEmpty();

// --- Row Mappers ---
function mapCompany(r: Record<string, unknown>): Company {
  let settings: Company['settings'];
  try {
    settings = JSON.parse(String(r.settings_json || '{}'));
  } catch {
    settings = undefined;
  }
  return {
    id: String(r.id),
    name: String(r.name),
    cin: String(r.cin || ''),
    ownerUid: String(r.owner_uid),
    status: r.status as Company['status'],
    planId: String(r.plan_id),
    contactPerson: String(r.contact_person || ''),
    contactNumber: String(r.contact_number || ''),
    contactEmail: String(r.contact_email || ''),
    country: String(r.country || 'India'),
    state: String(r.state || ''),
    city: String(r.city || ''),
    optimizationsUsed: Number(r.optimizations_used || 0),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    settings: {
      maxRideDurationMin: 60,
      maxDetourRatio: 1.8,
      defaultPickupWindowMin: 60,
      routingProvider: 'osrm',
      emailNotificationsEnabled: false,
      whatsappNotificationsEnabled: false,
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      language: 'en',
      femaleFirstDropPolicy: true,
      ...(settings || {}),
    },
  };
}

function mapOffice(r: Record<string, unknown>): Office {
  return {
    id: String(r.id),
    companyId: String(r.company_id),
    name: String(r.name),
    address: String(r.address),
    buildingName: String(r.building_name || ''),
    unitFloorTower: String(r.unit_floor_tower || ''),
    sectorLocality: String(r.sector_locality || ''),
    district: String(r.district || ''),
    country: String(r.country || 'India'),
    state: String(r.state || ''),
    city: String(r.city),
    pinCode: String(r.pin_code || ''),
    pinCodeStatus: (r.pin_code_status as Office['pinCodeStatus']) || (r.pin_code ? 'verified' : 'missing'),
    lat: Number(r.lat),
    lng: Number(r.lng),
    verificationStatus: (r.verification_status as Office['verificationStatus']) || 'needs_review',
    verificationProvider: String(r.verification_provider || ''),
    verifiedDisplayName: String(r.verified_display_name || ''),
    verifiedAt: r.verified_at ? String(r.verified_at) : undefined,
  };
}

function mapShift(r: Record<string, unknown>): Shift {
  return {
    id: String(r.id),
    companyId: String(r.company_id),
    name: String(r.name),
    type: r.type as Shift['type'],
    startTime: String(r.start_time),
    endTime: String(r.end_time),
    reportingTime: String(r.reporting_time),
    crossesMidnight: Boolean(r.crosses_midnight),
    pickupWindowMinutes: Number(r.pickup_window_minutes || 60),
  };
}

function mapVendor(r: Record<string, unknown>): Vendor {
  return {
    id: String(r.id),
    companyId: String(r.company_id),
    name: String(r.name),
    contactPerson: String(r.contact_person || ''),
    phone: String(r.phone || ''),
    email: String(r.email || ''),
    status: r.status as Vendor['status'],
  };
}

function mapDriver(r: Record<string, unknown>): Driver {
  return {
    id: String(r.id),
    companyId: String(r.company_id),
    name: String(r.name),
    phone: String(r.phone || ''),
    licenseStatus: r.license_status as Driver['licenseStatus'],
    vendorId: String(r.vendor_id || ''),
    assignedVehicleId: r.assigned_vehicle_id ? String(r.assigned_vehicle_id) : undefined,
    available: Boolean(r.available),
    status: r.status as Driver['status'],
  };
}

function mapVehicle(r: Record<string, unknown>): Vehicle {
  return {
    id: String(r.id),
    companyId: String(r.company_id),
    vehicleNumber: String(r.vehicle_number),
    vehicleModel: String(r.vehicle_model || ''),
    vehicleType: String(r.vehicle_type),
    capacity: Number(r.capacity),
    includesDriverInCapacity: Boolean(r.includes_driver_in_capacity),
    vendorId: String(r.vendor_id || ''),
    assignedDriverId: r.assigned_driver_id ? String(r.assigned_driver_id) : undefined,
    driverName: String(r.driver_name || ''),
    driverMobile: String(r.driver_mobile || ''),
    assignedShiftId: String(r.assigned_shift_id || ''),
    available: Boolean(r.available),
    status: r.status as Vehicle['status'],
  };
}

function mapEmployee(r: Record<string, unknown>): EmployeeFull {
  const id = String(r.id);
  const companyId = String(r.company_id);
  const city = String(r.city || '');
  return {
    id,
    companyId,
    employeeCode: String(r.employee_code),
    name: String(r.full_name),
    officeId: String(r.office_id || ''),
    shiftId: String(r.shift_id || ''),
    serviceType: r.service_type as EmployeeFull['serviceType'],
    status: r.status as EmployeeFull['status'],
    city,
    locality: String(r.locality || r.address_line || ''),
    lat: r.lat === null || r.lat === undefined ? undefined : Number(r.lat),
    lng: r.lng === null || r.lng === undefined ? undefined : Number(r.lng),
    geocodeStatus: r.geocode_status as EmployeeFull['geocodeStatus'],
    verificationStatus: (
      r.verification_status
        ? String(r.verification_status)
        : r.geocode_status === 'verified'
        ? 'auto_verified'
        : r.geocode_status === 'invalid'
        ? 'failed'
        : 'needs_review'
    ) as EmployeeFull['verificationStatus'],
    verificationReason: String(r.verification_reason || ''),
    verificationConfidence: (r.verification_confidence ? String(r.verification_confidence) : undefined) as EmployeeFull['verificationConfidence'],
    geocodePrecision: (String(r.geocode_precision || 'unknown') as EmployeeFull['geocodePrecision']),
    pinCodeStatus: (r.pin_code_status as EmployeeFull['pinCodeStatus']) || (r.pin_code ? 'verified' : 'missing'),
    verificationProvider: String(r.verification_provider || ''),
    verifiedDisplayName: String(r.verified_display_name || ''),
    verifiedAt: r.verified_at ? String(r.verified_at) : undefined,
    officeDistanceKm: r.office_distance_km === null || r.office_distance_km === undefined ? undefined : Number(r.office_distance_km),
    officeDurationMin: r.office_duration_min === null || r.office_duration_min === undefined ? undefined : Number(r.office_duration_min),
    officeDistanceProvider: r.office_distance_provider ? String(r.office_distance_provider) : undefined,
    officeDistanceUpdatedAt: r.office_distance_updated_at ? String(r.office_distance_updated_at) : undefined,
    preferredPickupWindow: r.preferred_pickup_window ? String(r.preferred_pickup_window) : undefined,
    pickupTime: String(r.pickup_time || ''),
    dropTime: String(r.drop_time || ''),
    gender: (String(r.gender || '') as EmployeeFull['gender']),
    dropPriority: (String(r.drop_priority || 'auto') as EmployeeFull['dropPriority']),
    department: String(r.department || ''),
    specialInstructions: String(r.special_instructions || ''),
    deletedAt: r.deleted_at ? String(r.deleted_at) : undefined,
    isDeleted: Boolean(r.deleted_at),
    address: {
      employeeId: id,
      companyId,
      mobile: String(r.mobile || ''),
      alternateMobile: String(r.alternate_mobile || ''),
      email: String(r.email || ''),
      addressLine: String(r.address_line || ''),
      houseNumber: String(r.house_number || ''),
      buildingName: String(r.building_name || ''),
      street: String(r.street || ''),
      sector: String(r.sector || ''),
      district: String(r.district || ''),
      city,
      state: String(r.state || ''),
      pinCode: String(r.pin_code || ''),
    },
  };
}

function mapRosterWithRoutes(r: Record<string, unknown>): Roster {
  const rosterId = String(r.id);
  const routeRows = db
    .prepare('SELECT * FROM cab_routes WHERE roster_id = ? ORDER BY sort_order ASC, id ASC')
    .all(rosterId) as Record<string, unknown>[];

  const routes: CabRoute[] = routeRows.map((rt) => {
    const routeId = String(rt.id);
    const stopRows = db
      .prepare('SELECT * FROM route_stops WHERE route_id = ? ORDER BY sequence ASC')
      .all(routeId) as Record<string, unknown>[];

    let geometry: [number, number][] = [];
    try {
      geometry = JSON.parse(String(rt.geometry_json || '[]'));
    } catch {
      geometry = [];
    }

    return {
      id: routeId,
      routeLabel: String(rt.route_label),
      routeName: rt.route_name ? String(rt.route_name) : undefined,
      zoneLabel: rt.zone_label ? String(rt.zone_label) : undefined,
      routingMode: (rt.routing_mode ? String(rt.routing_mode) : 'gps') as CabRoute['routingMode'],
      color: String(rt.color),
      vehicleId: String(rt.vehicle_id),
      vehicleNumber: String(rt.vehicle_number),
      vehicleType: String(rt.vehicle_type),
      capacity: Number(rt.capacity),
      recommendedCabType: rt.recommended_cab_type ? (String(rt.recommended_cab_type) as CabRoute['recommendedCabType']) : undefined,
      recommendedCabCapacity: Number(rt.recommended_cab_capacity) > 0 ? Number(rt.recommended_cab_capacity) : undefined,
      cabAssignmentMode: rt.cab_assignment_mode ? (String(rt.cab_assignment_mode) as CabRoute['cabAssignmentMode']) : undefined,
      vendorId: String(rt.vendor_id),
      vendorName: String(rt.vendor_name),
      driverId: String(rt.driver_id),
      driverName: String(rt.driver_name),
      driverPhone: String(rt.driver_phone),
      officeId: String(rt.office_id),
      officeName: String(rt.office_name),
      tripType: rt.trip_type as CabRoute['tripType'],
      stops: stopRows.map((s) => ({
        sequence: Number(s.sequence),
        employeeId: String(s.employee_id),
        employeeCode: String(s.employee_code),
        employeeName: String(s.employee_name),
        gender: (String(s.gender || '') as CabRoute['stops'][0]['gender']),
        dropPriority: (String(s.drop_priority || 'unspecified') as CabRoute['stops'][0]['dropPriority']),
        needsGenderReview: Boolean(s.needs_gender_review),
        isLastDrop: Boolean(s.is_last_drop),
        locality: String(s.locality),
        originalAddress: s.original_address ? String(s.original_address) : undefined,
        phone: s.phone ? String(s.phone) : undefined,
        localityGroup: s.locality_group ? String(s.locality_group) : undefined,
        locationSource: (s.location_source ? String(s.location_source) : (s.lat !== null && s.lng !== null ? 'exact_gps' : 'address_estimate')) as CabRoute['stops'][0]['locationSource'],
        city: String(s.city),
        lat: s.lat === null || s.lat === undefined ? null : Number(s.lat),
        lng: s.lng === null || s.lng === undefined ? null : Number(s.lng),
        etaTime: String(s.eta_time),
        etaDate: String(s.eta_date),
        legDistanceKm: Number(s.leg_distance_km),
        legDurationMin: Number(s.leg_duration_min),
        cumulativeRideMin: Number(s.cumulative_ride_min),
        directDistanceKm: s.direct_distance_km === null || s.direct_distance_km === undefined ? undefined : Number(s.direct_distance_km),
        directDurationMin: Number(s.direct_duration_min),
        extraDetourKm: s.extra_detour_km === null || s.extra_detour_km === undefined ? undefined : Number(s.extra_detour_km),
        extraDetourMin: s.extra_detour_min === null || s.extra_detour_min === undefined ? undefined : Number(s.extra_detour_min),
        detourRatio: Number(s.detour_ratio),
        pickupStatus: s.pickup_status as CabRoute['stops'][0]['pickupStatus'],
        mobileMasked: s.mobile_masked ? String(s.mobile_masked) : undefined,
      })),
      totalDistanceKm: Number(rt.total_distance_km),
      totalDurationMin: Number(rt.total_duration_min),
      officeArrivalTime: String(rt.office_arrival_time),
      officeArrivalDate: String(rt.office_arrival_date),
      utilizationPercent: Number(rt.utilization_percent),
      tripStatus: rt.trip_status as CabRoute['tripStatus'],
      geometry,
      geometrySource: rt.geometry_source as CabRoute['geometrySource'],
      optimizedStopIds: (() => {
        try {
          const parsed = JSON.parse(String(rt.optimized_stop_ids_json || '[]'));
          return Array.isArray(parsed) && parsed.length > 0 ? parsed.map(String) : undefined;
        } catch {
          return undefined;
        }
      })(),
      isManualOrder: Boolean(rt.is_manual_order),
      sequenceMethod: rt.sequence_method ? (String(rt.sequence_method) as CabRoute['sequenceMethod']) : undefined,
      femaleCount: Number(rt.female_count || 0),
      maleCount: Number(rt.male_count || 0),
      unspecifiedGenderCount: Number(rt.unspecified_gender_count || 0),
      femaleFirstApplied: Boolean(rt.female_first_applied),
      hasPolicyViolation: Boolean(rt.has_policy_violation),
      finalDropEmployeeName: rt.final_drop_employee_name ? String(rt.final_drop_employee_name) : undefined,
    };
  });

  let policySummary: Roster['policySummary'];
  try {
    const parsedPs = JSON.parse(String(r.policy_summary_json || '{}'));
    if (parsedPs && typeof parsedPs === 'object' && 'femaleFirstEnabled' in parsedPs) {
      policySummary = parsedPs as Roster['policySummary'];
    }
  } catch {
    policySummary = undefined;
  }

  return {
    id: rosterId,
    rosterNumber: r.roster_number ? String(r.roster_number) : undefined,
    routingMode: (r.routing_mode ? String(r.routing_mode) : 'gps') as Roster['routingMode'],
    cabSelectionMode: (r.cab_capacity_mode ? String(r.cab_capacity_mode) : 'auto') as Roster['cabSelectionMode'],
    femaleFirstPolicy: r.female_first_policy === undefined || r.female_first_policy === null ? true : Boolean(r.female_first_policy),
    policySummary,
    companyId: String(r.company_id),
    officeId: String(r.office_id),
    officeName: String(r.office_name),
    shiftId: String(r.shift_id),
    shiftName: String(r.shift_name),
    shiftCrossesMidnight: Boolean(r.shift_crosses_midnight),
    rosterDate: String(r.roster_date),
    tripType: r.trip_type as Roster['tripType'],
    status: r.status as Roster['status'],
    routingProvider: String(r.routing_provider),
    solverEngine: String(r.solver_engine),
    totalEmployees: Number(r.total_employees),
    assignedEmployees: Number(r.assigned_employees),
    totalDistanceKm: Number(r.total_distance_km),
    totalDurationMin: Number(r.total_duration_min),
    routes,
    unassigned: JSON.parse(String(r.unassigned_json || '[]')),
    constraints: JSON.parse(String(r.constraints_json || '{}')),
    weights: JSON.parse(String(r.weights_json || '{}')),
    approvedBy: r.approved_by ? String(r.approved_by) : undefined,
    lockedAt: r.locked_at ? String(r.locked_at) : undefined,
    versionNumber: Number(r.version_number) > 0 ? Number(r.version_number) : 1,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

// --- Query / Mutation Helpers ---
export function logAudit(companyId: string, actorEmail: string, action: string, target: string, details?: string) {
  try {
    db.prepare(`
      INSERT INTO audit_logs (id, company_id, actor_email, action, target, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(`aud-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`, companyId, actorEmail || 'admin', action, target, details || '', new Date().toISOString());
  } catch {
    // Non-fatal audit logging
  }
}

export function listCompanies(): Company[] {
  const rows = db.prepare('SELECT * FROM companies ORDER BY created_at ASC').all() as Record<string, unknown>[];
  return rows.map(mapCompany);
}

export function getCompany(id: string): Company | null {
  const row = db.prepare('SELECT * FROM companies WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? mapCompany(row) : null;
}

export function createCompany(input: {
  id?: string;
  name: string;
  ownerUid?: string;
  contactPerson?: string;
  contactNumber?: string;
  contactEmail?: string;
  country?: string;
  state?: string;
  city?: string;
  planId?: string;
  status?: Company['status'];
  settings?: Company['settings'];
}): Company {
  const now = new Date().toISOString();
  const slug = input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'company';
  const id = input.id || `cmp-${slug}-${crypto.randomBytes(3).toString('hex')}`;
  const settings = input.settings || {
    maxRideDurationMin: 60,
    maxDetourRatio: 1.8,
    defaultPickupWindowMin: 60,
    routingProvider: 'osrm' as const,
    emailNotificationsEnabled: false,
    whatsappNotificationsEnabled: false,
    currency: 'INR',
    timezone: 'Asia/Kolkata',
    language: 'en' as const,
  };

  db.prepare(`
    INSERT INTO companies (
      id, name, owner_uid, status, plan_id, contact_person, contact_number, contact_email,
      country, state, city, optimizations_used, settings_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
  `).run(
    id,
    input.name.trim(),
    input.ownerUid || 'local-admin',
    input.status || 'active',
    input.planId || 'growth',
    (input.contactPerson || '').trim(),
    (input.contactNumber || '').trim(),
    (input.contactEmail || '').trim(),
    (input.country || 'India').trim(),
    (input.state || '').trim(),
    (input.city || '').trim(),
    JSON.stringify(settings),
    now,
    now
  );
  logAudit(id, 'admin', 'company.created', input.name.trim(), `${input.city || ''}, ${input.country || 'India'}`);
  return getCompany(id)!;
}

export function updateCompany(id: string, patch: Partial<Company>): Company | null {
  const existing = getCompany(id);
  if (!existing) return null;
  const now = new Date().toISOString();
  const next: Company = {
    ...existing,
    ...patch,
    settings: {
      maxRideDurationMin: patch.settings?.maxRideDurationMin ?? existing.settings?.maxRideDurationMin ?? 90,
      maxDetourRatio: patch.settings?.maxDetourRatio ?? existing.settings?.maxDetourRatio ?? 1.8,
      defaultPickupWindowMin: patch.settings?.defaultPickupWindowMin ?? existing.settings?.defaultPickupWindowMin ?? 30,
      routingProvider: patch.settings?.routingProvider ?? existing.settings?.routingProvider ?? 'osrm',
      emailNotificationsEnabled: patch.settings?.emailNotificationsEnabled ?? existing.settings?.emailNotificationsEnabled ?? true,
      whatsappNotificationsEnabled: patch.settings?.whatsappNotificationsEnabled ?? existing.settings?.whatsappNotificationsEnabled ?? false,
      currency: patch.settings?.currency ?? existing.settings?.currency ?? 'INR',
      timezone: patch.settings?.timezone ?? existing.settings?.timezone ?? 'Asia/Kolkata',
      language: patch.settings?.language ?? existing.settings?.language,
      femaleFirstDropPolicy: patch.settings?.femaleFirstDropPolicy ?? existing.settings?.femaleFirstDropPolicy ?? true,
      defaultCabPreference: patch.settings?.defaultCabPreference ?? existing.settings?.defaultCabPreference ?? 'auto',
    },
    id: existing.id,
    updatedAt: now,
  };
  db.prepare(`
    UPDATE companies SET
      name = ?, cin = ?, status = ?, plan_id = ?, contact_person = ?, contact_number = ?, contact_email = ?,
      country = ?, state = ?, city = ?, settings_json = ?, updated_at = ?
    WHERE id = ?
  `).run(
    next.name,
    next.cin || '',
    next.status,
    next.planId,
    next.contactPerson || '',
    next.contactNumber || '',
    next.contactEmail || '',
    next.country || 'India',
    next.state || '',
    next.city || '',
    JSON.stringify(next.settings || {}),
    now,
    id
  );
  logAudit(id, 'admin', 'company.updated', next.name);
  return getCompany(id);
}

export function getCompanyWorkspace(companyId: string) {
  const company = getCompany(companyId);
  if (!company) return null;
  const offices = (db.prepare('SELECT * FROM offices WHERE company_id = ? ORDER BY created_at ASC').all(companyId) as Record<string, unknown>[]).map(mapOffice);
  const shifts = (db.prepare('SELECT * FROM shifts WHERE company_id = ? ORDER BY created_at ASC').all(companyId) as Record<string, unknown>[]).map(mapShift);
  const vendors = (db.prepare('SELECT * FROM vendors WHERE company_id = ? ORDER BY created_at ASC').all(companyId) as Record<string, unknown>[]).map(mapVendor);
  const drivers = (db.prepare('SELECT * FROM drivers WHERE company_id = ? ORDER BY created_at ASC').all(companyId) as Record<string, unknown>[]).map(mapDriver);
  const vehicles = (db.prepare('SELECT * FROM vehicles WHERE company_id = ? ORDER BY created_at ASC').all(companyId) as Record<string, unknown>[]).map(mapVehicle);
  const allEmpRows = db.prepare('SELECT * FROM employees WHERE company_id = ? ORDER BY created_at DESC').all(companyId) as Record<string, unknown>[];
  const employees = allEmpRows.filter((e) => !e.deleted_at).map(mapEmployee);
  const deletedEmployees = allEmpRows.filter((e) => Boolean(e.deleted_at)).map(mapEmployee);
  const rosterRows = db.prepare('SELECT * FROM rosters WHERE company_id = ? ORDER BY created_at DESC LIMIT 50').all(companyId) as Record<string, unknown>[];
  const rosters = rosterRows.map(mapRosterWithRoutes);
  const complaints = (db.prepare('SELECT * FROM complaints WHERE company_id = ? ORDER BY created_at DESC LIMIT 100').all(companyId) as Record<string, unknown>[]).map(
    (c): Complaint => ({
      id: String(c.id),
      companyId: String(c.company_id),
      employeeId: c.employee_id ? String(c.employee_id) : undefined,
      employeeName: c.employee_name ? String(c.employee_name) : undefined,
      type: c.type as Complaint['type'],
      summary: String(c.summary),
      proposedAddress: c.proposed_address ? String(c.proposed_address) : undefined,
      status: c.status as Complaint['status'],
      createdByUid: String(c.created_by_uid),
      createdAt: String(c.created_at),
      resolutionNote: c.resolution_note ? String(c.resolution_note) : undefined,
    })
  );
  const notifications = (db.prepare('SELECT * FROM notifications WHERE company_id = ? ORDER BY created_at DESC LIMIT 100').all(companyId) as Record<string, unknown>[]).map(
    (n): AppNotification => ({
      id: String(n.id),
      companyId: String(n.company_id),
      title: String(n.title),
      message: String(n.message),
      category: n.category as AppNotification['category'],
      read: Boolean(n.read),
      createdAt: String(n.created_at),
    })
  );
  const auditLogs = (db.prepare('SELECT * FROM audit_logs WHERE company_id = ? ORDER BY created_at DESC LIMIT 200').all(companyId) as Record<string, unknown>[]).map(
    (a): AuditLog => ({
      id: String(a.id),
      companyId: String(a.company_id),
      actorEmail: String(a.actor_email),
      action: String(a.action),
      target: String(a.target),
      details: a.details ? String(a.details) : undefined,
      createdAt: String(a.created_at),
    })
  );
  const documentUploads = (db.prepare('SELECT * FROM uploaded_files WHERE company_id = ? ORDER BY uploaded_at DESC LIMIT 100').all(companyId) as Record<string, unknown>[]).map(
    (u): DocumentUploadRecord => ({
      id: String(u.id),
      companyId: String(u.company_id),
      fileName: String(u.file_name),
      fileSizeBytes: Number(u.file_size_bytes),
      mimeType: String(u.mime_type),
      mode: u.mode as DocumentUploadRecord['mode'],
      uploadedAt: String(u.uploaded_at),
      uploadedBy: String(u.uploaded_by),
      status: u.status as DocumentUploadRecord['status'],
      extractedCount: Number(u.extracted_count),
      verifiedCount: Number(u.verified_count),
      rejectedCount: Number(u.rejected_count),
      retentionPolicy: u.retention_policy as DocumentUploadRecord['retentionPolicy'],
      errorMessage: u.error_message ? String(u.error_message) : undefined,
      pagesDetected: Number(u.pages_detected || 1),
    })
  );

  return {
    company,
    offices,
    shifts,
    vendors,
    drivers,
    vehicles,
    employees,
    deletedEmployees,
    rosters,
    complaints,
    notifications,
    auditLogs,
    documentUploads,
  };
}

export function upsertOfficeDb(companyId: string, office: Office): Office {
  const now = new Date().toISOString();
  const id = office.id || `off-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const exists = db.prepare('SELECT id FROM offices WHERE id = ? AND company_id = ?').get(id, companyId);
  const pinCode = (office.pinCode || '').trim();
  const pinCodeStatus = office.pinCodeStatus || (pinCode.length === 6 ? 'verified' : 'verification_required');
  const verificationStatus = office.verificationStatus || 'needs_review';
  const verifiedAt = verificationStatus === 'verified' ? (office.verifiedAt || now) : office.verifiedAt || null;

  if (exists) {
    db.prepare(`
      UPDATE offices SET
        name = ?, address = ?, building_name = ?, unit_floor_tower = ?, sector_locality = ?, district = ?,
        country = ?, state = ?, city = ?, pin_code = ?, pin_code_status = ?, lat = ?, lng = ?,
        verification_status = ?, verification_provider = ?, verified_display_name = ?, verified_at = ?, updated_at = ?
      WHERE id = ? AND company_id = ?
    `).run(
      office.name.trim(),
      office.address.trim(),
      (office.buildingName || '').trim(),
      (office.unitFloorTower || '').trim(),
      (office.sectorLocality || '').trim(),
      (office.district || '').trim(),
      (office.country || 'India').trim(),
      (office.state || '').trim(),
      office.city.trim(),
      pinCode,
      pinCodeStatus,
      Number(office.lat),
      Number(office.lng),
      verificationStatus,
      (office.verificationProvider || '').trim(),
      (office.verifiedDisplayName || '').trim(),
      verifiedAt,
      now,
      id,
      companyId
    );
  } else {
    db.prepare(`
      INSERT INTO offices (
        id, company_id, name, address, building_name, unit_floor_tower, sector_locality, district,
        country, state, city, pin_code, pin_code_status, lat, lng,
        verification_status, verification_provider, verified_display_name, verified_at, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      companyId,
      office.name.trim(),
      office.address.trim(),
      (office.buildingName || '').trim(),
      (office.unitFloorTower || '').trim(),
      (office.sectorLocality || '').trim(),
      (office.district || '').trim(),
      (office.country || 'India').trim(),
      (office.state || '').trim(),
      office.city.trim(),
      pinCode,
      pinCodeStatus,
      Number(office.lat),
      Number(office.lng),
      verificationStatus,
      (office.verificationProvider || '').trim(),
      (office.verifiedDisplayName || '').trim(),
      verifiedAt,
      now,
      now
    );
  }
  logAudit(companyId, 'admin', 'office.saved', office.name.trim(), `${verificationStatus} · ${pinCode || 'PIN pending'}`);
  const row = db.prepare('SELECT * FROM offices WHERE id = ? AND company_id = ?').get(id, companyId) as Record<string, unknown>;
  return mapOffice(row);
}

export function deleteOfficeDb(companyId: string, officeId: string): boolean {
  const info = db.prepare('DELETE FROM offices WHERE id = ? AND company_id = ?').run(officeId, companyId);
  return info.changes > 0;
}

export function upsertShiftDb(companyId: string, shift: Shift): Shift {
  const now = new Date().toISOString();
  const id = shift.id || `shift-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const exists = db.prepare('SELECT id FROM shifts WHERE id = ? AND company_id = ?').get(id, companyId);
  if (exists) {
    db.prepare(`
      UPDATE shifts SET name = ?, type = ?, start_time = ?, end_time = ?, reporting_time = ?, crosses_midnight = ?, pickup_window_minutes = ?
      WHERE id = ? AND company_id = ?
    `).run(shift.name.trim(), shift.type, shift.startTime, shift.endTime, shift.reportingTime, shift.crossesMidnight ? 1 : 0, Number(shift.pickupWindowMinutes || 60), id, companyId);
  } else {
    db.prepare(`
      INSERT INTO shifts (id, company_id, name, type, start_time, end_time, reporting_time, crosses_midnight, pickup_window_minutes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, companyId, shift.name.trim(), shift.type, shift.startTime, shift.endTime, shift.reportingTime, shift.crossesMidnight ? 1 : 0, Number(shift.pickupWindowMinutes || 60), now);
  }
  logAudit(companyId, 'admin', 'shift.saved', shift.name.trim(), shift.crossesMidnight ? 'Overnight (+1 day)' : 'Same day');
  return mapShift(db.prepare('SELECT * FROM shifts WHERE id = ?').get(id) as Record<string, unknown>);
}

export function deleteShiftDb(companyId: string, shiftId: string): boolean {
  return db.prepare('DELETE FROM shifts WHERE id = ? AND company_id = ?').run(shiftId, companyId).changes > 0;
}

export function upsertVendorDb(companyId: string, v: Vendor): Vendor {
  const now = new Date().toISOString();
  const id = v.id || `vnd-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const exists = db.prepare('SELECT id FROM vendors WHERE id = ? AND company_id = ?').get(id, companyId);
  if (exists) {
    db.prepare('UPDATE vendors SET name=?, contact_person=?, phone=?, email=?, status=? WHERE id=? AND company_id=?')
      .run(v.name.trim(), v.contactPerson.trim(), v.phone.trim(), v.email.trim(), v.status, id, companyId);
  } else {
    db.prepare('INSERT INTO vendors (id, company_id, name, contact_person, phone, email, status, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(id, companyId, v.name.trim(), v.contactPerson.trim(), v.phone.trim(), v.email.trim(), v.status || 'active', now);
  }
  logAudit(companyId, 'admin', 'vendor.saved', v.name.trim());
  return mapVendor(db.prepare('SELECT * FROM vendors WHERE id = ?').get(id) as Record<string, unknown>);
}

export function deleteVendorDb(companyId: string, id: string): boolean {
  return db.prepare('DELETE FROM vendors WHERE id = ? AND company_id = ?').run(id, companyId).changes > 0;
}

export function upsertDriverDb(companyId: string, d: Driver): Driver {
  const now = new Date().toISOString();
  const id = d.id || `drv-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const exists = db.prepare('SELECT id FROM drivers WHERE id = ? AND company_id = ?').get(id, companyId);
  if (exists) {
    db.prepare('UPDATE drivers SET name=?, phone=?, license_status=?, vendor_id=?, assigned_vehicle_id=?, available=?, status=? WHERE id=? AND company_id=?')
      .run(d.name.trim(), d.phone.trim(), d.licenseStatus, d.vendorId || '', d.assignedVehicleId || null, d.available ? 1 : 0, d.status || 'active', id, companyId);
  } else {
    db.prepare('INSERT INTO drivers (id, company_id, name, phone, license_status, vendor_id, assigned_vehicle_id, available, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id, companyId, d.name.trim(), d.phone.trim(), d.licenseStatus || 'verified', d.vendorId || '', d.assignedVehicleId || null, d.available ? 1 : 0, d.status || 'active', now);
  }
  logAudit(companyId, 'admin', 'driver.saved', d.name.trim());
  return mapDriver(db.prepare('SELECT * FROM drivers WHERE id = ?').get(id) as Record<string, unknown>);
}

export function deleteDriverDb(companyId: string, id: string): boolean {
  return db.prepare('DELETE FROM drivers WHERE id = ? AND company_id = ?').run(id, companyId).changes > 0;
}

export function upsertVehicleDb(companyId: string, v: Vehicle): Vehicle {
  const now = new Date().toISOString();
  const id = v.id || `veh-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const exists = db.prepare('SELECT id FROM vehicles WHERE id = ? AND company_id = ?').get(id, companyId);
  const cap = Math.max(1, Math.min(60, Number(v.capacity) || 4));
  const includesDriver = v.includesDriverInCapacity ? 1 : 0;
  if (exists) {
    db.prepare(`
      UPDATE vehicles SET
        vehicle_number=?, vehicle_model=?, vehicle_type=?, capacity=?, includes_driver_in_capacity=?,
        vendor_id=?, assigned_driver_id=?, driver_name=?, driver_mobile=?, assigned_shift_id=?,
        available=?, status=?
      WHERE id=? AND company_id=?
    `).run(
      v.vehicleNumber.trim().toUpperCase(),
      (v.vehicleModel || '').trim(),
      v.vehicleType.trim(),
      cap,
      includesDriver,
      v.vendorId || '',
      v.assignedDriverId || null,
      (v.driverName || '').trim(),
      (v.driverMobile || '').trim(),
      (v.assignedShiftId || '').trim(),
      v.available ? 1 : 0,
      v.status || 'active',
      id,
      companyId
    );
  } else {
    db.prepare(`
      INSERT INTO vehicles (
        id, company_id, vehicle_number, vehicle_model, vehicle_type, capacity, includes_driver_in_capacity,
        vendor_id, assigned_driver_id, driver_name, driver_mobile, assigned_shift_id,
        available, status, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(
      id,
      companyId,
      v.vehicleNumber.trim().toUpperCase(),
      (v.vehicleModel || '').trim(),
      v.vehicleType.trim(),
      cap,
      includesDriver,
      v.vendorId || '',
      v.assignedDriverId || null,
      (v.driverName || '').trim(),
      (v.driverMobile || '').trim(),
      (v.assignedShiftId || '').trim(),
      v.available ? 1 : 0,
      v.status || 'active',
      now
    );
  }
  logAudit(companyId, 'admin', 'vehicle.saved', v.vehicleNumber.trim().toUpperCase(), `${v.vehicleType} · ${cap} seats`);
  return mapVehicle(db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as Record<string, unknown>);
}

export function deleteVehicleDb(companyId: string, id: string): boolean {
  return db.prepare('DELETE FROM vehicles WHERE id = ? AND company_id = ?').run(id, companyId).changes > 0;
}

export function upsertEmployeeDb(
  companyId: string,
  emp: EmployeeFull,
  actorEmail = 'admin'
): { ok: true; employee: EmployeeFull; addressChanged?: boolean } | { ok: false; error: string } {
  const name = (emp.name || '').trim();
  const city = (emp.city || emp.address?.city || '').trim();
  const providedCode = (emp.employeeCode || '').trim();
  const isInternalCode = !providedCode || /^(AUTO|IDP|PENDING)-[A-Z0-9]+$/i.test(providedCode);
  const code = isInternalCode
    ? `AUTO-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
    : providedCode;
  if (!name) return { ok: false, error: 'Employee full name is required.' };

  const now = new Date().toISOString();
  const id = emp.id && !emp.id.startsWith('temp-') ? emp.id : `emp-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const hasCoords = typeof emp.lat === 'number' && typeof emp.lng === 'number' && Number.isFinite(emp.lat) && Number.isFinite(emp.lng) && !(emp.lat === 0 && emp.lng === 0);
  const newAddressLine = (emp.address?.addressLine || emp.locality || '').trim();
  const pinCode = (emp.address?.pinCode || '').trim();

  let verificationStatus = emp.verificationStatus
    ? emp.verificationStatus
    : hasCoords
    ? emp.geocodeStatus === 'needs_review'
      ? 'needs_review'
      : 'needs_review' // Never silently auto-verify unsaved manual coordinates
    : emp.geocodeStatus === 'invalid'
    ? 'failed'
    : 'needs_review';
  let verificationReason = (emp.verificationReason || '').trim();
  let verificationConfidence = (emp.verificationConfidence || '').trim();
  let geocodePrecision = (emp.geocodePrecision || (verificationStatus === 'manually_verified' ? 'manual_pin' : 'unknown')).trim();
  let nextLat: number | null = hasCoords ? Number(emp.lat) : null;
  let nextLng: number | null = hasCoords ? Number(emp.lng) : null;
  let addressChanged = false;

  try {
    const existingById = db.prepare('SELECT * FROM employees WHERE id = ? AND company_id = ?').get(id, companyId) as Record<string, unknown> | undefined;
    if (existingById) {
      const oldAddr = String(existingById.address_line || '').trim();
      const oldCity = String(existingById.city || '').trim();
      const oldPin = String(existingById.pin_code || '').trim();
      const oldSector = String(existingById.sector || '').trim();
      const oldHouse = String(existingById.house_number || '').trim();
      const oldBuilding = String(existingById.building_name || '').trim();
      const oldLat = typeof existingById.lat === 'number' ? existingById.lat : null;
      const oldLng = typeof existingById.lng === 'number' ? existingById.lng : null;
      const oldStatus = String(existingById.verification_status || existingById.geocode_status || 'needs_review');

      const normCmp = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      addressChanged =
        normCmp(oldAddr) !== normCmp(newAddressLine) ||
        normCmp(oldCity) !== normCmp(city) ||
        normCmp(oldPin) !== normCmp(pinCode) ||
        normCmp(oldSector) !== normCmp((emp.address?.sector || '').trim()) ||
        normCmp(oldHouse) !== normCmp((emp.address?.houseNumber || '').trim()) ||
        normCmp(oldBuilding) !== normCmp((emp.address?.buildingName || '').trim());

      if (addressChanged) {
        db.prepare(`
          INSERT INTO employee_address_history (
            id, company_id, employee_id, old_address, new_address,
            old_city, new_city, old_pin_code, new_pin_code,
            old_lat, old_lng, old_verification_status, changed_by, reason, changed_at
          ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        `).run(
          `hist-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          companyId,
          id,
          oldAddr,
          newAddressLine,
          oldCity,
          city,
          oldPin,
          pinCode,
          oldLat,
          oldLng,
          oldStatus,
          actorEmail,
          'Address edited — previous verification preserved in history.',
          now
        );

        // Invalidate old verification if the user did NOT re-verify or re-pin during this save
        const coordsUnchanged =
          oldLat !== null && oldLng !== null && nextLat !== null && nextLng !== null
            ? Math.abs(oldLat - nextLat) < 1e-6 && Math.abs(oldLng - nextLng) < 1e-6
            : oldLat === nextLat && oldLng === nextLng;
        const freshManualPin = emp.verificationProvider === 'manual_map_pin' && !coordsUnchanged;
        const freshTimestamp = Boolean(emp.verifiedAt && emp.verifiedAt !== existingById.verified_at);
        if (!freshManualPin && !freshTimestamp) {
          verificationStatus = 'needs_review';
          verificationReason = 'Address changed — previous verification invalidated. Re-verify or confirm pin on map.';
          verificationConfidence = 'low';
          geocodePrecision = 'unknown';
          if (coordsUnchanged) {
            nextLat = null;
            nextLng = null;
          }
        }
      }

      const geoStatus =
        verificationStatus === 'auto_verified' ||
        verificationStatus === 'locality_verified' ||
        verificationStatus === 'manually_verified'
          ? 'verified'
          : verificationStatus === 'failed'
          ? 'invalid'
          : 'needs_review';
      const pinCodeStatus = emp.pinCodeStatus || (pinCode.length === 6 ? 'verified' : 'missing');
      const verifiedAt = geoStatus === 'verified' ? (emp.verifiedAt || now) : null;

      db.prepare(`
        UPDATE employees SET
          employee_code=?, full_name=?, mobile=?, alternate_mobile=?, email=?,
          address_line=?, house_number=?, building_name=?, street=?, sector=?, locality=?,
          city=?, district=?, state=?, pin_code=?, pin_code_status=?, lat=?, lng=?, geocode_status=?,
          verification_status=?, verification_reason=?, verification_confidence=?, geocode_precision=?,
          verification_provider=?, verified_display_name=?, verified_at=?,
          office_distance_km = CASE WHEN ? = 1 THEN NULL ELSE office_distance_km END,
          office_duration_min = CASE WHEN ? = 1 THEN NULL ELSE office_duration_min END,
          office_distance_provider = CASE WHEN ? = 1 THEN '' ELSE office_distance_provider END,
          office_distance_updated_at = CASE WHEN ? = 1 THEN NULL ELSE office_distance_updated_at END,
          office_id=?, shift_id=?, service_type=?, status=?,
          pickup_time=?, drop_time=?, gender=?, drop_priority=?, department=?, special_instructions=?,
          updated_at=?
        WHERE id=? AND company_id=?
      `).run(
        isInternalCode && String(existingById.employee_code || '')
          ? String(existingById.employee_code)
          : code,
        name,
        (emp.address?.mobile || '').trim(),
        (emp.address?.alternateMobile || '').trim(),
        (emp.address?.email || '').trim(),
        newAddressLine,
        (emp.address?.houseNumber || '').trim(),
        (emp.address?.buildingName || '').trim(),
        (emp.address?.street || '').trim(),
        (emp.address?.sector || '').trim(),
        (emp.locality || newAddressLine).trim(),
        city,
        (emp.address?.district || '').trim(),
        (emp.address?.state || '').trim(),
        pinCode,
        pinCodeStatus,
        nextLat,
        nextLng,
        geoStatus,
        verificationStatus,
        verificationReason,
        verificationConfidence,
        geocodePrecision,
        (emp.verificationProvider || '').trim(),
        (emp.verifiedDisplayName || '').trim(),
        verifiedAt,
        addressChanged ? 1 : 0,
        addressChanged ? 1 : 0,
        addressChanged ? 1 : 0,
        addressChanged ? 1 : 0,
        emp.officeId || '',
        emp.shiftId || '',
        emp.serviceType || 'both',
        emp.status || 'active',
        (emp.pickupTime || '').trim(),
        (emp.dropTime || '').trim(),
        (emp.gender || '').trim(),
        (emp.dropPriority || 'auto').trim(),
        (emp.department || '').trim(),
        (emp.specialInstructions || '').trim(),
        now,
        id,
        companyId
      );
    } else {
      if (!isInternalCode) {
        const dup = db
          .prepare('SELECT id FROM employees WHERE company_id = ? AND lower(employee_code) = lower(?) AND deleted_at IS NULL')
          .get(companyId, code) as { id: string } | undefined;
        if (dup) {
          return { ok: false, error: `Duplicate Employee ID "${code}" already exists in this company.` };
        }
      }
      const geoStatus =
        verificationStatus === 'auto_verified' ||
        verificationStatus === 'locality_verified' ||
        verificationStatus === 'manually_verified'
          ? 'verified'
          : verificationStatus === 'failed'
          ? 'invalid'
          : 'needs_review';
      const pinCodeStatus = emp.pinCodeStatus || (pinCode.length === 6 ? 'verified' : 'missing');
      const verifiedAt = geoStatus === 'verified' ? (emp.verifiedAt || now) : null;

      db.prepare(`
        INSERT INTO employees (
          id, company_id, employee_code, full_name, mobile, alternate_mobile, email,
          address_line, house_number, building_name, street, sector, locality, city, district, state, pin_code, pin_code_status,
          lat, lng, geocode_status, verification_status, verification_reason, verification_confidence, geocode_precision,
          verification_provider, verified_display_name, verified_at,
          office_id, shift_id, service_type, status,
          pickup_time, drop_time, gender, drop_priority, department, special_instructions,
          created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).run(
        id,
        companyId,
        code,
        name,
        (emp.address?.mobile || '').trim(),
        (emp.address?.alternateMobile || '').trim(),
        (emp.address?.email || '').trim(),
        newAddressLine,
        (emp.address?.houseNumber || '').trim(),
        (emp.address?.buildingName || '').trim(),
        (emp.address?.street || '').trim(),
        (emp.address?.sector || '').trim(),
        (emp.locality || newAddressLine).trim(),
        city,
        (emp.address?.district || '').trim(),
        (emp.address?.state || '').trim(),
        pinCode,
        pinCodeStatus,
        nextLat,
        nextLng,
        geoStatus,
        verificationStatus,
        verificationReason,
        verificationConfidence,
        geocodePrecision,
        (emp.verificationProvider || '').trim(),
        (emp.verifiedDisplayName || '').trim(),
        verifiedAt,
        emp.officeId || '',
        emp.shiftId || '',
        emp.serviceType || 'both',
        emp.status || 'active',
        (emp.pickupTime || '').trim(),
        (emp.dropTime || '').trim(),
        (emp.gender || '').trim(),
        (emp.dropPriority || 'auto').trim(),
        (emp.department || '').trim(),
        (emp.specialInstructions || '').trim(),
        now,
        now
      );
    }
    logAudit(companyId, actorEmail, addressChanged ? 'employee.address_changed' : 'employee.saved', code, `${name} · ${verificationStatus}`);
    const saved = db.prepare('SELECT * FROM employees WHERE id = ? AND company_id = ?').get(id, companyId) as Record<string, unknown>;
    return { ok: true, employee: mapEmployee(saved), addressChanged };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Database save failed.' };
  }
}

export function listEmployeesDb(companyId: string, includeDeleted = false): EmployeeFull[] {
  const sql = includeDeleted
    ? 'SELECT * FROM employees WHERE company_id = ? ORDER BY created_at DESC'
    : 'SELECT * FROM employees WHERE company_id = ? AND deleted_at IS NULL ORDER BY created_at DESC';
  return (db.prepare(sql).all(companyId) as Record<string, unknown>[]).map(mapEmployee);
}

export function getEmployeeAddressHistoryDb(companyId: string, employeeId: string): EmployeeAddressHistory[] {
  const rows = db
    .prepare('SELECT * FROM employee_address_history WHERE company_id = ? AND employee_id = ? ORDER BY changed_at DESC LIMIT 50')
    .all(companyId, employeeId) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    companyId: String(r.company_id),
    employeeId: String(r.employee_id),
    oldAddress: String(r.old_address || ''),
    newAddress: String(r.new_address || ''),
    oldCity: String(r.old_city || ''),
    newCity: String(r.new_city || ''),
    oldPinCode: String(r.old_pin_code || ''),
    newPinCode: String(r.new_pin_code || ''),
    oldLat: typeof r.old_lat === 'number' ? r.old_lat : undefined,
    oldLng: typeof r.old_lng === 'number' ? r.old_lng : undefined,
    oldVerificationStatus: String(r.old_verification_status || ''),
    changedBy: String(r.changed_by || 'admin'),
    changedAt: String(r.changed_at),
    reason: String(r.reason || ''),
  }));
}

export function updateEmployeeVerificationDb(
  companyId: string,
  employeeId: string,
  patch: {
    lat?: number | null;
    lng?: number | null;
    verificationStatus: NonNullable<EmployeeFull['verificationStatus']>;
    verificationReason?: string;
    verificationConfidence?: 'high' | 'medium' | 'low';
    geocodePrecision?: EmployeeFull['geocodePrecision'];
    pinCode?: string;
    pinCodeStatus?: EmployeeFull['pinCodeStatus'];
    verificationProvider?: string;
    verifiedDisplayName?: string;
  }
): EmployeeFull | null {
  const existing = db.prepare('SELECT * FROM employees WHERE id = ? AND company_id = ?').get(employeeId, companyId) as Record<string, unknown> | undefined;
  if (!existing) return null;
  const now = new Date().toISOString();
  const hasNewCoords = typeof patch.lat === 'number' && typeof patch.lng === 'number' && Number.isFinite(patch.lat) && Number.isFinite(patch.lng);
  const nextLat = patch.lat === null ? null : hasNewCoords ? Number(patch.lat) : (typeof existing.lat === 'number' ? existing.lat : null);
  const nextLng = patch.lng === null ? null : hasNewCoords ? Number(patch.lng) : (typeof existing.lng === 'number' ? existing.lng : null);
  const oldLat = typeof existing.lat === 'number' ? existing.lat : null;
  const oldLng = typeof existing.lng === 'number' ? existing.lng : null;
  const coordsChanged =
    (oldLat === null) !== (nextLat === null) ||
    (oldLng === null) !== (nextLng === null) ||
    (oldLat !== null && nextLat !== null && Math.abs(oldLat - nextLat) > 1e-6) ||
    (oldLng !== null && nextLng !== null && Math.abs(oldLng - nextLng) > 1e-6);

  const geoStatus =
    patch.verificationStatus === 'auto_verified' ||
    patch.verificationStatus === 'locality_verified' ||
    patch.verificationStatus === 'manually_verified'
      ? 'verified'
      : patch.verificationStatus === 'failed'
      ? 'invalid'
      : 'needs_review';
  const nextPin = patch.pinCode !== undefined && patch.pinCode.trim() ? patch.pinCode.trim() : String(existing.pin_code || '');
  const nextPinStatus = patch.pinCodeStatus || String(existing.pin_code_status || (nextPin.length === 6 ? 'verified' : 'missing'));
  const verifiedAt = geoStatus === 'verified' ? now : (existing.verified_at ? String(existing.verified_at) : null);
  const clearStaleDisplay = nextLat === null || nextLng === null;

  db.prepare(`
    UPDATE employees SET
      lat = ?,
      lng = ?,
      geocode_status = ?,
      verification_status = ?,
      verification_reason = ?,
      verification_confidence = ?,
      geocode_precision = ?,
      pin_code = ?,
      pin_code_status = ?,
      verification_provider = ?,
      verified_display_name = ?,
      verified_at = ?,
      office_distance_km = CASE WHEN ? = 1 THEN NULL ELSE office_distance_km END,
      office_duration_min = CASE WHEN ? = 1 THEN NULL ELSE office_duration_min END,
      office_distance_provider = CASE WHEN ? = 1 THEN '' ELSE office_distance_provider END,
      office_distance_updated_at = CASE WHEN ? = 1 THEN NULL ELSE office_distance_updated_at END,
      updated_at = ?
    WHERE id = ? AND company_id = ?
  `).run(
    nextLat,
    nextLng,
    geoStatus,
    patch.verificationStatus,
    (patch.verificationReason || '').trim(),
    patch.verificationConfidence || String(existing.verification_confidence || ''),
    patch.geocodePrecision || String(existing.geocode_precision || 'unknown'),
    nextPin,
    nextPinStatus,
    patch.verificationProvider !== undefined ? patch.verificationProvider : String(existing.verification_provider || ''),
    clearStaleDisplay ? (patch.verifiedDisplayName || '') : (patch.verifiedDisplayName !== undefined ? patch.verifiedDisplayName : String(existing.verified_display_name || '')),
    verifiedAt,
    coordsChanged ? 1 : 0,
    coordsChanged ? 1 : 0,
    coordsChanged ? 1 : 0,
    coordsChanged ? 1 : 0,
    now,
    employeeId,
    companyId
  );

  if (coordsChanged || String(existing.verification_status || '') !== patch.verificationStatus) {
    logAudit(
      companyId,
      patch.verificationProvider === 'manual_map_pin' || patch.verificationStatus === 'manually_verified' ? 'manual_pin' : 'geocoder',
      'employee.verification_updated',
      String(existing.full_name || employeeId),
      `${String(existing.verification_status || 'unknown')} -> ${patch.verificationStatus}${nextLat !== null && nextLng !== null ? ` (${nextLat.toFixed(5)}, ${nextLng.toFixed(5)})` : ' (coords cleared)'}`
    );
  }

  const updated = db.prepare('SELECT * FROM employees WHERE id = ? AND company_id = ?').get(employeeId, companyId) as Record<string, unknown>;
  return mapEmployee(updated);
}

export interface BulkSaveResult {
  saved: EmployeeFull[];
  savedIds: string[];
  failed: { tempId?: string; employeeCode: string; name: string; reason: string }[];
  duplicates: { tempId?: string; employeeCode: string; name: string; existingId: string; reason: string }[];
}

export function saveVerifiedEmployeesTransaction(
  companyId: string,
  officeId: string,
  shiftId: string,
  records: Array<{
    tempId?: string;
    employeeCode?: string;
    name: string;
    phone?: string;
    alternateMobile?: string;
    email?: string;
    addressLine: string;
    houseNumber?: string;
    street?: string;
    sector?: string;
    district?: string;
    city: string;
    state?: string;
    pinCode?: string;
    serviceType?: 'pickup' | 'drop' | 'both';
    lat?: number;
    lng?: number;
    verificationStatus?: EmployeeFull['verificationStatus'];
    verificationReason?: string;
    verificationConfidence?: 'high' | 'medium' | 'low';
    geocodePrecision?: EmployeeFull['geocodePrecision'];
    pinCodeStatus?: EmployeeFull['pinCodeStatus'];
    verificationProvider?: string;
    verifiedDisplayName?: string;
    sourceFileName?: string;
  }>,
  verifiedBy = 'admin',
  allowUpdateExisting = false
): BulkSaveResult {
  const company = getCompany(companyId);
  if (!company) {
    return {
      saved: [],
      savedIds: [],
      failed: records.map((r) => ({ tempId: r.tempId, employeeCode: r.employeeCode || '', name: r.name || '', reason: `Company "${companyId}" not found.` })),
      duplicates: [],
    };
  }
  const officeCheck = officeId ? db.prepare('SELECT id FROM offices WHERE id = ? AND company_id = ?').get(officeId, companyId) : null;
  if (officeId && !officeCheck) {
    return {
      saved: [],
      savedIds: [],
      failed: records.map((r) => ({ tempId: r.tempId, employeeCode: r.employeeCode || '', name: r.name || '', reason: 'Selected office does not belong to this company.' })),
      duplicates: [],
    };
  }

  const saved: EmployeeFull[] = [];
  const savedIds: string[] = [];
  const failed: BulkSaveResult['failed'] = [];
  const duplicates: BulkSaveResult['duplicates'] = [];
  const now = new Date().toISOString();

  // Track batch codes/phones to prevent intra-batch duplicates
  const existingCountRow = db.prepare('SELECT COUNT(*) as cnt FROM employees WHERE company_id = ?').get(companyId) as { cnt: number };
  let autoSeq = existingCountRow.cnt + 101;

  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const rec of records) {
      const name = (rec.name || '').trim();
      const addressLine = (rec.addressLine || '').trim();
      const city = (rec.city || '').trim();
      const mobile = (rec.phone || '').trim();
      let code = (rec.employeeCode || '').trim();

      if (!name) {
        failed.push({ tempId: rec.tempId, employeeCode: code, name: name || '(unnamed)', reason: 'Employee name is required.' });
        continue;
      }
      if (!addressLine) {
        failed.push({ tempId: rec.tempId, employeeCode: code, name, reason: 'Residential address is required.' });
        continue;
      }
      if (!city) {
        failed.push({ tempId: rec.tempId, employeeCode: code, name, reason: 'City is required.' });
        continue;
      }

      const rawCode = (rec.employeeCode || '').trim();
      const isPlaceholder = !rawCode || /^(IDP|PENDING)-[A-Z0-9]+$/i.test(rawCode);
      if (isPlaceholder) {
        let candidate = `AUTO-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        while (
          db
            .prepare('SELECT 1 FROM employees WHERE company_id = ? AND lower(employee_code) = lower(?)')
            .get(companyId, candidate)
        ) {
          candidate = `AUTO-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        }
        code = candidate;
        autoSeq++;
      }

      // Always check existing by submitted employee code (including AUTO-... codes) to prevent UNIQUE constraint 500 errors
      const existingByCode = !isPlaceholder
        ? (db
            .prepare('SELECT id, full_name FROM employees WHERE company_id = ? AND lower(employee_code) = lower(?)')
            .get(companyId, code) as { id: string; full_name: string } | undefined)
        : undefined;

      // Also check existing by exact name + address
      const existingByNameAddr = !existingByCode
        ? (db
            .prepare('SELECT id, employee_code FROM employees WHERE company_id = ? AND lower(full_name) = lower(?) AND lower(address_line) = lower(?)')
            .get(companyId, name, addressLine) as { id: string; employee_code: string } | undefined)
        : undefined;

      const hasCoords = typeof rec.lat === 'number' && typeof rec.lng === 'number' && Number.isFinite(rec.lat) && Number.isFinite(rec.lng) && !(rec.lat === 0 && rec.lng === 0);
      const verificationStatus: NonNullable<EmployeeFull['verificationStatus']> = rec.verificationStatus
        ? rec.verificationStatus
        : hasCoords
        ? 'auto_verified'
        : 'needs_review';
      const geoStatus =
        verificationStatus === 'auto_verified' ||
        verificationStatus === 'locality_verified' ||
        verificationStatus === 'manually_verified'
          ? 'verified'
          : verificationStatus === 'failed'
          ? 'invalid'
          : 'needs_review';

      if (existingByCode && !allowUpdateExisting) {
        // If re-saving exact same verified record, treat idempotently as duplicate notice (never insert twice!)
        duplicates.push({
          tempId: rec.tempId,
          employeeCode: code,
          name,
          existingId: existingByCode.id,
          reason: `Employee ID "${code}" already exists in the database (${existingByCode.full_name}).`,
        });
        continue;
      }

      if (existingByNameAddr && !allowUpdateExisting) {
        duplicates.push({
          tempId: rec.tempId,
          employeeCode: code,
          name,
          existingId: existingByNameAddr.id,
          reason: `Matches existing employee "${name}" at the same address (${existingByNameAddr.employee_code}).`,
        });
        continue;
      }

      const targetId = existingByCode?.id || `emp-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

      if (existingByCode && allowUpdateExisting) {
        db.prepare(`
          UPDATE employees SET
            full_name=?, mobile=?, alternate_mobile=?, email=?, address_line=?, house_number=?, street=?, sector=?,
            locality=?, city=?, district=?, state=?, pin_code=?, pin_code_status=?, lat=COALESCE(?, lat), lng=COALESCE(?, lng),
            geocode_status=?, verification_status=?, verification_reason=?, verification_confidence=?, geocode_precision=?,
            verification_provider=?, verified_display_name=?, verified_at=COALESCE(?, verified_at),
            office_id=?, shift_id=?, service_type=?, status='active', updated_at=?
          WHERE id=? AND company_id=?
        `).run(
          name,
          mobile,
          (rec.alternateMobile || '').trim(),
          (rec.email || '').trim(),
          addressLine,
          (rec.houseNumber || '').trim(),
          (rec.street || '').trim(),
          (rec.sector || '').trim(),
          addressLine,
          city,
          (rec.district || '').trim(),
          (rec.state || '').trim(),
          (rec.pinCode || '').trim(),
          rec.pinCodeStatus || ((rec.pinCode || '').trim().length === 6 ? 'verified' : 'missing'),
          hasCoords ? rec.lat! : null,
          hasCoords ? rec.lng! : null,
          geoStatus,
          verificationStatus,
          (rec.verificationReason || '').trim(),
          (rec.verificationConfidence || '').trim(),
          (rec.geocodePrecision || 'unknown').trim(),
          (rec.verificationProvider || '').trim(),
          (rec.verifiedDisplayName || '').trim(),
          geoStatus === 'verified' ? now : null,
          officeId || '',
          shiftId || '',
          rec.serviceType || 'both',
          now,
          targetId,
          companyId
        );
      } else {
        db.prepare(`
          INSERT INTO employees (
            id, company_id, employee_code, full_name, mobile, alternate_mobile, email,
            address_line, house_number, street, sector, locality, city, district, state, pin_code, pin_code_status,
            lat, lng, geocode_status, verification_status, verification_reason, verification_confidence, geocode_precision,
            verification_provider, verified_display_name, verified_at,
            office_id, shift_id, service_type, status, created_at, updated_at
          ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        `).run(
          targetId,
          companyId,
          code,
          name,
          mobile,
          (rec.alternateMobile || '').trim(),
          (rec.email || '').trim(),
          addressLine,
          (rec.houseNumber || '').trim(),
          (rec.street || '').trim(),
          (rec.sector || '').trim(),
          addressLine,
          city,
          (rec.district || '').trim(),
          (rec.state || '').trim(),
          (rec.pinCode || '').trim(),
          rec.pinCodeStatus || ((rec.pinCode || '').trim().length === 6 ? 'verified' : 'missing'),
          hasCoords ? rec.lat! : null,
          hasCoords ? rec.lng! : null,
          geoStatus,
          verificationStatus,
          (rec.verificationReason || '').trim(),
          (rec.verificationConfidence || '').trim(),
          (rec.geocodePrecision || 'unknown').trim(),
          (rec.verificationProvider || '').trim(),
          (rec.verifiedDisplayName || '').trim(),
          geoStatus === 'verified' ? now : null,
          officeId || '',
          shiftId || '',
          rec.serviceType || 'both',
          'active',
          now,
          now
        );
      }

      db.prepare(`
        INSERT INTO verified_employee_records (id, company_id, employee_id, source_file_name, verified_by, verified_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(`ver-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`, companyId, targetId, rec.sourceFileName || 'manual', verifiedBy, now);

      const savedRow = db.prepare('SELECT * FROM employees WHERE id = ?').get(targetId) as Record<string, unknown>;
      saved.push(mapEmployee(savedRow));
      savedIds.push(targetId);
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  logAudit(companyId, verifiedBy, 'employee.verified_bulk_save', `${saved.length} saved`, `${duplicates.length} duplicates, ${failed.length} failed`);
  return { saved, savedIds, failed, duplicates };
}

export function deleteEmployeeDb(companyId: string, id: string, actorEmail = 'admin'): { deleted: boolean; affectedRosters: string[] } {
  const now = new Date().toISOString();
  const res = db
    .prepare("UPDATE employees SET deleted_at = ?, status = 'inactive', updated_at = ? WHERE id = ? AND company_id = ? AND deleted_at IS NULL")
    .run(now, now, id, companyId);
  if (res.changes === 0) return { deleted: false, affectedRosters: [] };

  // Remove soft-deleted employee from any non-locked roster routes and update stop sequences & counts
  const affectedRosters: string[] = [];
  const activeRosters = db
    .prepare("SELECT * FROM rosters WHERE company_id = ? AND status != 'locked'")
    .all(companyId) as Record<string, unknown>[];

  for (const row of activeRosters) {
    const r = mapRosterWithRoutes(row);
    let touched = false;
    const nextRoutes = r.routes.map((rt) => {
      const remaining = rt.stops.filter((s) => s.employeeId !== id);
      if (remaining.length === rt.stops.length) return rt;
      touched = true;
      const reindexed = remaining.map((s, idx) => ({ ...s, sequence: idx + 1 }));
      return {
        ...rt,
        stops: reindexed,
        utilizationPercent: Math.round((reindexed.length / Math.max(1, rt.capacity)) * 100),
      };
    });
    if (touched) {
      const assigned = nextRoutes.reduce((sum, rt) => sum + rt.stops.length, 0);
      saveRosterDb({
        ...r,
        routes: nextRoutes.filter((rt) => rt.stops.length > 0),
        assignedEmployees: assigned,
        updatedAt: now,
      });
      affectedRosters.push(r.id);
    }
  }

  logAudit(companyId, actorEmail, 'employee.soft_deleted', id, affectedRosters.length > 0 ? `Removed from ${affectedRosters.length} active roster(s)` : undefined);
  return { deleted: true, affectedRosters };
}

export function restoreEmployeeDb(companyId: string, id: string, actorEmail = 'admin'): EmployeeFull | null {
  const now = new Date().toISOString();
  const res = db
    .prepare("UPDATE employees SET deleted_at = NULL, status = 'active', updated_at = ? WHERE id = ? AND company_id = ? AND deleted_at IS NOT NULL")
    .run(now, id, companyId);
  if (res.changes === 0) return null;
  logAudit(companyId, actorEmail, 'employee.restored', id);
  const row = db.prepare('SELECT * FROM employees WHERE id = ? AND company_id = ?').get(id, companyId) as Record<string, unknown>;
  return mapEmployee(row);
}

export function deleteRosterDb(companyId: string, rosterId: string, actorEmail = 'admin'): boolean {
  const existing = db
    .prepare('SELECT status FROM rosters WHERE id = ? AND company_id = ?')
    .get(rosterId, companyId) as { status?: string } | undefined;
  if (!existing) return false;
  if (existing.status === 'approved' || existing.status === 'locked') {
    throw new Error(`Cannot delete an ${existing.status} roster. Historical approved and locked rosters are preserved.`);
  }
  const res = db.prepare('DELETE FROM rosters WHERE id = ? AND company_id = ?').run(rosterId, companyId);
  if (res.changes > 0) logAudit(companyId, actorEmail, 'roster.deleted', rosterId);
  return res.changes > 0;
}

export function getNextRosterVersionDb(
  companyId: string,
  officeId: string,
  shiftId: string,
  rosterDate: string,
  tripType: 'pickup' | 'drop'
): number {
  const row = db
    .prepare(
      'SELECT COALESCE(MAX(version_number), 0) AS max_ver FROM rosters WHERE company_id = ? AND office_id = ? AND shift_id = ? AND roster_date = ? AND trip_type = ?'
    )
    .get(companyId, officeId, shiftId, rosterDate, tripType) as { max_ver?: number } | undefined;
  return Number(row?.max_ver || 0) + 1;
}

export function updateEmployeeOfficeDistancesDb(
  companyId: string,
  updates: Array<{ id: string; distanceKm: number; durationMin: number; provider: string }>
): number {
  if (updates.length === 0) return 0;
  const now = new Date().toISOString();
  let count = 0;
  db.exec('BEGIN IMMEDIATE;');
  try {
    const stmt = db.prepare(`
      UPDATE employees SET
        office_distance_km = ?,
        office_duration_min = ?,
        office_distance_provider = ?,
        office_distance_updated_at = ?,
        updated_at = ?
      WHERE id = ? AND company_id = ?
    `);
    for (const u of updates) {
      count += Number(stmt.run(u.distanceKm, u.durationMin, u.provider, now, now, u.id, companyId).changes);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  return count;
}

export function bulkUpdateEmployeeShiftDb(companyId: string, ids: string[], shiftId: string): number {
  const now = new Date().toISOString();
  let updated = 0;
  db.exec('BEGIN IMMEDIATE;');
  try {
    const stmt = db.prepare('UPDATE employees SET shift_id = ?, updated_at = ? WHERE id = ? AND company_id = ?');
    for (const id of ids) {
      updated += Number(stmt.run(shiftId, now, id, companyId).changes);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  logAudit(companyId, 'admin', 'employee.bulk_shift_update', `${updated} employees`, `Shift: ${shiftId}`);
  return updated;
}

export function bulkUpdateEmployeeGenderDb(
  companyId: string,
  updates: Array<{ id: string; gender?: 'male' | 'female' | 'other' | ''; dropPriority?: 'auto' | 'female_first' | 'male_last' | 'unspecified' }>,
  actorEmail = 'admin'
): number {
  if (!updates.length) return 0;
  const now = new Date().toISOString();
  let updated = 0;
  db.exec('BEGIN IMMEDIATE;');
  try {
    const genderStmt = db.prepare('UPDATE employees SET gender = ?, updated_at = ? WHERE id = ? AND company_id = ?');
    const prioStmt = db.prepare('UPDATE employees SET drop_priority = ?, updated_at = ? WHERE id = ? AND company_id = ?');
    for (const u of updates) {
      let touched = 0;
      if (u.gender !== undefined) {
        touched += Number(genderStmt.run(u.gender, now, u.id, companyId).changes);
      }
      if (u.dropPriority !== undefined) {
        touched += Number(prioStmt.run(u.dropPriority, now, u.id, companyId).changes);
      }
      if (touched > 0) updated += 1;
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
  logAudit(companyId, actorEmail, 'employee.gender_priority_updated', `${updated} employee(s)`);
  return updated;
}

// --- Upload Sessions & OCR Records ---
export function recordUploadedFileDb(params: {
  id: string;
  companyId: string;
  uploadSessionId: string;
  fileName: string;
  mimeType: string;
  mode: 'image' | 'document' | 'spreadsheet';
  fileSizeBytes: number;
  sha256: string;
  privatePath: string;
  status: 'processing' | 'completed' | 'partial' | 'failed';
  extractedCount?: number;
  pagesDetected?: number;
  errorMessage?: string;
  uploadedBy?: string;
  consentConfirmed?: boolean;
}) {
  const now = new Date().toISOString();
  // Ensure upload session exists
  const sessExists = db.prepare('SELECT id FROM upload_sessions WHERE id = ?').get(params.uploadSessionId);
  if (!sessExists) {
    db.prepare(`
      INSERT INTO upload_sessions (id, company_id, created_by, consent_confirmed, status, created_at)
      VALUES (?, ?, ?, ?, 'active', ?)
    `).run(params.uploadSessionId, params.companyId, params.uploadedBy || 'admin', params.consentConfirmed ? 1 : 0, now);
  }
  const companyExists = getCompany(params.companyId);
  if (!companyExists) return;

  const fileExists = db.prepare('SELECT id FROM uploaded_files WHERE id = ?').get(params.id);
  if (fileExists) {
    db.prepare(`
      UPDATE uploaded_files SET status = ?, extracted_count = ?, pages_detected = ?, error_message = ?
      WHERE id = ?
    `).run(params.status, params.extractedCount ?? 0, params.pagesDetected ?? 1, params.errorMessage || null, params.id);
  } else {
    db.prepare(`
      INSERT INTO uploaded_files (
        id, company_id, upload_session_id, file_name, mime_type, mode, file_size_bytes,
        sha256, private_path, status, extracted_count, verified_count, rejected_count,
        pages_detected, retention_policy, error_message, uploaded_by, uploaded_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,0,0,?,'30d',?,?,?)
    `).run(
      params.id,
      params.companyId,
      params.uploadSessionId,
      params.fileName,
      params.mimeType,
      params.mode,
      params.fileSizeBytes,
      params.sha256,
      params.privatePath,
      params.status,
      params.extractedCount ?? 0,
      params.pagesDetected ?? 1,
      params.errorMessage || null,
      params.uploadedBy || 'admin',
      now
    );
  }
}

export function saveOcrExtractionRecordsDb(
  companyId: string,
  uploadId: string,
  records: Array<Record<string, unknown>>
) {
  if (!getCompany(companyId)) return;
  const now = new Date().toISOString();
  db.exec('BEGIN IMMEDIATE;');
  try {
    const stmt = db.prepare(`
      INSERT INTO ocr_extraction_records (id, company_id, upload_id, page_number, raw_json, confidence, validation_status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      stmt.run(
        `ocr-${Date.now()}-${i}-${crypto.randomBytes(2).toString('hex')}`,
        companyId,
        uploadId,
        Number(rec.pageNumber) || 1,
        JSON.stringify(rec),
        String(rec.confidence || 'medium'),
        String(rec.validationStatus || 'needs_review'),
        now
      );
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

// --- Roster Drafts (persisted across page refresh!) ---
export interface RosterDraftState {
  companyId: string;
  officeId: string;
  shiftId: string;
  rosterDate: string;
  tripType: 'pickup' | 'drop';
  maxRideMin: number;
  currentStep: 1 | 2 | 3 | 4 | 5;
  drafts: ExtractedEmployeeDraft[];
  updatedAt: string;
}

export function getRosterDraftDb(companyId: string): RosterDraftState | null {
  const row = db
    .prepare('SELECT * FROM roster_drafts WHERE company_id = ? ORDER BY updated_at DESC LIMIT 1')
    .get(companyId) as Record<string, unknown> | undefined;
  if (!row) return null;
  let drafts: ExtractedEmployeeDraft[] = [];
  try {
    drafts = JSON.parse(String(row.drafts_json || '[]'));
  } catch {
    drafts = [];
  }
  return {
    companyId: String(row.company_id),
    officeId: String(row.office_id || ''),
    shiftId: String(row.shift_id || ''),
    rosterDate: String(row.roster_date || ''),
    tripType: row.trip_type === 'drop' ? 'drop' : 'pickup',
    maxRideMin: Number(row.max_ride_min || 60),
    currentStep: Math.min(5, Math.max(1, Number(row.current_step || 1))) as 1 | 2 | 3 | 4 | 5,
    drafts,
    updatedAt: String(row.updated_at),
  };
}

export function saveRosterDraftDb(draft: Omit<RosterDraftState, 'updatedAt'>): RosterDraftState {
  const id = `draft-${draft.companyId}`;
  const now = new Date().toISOString();
  const exists = db.prepare('SELECT id FROM roster_drafts WHERE id = ?').get(id);
  if (exists) {
    db.prepare(`
      UPDATE roster_drafts SET office_id=?, shift_id=?, roster_date=?, trip_type=?, max_ride_min=?, current_step=?, drafts_json=?, updated_at=?
      WHERE id=?
    `).run(draft.officeId || '', draft.shiftId || '', draft.rosterDate || '', draft.tripType, Number(draft.maxRideMin || 60), Number(draft.currentStep || 1), JSON.stringify(draft.drafts || []), now, id);
  } else {
    db.prepare(`
      INSERT INTO roster_drafts (id, company_id, office_id, shift_id, roster_date, trip_type, max_ride_min, current_step, drafts_json, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)
    `).run(id, draft.companyId, draft.officeId || '', draft.shiftId || '', draft.rosterDate || '', draft.tripType, Number(draft.maxRideMin || 60), Number(draft.currentStep || 1), JSON.stringify(draft.drafts || []), now);
  }
  return { ...draft, updatedAt: now };
}

export function clearRosterDraftDb(companyId: string) {
  db.prepare('DELETE FROM roster_drafts WHERE company_id = ?').run(companyId);
}

// --- Route Generation Jobs & Rosters ---
export function createRouteJobDb(params: {
  companyId: string;
  officeId: string;
  shiftId: string;
  rosterDate: string;
  tripType: 'pickup' | 'drop';
  employeeCount: number;
  vehicleCount: number;
}): string {
  const id = `job-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  db.prepare(`
    INSERT INTO route_generation_jobs (
      id, company_id, office_id, shift_id, roster_date, trip_type, employee_count, vehicle_count, status, created_at
    ) VALUES (?,?,?,?,?,?,?,?,'running',?)
  `).run(id, params.companyId, params.officeId, params.shiftId, params.rosterDate, params.tripType, params.employeeCount, params.vehicleCount, new Date().toISOString());
  return id;
}

export function completeRouteJobDb(id: string, data: { status: 'completed' | 'failed'; routingProvider?: string; solverEngine?: string; rosterId?: string; errorMessage?: string }) {
  db.prepare(`
    UPDATE route_generation_jobs SET status=?, routing_provider=?, solver_engine=?, roster_id=?, error_message=?, completed_at=?
    WHERE id=?
  `).run(data.status, data.routingProvider || '', data.solverEngine || '', data.rosterId || null, data.errorMessage || null, new Date().toISOString(), id);
}

export function saveRosterDb(roster: Roster): Roster {
  const now = new Date().toISOString();
  const existingRow = db
    .prepare('SELECT status, version_number FROM rosters WHERE id = ? AND company_id = ?')
    .get(roster.id, roster.companyId) as { status?: string; version_number?: number } | undefined;
  if (existingRow && (existingRow.status === 'approved' || existingRow.status === 'locked')) {
    throw new Error(`Cannot overwrite an ${existingRow.status} roster. Generate a new draft version instead.`);
  }
  const versionNumber =
    roster.versionNumber && roster.versionNumber > 0
      ? roster.versionNumber
      : existingRow?.version_number && existingRow.version_number > 0
      ? existingRow.version_number
      : getNextRosterVersionDb(roster.companyId, roster.officeId, roster.shiftId, roster.rosterDate, roster.tripType);

  const datePart = String(roster.rosterDate || '').replace(/-/g, '') || 'DATE';
  const shiftPart = String(roster.shiftName || 'SH').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'SH';
  const tripPart = roster.tripType === 'drop' ? 'D' : 'P';
  const rosterNumber =
    roster.rosterNumber && roster.rosterNumber.trim()
      ? roster.rosterNumber.trim()
      : `SC-${datePart}-${shiftPart}-${tripPart}-V${versionNumber}`;

  db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare('DELETE FROM route_stops WHERE roster_id = ?').run(roster.id);
    db.prepare('DELETE FROM cab_routes WHERE roster_id = ?').run(roster.id);
    db.prepare('DELETE FROM rosters WHERE id = ?').run(roster.id);

    db.prepare(`
      INSERT INTO rosters (
        id, company_id, office_id, office_name, shift_id, shift_name, shift_crosses_midnight,
        roster_date, trip_type, status, routing_provider, solver_engine,
        total_employees, assigned_employees, total_distance_km, total_duration_min,
        unassigned_json, constraints_json, weights_json, approved_by, locked_at, version_number,
        roster_number, routing_mode, cab_capacity_mode, female_first_policy, policy_summary_json,
        created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(
      roster.id,
      roster.companyId,
      roster.officeId,
      roster.officeName,
      roster.shiftId,
      roster.shiftName,
      roster.shiftCrossesMidnight ? 1 : 0,
      roster.rosterDate,
      roster.tripType,
      roster.status,
      roster.routingProvider,
      roster.solverEngine,
      roster.totalEmployees,
      roster.assignedEmployees,
      roster.totalDistanceKm,
      roster.totalDurationMin,
      JSON.stringify(roster.unassigned || []),
      JSON.stringify(roster.constraints || {}),
      JSON.stringify(roster.weights || {}),
      roster.approvedBy || null,
      roster.lockedAt || null,
      versionNumber,
      rosterNumber,
      roster.routingMode || 'gps',
      roster.cabSelectionMode || 'auto',
      roster.femaleFirstPolicy === false ? 0 : 1,
      JSON.stringify(roster.policySummary || {}),
      roster.createdAt || now,
      now
    );

    const routeStmt = db.prepare(`
      INSERT INTO cab_routes (
        id, roster_id, company_id, route_label, route_name, zone_label, routing_mode, color, vehicle_id, vehicle_number, vehicle_type, capacity,
        recommended_cab_type, recommended_cab_capacity, cab_assignment_mode,
        vendor_id, vendor_name, driver_id, driver_name, driver_phone, office_id, office_name, trip_type,
        total_distance_km, total_duration_min, office_arrival_time, office_arrival_date,
        utilization_percent, trip_status, geometry_json, geometry_source,
        optimized_stop_ids_json, is_manual_order, sequence_method,
        female_count, male_count, unspecified_gender_count, female_first_applied, has_policy_violation, final_drop_employee_name,
        sort_order
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `);

    const stopStmt = db.prepare(`
      INSERT INTO route_stops (
        id, route_id, roster_id, company_id, sequence, employee_id, employee_code, employee_name,
        gender, drop_priority, needs_gender_review, is_last_drop,
        locality, original_address, phone, locality_group, location_source,
        city, lat, lng, eta_time, eta_date, leg_distance_km, leg_duration_min,
        cumulative_ride_min, direct_distance_km, direct_duration_min, extra_detour_km, extra_detour_min,
        detour_ratio, pickup_status, mobile_masked
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `);

    const usedRouteIds = new Set<string>();
    roster.routes.forEach((rt, idx) => {
      const baseRouteId = rt.id && rt.id.startsWith(`${roster.id}-`)
        ? rt.id
        : `${roster.id}-${rt.id || `rt-${idx + 1}`}`;
      let persistedRouteId = baseRouteId;
      let dupCounter = 2;
      while (usedRouteIds.has(persistedRouteId)) {
        persistedRouteId = `${baseRouteId}-${dupCounter++}`;
      }
      usedRouteIds.add(persistedRouteId);

      routeStmt.run(
        persistedRouteId,
        roster.id,
        roster.companyId,
        rt.routeLabel,
        rt.routeName || '',
        rt.zoneLabel || '',
        rt.routingMode || roster.routingMode || 'gps',
        rt.color,
        rt.vehicleId || '',
        rt.vehicleNumber || '',
        rt.vehicleType || '',
        rt.capacity,
        rt.recommendedCabType || '',
        rt.recommendedCabCapacity || 0,
        rt.cabAssignmentMode || '',
        rt.vendorId || '',
        rt.vendorName || '',
        rt.driverId || '',
        rt.driverName || '',
        rt.driverPhone || '',
        rt.officeId,
        rt.officeName,
        rt.tripType,
        rt.totalDistanceKm,
        rt.totalDurationMin,
        rt.officeArrivalTime,
        rt.officeArrivalDate,
        rt.utilizationPercent,
        rt.tripStatus,
        JSON.stringify(rt.geometry || []),
        rt.geometrySource || 'osrm',
        JSON.stringify(rt.optimizedStopIds || rt.stops.map((s) => s.employeeId)),
        rt.isManualOrder ? 1 : 0,
        rt.sequenceMethod || '',
        rt.femaleCount || 0,
        rt.maleCount || 0,
        rt.unspecifiedGenderCount || 0,
        rt.femaleFirstApplied ? 1 : 0,
        rt.hasPolicyViolation ? 1 : 0,
        rt.finalDropEmployeeName || '',
        idx
      );
      rt.stops.forEach((s) => {
        const hasCoords = typeof s.lat === 'number' && typeof s.lng === 'number' && Number.isFinite(s.lat) && Number.isFinite(s.lng);
        stopStmt.run(
          `stp-${persistedRouteId}-${s.employeeId}-${s.sequence}`,
          persistedRouteId,
          roster.id,
          roster.companyId,
          s.sequence,
          s.employeeId,
          s.employeeCode,
          s.employeeName,
          s.gender || '',
          s.dropPriority || 'unspecified',
          s.needsGenderReview ? 1 : 0,
          s.isLastDrop ? 1 : 0,
          s.locality,
          s.originalAddress || '',
          s.phone || '',
          s.localityGroup || rt.zoneLabel || '',
          s.locationSource || (hasCoords ? 'exact_gps' : 'address_estimate'),
          s.city,
          hasCoords ? s.lat! : null,
          hasCoords ? s.lng! : null,
          s.etaTime,
          s.etaDate,
          s.legDistanceKm,
          s.legDurationMin,
          s.cumulativeRideMin,
          s.directDistanceKm ?? null,
          s.directDurationMin,
          s.extraDetourKm ?? null,
          s.extraDetourMin ?? null,
          s.detourRatio,
          s.pickupStatus || 'pending',
          s.mobileMasked || null
        );
      });
    });

    db.prepare('UPDATE companies SET optimizations_used = optimizations_used + 1, updated_at = ? WHERE id = ?').run(now, roster.companyId);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  logAudit(roster.companyId, 'admin', 'roster.generated', `${roster.rosterDate} · ${roster.shiftName}`, `${roster.assignedEmployees}/${roster.totalEmployees} assigned, ${roster.routes.length} cabs`);
  const saved = db.prepare('SELECT * FROM rosters WHERE id = ?').get(roster.id) as Record<string, unknown>;
  return mapRosterWithRoutes(saved);
}

export function getRosterDb(companyId: string, rosterId: string): Roster | null {
  const row = db.prepare('SELECT * FROM rosters WHERE id = ? AND company_id = ?').get(rosterId, companyId) as Record<string, unknown> | undefined;
  return row ? mapRosterWithRoutes(row) : null;
}

export function updateRosterStatusDb(companyId: string, rosterId: string, status: Roster['status'], actorEmail = 'admin'): Roster | null {
  const now = new Date().toISOString();
  const res = db.prepare(`
    UPDATE rosters SET
      status = ?, updated_at = ?,
      approved_by = CASE WHEN ? = 'approved' THEN ? ELSE approved_by END,
      locked_at = CASE WHEN ? = 'locked' THEN ? ELSE locked_at END
    WHERE id = ? AND company_id = ?
  `).run(status, now, status, actorEmail, status, now, rosterId, companyId);
  if (res.changes === 0) return null;
  logAudit(companyId, actorEmail, `roster.${status}`, rosterId);
  return getRosterDb(companyId, rosterId);
}

export function addComplaintDb(companyId: string, c: Omit<Complaint, 'id' | 'companyId' | 'createdAt' | 'status'>): Complaint {
  const id = `cmp-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO complaints (id, company_id, employee_id, employee_name, type, summary, proposed_address, status, created_by_uid, created_at)
    VALUES (?,?,?,?,?,?,?,'open',?,?)
  `).run(id, companyId, c.employeeId || null, c.employeeName || null, c.type, c.summary, c.proposedAddress || null, c.createdByUid || 'admin', now);
  return { ...c, id, companyId, status: 'open', createdAt: now };
}

export function updateComplaintStatusDb(companyId: string, id: string, status: Complaint['status'], resolutionNote?: string) {
  db.prepare('UPDATE complaints SET status = ?, resolution_note = ? WHERE id = ? AND company_id = ?').run(status, resolutionNote || null, id, companyId);
}

export function addNotificationDb(companyId: string, title: string, message: string, category: AppNotification['category']): AppNotification {
  const id = `ntf-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const now = new Date().toISOString();
  db.prepare('INSERT INTO notifications (id, company_id, title, message, category, read, created_at) VALUES (?,?,?,?,?,0,?)')
    .run(id, companyId, title, message, category, now);
  return { id, companyId, title, message, category, read: false, createdAt: now };
}

export function markNotificationReadDb(companyId: string, id: string) {
  db.prepare('UPDATE notifications SET read = 1 WHERE id = ? AND company_id = ?').run(id, companyId);
}

export function markAllNotificationsReadDb(companyId: string) {
  db.prepare('UPDATE notifications SET read = 1 WHERE company_id = ?').run(companyId);
}
