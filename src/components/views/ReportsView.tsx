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
import { Download } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import {
  buildEmployeeReportRows,
  buildRosterExportRows,
  buildVehicleUtilizationRows,
  exportRowsToCsv,
  exportRowsToExcel,
  exportTableToPdf,
} from '../../lib/exports.ts';

export const ReportsView: React.FC = () => {
  const { employees, rosters, activeRoster, vehicles } = useApp();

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

  const empRows = buildEmployeeReportRows(employees, rosters);
  const vehRows = buildVehicleUtilizationRows(rosters, vehicles);
  const rosterRows = activeRoster ? buildRosterExportRows(activeRoster) : [];

  const exports = [
    {
      title: 'Daily Cab Roster',
      desc: 'Stop-by-stop pickup sequence, driver info, ETAs, and detour ratios.',
      onExcel: () => exportRowsToExcel('smartcab_daily_roster.xlsx', 'DailyRoster', rosterRows),
      onCsv: () => exportRowsToCsv('smartcab_daily_roster.csv', rosterRows),
      onPdf: () =>
        exportTableToPdf(
          'smartcab_daily_roster.pdf',
          'Daily Cab Roster',
          activeRoster ? `${activeRoster.rosterDate} · ${activeRoster.shiftName}` : 'No active roster',
          ['Cab', 'Vehicle', 'Driver', 'Seq', 'Employee', 'City', 'ETA'],
          rosterRows.map((r) => [r.CabLabel, r.Vehicle, r.Driver, r.StopSeq, r.EmployeeName, r.City, r.ETATime])
        ),
    },
    {
      title: 'Employee-wise Report',
      desc: 'Complete roster status, assigned cab, GPS verification state, and shift.',
      onExcel: () => exportRowsToExcel('smartcab_employees.xlsx', 'Employees', empRows),
      onCsv: () => exportRowsToCsv('smartcab_employees.csv', empRows),
      onPdf: () =>
        exportTableToPdf(
          'smartcab_employees.pdf',
          'Employee Transport Report',
          `Total employees: ${employees.length}`,
          ['Code', 'Name', 'City', 'GPS', 'Cab', 'Pickup ETA'],
          empRows.map((r) => [r.EmployeeCode, r.Name, r.City, r.GeocodeStatus, r.AssignedCab, r.PickupETA])
        ),
    },
    {
      title: 'Vehicle Utilization & Distance',
      desc: 'Seat utilization percentage, trip counts, and road kilometers per vehicle.',
      onExcel: () => exportRowsToExcel('smartcab_vehicle_utilization.xlsx', 'Vehicles', vehRows),
      onCsv: () => exportRowsToCsv('smartcab_vehicle_utilization.csv', vehRows),
      onPdf: () =>
        exportTableToPdf(
          'smartcab_vehicle_utilization.pdf',
          'Vehicle Utilization Report',
          `Fleet size: ${vehicles.length}`,
          ['Vehicle', 'Type', 'Seats', 'Trips', 'Road km', 'Avg Util %'],
          vehRows.map((r) => [r.VehicleNumber, r.VehicleType, r.Capacity, r.AssignedTrips, r.TotalRoadKm, `${r.AvgUtilizationPct}%`])
        ),
    },
    {
      title: 'Unassigned Employees Report',
      desc: 'Hard constraint exclusions with explicit reason codes for admin resolution.',
      onExcel: () =>
        exportRowsToExcel(
          'smartcab_unassigned.xlsx',
          'Unassigned',
          (activeRoster?.unassigned || []).map((u) => ({
            Code: u.employeeCode,
            Name: u.employeeName,
            City: u.city,
            Reason: u.reasonCode,
            Details: u.reasonMessage,
          }))
        ),
      onCsv: () =>
        exportRowsToCsv(
          'smartcab_unassigned.csv',
          (activeRoster?.unassigned || []).map((u) => ({
            Code: u.employeeCode,
            Name: u.employeeName,
            City: u.city,
            Reason: u.reasonCode,
            Details: u.reasonMessage,
          }))
        ),
      onPdf: () =>
        exportTableToPdf(
          'smartcab_unassigned.pdf',
          'Unassigned Employees',
          activeRoster ? `${activeRoster.rosterDate}` : 'No active roster',
          ['Code', 'Name', 'City', 'Reason', 'Explanation'],
          (activeRoster?.unassigned || []).map((u) => [u.employeeCode, u.employeeName, u.city, u.reasonCode, u.reasonMessage])
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <h2 className="text-sm font-bold text-[#0B1F3A]">Employees by City</h2>
          <div className="mt-4 h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cityData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="city" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Bar dataKey="count" fill="#0B1F3A" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <h2 className="text-sm font-bold text-[#0B1F3A]">
            {activeRoster ? `Cab Utilization % (${activeRoster.rosterDate})` : 'Cab Utilization %'}
          </h2>
          {routeUtilData.length === 0 ? (
            <div className="flex h-[260px] items-center justify-center text-xs text-slate-500">
              Generate a roster to view route distance and seat utilization charts.
            </div>
          ) : (
            <div className="mt-4 h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={routeUtilData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="cab" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} unit="%" />
                  <Tooltip />
                  <Bar dataKey="util" fill="#F59E0B" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {exports.map((ex) => (
          <div key={ex.title} className="rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-bold text-[#0B1F3A]">{ex.title}</h3>
            <p className="mt-1 text-xs text-slate-600">{ex.desc}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                onClick={ex.onExcel}
                className="inline-flex items-center gap-1 rounded-md bg-[#0B1F3A] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Excel
              </button>
              <button
                onClick={ex.onPdf}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                PDF
              </button>
              <button
                onClick={ex.onCsv}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
              >
                CSV
              </button>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
};
