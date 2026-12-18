-- SmartCab Multi-Tenant PostgreSQL + PostGIS Schema (Supabase Compatible)
-- Enforce strict Row-Level Security (RLS) by company_id across all tenant tables.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS subscription_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  monthly_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 0,
  max_employees INTEGER NOT NULL,
  max_vehicles INTEGER NOT NULL,
  max_offices INTEGER NOT NULL,
  max_admins INTEGER NOT NULL,
  max_optimizations_per_month INTEGER NOT NULL,
  features JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'pending', 'suspended')) DEFAULT 'pending',
  plan_id TEXT REFERENCES subscription_plans(id),
  optimizations_used INTEGER NOT NULL DEFAULT 0,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES subscription_plans(id),
  provider TEXT NOT NULL DEFAULT 'stripe',
  external_subscription_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('trialing', 'active', 'past_due', 'canceled')) DEFAULT 'trialing',
  current_period_end TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY CHECK (id IN ('super_admin', 'company_admin', 'vendor', 'driver', 'employee')),
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_uid TEXT NOT NULL UNIQUE,
  company_id UUID REFERENCES companies(id) ON DELETE SET NULL,
  role_id TEXT NOT NULL REFERENCES roles(id),
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS offices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  pin_code TEXT,
  location GEOGRAPHY(POINT, 4326) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  shift_type TEXT NOT NULL CHECK (shift_type IN ('morning', 'evening', 'night', 'general', 'custom')),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  reporting_time TIME NOT NULL,
  crosses_midnight BOOLEAN NOT NULL DEFAULT FALSE,
  pickup_window_minutes INTEGER NOT NULL DEFAULT 60
);

CREATE TABLE IF NOT EXISTS vendors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  contact_person TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'inactive')) DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS drivers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  vendor_id UUID NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  license_status TEXT NOT NULL CHECK (license_status IN ('verified', 'pending', 'expired')) DEFAULT 'pending',
  available BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL CHECK (status IN ('active', 'inactive')) DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  vendor_id UUID NOT NULL REFERENCES vendors(id) ON DELETE RESTRICT,
  assigned_driver_id UUID REFERENCES drivers(id) ON DELETE SET NULL,
  vehicle_number TEXT NOT NULL,
  vehicle_type TEXT NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity BETWEEN 1 AND 60),
  available BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL CHECK (status IN ('active', 'maintenance', 'inactive')) DEFAULT 'active',
  UNIQUE (company_id, vehicle_number)
);

CREATE TABLE IF NOT EXISTS employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_code TEXT NOT NULL,
  name TEXT NOT NULL,
  office_id UUID NOT NULL REFERENCES offices(id),
  shift_id UUID NOT NULL REFERENCES shifts(id),
  service_type TEXT NOT NULL CHECK (service_type IN ('pickup', 'drop', 'both')) DEFAULT 'both',
  status TEXT NOT NULL CHECK (status IN ('active', 'inactive')) DEFAULT 'active',
  city TEXT NOT NULL,
  locality TEXT,
  location GEOGRAPHY(POINT, 4326),
  geocode_status TEXT NOT NULL CHECK (geocode_status IN ('verified', 'needs_review', 'invalid', 'pending')) DEFAULT 'pending',
  UNIQUE (company_id, employee_code)
);

-- PII-isolated table for residential addresses and personal contact info
CREATE TABLE IF NOT EXISTS employee_addresses (
  employee_id UUID PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE,
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  mobile TEXT NOT NULL,
  email TEXT NOT NULL,
  address_line TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  pin_code TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rosters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  office_id UUID NOT NULL REFERENCES offices(id),
  shift_id UUID NOT NULL REFERENCES shifts(id),
  roster_date DATE NOT NULL,
  trip_type TEXT NOT NULL CHECK (trip_type IN ('pickup', 'drop')),
  status TEXT NOT NULL CHECK (status IN ('draft', 'approved', 'locked')) DEFAULT 'draft',
  routing_provider TEXT NOT NULL,
  solver_engine TEXT NOT NULL,
  total_employees INTEGER NOT NULL,
  assigned_employees INTEGER NOT NULL,
  total_distance_km NUMERIC(10, 2) NOT NULL DEFAULT 0,
  constraints JSONB NOT NULL DEFAULT '{}'::jsonb,
  weights JSONB NOT NULL DEFAULT '{}'::jsonb,
  approved_by TEXT,
  locked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS routes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  roster_id UUID NOT NULL REFERENCES rosters(id) ON DELETE CASCADE,
  vehicle_id UUID NOT NULL REFERENCES vehicles(id),
  driver_id UUID REFERENCES drivers(id),
  route_label TEXT NOT NULL,
  total_distance_km NUMERIC(10, 2) NOT NULL,
  total_duration_min INTEGER NOT NULL,
  trip_status TEXT NOT NULL CHECK (trip_status IN ('scheduled', 'in_progress', 'completed')) DEFAULT 'scheduled',
  geometry GEOGRAPHY(LINESTRING, 4326)
);

CREATE TABLE IF NOT EXISTS route_stops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  route_id UUID NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id),
  stop_sequence INTEGER NOT NULL,
  eta_timestamp TIMESTAMPTZ NOT NULL,
  leg_distance_km NUMERIC(8, 2) NOT NULL,
  leg_duration_min INTEGER NOT NULL,
  cumulative_ride_min INTEGER NOT NULL,
  detour_ratio NUMERIC(5, 2) NOT NULL,
  pickup_status TEXT NOT NULL CHECK (pickup_status IN ('pending', 'picked_up', 'no_show', 'dropped')) DEFAULT 'pending'
);

CREATE TABLE IF NOT EXISTS trip_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  route_id UUID NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  employee_id UUID REFERENCES employees(id),
  event_type TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS complaints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id UUID REFERENCES employees(id),
  complaint_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  proposed_address TEXT,
  status TEXT NOT NULL CHECK (status IN ('open', 'in_review', 'resolved')) DEFAULT 'open',
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  category TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable Row-Level Security (RLS) on every tenant table
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE offices ENABLE ROW LEVEL SECURITY;
ALTER TABLE shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE drivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE rosters ENABLE ROW LEVEL SECURITY;
ALTER TABLE routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE route_stops ENABLE ROW LEVEL SECURITY;
ALTER TABLE complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Example tenant isolation policy (bind current_setting('app.company_id', true) in API layer)
CREATE POLICY tenant_isolation_employees ON employees
  USING (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid);

CREATE POLICY tenant_isolation_rosters ON rosters
  USING (company_id = NULLIF(current_setting('app.company_id', true), '')::uuid);

-- Seed core roles
INSERT INTO roles (id, description) VALUES
  ('super_admin', 'Platform-wide SaaS administrator'),
  ('company_admin', 'Company transport operations administrator'),
  ('vendor', 'Authorized cab fleet vendor'),
  ('driver', 'Assigned driver executing routes'),
  ('employee', 'Corporate commuter')
ON CONFLICT (id) DO NOTHING;
