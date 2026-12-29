import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CalendarPlus, Download, Printer } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import {
  buildAllocationReportRows,
  buildDriverRouteSheetRows,
  buildEmployeeReportRows,
  buildRosterExportRows,
  exportCabWiseRosterPdf,
  exportDriverRouteSheetPdf,
  exportRowsToCsv,
  exportRowsToExcel,
  exportTableToPdf,
} from '../../lib/exports.ts';

export const ReportsView: React.FC = () => {
  const { activeCompany, offices, employees, rosters, activeRoster, setView } = useApp();
  const companyName = activeCompany?.name || 'SmartCab';
  const hqOffice = offices.find((o) => o.id === activeRoster?.officeId) || offices[0];

  const cityData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of employees) {
      counts.set(e.city, (counts.get(e.city) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([city, count]) => ({ city, count }))
      .sort((a, b) => b.count - a.count);
  }, [employees]);

  const routeUtilData = useMemo(() => {
    if (!activeRoster) return [];
    return activeRoster.routes.map((rt) => ({
      cab: rt.routeLabel,
      km: rt.totalDistanceKm,
      util: rt.utilizationPercent,
    }));
  }, [activeRoster]);

  const empRows = buildEmployeeReportRows(employees, activeRoster ? [activeRoster] : rosters);
  const rosterRows = activeRoster ? buildRosterExportRows(activeRoster) : [];
  const driverRows = activeRoster ? buildDriverRouteSheetRows(activeRoster, companyName) : [];
  const allocationRows = activeRoster ? buildAllocationReportRows(activeRoster, employees) : [];

  const exports = [
    {
      title: 'Excel Roster (Cab-wise)',
      desc: 'Full cab-wise pickup sequence, vehicle, driver, phone, road distances, and IST arrival timings.',
      disabled: !activeRoster,
      onExcel: () => activeRoster && exportRowsToExcel(`smartcab_roster_v${activeRoster.versionNumber || 1}_${activeRoster.rosterDate}.xlsx`, 'DailyRoster', rosterRows),
      onCsv: () => activeRoster && exportRowsToCsv(`smartcab_roster_v${activeRoster.versionNumber || 1}_${activeRoster.rosterDate}.csv`, rosterRows),
    },
    {
      title: 'PDF Cab-wise Roster',
      desc: 'Clean printable roster grouped by cab with vehicle, driver, stop sequence, and IST AM/PM ETAs.',
      disabled: !activeRoster,
      onPdf: () =>
        activeRoster &&
        exportCabWiseRosterPdf(activeRoster, companyName, {
          cin: activeCompany?.cin,
          officeAddress: hqOffice?.address,
        }),
    },
    {
      title: 'Employee-wise Roster',
      desc: 'Directory report showing assigned cab, pickup ETA, road distance, and exact location verification status.',
      disabled: employees.length === 0,
      onExcel: () => exportRowsToExcel('smartcab_employee_roster.xlsx', 'Employees', empRows),
      onCsv: () => exportRowsToCsv('smartcab_employee_roster.csv', empRows),
      onPdf: () =>
        exportTableToPdf(
          'smartcab_employee_roster.pdf',
          `${companyName} — Employee-wise Roster`,
          `Total employees: ${employees.length}${activeRoster ? ` · Roster v${activeRoster.versionNumber || 1} (${activeRoster.rosterDate})` : ''}`,
          ['Code', 'Name', 'City', 'Verification', 'Cab', 'Pickup ETA (IST)'],
          empRows.map((r) => [r.EmployeeCode, r.Name, r.City, r.GeocodeStatus, r.AssignedCab, r.PickupETA])
        ),
    },
    {
      title: 'Driver-wise Route Sheet',
      desc: 'Actionable driver sheet with company name, shift, cab, phone, address, and pickup ETA (IST).',
      disabled: !activeRoster,
      onExcel: () => activeRoster && exportRowsToExcel(`smartcab_driver_sheet_v${activeRoster.versionNumber || 1}_${activeRoster.rosterDate}.xlsx`, 'DriverSheet', driverRows),
      onCsv: () => activeRoster && exportRowsToCsv(`smartcab_driver_sheet_v${activeRoster.versionNumber || 1}_${activeRoster.rosterDate}.csv`, driverRows),
      onPdf: () => activeRoster && exportDriverRouteSheetPdf(activeRoster, companyName),
    },
    {
      title: 'Allocation & Unassigned Report',
      desc: 'Audit every active employee with direct home-to-office road distance, assigned route, detour, or exact unassigned reason.',
      disabled: !activeRoster || allocationRows.length === 0,
      onExcel: () => activeRoster && exportRowsToExcel(`smartcab_allocation_v${activeRoster.versionNumber || 1}_${activeRoster.rosterDate}.xlsx`, 'Allocation', allocationRows),
      onCsv: () => activeRoster && exportRowsToCsv(`smartcab_allocation_v${activeRoster.versionNumber || 1}_${activeRoster.rosterDate}.csv`, allocationRows),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B1F3A]">Reports</h1>
          <p className="mt-1 text-sm text-slate-600">
            Download cab-wise rosters, employee schedules, driver route sheets, and allocation audits in Excel, CSV, or PDF (Asia/Kolkata IST).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {activeRoster && (
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5 text-slate-600" /> Print Roster
            </button>
          )}
          {!activeRoster && (
            <button
              onClick={() => setView('create_roster')}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
            >
              <CalendarPlus className="h-3.5 w-3.5" /> Create Roster First
            </button>
          )}
        </div>
      </div>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {exports.map((ex) => (
          <div key={ex.title} className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#0B1F3A]">{ex.title}</h3>
              <p className="mt-1 text-xs text-slate-600">{ex.desc}</p>
            </div>
            {ex.disabled ? (
              <p className="mt-4 text-xs font-medium text-amber-700">Generate a roster first to unlock this download.</p>
            ) : (
              <div className="mt-4 flex flex-wrap gap-2">
                {ex.onExcel && (
                  <button
                    onClick={ex.onExcel}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" /> Excel
                  </button>
                )}
                {ex.onPdf && (
                  <button
                    onClick={ex.onPdf}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 text-[#1D4ED8]" /> PDF
                  </button>
                )}
                {ex.onCsv && (
                  <button
                    onClick={ex.onCsv}
                    className="rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
                  >
                    CSV
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-sm font-bold text-[#0B1F3A]">Employees by City</h2>
          <div className="mt-4 h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cityData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="city" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Bar dataKey="count" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-sm font-bold text-[#0B1F3A]">
            {activeRoster ? `Cab Seat Utilization % (${activeRoster.rosterDate})` : 'Cab Seat Utilization %'}
          </h2>
          {routeUtilData.length === 0 ? (
            <div className="flex h-[240px] items-center justify-center text-xs text-slate-500">
              Generate a roster to see cab utilization percentages.
            </div>
          ) : (
            <div className="mt-4 h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={routeUtilData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="cab" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} unit="%" />
                  <Tooltip />
                  <Bar dataKey="util" fill="#F5C518" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
