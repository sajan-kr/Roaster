import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarPlus,
  Car,
  ClipboardCheck,
  Clock,
  FileBarChart2,
  FileSpreadsheet,
  MapPin,
  ShieldCheck,
  UserCheck,
  UserCog,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatTime12Hour } from '../../lib/i18n.ts';
import type { Roster } from '../../lib/types.ts';
import { InlineStatusText, getRosterStatusTone } from '../ui/Primitives.tsx';

function getRosterPolicyInfo(r: Roster): { label: string; tone: 'teal' | 'warning' | 'error' | 'muted' } {
  if (r.tripType !== 'drop') return { label: 'Pickup (Inward)', tone: 'muted' };
  if (r.femaleFirstPolicy === false) return { label: 'Standard Drop', tone: 'muted' };
  const viol = r.routes.filter((rt) => rt.hasPolicyViolation).length;
  if (viol > 0) return { label: `${viol} violation${viol === 1 ? '' : 's'}`, tone: 'error' };
  const missing = r.policySummary?.missingGenderCount ?? r.routes.reduce((s, rt) => s + (rt.unspecifiedGenderCount || 0), 0);
  if (missing > 0) return { label: `Review (${missing})`, tone: 'warning' };
  return { label: 'Female-First OK', tone: 'teal' };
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
  const activeEmployees = useMemo(() => employees.filter((e) => e.status === 'active'), [employees]);

  const assignedIds = useMemo(() => {
    const ids = new Set<string>();
    if (latestRoster) {
      for (const rt of latestRoster.routes) {
        for (const s of rt.stops) ids.add(s.employeeId);
      }
    }
    return ids;
  }, [latestRoster]);

  const assignedCount = assignedIds.size;
  const unassignedCount = Math.max(0, activeEmployees.length - assignedCount);
  const activeVehiclesCount = vehicles.filter((v) => v.available && v.status === 'active').length;
  const todayIso = new Date().toISOString().slice(0, 10);
  const todaysRostersCount = rosters.filter((r) => r.rosterDate === todayIso).length;
  const pendingApprovalsCount = rosters.filter((r) => r.status === 'draft').length;

  const missingShiftCount = activeEmployees.filter((e) => !e.shiftId).length;
  const missingAddressCount = activeEmployees.filter(
    (e) => !(e.address?.addressLine || e.locality || '').trim()
  ).length;
  const missingGenderCount = activeEmployees.filter(
    (e) => !e.gender && (!e.dropPriority || e.dropPriority === 'auto')
  ).length;
  const femaleCount = activeEmployees.filter((e) => e.gender === 'female' || e.dropPriority === 'female_first').length;
  const maleCount = activeEmployees.filter((e) => e.gender === 'male' || e.dropPriority === 'male_last').length;

  const capacityIssuesCount = rosters.reduce(
    (sum, r) => sum + r.routes.filter((rt) => rt.stops.length > rt.capacity).length,
    0
  );
  const policyViolationRoutes = rosters.reduce(
    (sum, r) => sum + r.routes.filter((rt) => rt.tripType === 'drop' && rt.hasPolicyViolation).length,
    0
  );

  const shiftOperations = useMemo(() => {
    return shifts.map((s) => {
      const staff = activeEmployees.filter((e) => e.shiftId === s.id);
      const shiftRosters = rosters.filter((r) => r.shiftId === s.id);
      const latestForShift = shiftRosters.find((r) => r.rosterDate === todayIso) || shiftRosters[0] || null;
      const vehiclesRequired = latestForShift ? latestForShift.routes.length : 0;
      const vehiclesAssigned = latestForShift
        ? latestForShift.routes.filter((rt) => Boolean(rt.vehicleId) && !rt.vehicleId.startsWith('type:')).length
        : 0;
      const pendingDrivers = latestForShift
        ? latestForShift.routes.filter((rt) => !rt.driverName || rt.driverName === 'Pending Assignment').length
        : 0;
      return {
        shift: s,
        passengers: staff.length,
        roster: latestForShift,
        vehiclesRequired,
        vehiclesAssigned,
        pendingDrivers,
      };
    });
  }, [shifts, activeEmployees, rosters, todayIso]);

  const operationalAlerts = useMemo(() => {
    const items: Array<{
      id: string;
      severity: 'error' | 'warning';
      title: string;
      detail: string;
      actionLabel: string;
      onAction: () => void;
    }> = [];
    if (capacityIssuesCount > 0) {
      items.push({
        id: 'cap',
        severity: 'error',
        title: `${capacityIssuesCount} route${capacityIssuesCount === 1 ? '' : 's'} exceed vehicle capacity`,
        detail: 'Move passengers or adjust cab size before approving.',
        actionLabel: 'Review Routes',
        onAction: () => setView('map'),
      });
    }
    if (policyViolationRoutes > 0) {
      items.push({
        id: 'policy',
        severity: 'error',
        title: `${policyViolationRoutes} drop route${policyViolationRoutes === 1 ? '' : 's'} violate female-first order`,
        detail: 'Use Sort Routes -> Gender Priority or Optimized Road to restore compliance.',
        actionLabel: 'Fix Sequence',
        onAction: () => setView('map'),
      });
    }
    if (missingShiftCount > 0) {
      items.push({
        id: 'shift',
        severity: 'warning',
        title: `${missingShiftCount} employee${missingShiftCount === 1 ? '' : 's'} missing shift assignment`,
        detail: 'Assign a shift so strict shift filtering includes them cleanly.',
        actionLabel: 'Assign Shifts',
        onAction: () => setView('employees'),
      });
    }
    if (missingAddressCount > 0) {
      items.push({
        id: 'addr',
        severity: 'warning',
        title: `${missingAddressCount} employee${missingAddressCount === 1 ? '' : 's'} missing residential address`,
        detail: 'Employees without an address are listed as unassigned during roster generation.',
        actionLabel: 'Update Addresses',
        onAction: () => setView('employees'),
      });
    }
    if (missingGenderCount > 0) {
      items.push({
        id: 'gender',
        severity: 'warning',
        title: `${missingGenderCount} employee${missingGenderCount === 1 ? '' : 's'} missing gender / drop priority`,
        detail: 'SmartCab never guesses gender from names. Unspecified riders are flagged for review.',
        actionLabel: 'Update Employees',
        onAction: () => setView('employees'),
      });
    }
    if (unassignedCount > 0 && latestRoster) {
      items.push({
        id: 'unassigned',
        severity: 'warning',
        title: `${unassignedCount} active employee${unassignedCount === 1 ? '' : 's'} not assigned in latest roster`,
        detail: `Check ${latestRoster.rosterNumber || `v${latestRoster.versionNumber || 1}`} for shift mismatch or missing data.`,
        actionLabel: 'Open Roster',
        onAction: () => setView('map'),
      });
    }
    return items;
  }, [
    capacityIssuesCount,
    policyViolationRoutes,
    missingShiftCount,
    missingAddressCount,
    missingGenderCount,
    unassignedCount,
    latestRoster,
    setView,
  ]);

  const kpis = [
    {
      label: 'Total Employees',
      value: activeEmployees.length,
      helper: `${femaleCount} F · ${maleCount} M · ${missingGenderCount} Unspec.`,
      icon: Users,
      valueClass: 'text-[#17243A]',
      onClick: () => setView('employees'),
    },
    {
      label: 'Assigned',
      value: assignedCount,
      helper: latestRoster ? `${latestRoster.rosterNumber || `v${latestRoster.versionNumber || 1}`}` : 'No active roster',
      icon: UserCheck,
      valueClass: 'text-[#168C83]',
      onClick: () => setView('map'),
    },
    {
      label: 'Unassigned',
      value: unassignedCount,
      helper: unassignedCount > 0 ? 'Needs review' : 'All staff covered',
      icon: UserX,
      valueClass: unassignedCount > 0 ? 'text-[#B57B10]' : 'text-[#17243A]',
      onClick: () => setView(latestRoster ? 'map' : 'create_roster'),
    },
    {
      label: 'Active Vehicles',
      value: activeVehiclesCount,
      helper: `${vehicles.length} total fleet`,
      icon: Car,
      valueClass: 'text-[#17243A]',
      onClick: () => setView('vehicles'),
    },
    {
      label: "Today's Rosters",
      value: todaysRostersCount,
      helper: `${rosters.length} total saved`,
      icon: FileSpreadsheet,
      valueClass: 'text-[#17243A]',
      onClick: () => setView('all_rosters'),
    },
    {
      label: 'Pending Approvals',
      value: pendingApprovalsCount,
      helper: pendingApprovalsCount > 0 ? 'Draft rosters awaiting sign-off' : 'All rosters finalized',
      icon: ClipboardCheck,
      valueClass: pendingApprovalsCount > 0 ? 'text-[#B57B10]' : 'text-[#168C83]',
      onClick: () => setView('all_rosters'),
    },
  ];

  const femaleFirstDefault = activeCompany?.settings?.femaleFirstDropPolicy ?? true;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E3E8EF] pb-5">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-[#17243A] sm:text-2xl">
            {activeCompany?.name || 'Operations Dashboard'}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#697586]">
            {activeCompany?.cin && (
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                <Building2 className="h-3.5 w-3.5 text-[#697586]" />
                CIN: {activeCompany.cin}
              </span>
            )}
            {hqOffice && (
              <span className="inline-flex items-center gap-1.5 truncate max-w-2xl">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#697586]" />
                <span className="truncate">{hqOffice.address}</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 font-medium text-[#202B3C]">
              <ShieldCheck className={`h-3.5 w-3.5 ${femaleFirstDefault ? 'text-[#168C83]' : 'text-[#697586]'}`} />
              Drop Policy: {femaleFirstDefault ? 'Female-First, Male-Last' : 'Standard'}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            onClick={() => setView('all_rosters')}
            className="rounded-lg border border-[#E3E8EF] bg-white px-4 py-2 text-xs font-semibold text-[#17243A] hover:bg-[#F4F6F9] transition-colors cursor-pointer"
          >
            All Rosters
          </button>
          <button
            onClick={() => setView('create_roster')}
            className="inline-flex items-center gap-2 rounded-lg bg-[#F4BC36] px-4 py-2 text-xs font-bold text-[#17243A] hover:bg-[#E0A822] transition-colors cursor-pointer"
          >
            <CalendarPlus className="h-4 w-4" />
            Create Roster
          </button>
        </div>
      </div>

      {/* 6 KPI Cards */}
      <section className="grid grid-cols-2 gap-3.5 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              onClick={item.onClick}
              className="rounded-lg border border-[#E3E8EF] bg-white p-4 text-left transition-colors hover:border-[#17243A]/30 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#697586]">{item.label}</span>
                <Icon className="h-4 w-4 text-[#697586] shrink-0" />
              </div>
              <div className={`mt-2 font-mono text-2xl font-bold tabular-nums ${item.valueClass}`}>
                {item.value}
              </div>
              <div className="mt-1 truncate text-[11px] text-[#697586]">{item.helper}</div>
            </button>
          );
        })}
      </section>

      {/* D. Quick Actions */}
      <section className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E3E8EF] bg-white px-4 py-3">
        <span className="mr-2 text-xs font-semibold text-[#17243A]">Quick Actions:</span>
        {[
          { label: 'Create Roster', icon: CalendarPlus, view: 'create_roster' as const, primary: true },
          { label: 'Add Employee', icon: UserPlus, view: 'add_employee' as const },
          { label: 'Add Vehicle', icon: Car, view: 'vehicles' as const },
          { label: 'Manage Drivers', icon: UserCog, view: 'drivers' as const },
          { label: 'View Reports', icon: FileBarChart2, view: 'reports' as const },
        ].map((a) => {
          const Icon = a.icon;
          return (
            <button
              key={a.label}
              onClick={() => setView(a.view)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                a.primary
                  ? 'bg-[#17243A] text-white hover:bg-[#1E2F4A]'
                  : 'border border-[#E3E8EF] bg-[#F4F6F9] text-[#202B3C] hover:bg-[#E3E8EF]/60'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${a.primary ? 'text-[#F4BC36]' : 'text-[#697586]'}`} />
              {a.label}
            </button>
          );
        })}
      </section>

      {/* A. Today's Operations & C. Operational Alerts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-[#E3E8EF] bg-white lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[#E3E8EF] px-5 py-3.5">
            <h2 className="text-sm font-bold text-[#17243A]">Today&apos;s Operations</h2>
            <button
              onClick={() => setView('schedule')}
              className="text-xs font-semibold text-[#168C83] hover:underline cursor-pointer"
            >
              Manage Shifts
            </button>
          </div>
          {shiftOperations.length === 0 ? (
            <p className="px-5 py-8 text-xs text-[#697586]">No shifts configured yet. Add a shift to start planning operations.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E3E8EF] bg-[#F4F6F9] text-[#697586]">
                  <tr>
                    <th className="px-5 py-2.5 font-semibold">Shift &amp; Timing</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Passengers</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Vehicles Req.</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Assigned</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Pending Drv.</th>
                    <th className="px-5 py-2.5 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E8EF]">
                  {shiftOperations.map(({ shift, passengers, roster, vehiclesRequired, vehiclesAssigned, pendingDrivers }) => (
                    <tr key={shift.id} className="hover:bg-[#F4F6F9]/50">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-1.5 font-semibold text-[#17243A]">
                          <Clock className="h-3.5 w-3.5 text-[#697586] shrink-0" />
                          <span>{shift.name}</span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#697586]">
                          {formatTime12Hour(shift.startTime)} – {formatTime12Hour(shift.endTime)}
                          {shift.crossesMidnight ? ' · Overnight' : ''}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-[#202B3C]">
                        {passengers}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#202B3C]">
                        {vehiclesRequired}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#168C83] font-semibold">
                        {vehiclesAssigned}
                      </td>
                      <td className={`px-3 py-3 text-right font-mono tabular-nums font-semibold ${pendingDrivers > 0 ? 'text-[#B57B10]' : 'text-[#697586]'}`}>
                        {pendingDrivers}
                      </td>
                      <td className="px-5 py-3">
                        {roster ? (
                          <button
                            onClick={() => {
                              setActiveRosterId(roster.id);
                              setView('map');
                            }}
                            className="cursor-pointer"
                          >
                            <InlineStatusText
                              tone={getRosterStatusTone(roster.status)}
                              label={roster.status.charAt(0).toUpperCase() + roster.status.slice(1)}
                            />
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#697586]">Not generated</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* C. Operational Alerts */}
        <section className="rounded-lg border border-[#E3E8EF] bg-white lg:col-span-5">
          <div className="flex items-center justify-between border-b border-[#E3E8EF] px-5 py-3.5">
            <h2 className="text-sm font-bold text-[#17243A]">Operational Alerts</h2>
            <span className="font-mono text-xs font-semibold tabular-nums text-[#697586]">
              {operationalAlerts.length} active
            </span>
          </div>
          {operationalAlerts.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <div className="text-sm font-semibold text-[#168C83]">All checks clear</div>
              <p className="mt-1 text-xs text-[#697586]">
                No missing shifts, capacity issues, or policy violations detected.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E3E8EF]">
              {operationalAlerts.map((al) => (
                <div key={al.id} className="flex items-start justify-between gap-3 px-5 py-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        al.severity === 'error' ? 'text-[#D9534F]' : 'text-[#D99A20]'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#202B3C]">{al.title}</div>
                      <div className="mt-0.5 text-[11px] text-[#697586]">{al.detail}</div>
                    </div>
                  </div>
                  <button
                    onClick={al.onAction}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E3E8EF] bg-[#F4F6F9] px-2.5 py-1 text-[11px] font-semibold text-[#17243A] hover:bg-[#E3E8EF] cursor-pointer"
                  >
                    {al.actionLabel}
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* B. Recent Rosters */}
      <section className="rounded-lg border border-[#E3E8EF] bg-white">
        <div className="flex items-center justify-between border-b border-[#E3E8EF] px-5 py-3.5">
          <h2 className="text-sm font-bold text-[#17243A]">Recent Rosters</h2>
          {rosters.length > 0 && (
            <button
              onClick={() => setView('all_rosters')}
              className="text-xs font-semibold text-[#168C83] hover:underline cursor-pointer"
            >
              View All Rosters
            </button>
          )}
        </div>

        {rosters.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <div className="text-sm font-semibold text-[#17243A]">No rosters created yet</div>
            <p className="mt-1 text-xs text-[#697586]">
              Import or add employees, then generate a driver-ready pickup or drop roster.
            </p>
            <button
              onClick={() => setView('create_roster')}
              className="mt-4 rounded-lg bg-[#F4BC36] px-4 py-2 text-xs font-bold text-[#17243A] hover:bg-[#E0A822] cursor-pointer"
            >
              Create First Roster
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E3E8EF] bg-[#F4F6F9] text-[#697586]">
                <tr>
                  <th className="px-5 py-2.5 font-semibold">Roster Number</th>
                  <th className="px-3 py-2.5 font-semibold">Date</th>
                  <th className="px-3 py-2.5 font-semibold">Shift</th>
                  <th className="px-3 py-2.5 font-semibold">Trip / Policy</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Vehicles</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Employees</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-5 py-2.5 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E8EF]">
                {rosters.slice(0, 8).map((r) => {
                  const policy = getRosterPolicyInfo(r);
                  return (
                    <tr key={r.id} className="hover:bg-[#F4F6F9]/50">
                      <td className="px-5 py-3 font-mono font-bold text-[#17243A]">
                        {r.rosterNumber || `v${r.versionNumber || 1}`}
                      </td>
                      <td className="px-3 py-3 font-mono tabular-nums text-[#202B3C]">{r.rosterDate}</td>
                      <td className="px-3 py-3 text-[#202B3C]">{r.shiftName}</td>
                      <td className="px-3 py-3">
                        <span className="capitalize font-medium text-[#202B3C]">{r.tripType}</span>
                        <span className="mx-1.5 text-[#E3E8EF]">·</span>
                        <InlineStatusText tone={policy.tone} label={policy.label} />
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#202B3C]">
                        {r.routes.length}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#202B3C]">
                        {r.assignedEmployees}/{r.totalEmployees}
                      </td>
                      <td className="px-3 py-3">
                        <InlineStatusText
                          tone={getRosterStatusTone(r.status)}
                          label={r.status.charAt(0).toUpperCase() + r.status.slice(1)}
                          showIcon={r.status === 'approved'}
                        />
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          onClick={() => {
                            setActiveRosterId(r.id);
                            setView('map');
                          }}
                          className="rounded-md border border-[#E3E8EF] bg-white px-3 py-1 text-[11px] font-semibold text-[#17243A] hover:bg-[#17243A] hover:text-white transition-colors cursor-pointer"
                        >
                          View / Edit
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
  );
};
