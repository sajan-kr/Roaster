import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarPlus,
  Car,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  MapPin,
  Route,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatTime12Hour } from '../../lib/i18n.ts';
import { getRouteModeLabel } from '../../lib/exports.ts';
import { isStrictVerifiedStatus, resolveEmployeeVerificationStatus } from '../../lib/locationStatus.ts';
import type { Roster } from '../../lib/types.ts';

function getHonestRosterWorkflowStatus(r: Roster): { label: string; className: string } {
  const unassigned = r.unassigned?.length ?? Math.max(0, r.totalEmployees - r.assignedEmployees);
  if (r.status === 'locked' && unassigned === 0 && r.routes.length > 0) {
    return { label: 'Completed', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' };
  }
  if (r.status === 'locked' || r.status === 'approved') {
    return {
      label: unassigned > 0 ? 'Partially Completed' : r.status === 'locked' ? 'Completed' : 'Approved',
      className:
        unassigned > 0
          ? 'border-amber-200 bg-amber-50 text-amber-800'
          : 'border-emerald-200 bg-emerald-50 text-emerald-700',
    };
  }
  if (r.routes.length === 0) {
    return { label: 'Review Required', className: 'border-red-200 bg-red-50 text-red-700' };
  }
  if (unassigned > 0) {
    return { label: 'Partially Completed', className: 'border-amber-200 bg-amber-50 text-amber-800' };
  }
  return { label: 'Draft', className: 'border-slate-200 bg-slate-100 text-slate-700' };
}

export const DashboardView: React.FC = () => {
  const {
    activeCompany,
    employees,
    vehicles,
    shifts,
    rosters,
    activeRoster,
    setActiveRosterId,
    setView,
    t,
  } = useApp();

  let verifiedCount = 0;
  let approximateCount = 0;
  let needsCorrectionCount = 0;

  for (const e of employees) {
    const st = resolveEmployeeVerificationStatus(e);
    if (isStrictVerifiedStatus(st)) verifiedCount += 1;
    else if (st === 'approximate') approximateCount += 1;
    else needsCorrectionCount += 1;
  }

  const latestRoster = activeRoster || rosters[0] || null;
  const assignedIds = new Set<string>();
  if (latestRoster) {
    for (const rt of latestRoster.routes) {
      for (const s of rt.stops) assignedIds.add(s.employeeId);
    }
  }
  const assignedCount = assignedIds.size;
  const unassignedCount = Math.max(0, employees.length - assignedCount);

  const totalRoutes = latestRoster ? latestRoster.routes.length : 0;
  const availableActiveVehicles = vehicles.filter((v) => v.available && v.status === 'active').length;
  const vehiclesRequired = latestRoster
    ? latestRoster.routes.length
    : verifiedCount + approximateCount > 0
    ? Math.ceil((verifiedCount + approximateCount) / Math.max(1, Math.round(vehicles[0]?.capacity || 4)))
    : 0;
  const rosterApprovalMeta = !latestRoster
    ? { label: 'No Roster Yet', tone: 'text-slate-700', helper: 'Generate a roster to begin approval' }
    : latestRoster.status === 'locked'
    ? { label: 'Locked', tone: 'text-emerald-700', helper: `Version v${latestRoster.versionNumber || 1} finalized` }
    : latestRoster.status === 'approved'
    ? { label: 'Approved', tone: 'text-emerald-700', helper: `Version v${latestRoster.versionNumber || 1} approved` }
    : { label: 'Draft', tone: 'text-[#1D4ED8]', helper: `Version v${latestRoster.versionNumber || 1} awaiting approval` };

  const overallStatus = (() => {
    if (employees.length === 0) {
      return { label: 'Draft', tone: 'border-slate-200 bg-slate-100 text-slate-700', note: 'Add employees to start' };
    }
    if (!latestRoster) {
      return { label: 'Draft', tone: 'border-blue-200 bg-blue-50 text-blue-700', note: 'Ready to generate cab roster directly from addresses' };
    }
    if (latestRoster.routes.length === 0) {
      return { label: 'Review Required', tone: 'border-red-200 bg-red-50 text-red-700', note: 'Latest roster has no assigned routes' };
    }
    if (unassignedCount > 0) {
      return {
        label: 'Partially Completed',
        tone: 'border-amber-200 bg-amber-50 text-amber-800',
        note: `${assignedCount}/${employees.length} assigned · ${unassignedCount} unassigned`,
      };
    }
    if (latestRoster.status === 'locked' || latestRoster.status === 'approved') {
      return { label: 'Completed', tone: 'border-emerald-200 bg-emerald-50 text-emerald-700', note: 'All employees assigned in roster' };
    }
    return { label: 'Draft', tone: 'border-blue-200 bg-blue-50 text-blue-700', note: 'Review and approve the latest roster' };
  })();

  const kpis = [
    {
      label: 'Total Employees',
      value: employees.length,
      helper: 'Active directory records',
      icon: Users,
      tone: 'text-[#0B1F3A]',
      bg: 'bg-slate-100',
      onClick: () => setView('employees'),
    },
    {
      label: 'Verified',
      value: verifiedCount,
      helper: 'Exact, locality, or manually confirmed',
      icon: CheckCircle2,
      tone: 'text-emerald-700',
      bg: 'bg-emerald-50',
      onClick: () => setView('address_verification'),
    },
    {
      label: 'Approximate',
      value: approximateCount,
      helper: 'Sector/locality — review recommended',
      icon: MapPin,
      tone: 'text-blue-700',
      bg: 'bg-blue-50',
      onClick: () => setView('address_verification'),
    },
    {
      label: 'Needs Correction',
      value: needsCorrectionCount,
      helper: needsCorrectionCount > 0 ? 'Missing, failed, or needs review' : 'All pins checked',
      icon: AlertTriangle,
      tone: needsCorrectionCount > 0 ? 'text-amber-700' : 'text-emerald-700',
      bg: needsCorrectionCount > 0 ? 'bg-amber-50' : 'bg-emerald-50',
      onClick: () => setView('address_verification'),
    },
    {
      label: 'Assigned',
      value: assignedCount,
      helper: latestRoster ? `In latest roster (v${latestRoster.versionNumber || 1})` : 'No roster generated yet',
      icon: UserCheck,
      tone: 'text-emerald-700',
      bg: 'bg-emerald-50',
      onClick: () => setView('map'),
    },
    {
      label: 'Unassigned',
      value: unassignedCount,
      helper: unassignedCount > 0 ? 'Pending verification or routing' : 'Everyone assigned',
      icon: UserX,
      tone: unassignedCount > 0 ? 'text-amber-700' : 'text-[#0B1F3A]',
      bg: unassignedCount > 0 ? 'bg-amber-50' : 'bg-slate-100',
      onClick: () => setView(latestRoster ? 'map' : 'create_roster'),
    },
    {
      label: 'Total Routes',
      value: totalRoutes,
      helper: `${rosters.length} saved roster version${rosters.length === 1 ? '' : 's'}`,
      icon: Route,
      tone: 'text-[#1D4ED8]',
      bg: 'bg-blue-50',
      onClick: () => setView('map'),
    },
    {
      label: 'Vehicles Required',
      value: vehiclesRequired,
      helper: latestRoster ? 'Based on latest roster routes' : 'Estimated from routable staff',
      icon: Car,
      tone: 'text-[#1D4ED8]',
      bg: 'bg-blue-50',
      onClick: () => setView('vehicles'),
    },
  ];

  const steps = [
    { num: '1', title: 'Select Employees', desc: 'Load saved staff or import' },
    { num: '2', title: 'Shift & Date', desc: 'Pick shift, office & cab size' },
    { num: '3', title: 'Generate Roster', desc: 'No verification required' },
    { num: '4', title: 'Edit & Save', desc: 'Drag, swap, approve & export' },
  ];

  return (
    <div className="space-y-6">
      {/* Page Heading */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-[#0B1F3A]">
              {activeCompany?.name || 'SmartCab Operations'}
            </h1>
            <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${overallStatus.tone}`}>
              <ClipboardCheck className="h-3.5 w-3.5" />
              {overallStatus.label}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {overallStatus.note} · {activeCompany?.city || 'Your city'}
          </p>
        </div>
        <button
          onClick={() => setView('create_roster')}
          className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1E40AF] transition-colors cursor-pointer"
        >
          <CalendarPlus className="h-4 w-4" />
          {t.createNewRoster}
        </button>
      </div>

      {/* Exact 8-Metric Honest Breakdown */}
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              onClick={item.onClick}
              className="group rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-[#1D4ED8]/40 cursor-pointer"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="text-xs font-medium text-slate-600">{item.label}</div>
                <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${item.bg} ${item.tone}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <div className={`mt-2 font-mono text-3xl font-bold tabular-nums ${item.tone}`}>
                {item.value}
              </div>
              <div className="mt-1 text-xs text-slate-500">{item.helper}</div>
            </button>
          );
        })}
      </section>

      {/* Fleet Availability & Roster Approval Status */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <button
          onClick={() => setView('vehicles')}
          className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-5 py-4 text-left transition-colors hover:border-[#1D4ED8]/40 cursor-pointer"
        >
          <div>
            <div className="text-xs font-medium text-slate-600">Fleet Availability</div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#0B1F3A]">
              {availableActiveVehicles} / {vehicles.length}
              <span className="ml-2 font-sans text-xs font-medium text-slate-500">active & available cabs</span>
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              {vehicles.length === 0
                ? 'No fleet vehicles registered — cab types recommended automatically'
                : `${Math.max(0, vehicles.length - availableActiveVehicles)} unavailable or in maintenance`}
            </div>
          </div>
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#1D4ED8]">
            <Car className="h-5 w-5" />
          </span>
        </button>

        <button
          onClick={() => setView(latestRoster ? 'map' : 'create_roster')}
          className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-5 py-4 text-left transition-colors hover:border-[#1D4ED8]/40 cursor-pointer"
        >
          <div>
            <div className="text-xs font-medium text-slate-600">Roster Approval Status</div>
            <div className={`mt-1 text-xl font-bold ${rosterApprovalMeta.tone}`}>
              {rosterApprovalMeta.label}
            </div>
            <div className="mt-0.5 text-xs text-slate-500">
              {rosterApprovalMeta.helper}
              {latestRoster ? ` · ${latestRoster.rosterDate}` : ''}
            </div>
          </div>
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[#0B1F3A]">
            <ClipboardCheck className="h-5 w-5" />
          </span>
        </button>
      </section>

      {/* Simple 4-Step Workflow Strip */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#0B1F3A]">How to Create a Cab Roster</h2>
            <p className="text-xs text-slate-500">Follow four simple steps to turn an employee list into ready cab routes.</p>
          </div>
          <button
            onClick={() => setView('create_roster')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8] hover:text-[#1E40AF] cursor-pointer"
          >
            Start now
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((st) => (
            <button
              key={st.num}
              onClick={() => setView('create_roster')}
              className="flex items-start gap-3 rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5 text-left hover:border-[#F5C518] hover:bg-amber-50/30 transition-colors cursor-pointer"
            >
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F5C518] font-mono text-xs font-bold text-[#0B1F3A]">
                {st.num}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#0B1F3A]">{st.title}</div>
                <div className="mt-0.5 text-[11px] text-slate-500">{st.desc}</div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Active Shifts & Latest Rosters */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Shifts Summary */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0B1F3A]">Active Shifts</h2>
            <button
              onClick={() => setView('schedule')}
              className="text-xs font-semibold text-[#1D4ED8] hover:text-[#1E40AF] cursor-pointer"
            >
              Manage Shifts
            </button>
          </div>
          {shifts.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">No shifts configured yet. Add a shift in Shift Management.</p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100">
              {shifts.map((s) => {
                const count = employees.filter((e) => e.shiftId === s.id).length;
                return (
                  <div key={s.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-bold text-[#0B1F3A]">
                        <Clock className="h-3.5 w-3.5 text-[#1D4ED8] shrink-0" />
                        <span className="truncate">{s.name}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-600 tabular-nums">
                        {formatTime12Hour(s.startTime)} – {formatTime12Hour(s.endTime)}
                        {s.crossesMidnight && (
                          <span className="ml-2 font-medium text-amber-700">Overnight (ends next day)</span>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-xs font-semibold text-slate-700 tabular-nums">
                      {count} emp
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Latest Rosters */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0B1F3A]">Recent Cab Rosters</h2>
            {rosters.length > 0 && (
              <button
                onClick={() => setView('map')}
                className="text-xs font-semibold text-[#1D4ED8] hover:text-[#1E40AF] cursor-pointer"
              >
                Open Routes &amp; Map
              </button>
            )}
          </div>

          {rosters.length === 0 ? (
            <div className="mt-4 flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-[#F8FAFC] px-6 py-10 text-center">
              <MapPin className="h-7 w-7 text-slate-400" />
              <div className="mt-2 text-sm font-semibold text-[#0B1F3A]">No rosters created yet</div>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                Upload an employee image, Excel sheet, or pick your saved employees to generate your first cab roster.
              </p>
              <button
                onClick={() => setView('create_roster')}
                className="mt-4 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
              >
                {t.createNewRoster}
              </button>
            </div>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Date &amp; Shift</th>
                    <th className="py-2 pr-3 font-medium">Assigned</th>
                    <th className="py-2 pr-3 font-medium">Cabs</th>
                    <th className="py-2 pr-3 font-medium">Workflow Status</th>
                    <th className="py-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rosters.slice(0, 6).map((r) => {
                    const wf = getHonestRosterWorkflowStatus(r);
                    return (
                      <tr key={r.id}>
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold text-[#0B1F3A]">
                            {r.rosterNumber || `v${r.versionNumber || 1}`} · {r.shiftName}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {r.rosterDate} · <span className="capitalize">{r.tripType}</span> · <span className="font-sans">{getRouteModeLabel(r.routingMode)}</span>
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-700">
                          {r.assignedEmployees}/{r.totalEmployees}
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-700">
                          {r.routes.length}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-semibold ${wf.className}`}>
                            {wf.label}
                          </span>
                          <span className="ml-1.5 text-[10px] text-slate-400 capitalize">{r.status}</span>
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            onClick={() => {
                              setActiveRosterId(r.id);
                              setView('map');
                            }}
                            className="rounded-md border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-[#1D4ED8] hover:bg-blue-50 cursor-pointer"
                          >
                            View Routes
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
