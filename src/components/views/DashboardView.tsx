import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarPlus,
  Car,
  Clock,
  FileSpreadsheet,
  MapPin,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatTime12Hour } from '../../lib/i18n.ts';
import { getRouteModeLabel } from '../../lib/exports.ts';
import type { Roster } from '../../lib/types.ts';

function getRosterPolicyLabel(r: Roster): string {
  if (r.tripType !== 'drop') return 'Pickup (Inward)';
  if (r.femaleFirstPolicy === false) return 'Standard Drop';
  const viol = r.routes.filter((rt) => rt.hasPolicyViolation).length;
  if (viol > 0) return `${viol} violation${viol === 1 ? '' : 's'}`;
  const missing = r.policySummary?.missingGenderCount ?? r.routes.reduce((s, rt) => s + (rt.unspecifiedGenderCount || 0), 0);
  if (missing > 0) return `Female-First (${missing} review)`;
  return 'Female-First OK';
}

export const DashboardView: React.FC = () => {
  const {
    activeCompany,
    offices,
    employees,
    vehicles,
    shifts,
    rosters,
    activeRoster,
    setActiveRosterId,
    setView,
  } = useApp();

  const hqOffice = offices.find((o) => o.id === 'off-mohali-hq') || offices[0];
  const latestRoster = activeRoster || rosters[0] || null;
  const assignedIds = new Set<string>();
  if (latestRoster) {
    for (const rt of latestRoster.routes) {
      for (const s of rt.stops) assignedIds.add(s.employeeId);
    }
  }

  const activeEmployees = employees.filter((e) => e.status === 'active');
  const assignedCount = assignedIds.size;
  const unassignedCount = Math.max(0, activeEmployees.length - assignedCount);
  const activeVehiclesCount = vehicles.filter((v) => v.available && v.status === 'active').length;
  const todayIso = new Date().toISOString().slice(0, 10);
  const todaysRostersCount = rosters.filter((r) => r.rosterDate === todayIso).length;

  const missingGenderCount = activeEmployees.filter(
    (e) => !e.gender && (!e.dropPriority || e.dropPriority === 'auto')
  ).length;
  const femaleCount = activeEmployees.filter((e) => e.gender === 'female' || e.dropPriority === 'female_first').length;
  const maleCount = activeEmployees.filter((e) => e.gender === 'male' || e.dropPriority === 'male_last').length;

  const kpis = [
    {
      label: 'Total Employees',
      value: activeEmployees.length,
      helper: `${femaleCount} F · ${maleCount} M · ${missingGenderCount} Unspecified`,
      icon: Users,
      valueClass: 'text-[#0B1F3A]',
      onClick: () => setView('employees'),
    },
    {
      label: 'Assigned',
      value: assignedCount,
      helper: latestRoster ? `${latestRoster.rosterNumber || `v${latestRoster.versionNumber || 1}`} (${latestRoster.tripType})` : 'No active roster',
      icon: UserCheck,
      valueClass: 'text-emerald-700',
      onClick: () => setView('map'),
    },
    {
      label: 'Unassigned',
      value: unassignedCount,
      helper: unassignedCount > 0 ? 'Shift mismatch or pending' : 'All active staff covered',
      icon: UserX,
      valueClass: unassignedCount > 0 ? 'text-amber-700' : 'text-[#0B1F3A]',
      onClick: () => setView(latestRoster ? 'map' : 'create_roster'),
    },
    {
      label: 'Active Vehicles',
      value: activeVehiclesCount,
      helper: `${vehicles.length} total fleet · ${latestRoster?.routes.length || 0} cabs in latest`,
      icon: Car,
      valueClass: 'text-[#0B1F3A]',
      onClick: () => setView('vehicles'),
    },
    {
      label: "Today's Rosters",
      value: todaysRostersCount,
      helper: `${rosters.length} saved total`,
      icon: FileSpreadsheet,
      valueClass: 'text-[#1D4ED8]',
      onClick: () => setView('map'),
    },
  ];

  const femaleFirstDefault = activeCompany?.settings?.femaleFirstDropPolicy ?? true;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-[#0B1F3A]">
            {activeCompany?.name || 'Operations Dashboard'}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            {activeCompany?.cin && (
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-500">
                <Building2 className="h-3.5 w-3.5 text-slate-400" />
                CIN: {activeCompany.cin}
              </span>
            )}
            {hqOffice && (
              <span className="inline-flex items-center gap-1.5 truncate max-w-2xl">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="truncate">{hqOffice.address}</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
              <ShieldCheck className={`h-3.5 w-3.5 ${femaleFirstDefault ? 'text-emerald-600' : 'text-slate-400'}`} />
              Drop Policy: {femaleFirstDefault ? 'Female-First, Male-Last' : 'Standard'}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            onClick={() => setView('map')}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Routes &amp; Map
          </button>
          <button
            onClick={() => setView('create_roster')}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162F54] transition-colors cursor-pointer"
          >
            <CalendarPlus className="h-4 w-4 text-[#F5C518]" />
            Create Roster
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <section className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              onClick={item.onClick}
              className="rounded-lg border border-slate-200 bg-white p-4 text-left transition-colors hover:border-slate-300 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500">{item.label}</span>
                <Icon className="h-4 w-4 text-slate-400 shrink-0" />
              </div>
              <div className={`mt-2 font-mono text-2xl font-bold tabular-nums ${item.valueClass}`}>
                {item.value}
              </div>
              <div className="mt-1 truncate text-[11px] text-slate-500">{item.helper}</div>
            </button>
          );
        })}
      </section>

      {/* Missing Gender Notice (only displayed when needed) */}
      {missingGenderCount > 0 && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <span className="font-semibold">
                {missingGenderCount} active employee{missingGenderCount === 1 ? ' has' : 's have'} no saved gender or drop priority.
              </span>{' '}
              SmartCab never guesses gender from names. Unspecified riders are flagged for review between female and male drop groups.
            </div>
          </div>
          <button
            onClick={() => setView('employees')}
            className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-50 cursor-pointer shrink-0"
          >
            Update Employees
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </section>
      )}

      {/* Main Split: Shift Summary & Recent Roster Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-slate-200 bg-white lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-bold text-[#0B1F3A]">Shift-wise Summary</h2>
            <button
              onClick={() => setView('schedule')}
              className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
            >
              Manage Shifts
            </button>
          </div>
          {shifts.length === 0 ? (
            <p className="px-5 py-6 text-xs text-slate-500">No shifts configured yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50/60 text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Shift</th>
                    <th className="px-3 py-2.5 font-medium">Timing</th>
                    <th className="px-5 py-2.5 text-right font-medium">Staff</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shifts.map((s) => {
                    const count = activeEmployees.filter((e) => e.shiftId === s.id).length;
                    const miss = activeEmployees.filter((e) => e.shiftId === s.id && !e.gender).length;
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/50">
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-1.5 font-semibold text-[#0B1F3A]">
                            <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                            <span>{s.name}</span>
                          </div>
                          {s.crossesMidnight && (
                            <div className="mt-0.5 text-[11px] text-amber-700">Overnight (ends next day)</div>
                          )}
                        </td>
                        <td className="px-3 py-3 font-mono text-[11px] tabular-nums text-slate-600">
                          {formatTime12Hour(s.startTime)} – {formatTime12Hour(s.endTime)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="font-mono font-semibold tabular-nums text-[#0B1F3A]">{count}</div>
                          {miss > 0 && (
                            <div className="text-[10px] text-amber-700">{miss} unspec.</div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-lg border border-slate-200 bg-white lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-bold text-[#0B1F3A]">Recent Roster Activity</h2>
            {rosters.length > 0 && (
              <button
                onClick={() => setView('map')}
                className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                View All Routes
              </button>
            )}
          </div>

          {rosters.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <div className="text-sm font-semibold text-[#0B1F3A]">No rosters created yet</div>
              <p className="mt-1 text-xs text-slate-500">
                Select employees and generate a driver-ready pickup or drop roster.
              </p>
              <button
                onClick={() => setView('create_roster')}
                className="mt-4 rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162F54] cursor-pointer"
              >
                Create First Roster
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50/60 text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Roster</th>
                    <th className="px-3 py-2.5 font-medium">Trip / Policy</th>
                    <th className="px-3 py-2.5 text-right font-medium">Assigned</th>
                    <th className="px-3 py-2.5 text-right font-medium">Cabs</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-5 py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rosters.slice(0, 7).map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/50">
                      <td className="px-5 py-3">
                        <div className="font-semibold text-[#0B1F3A]">
                          {r.rosterNumber || `v${r.versionNumber || 1}`} · {r.shiftName}
                        </div>
                        <div className="font-mono text-[11px] tabular-nums text-slate-500">
                          {r.rosterDate} · <span className="font-sans">{getRouteModeLabel(r.routingMode)}</span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-slate-700">
                        <div className="capitalize font-medium">{r.tripType}</div>
                        <div className="text-[11px] text-slate-500">{getRosterPolicyLabel(r)}</div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                        {r.assignedEmployees}/{r.totalEmployees}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                        {r.routes.length}
                      </td>
                      <td className="px-3 py-3 capitalize text-slate-700">
                        {r.status}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          onClick={() => {
                            setActiveRosterId(r.id);
                            setView('map');
                          }}
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
