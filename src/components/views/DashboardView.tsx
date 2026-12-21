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
  Users,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatTime12Hour } from '../../lib/i18n.ts';
import { isStrictVerifiedStatus, resolveEmployeeVerificationStatus } from '../../lib/locationStatus.ts';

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

  const readyEmployees = employees.filter(
    (e) => e.status === 'active' && isStrictVerifiedStatus(resolveEmployeeVerificationStatus(e))
  );
  const needsAddressCheck = employees.filter(
    (e) => !isStrictVerifiedStatus(resolveEmployeeVerificationStatus(e))
  );
  const pendingApprovals = rosters.filter((r) => r.status === 'draft').length;

  const estimatedVehiclesNeeded = activeRoster
    ? activeRoster.routes.length
    : readyEmployees.length > 0
    ? Math.ceil(readyEmployees.length / Math.max(1, Math.round(vehicles[0]?.capacity || 4)))
    : 0;

  const totalRoutesGenerated = rosters.reduce((sum, r) => sum + r.routes.length, 0);

  const kpis = [
    {
      label: 'Total Employees',
      value: employees.length,
      helper: 'In company directory',
      icon: Users,
      tone: 'text-[#0B1F3A]',
      bg: 'bg-slate-100',
      onClick: () => setView('employees'),
    },
    {
      label: "Ready for Today's Roster",
      value: readyEmployees.length,
      helper: 'Strictly verified & active',
      icon: CheckCircle2,
      tone: 'text-emerald-700',
      bg: 'bg-emerald-50',
      onClick: () => setView('address_verification'),
    },
    {
      label: 'Total Vehicles Required',
      value: estimatedVehiclesNeeded,
      helper: activeRoster ? 'From latest roster' : 'Estimated from fleet size',
      icon: Car,
      tone: 'text-[#1D4ED8]',
      bg: 'bg-blue-50',
      onClick: () => setView('vehicles'),
    },
    {
      label: 'Routes Generated',
      value: totalRoutesGenerated,
      helper: `${rosters.length} saved roster${rosters.length === 1 ? '' : 's'}`,
      icon: Route,
      tone: 'text-[#1D4ED8]',
      bg: 'bg-blue-50',
      onClick: () => setView('map'),
    },
    {
      label: 'Needs Address Verification',
      value: needsAddressCheck.length,
      helper: needsAddressCheck.length > 0 ? 'Review before routing' : 'All pins verified',
      icon: AlertTriangle,
      tone: needsAddressCheck.length > 0 ? 'text-amber-700' : 'text-emerald-700',
      bg: needsAddressCheck.length > 0 ? 'bg-amber-50' : 'bg-emerald-50',
      onClick: () => setView('address_verification'),
    },
    {
      label: 'Pending Roster Approvals',
      value: pendingApprovals,
      helper: pendingApprovals > 0 ? 'Draft rosters awaiting review' : 'Nothing pending',
      icon: ClipboardCheck,
      tone: pendingApprovals > 0 ? 'text-amber-700' : 'text-[#0B1F3A]',
      bg: pendingApprovals > 0 ? 'bg-amber-50' : 'bg-slate-100',
      onClick: () => setView('map'),
    },
  ];

  const steps = [
    { num: '1', title: 'Select Company & Shift', desc: 'Pick office & overnight timing' },
    { num: '2', title: 'Add Employees', desc: 'Upload image, Excel, or type' },
    { num: '3', title: 'Verify Addresses', desc: 'Check pickup pins on map' },
    { num: '4', title: 'Generate Cab Routes', desc: 'Review & download sheets' },
  ];

  return (
    <div className="space-y-6">
      {/* Page Heading */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B1F3A]">
            {activeCompany?.name || 'SmartCab Operations'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Daily overview of employees, shifts, vehicles, and cab rosters in {activeCompany?.city || 'your city'}.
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

      {/* Exact 6 KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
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
                          <span className="ml-2 font-medium text-amber-700">Overnight (+1 day)</span>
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
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rosters.slice(0, 5).map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-[#0B1F3A]">{r.shiftName}</div>
                        <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {r.rosterDate} · <span className="capitalize">{r.tripType}</span>
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-700">
                        {r.assignedEmployees}/{r.totalEmployees}
                      </td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-700">
                        {r.routes.length}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`font-semibold capitalize ${
                            r.status === 'locked'
                              ? 'text-[#0B1F3A]'
                              : r.status === 'approved'
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {r.status}
                        </span>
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
