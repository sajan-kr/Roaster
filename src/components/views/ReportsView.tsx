import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CalendarPlus, Download, FileBarChart2, Printer } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import {
  buildAllocationReportRows,
  buildDriverRouteSheetRows,
  buildEmployeeReportRows,
  buildRosterExportRows,
  buildVehicleUtilizationRows,
  exportCabWiseRosterPdf,
  exportDriverRouteSheetPdf,
  exportRowsToCsv,
  exportRowsToExcel,
  exportTableToPdf,
} from '../../lib/exports.ts';
import { PageHeader } from '../ui/Primitives.tsx';

type ReportRange = 'all' | 'daily' | 'weekly' | 'monthly';

export const ReportsView: React.FC = () => {
  const { activeCompany, offices, employees, vehicles, shifts, rosters, activeRoster, setView } = useApp();
  const [range, setRange] = useState<ReportRange>('all');
  const [shiftFilter, setShiftFilter] = useState('all');

  const companyName = activeCompany?.name || 'Canary Yellow Logistics Private Limited';
  const hqOffice = offices.find((o) => o.id === activeRoster?.officeId) || offices[0];

  const scopedRosters = useMemo(() => {
    const now = Date.now();
    return rosters.filter((r) => {
      if (shiftFilter !== 'all' && r.shiftId !== shiftFilter) return false;
      if (range === 'all') return true;
      const dt = new Date(`${r.rosterDate}T00:00:00`).getTime();
      if (Number.isNaN(dt)) return true;
      const days = Math.abs(now - dt) / 86400000;
      if (range === 'daily') return days <= 1.5;
      if (range === 'weekly') return days <= 7.5;
      return days <= 31.5;
    });
  }, [rosters, range, shiftFilter]);

  const targetRoster = useMemo(() => {
    if (activeRoster && scopedRosters.some((r) => r.id === activeRoster.id)) return activeRoster;
    return scopedRosters[0] || null;
  }, [activeRoster, scopedRosters]);

  const cityData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of employees) {
      const key = e.city || 'Unspecified';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([city, count]) => ({ city, count }))
      .sort((a, b) => b.count - a.count);
  }, [employees]);

  const routeUtilData = useMemo(() => {
    if (!targetRoster) return [];
    return targetRoster.routes.map((rt) => ({
      cab: rt.routeLabel,
      km: rt.totalDistanceKm,
      util: rt.utilizationPercent,
    }));
  }, [targetRoster]);

  const empRows = useMemo(
    () => buildEmployeeReportRows(employees, targetRoster ? [targetRoster] : scopedRosters),
    [employees, targetRoster, scopedRosters]
  );
  const rosterRows = useMemo(() => (targetRoster ? buildRosterExportRows(targetRoster) : []), [targetRoster]);
  const driverRows = useMemo(
    () => (targetRoster ? buildDriverRouteSheetRows(targetRoster, companyName) : []),
    [targetRoster, companyName]
  );
  const allocationRows = useMemo(
    () => (targetRoster ? buildAllocationReportRows(targetRoster, employees) : []),
    [targetRoster, employees]
  );
  const utilizationRows = useMemo(
    () => buildVehicleUtilizationRows(scopedRosters, vehicles),
    [scopedRosters, vehicles]
  );
  const unassignedRows = useMemo(() => {
    if (!targetRoster) return [];
    return targetRoster.unassigned.map((u) => ({
      RosterNumber: targetRoster.rosterNumber || `v${targetRoster.versionNumber || 1}`,
      Date: targetRoster.rosterDate,
      Shift: targetRoster.shiftName,
      EmployeeName: u.employeeName,
      EmployeeCode: u.employeeCode,
      ReasonCode: u.reasonCode,
      ReasonDetails: u.reasonMessage,
    }));
  }, [targetRoster]);

  const rangeLabel =
    range === 'daily' ? 'Daily' : range === 'weekly' ? 'Weekly' : range === 'monthly' ? 'Monthly' : 'All Dates';

  const exports = [
    {
      title: 'Cab-wise Roster (Driver Ready)',
      desc: 'Exact saved vehicle-wise stop sequence, gender drop sections, last-drop markers, addresses, and signatures.',
      disabled: !targetRoster,
      onExcel: () =>
        targetRoster &&
        exportRowsToExcel(
          `smartcab_roster_v${targetRoster.versionNumber || 1}_${targetRoster.rosterDate}.xlsx`,
          'CabRoster',
          rosterRows
        ),
      onCsv: () =>
        targetRoster &&
        exportRowsToCsv(
          `smartcab_roster_v${targetRoster.versionNumber || 1}_${targetRoster.rosterDate}.csv`,
          rosterRows
        ),
      onPdf: () =>
        targetRoster &&
        exportCabWiseRosterPdf(targetRoster, companyName, {
          cin: activeCompany?.cin,
          officeAddress: hqOffice?.address,
        }),
    },
    {
      title: 'Driver Route Sheet',
      desc: 'Structured pickup/drop dispatch sheet with phone numbers, drop priority group, and shift timings.',
      disabled: !targetRoster,
      onExcel: () =>
        targetRoster &&
        exportRowsToExcel(
          `smartcab_driver_sheet_v${targetRoster.versionNumber || 1}_${targetRoster.rosterDate}.xlsx`,
          'DriverSheet',
          driverRows
        ),
      onCsv: () =>
        targetRoster &&
        exportRowsToCsv(
          `smartcab_driver_sheet_v${targetRoster.versionNumber || 1}_${targetRoster.rosterDate}.csv`,
          driverRows
        ),
      onPdf: () => targetRoster && exportDriverRouteSheetPdf(targetRoster, companyName),
    },
    {
      title: 'Employee Transport History',
      desc: 'Employee-wise roster assignment, pickup/drop ETA, road distance, and location verification status.',
      disabled: employees.length === 0,
      onExcel: () => exportRowsToExcel('smartcab_employee_roster.xlsx', 'Employees', empRows),
      onCsv: () => exportRowsToCsv('smartcab_employee_roster.csv', empRows),
      onPdf: () =>
        exportTableToPdf(
          'smartcab_employee_roster.pdf',
          `${companyName} — Employee Transport Report`,
          `${rangeLabel} · Employees: ${employees.length}`,
          ['Code', 'Name', 'City', 'Verification', 'Cab', 'ETA (IST)'],
          empRows.map((r) => [r.EmployeeCode, r.Name, r.City, r.GeocodeStatus, r.AssignedCab, r.PickupETA])
        ),
    },
    {
      title: 'Unassigned Employee Report',
      desc: 'Audit riders excluded from the roster with exact reasons (missing address, shift mismatch, or capacity).',
      disabled: !targetRoster || unassignedRows.length === 0,
      emptyNote: targetRoster ? 'Zero unassigned employees in selected roster.' : undefined,
      onExcel: () =>
        targetRoster &&
        exportRowsToExcel(`smartcab_unassigned_${targetRoster.rosterDate}.xlsx`, 'Unassigned', unassignedRows),
      onCsv: () =>
        targetRoster &&
        exportRowsToCsv(`smartcab_unassigned_${targetRoster.rosterDate}.csv`, unassignedRows),
    },
    {
      title: 'Vehicle Utilization Report',
      desc: `${rangeLabel} trips assigned, seat utilization %, and total road kilometers per fleet vehicle.`,
      disabled: vehicles.length === 0,
      emptyNote: 'Add fleet vehicles to track utilization.',
      onExcel: () => exportRowsToExcel(`smartcab_vehicle_utilization_${range}.xlsx`, 'Utilization', utilizationRows),
      onCsv: () => exportRowsToCsv(`smartcab_vehicle_utilization_${range}.csv`, utilizationRows),
    },
    {
      title: 'Allocation & Route Summary',
      desc: 'Full audit linking every employee to home-to-office road distance, assigned cab, detour, or exclusion reason.',
      disabled: !targetRoster || allocationRows.length === 0,
      onExcel: () =>
        targetRoster &&
        exportRowsToExcel(
          `smartcab_allocation_v${targetRoster.versionNumber || 1}_${targetRoster.rosterDate}.xlsx`,
          'Allocation',
          allocationRows
        ),
      onCsv: () =>
        targetRoster &&
        exportRowsToCsv(
          `smartcab_allocation_v${targetRoster.versionNumber || 1}_${targetRoster.rosterDate}.csv`,
          allocationRows
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Exports"
        description="Download driver-ready PDFs, Excel spreadsheets, and CSV audits using the exact saved database stop sequence."
        actions={
          <>
            {targetRoster && (
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-lg border border-[#E3E8EF] bg-white px-4 py-2 text-xs font-semibold text-[#17243A] hover:bg-[#F4F6F9] cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" /> Print Roster
              </button>
            )}
            <button
              onClick={() => setView('create_roster')}
              className="inline-flex items-center gap-2 rounded-lg bg-[#F4BC36] px-4 py-2 text-xs font-bold text-[#17243A] hover:bg-[#E0A822] cursor-pointer"
            >
              <CalendarPlus className="h-3.5 w-3.5" /> Create Roster
            </button>
          </>
        }
      />

      {/* Timeframe & Shift Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E3E8EF] bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F4F6F9] p-1">
          {([
            ['all', 'All Dates'],
            ['daily', 'Daily'],
            ['weekly', 'Weekly'],
            ['monthly', 'Monthly'],
          ] as Array<[ReportRange, string]>).map(([val, label]) => (
            <button
              key={val}
              onClick={() => setRange(val)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                range === val ? 'bg-[#17243A] text-white' : 'text-[#697586] hover:text-[#17243A]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-2 text-[#697586]">
            <span>Shift:</span>
            <select
              value={shiftFilter}
              onChange={(e) => setShiftFilter(e.target.value)}
              className="rounded-md border border-[#E3E8EF] bg-white px-2.5 py-1.5 text-xs font-medium text-[#202B3C]"
            >
              <option value="all">All Shifts</option>
              {shifts.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </label>
          <span className="font-mono text-[11px] tabular-nums text-[#697586]">
            {scopedRosters.length} roster{scopedRosters.length === 1 ? '' : 's'} matched
          </span>
        </div>
      </div>

      {/* Export Cards */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {exports.map((ex) => (
          <div key={ex.title} className="flex flex-col justify-between rounded-lg border border-[#E3E8EF] bg-white p-5">
            <div>
              <h3 className="text-sm font-bold text-[#17243A]">{ex.title}</h3>
              <p className="mt-1 text-xs text-[#697586] leading-relaxed">{ex.desc}</p>
            </div>
            {ex.disabled ? (
              <p className="mt-4 text-xs font-medium text-[#B57B10]">
                {ex.emptyNote || 'Generate a roster first to unlock this report.'}
              </p>
            ) : (
              <div className="mt-4 flex flex-wrap gap-2">
                {ex.onPdf && (
                  <button
                    onClick={ex.onPdf}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#17243A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1E2F4A] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 text-[#F4BC36]" /> PDF
                  </button>
                )}
                {ex.onExcel && (
                  <button
                    onClick={ex.onExcel}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#168C83] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#117169] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" /> Excel
                  </button>
                )}
                {ex.onCsv && (
                  <button
                    onClick={ex.onCsv}
                    className="rounded-md border border-[#E3E8EF] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#202B3C] hover:bg-[#F4F6F9] cursor-pointer"
                  >
                    CSV
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </section>

      {/* Analytics Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-[#E3E8EF] bg-white p-5">
          <h2 className="text-sm font-bold text-[#17243A]">Employees by City</h2>
          {cityData.length === 0 ? (
            <div className="flex h-[240px] flex-col items-center justify-center text-center">
              <FileBarChart2 className="mb-2 h-6 w-6 text-[#E3E8EF]" />
              <p className="text-xs text-[#697586]">Add or import employees to view city distribution.</p>
            </div>
          ) : (
            <div className="mt-4 h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cityData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E3E8EF" />
                  <XAxis dataKey="city" tick={{ fontSize: 11, fill: '#697586' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#697586' }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#17243A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-lg border border-[#E3E8EF] bg-white p-5">
          <h2 className="text-sm font-bold text-[#17243A]">
            {targetRoster ? `Cab Seat Utilization % (${targetRoster.rosterDate})` : 'Cab Seat Utilization %'}
          </h2>
          {routeUtilData.length === 0 ? (
            <div className="flex h-[240px] flex-col items-center justify-center text-center">
              <FileBarChart2 className="mb-2 h-6 w-6 text-[#E3E8EF]" />
              <p className="text-xs text-[#697586]">Generate a roster to analyze cab seat utilization.</p>
            </div>
          ) : (
            <div className="mt-4 h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={routeUtilData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E3E8EF" />
                  <XAxis dataKey="cab" tick={{ fontSize: 11, fill: '#697586' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#697586' }} unit="%" />
                  <Tooltip />
                  <Bar dataKey="util" fill="#168C83" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
