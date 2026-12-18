import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import { Download, Upload } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { downloadSampleEmployeeTemplate } from '../../lib/exports.ts';
import { generate100SampleEmployees } from '../../lib/demoData.ts';
import type { EmployeeFull } from '../../lib/types.ts';

interface ParsedRow {
  rowNum: number;
  employeeCode: string;
  name: string;
  mobile: string;
  email: string;
  addressLine: string;
  city: string;
  state: string;
  pinCode: string;
  lat?: number;
  lng?: number;
  serviceType: 'pickup' | 'drop' | 'both';
  issues: string[];
  isDuplicate: boolean;
}

export const ImportView: React.FC = () => {
  const {
    employees,
    offices,
    shifts,
    activeCompanyId,
    bulkAddEmployees,
    showToast,
  } = useApp();

  const [officeId, setOfficeId] = useState(offices[0]?.id || '');
  const [shiftId, setShiftId] = useState(shifts[0]?.id || '');
  const [preview, setPreview] = useState<ParsedRow[]>([]);
  const [fileName, setFileName] = useState('');

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

      const existingCodes = new Set(employees.map((x) => x.employeeCode.toLowerCase()));
      const seenInFile = new Set<string>();

      const rows: ParsedRow[] = raw.map((r, idx) => {
        const employeeCode = String(r['EmployeeID'] ?? r['employee_id'] ?? r['Code'] ?? '').trim();
        const name = String(r['EmployeeName'] ?? r['Name'] ?? r['employee_name'] ?? '').trim();
        const mobile = String(r['Mobile'] ?? r['Phone'] ?? '').trim();
        const email = String(r['Email'] ?? '').trim();
        const addressLine = String(r['Address'] ?? r['ResidentialAddress'] ?? '').trim();
        const city = String(r['City'] ?? '').trim();
        const state = String(r['State'] ?? '').trim();
        const pinCode = String(r['PINCode'] ?? r['PIN'] ?? r['PostalCode'] ?? '').trim();
        const latRaw = r['Latitude'] ?? r['Lat'];
        const lngRaw = r['Longitude'] ?? r['Lng'];
        const lat = latRaw !== '' && !isNaN(Number(latRaw)) ? Number(latRaw) : undefined;
        const lng = lngRaw !== '' && !isNaN(Number(lngRaw)) ? Number(lngRaw) : undefined;
        const svcRaw = String(r['ServiceType'] ?? 'both').toLowerCase();
        const serviceType: ParsedRow['serviceType'] =
          svcRaw === 'pickup' ? 'pickup' : svcRaw === 'drop' ? 'drop' : 'both';

        const issues: string[] = [];
        if (!employeeCode) issues.push('Missing EmployeeID');
        if (!name) issues.push('Missing Name');
        if (!city) issues.push('Missing City');
        if (!addressLine) issues.push('Missing Address');
        if (lat === undefined || lng === undefined) issues.push('Needs geocoding');

        const lowerCode = employeeCode.toLowerCase();
        const isDuplicate = Boolean(lowerCode && (existingCodes.has(lowerCode) || seenInFile.has(lowerCode)));
        if (isDuplicate) issues.push('Duplicate EmployeeID');
        if (lowerCode) seenInFile.add(lowerCode);

        return {
          rowNum: idx + 2,
          employeeCode,
          name,
          mobile,
          email,
          addressLine,
          city,
          state,
          pinCode,
          lat,
          lng,
          serviceType,
          issues,
          isDuplicate,
        };
      });

      setPreview(rows);
      showToast(`Parsed ${rows.length} rows from ${file.name}.`);
    } catch {
      showToast('Could not parse file. Upload a valid .xlsx or .csv file.', 'error');
    }
  };

  const commitImport = () => {
    const valid = preview.filter(
      (r) => r.employeeCode && r.name && r.city && !r.isDuplicate
    );
    if (!valid.length) {
      showToast('No new valid rows to import.', 'error');
      return;
    }
    const records: EmployeeFull[] = valid.map((r, idx) => {
      const id = `emp-imp-${Date.now()}-${idx}`;
      return {
        id,
        companyId: activeCompanyId,
        employeeCode: r.employeeCode,
        name: r.name,
        officeId: officeId || offices[0]?.id || '',
        shiftId: shiftId || shifts[0]?.id || '',
        serviceType: r.serviceType,
        status: 'active',
        city: r.city,
        locality: r.addressLine.split(',')[1]?.trim() || r.city,
        lat: r.lat,
        lng: r.lng,
        geocodeStatus: r.lat !== undefined && r.lng !== undefined ? 'verified' : 'pending',
        address: {
          employeeId: id,
          companyId: activeCompanyId,
          mobile: r.mobile || 'Pending',
          email: r.email || `${r.employeeCode.toLowerCase()}@company.example`,
          addressLine: r.addressLine || r.city,
          city: r.city,
          state: r.state || '',
          pinCode: r.pinCode || '',
        },
      };
    });
    bulkAddEmployees(records);
    setPreview([]);
    setFileName('');
  };

  const load100Demo = () => {
    const records = generate100SampleEmployees(
      activeCompanyId,
      officeId || offices[0]?.id || '',
      shiftId || shifts[0]?.id || ''
    );
    bulkAddEmployees(records);
  };

  const dupCount = preview.filter((r) => r.isDuplicate).length;
  const geocodeNeeded = preview.filter((r) => r.lat === undefined || r.lng === undefined).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-8">
          <h2 className="text-base font-bold text-[#0B1F3A]">Upload Excel or CSV Roster</h2>
          <p className="mt-1 text-xs text-slate-600">
            Validates required columns, detects duplicate Employee IDs, and flags addresses that need GPS geocoding.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Default Office</label>
              <select
                value={officeId}
                onChange={(e) => setOfficeId(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {offices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Default Shift</label>
              <select
                value={shiftId}
                onChange={(e) => setShiftId(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.startTime}–{s.endTime})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="mt-5 flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-300 bg-[#F4F6F9] px-6 py-10 text-center hover:border-[#0B1F3A] transition-colors">
            <Upload className="h-6 w-6 text-[#0B1F3A]" />
            <span className="mt-2 text-sm font-semibold text-[#0B1F3A]">
              {fileName ? fileName : 'Choose .xlsx or .csv file'}
            </span>
            <span className="mt-1 text-xs text-slate-500">
              Columns: EmployeeID, EmployeeName, Mobile, Email, Address, City, State, PINCode, Latitude, Longitude, ServiceType
            </span>
            <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFile} className="hidden" />
          </label>
        </div>

        <div className="space-y-4 lg:col-span-4">
          <div className="rounded-lg border border-slate-200 bg-white p-6">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Sample Import Template</h3>
            <p className="mt-1 text-xs text-slate-600">
              Download a formatted Excel template showing the exact column headers accepted by SmartCab.
            </p>
            <button
              onClick={downloadSampleEmployeeTemplate}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 px-4 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
            >
              <Download className="h-4 w-4" />
              Download Sample Excel
            </button>
          </div>

          <div className="rounded-lg border border-amber-200 bg-amber-50 p-6">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Demo Stress Test (100 Employees)</h3>
            <p className="mt-1 text-xs text-amber-900">
              Load 100 clearly marked sample employees across Mohali, Chandigarh, Zirakpur, Panchkula, Kharar, and Sunny Enclave (including 3 invalid addresses) to test batch routing.
            </p>
            <button
              onClick={load100Demo}
              className="mt-4 w-full rounded-md bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] cursor-pointer"
            >
              Load 100 Sample Employees
            </button>
          </div>
        </div>
      </div>

      {preview.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#0B1F3A]">Validation Preview</h3>
              <p className="text-xs text-slate-600 tabular-nums">
                {preview.length} rows · {dupCount} duplicates · {geocodeNeeded} need geocoding
              </p>
            </div>
            <button
              onClick={commitImport}
              className="rounded-md bg-[#F59E0B] px-5 py-2 text-xs font-bold text-[#0B1F3A] hover:bg-[#D97706] hover:text-white cursor-pointer"
            >
              Import Valid Rows
            </button>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Row</th>
                  <th className="py-2 pr-3 font-medium">ID</th>
                  <th className="py-2 pr-3 font-medium">Name</th>
                  <th className="py-2 pr-3 font-medium">City</th>
                  <th className="py-2 pr-3 font-medium">Coords</th>
                  <th className="py-2 font-medium">Validation Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.slice(0, 50).map((r) => (
                  <tr key={r.rowNum}>
                    <td className="py-2 pr-3 font-mono text-slate-500">{r.rowNum}</td>
                    <td className="py-2 pr-3 font-mono text-[#0B1F3A]">{r.employeeCode || '-'}</td>
                    <td className="py-2 pr-3 text-slate-700">{r.name || '-'}</td>
                    <td className="py-2 pr-3 text-slate-700">{r.city || '-'}</td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-slate-600">
                      {r.lat !== undefined && r.lng !== undefined ? `${r.lat}, ${r.lng}` : 'Missing'}
                    </td>
                    <td className={`py-2 text-[11px] ${r.isDuplicate ? 'text-red-700 font-medium' : r.issues.length ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {r.issues.length ? r.issues.join(' · ') : 'Ready'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
