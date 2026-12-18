-- SmartCab Smart Document Upload & OCR Extraction Tables
-- Tenant-isolated via Row-Level Security (RLS) matching 001_initial_schema.sql

CREATE TABLE IF NOT EXISTS document_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 260),
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes >= 0 AND file_size_bytes <= 10485760),
  mime_type TEXT NOT NULL,
  upload_mode TEXT NOT NULL CHECK (upload_mode IN ('image', 'document', 'spreadsheet')),
  uploaded_by TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('processing', 'completed', 'partial', 'failed')) DEFAULT 'processing',
  extracted_count INTEGER NOT NULL DEFAULT 0 CHECK (extracted_count >= 0),
  verified_count INTEGER NOT NULL DEFAULT 0 CHECK (verified_count >= 0),
  rejected_count INTEGER NOT NULL DEFAULT 0 CHECK (rejected_count >= 0),
  pages_detected INTEGER,
  retention_policy TEXT NOT NULL CHECK (retention_policy IN ('7d', '30d', '90d', 'manual')) DEFAULT '30d',
  expires_at TIMESTAMPTZ,
  linked_roster_id UUID,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS extraction_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  upload_id UUID NOT NULL REFERENCES document_uploads(id) ON DELETE CASCADE,
  page_number INTEGER,
  employee_code TEXT,
  employee_name TEXT,
  mobile TEXT,
  email TEXT,
  address_line TEXT,
  city TEXT,
  state TEXT,
  pin_code TEXT,
  shift_name TEXT,
  pickup_or_drop TEXT CHECK (pickup_or_drop IN ('pickup', 'drop', 'both')) DEFAULT 'both',
  office_name TEXT,
  confidence TEXT NOT NULL CHECK (confidence IN ('high', 'medium', 'low')) DEFAULT 'medium',
  uncertain_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  issues JSONB NOT NULL DEFAULT '[]'::jsonb,
  validation_status TEXT NOT NULL CHECK (validation_status IN ('valid', 'needs_review', 'duplicate', 'rejected')) DEFAULT 'needs_review',
  location GEOGRAPHY(POINT, 4326),
  geocode_status TEXT CHECK (geocode_status IN ('verified', 'needs_review', 'invalid', 'pending')) DEFAULT 'pending',
  committed_employee_id UUID REFERENCES employees(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_document_uploads_company ON document_uploads(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_extraction_records_upload ON extraction_records(upload_id);
CREATE INDEX IF NOT EXISTS idx_extraction_records_company ON extraction_records(company_id);

ALTER TABLE document_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE extraction_records ENABLE ROW LEVEL SECURITY;

-- Restrict document upload history and raw extraction previews to company admins / super admins of the matching tenant
CREATE POLICY document_uploads_tenant_isolation ON document_uploads
  USING (
    company_id::text = current_setting('app.current_company_id', true)
    AND current_setting('app.current_role', true) IN ('company_admin', 'super_admin')
  )
  WITH CHECK (
    company_id::text = current_setting('app.current_company_id', true)
    AND current_setting('app.current_role', true) IN ('company_admin', 'super_admin')
  );

CREATE POLICY extraction_records_tenant_isolation ON extraction_records
  USING (
    company_id::text = current_setting('app.current_company_id', true)
    AND current_setting('app.current_role', true) IN ('company_admin', 'super_admin')
  )
  WITH CHECK (
    company_id::text = current_setting('app.current_company_id', true)
    AND current_setting('app.current_role', true) IN ('company_admin', 'super_admin')
  );
