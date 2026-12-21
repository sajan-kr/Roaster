import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarPlus,
  Car,
  CheckCircle2,
  Copy,
  Download,
  Globe,
  Loader2,
  Lock,
  MapPin,
  Printer,
  Trash2,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { apiFetch } from '../../lib/apiClient.ts';
import { formatTime12Hour } from '../../lib/i18n.ts';
import { isStrictVerifiedStatus, resolveEmployeeVerificationStatus } from '../../lib/locationStatus.ts';
import {
  buildEmployeeReportRows,
  buildRosterExportRows,
  exportCabWiseRosterPdf,
  exportDriverRouteSheetPdf,
  exportRowsToExcel,
} from '../../lib/exports.ts';
import { DriversView, VehiclesView, VendorsView } from './FleetView.tsx';
import { OfficesView, ShiftsView } from './OfficesAndShiftsView.tsx';
import { VendorPortalView } from './PortalsView.tsx';
import {
  AuditLogsView,
  NotificationsView,
  ProfileView,
  SettingsView,
  SubscriptionsView,
} from './AdminMiscViews.tsx';
import { RouteMap } from '../RouteMap.tsx';

const TabBar: React.FC<{
  tabs: { id: string; label: string }[];
  active: string;
  onChange: (id: string) => void;
}> = ({ tabs, active, onChange }) => (
  <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
    {tabs.map((tab) => (
      <button
        key={tab.id}
        onClick={() => onChange(tab.id)}
        className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
          active === tab.id
            ? 'bg-[#1D4ED8] text-white'
            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
        }`}
      >
        {tab.label}
      </button>
    ))}
  </div>
);

export const FleetHubView: React.FC<{ initialTab?: 'vehicles' | 'drivers' | 'vendors' | 'portal' }> = ({
  initialTab = 'vehicles',
}) => {
  const [tab, setTab] = useState<string>(initialTab);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0B1F3A]">Cab &amp; Fleet Management</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage 4-seater &amp; 6-seater cabs, passenger capacities, drivers, and transport vendors in one place.
        </p>
      </div>
      <TabBar
        tabs={[
          { id: 'vehicles', label: 'Vehicles' },
          { id: 'drivers', label: 'Drivers' },
          { id: 'vendors', label: 'Vendors' },
          { id: 'portal', label: 'Vendor Portal' },
        ]}
        active={tab}
        onChange={setTab}
      />
      {tab === 'vehicles' && <VehiclesView />}
      {tab === 'drivers' && <DriversView />}
      {tab === 'vendors' && <VendorsView />}
      {tab === 'portal' && <VendorPortalView />}
    </div>
  );
};

export const ShiftScheduleHubView: React.FC<{ initialTab?: 'shifts' | 'offices' }> = ({
  initialTab = 'shifts',
}) => {
  const [tab, setTab] = useState<string>(initialTab);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0B1F3A]">Shift Management</h1>
        <p className="mt-1 text-sm text-slate-600">
          Configure office locations and working shifts, including overnight shifts that cross midnight.
        </p>
      </div>
      <TabBar
        tabs={[
          { id: 'shifts', label: 'Shifts' },
          { id: 'offices', label: 'Office Locations' },
        ]}
        active={tab}
        onChange={setTab}
      />
      {tab === 'shifts' && <ShiftsView />}
      {tab === 'offices' && <OfficesView />}
    </div>
  );
};

export const RoutesAndMapView: React.FC = () => {
  const {
    activeCompany,
    activeCompanyId,
    rosters,
    activeRoster,
    setActiveRosterId,
    offices,
    employees,
    vehicles,
    updateRosterStatus,
    duplicateRoster,
    deleteRoster,
    deleteRouteFromRoster,
    addEmployeeToRoute,
    removeEmployeeFromRoute,
    replaceVehicleInRoster,
    moveEmployeeBetweenCabs,
    reorderStopInRoute,
    refreshWorkspace,
    showToast,
    setView,
  } = useApp();

  const [selectedCabId, setSelectedCabId] = useState<string | null>(null);
  const [confirmDeleteRoster, setConfirmDeleteRoster] = useState(false);
  const [deletingRoster, setDeletingRoster] = useState(false);
  const [autoAssigning, setAutoAssigning] = useState(false);
  const [addEmpPick, setAddEmpPick] = useState<Record<string, string>>({});

  const office = activeRoster
    ? offices.find((o) => o.id === activeRoster.officeId) || offices[0]
    : offices[0];

  const kpis = useMemo(() => {
    const totalRoutes = rosters.reduce((s, r) => s + r.routes.length, 0);
    const activeRoutes = rosters
      .filter((r) => r.status !== 'locked')
      .reduce((s, r) => s + r.routes.length, 0);
    const completedRoutes = rosters
      .filter((r) => r.status === 'locked')
      .reduce((s, r) => s + r.routes.length, 0);
    const assignedVehicleIds = new Set(rosters.flatMap((r) => r.routes.map((rt) => rt.vehicleId)));
    const availableVehicles = vehicles.filter((v) => v.available && v.status === 'active').length;
    const assignedEmpCount = activeRoster ? activeRoster.assignedEmployees : 0;
    const unassignedEmpCount = activeRoster ? activeRoster.unassigned.length : 0;
    const totalSeats = activeRoster ? activeRoster.routes.reduce((s, rt) => s + rt.capacity, 0) : 0;
    const utilPct = totalSeats > 0 ? Math.round((assignedEmpCount / totalSeats) * 100) : 0;
    return {
      totalRoutes,
      activeRoutes,
      completedRoutes,
      availableVehicles,
      assignedVehicles: assignedVehicleIds.size,
      assignedEmpCount,
      unassignedEmpCount,
      utilPct,
    };
  }, [rosters, vehicles, activeRoster]);

  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const assignedInActiveRoster = useMemo(() => {
    const set = new Set<string>();
    if (activeRoster) {
      for (const rt of activeRoster.routes) {
        for (const s of rt.stops) set.add(s.employeeId);
      }
    }
    return set;
  }, [activeRoster]);

  const eligibleToAdd = useMemo(() => {
    return employees.filter(
      (e) =>
        e.status === 'active' &&
        !assignedInActiveRoster.has(e.id) &&
        (!activeRoster || e.shiftId === activeRoster.shiftId || true)
    );
  }, [employees, assignedInActiveRoster, activeRoster]);

  const handleConfirmDeleteRoster = async () => {
    if (!activeRoster || deletingRoster) return;
    setDeletingRoster(true);
    try {
      await deleteRoster(activeRoster.id);
      setConfirmDeleteRoster(false);
    } finally {
      setDeletingRoster(false);
    }
  };

  const handleAutoAssignCabs = async () => {
    if (!activeRoster || !activeCompanyId || autoAssigning) return;
    setAutoAssigning(true);
    try {
      const resp = await apiFetch(
        `/api/companies/${encodeURIComponent(activeCompanyId)}/rosters/${encodeURIComponent(activeRoster.id)}/auto-assign-cabs`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data.error || 'Could not auto-assign cabs');
      }
      await refreshWorkspace(activeCompanyId);
      const warnCount = Array.isArray(data.warnings) ? data.warnings.length : 0;
      showToast(
        warnCount > 0
          ? `Assigned cabs with ${warnCount} note(s).`
          : 'Suitable cabs automatically assigned and saved.'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Auto-assign failed', 'error');
    } finally {
      setAutoAssigning(false);
    }
  };

  if (!activeRoster) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B1F3A]">Route Management &amp; Map</h1>
          <p className="mt-1 text-sm text-slate-600">
            View cab pickup/drop routes on the interactive map, manage assignments, and download driver sheets.
          </p>
        </div>
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <MapPin className="h-9 w-9 text-slate-400" />
          <h2 className="mt-3 text-base font-bold text-[#0B1F3A]">No active roster yet</h2>
          <p className="mt-1 max-w-md text-sm text-slate-500">
            Generate your first roster in Route Planning to see color-coded cab routes, numbered pickup stops, and downloadable driver sheets.
          </p>
          <button
            onClick={() => setView('create_roster')}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
          >
            <CalendarPlus className="h-4 w-4" />
            Create New Route / Roster
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B1F3A]">Route Management &amp; Map</h1>
          <p className="mt-1 text-sm text-slate-600">
            {activeRoster.shiftName} · {activeRoster.rosterDate} · {activeRoster.tripType.toUpperCase()} · {activeRoster.officeName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {rosters.length > 0 && (
            <select
              value={activeRoster.id}
              onChange={(e) => setActiveRosterId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-[#0B1F3A]"
            >
              {rosters.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.rosterDate} — {r.shiftName} ({r.tripType}, {r.status})
                </option>
              ))}
            </select>
          )}
          <button
            onClick={() => setView('create_roster')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1D4ED8] bg-blue-50 px-3 py-2 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer"
          >
            <CalendarPlus className="h-3.5 w-3.5" /> New
          </button>
          <button
            onClick={() => void duplicateRoster(activeRoster.id)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5" /> Duplicate
          </button>
          {activeRoster.status !== 'locked' && (
            <button
              onClick={() => void handleAutoAssignCabs()}
              disabled={autoAssigning}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-60 cursor-pointer"
            >
              {autoAssigning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Car className="h-3.5 w-3.5" />}
              Auto Assign Cabs
            </button>
          )}
          <button
            onClick={() => updateRosterStatus(activeRoster.id, 'approved')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
          >
            <CheckCircle2 className="h-3.5 w-3.5" /> Approve
          </button>
          <button
            onClick={() => updateRosterStatus(activeRoster.id, 'locked')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F3A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] cursor-pointer"
          >
            <Lock className="h-3.5 w-3.5" /> Lock
          </button>
          <button
            onClick={() => setConfirmDeleteRoster(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
            title="Delete Roster"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Route Management KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] text-slate-500">Total Routes</div>
          <div className="mt-0.5 text-lg font-bold tabular-nums text-[#0B1F3A]">{kpis.totalRoutes}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] text-slate-500">Active</div>
          <div className="mt-0.5 text-lg font-bold tabular-nums text-[#1D4ED8]">{kpis.activeRoutes}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] text-slate-500">Locked / Done</div>
          <div className="mt-0.5 text-lg font-bold tabular-nums text-emerald-700">{kpis.completedRoutes}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] text-slate-500">Avail. Cabs</div>
          <div className="mt-0.5 text-lg font-bold tabular-nums text-emerald-700">{kpis.availableVehicles}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] text-slate-500">Assigned Cabs</div>
          <div className="mt-0.5 text-lg font-bold tabular-nums text-[#0B1F3A]">{kpis.assignedVehicles}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] text-slate-500">Assigned Emp</div>
          <div className="mt-0.5 text-lg font-bold tabular-nums text-[#1D4ED8]">{kpis.assignedEmpCount}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] text-slate-500">Unassigned</div>
          <div className="mt-0.5 text-lg font-bold tabular-nums text-amber-700">{kpis.unassignedEmpCount}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] text-slate-500">Utilization</div>
          <div className="mt-0.5 text-lg font-bold tabular-nums text-[#0B1F3A]">{kpis.utilPct}%</div>
        </div>
      </div>

      {/* Downloads & Print Bar */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => exportRowsToExcel(`smartcab_roster_${activeRoster.rosterDate}.xlsx`, 'Roster', buildRosterExportRows(activeRoster))}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-[#1D4ED8]" /> Excel Roster
        </button>
        <button
          onClick={() => exportCabWiseRosterPdf(activeRoster, activeCompany?.name || 'SmartCab')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-[#1D4ED8]" /> PDF Cab-wise Roster
        </button>
        <button
          onClick={() => exportRowsToExcel(`smartcab_employee_roster_${activeRoster.rosterDate}.xlsx`, 'Employees', buildEmployeeReportRows(employees, [activeRoster]))}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-[#1D4ED8]" /> Employee-wise Roster
        </button>
        <button
          onClick={() => exportDriverRouteSheetPdf(activeRoster, activeCompany?.name || 'SmartCab')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-[#1D4ED8]" /> Driver Route Sheet (PDF)
        </button>
        <button
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
        >
          <Printer className="h-3.5 w-3.5 text-slate-600" /> Print View
        </button>
      </div>

      {/* Main Split View: Cab Cards + Interactive Map */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5 max-h-[720px] overflow-y-auto pr-1">
          {activeRoster.routes.map((rt) => {
            const isSelected = selectedCabId === rt.id;
            const overCap = rt.stops.length > rt.capacity;
            const pickEmpId = addEmpPick[rt.id] || '';
            return (
              <div
                key={rt.id}
                onClick={() => setSelectedCabId(rt.id)}
                className={`rounded-xl border bg-white p-4 transition-colors cursor-pointer ${
                  isSelected ? 'border-[#1D4ED8] bg-blue-50/20' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: rt.color }} />
                      <span className="text-sm font-bold text-[#0B1F3A]">{rt.routeName || rt.routeLabel}</span>
                      <span className={`text-xs font-semibold ${overCap ? 'text-red-700' : 'text-slate-600'}`}>
                        {rt.stops.length}/{rt.capacity} pax
                      </span>
                      {rt.recommendedCabType && (
                        <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                          {rt.recommendedCabType}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      {rt.cabAssignmentMode === 'cab_type_only' || !rt.vehicleId || rt.vehicleId.startsWith('type:')
                        ? `Cab type: ${rt.recommendedCabType || rt.vehicleNumber} (No fleet cab assigned yet)`
                        : `Cab: ${rt.vehicleNumber} · Driver: ${rt.driverName || 'Unassigned'}${rt.driverPhone ? ` · ${rt.driverPhone}` : ''}`}
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <div className="text-right font-mono text-xs tabular-nums">
                      <div className="font-bold text-[#0B1F3A]">{rt.totalDistanceKm} km</div>
                      <div className="text-slate-500">{rt.totalDurationMin} min</div>
                    </div>
                    {activeRoster.status !== 'locked' && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteRouteFromRoster(activeRoster.id, rt.id);
                        }}
                        title="Remove route (moves stops to Unassigned)"
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {overCap && (
                  <div className="mt-2 flex items-center gap-1.5 rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-medium text-red-700">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    Route exceeds passenger capacity ({rt.stops.length}/{rt.capacity}). Move a stop to another cab.
                  </div>
                )}

                {/* Replace Vehicle Control (blocks unavailable vehicles) */}
                <div className="mt-3 flex items-center gap-2 text-[11px]" onClick={(e) => e.stopPropagation()}>
                  <span className="text-slate-500 shrink-0">Vehicle:</span>
                  <select
                    value={rt.vehicleId || ''}
                    disabled={activeRoster.status === 'locked'}
                    onChange={(e) => replaceVehicleInRoster(activeRoster.id, rt.id, e.target.value)}
                    className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium disabled:opacity-60"
                  >
                    {(rt.cabAssignmentMode === 'cab_type_only' || !rt.vehicleId || rt.vehicleId.startsWith('type:')) && (
                      <option value={rt.vehicleId || ''}>
                        {rt.recommendedCabType || rt.vehicleNumber} (No fleet cab assigned)
                      </option>
                    )}
                    {vehicles.map((v) => {
                      const pax = v.includesDriverInCapacity ? Math.max(1, v.capacity - 1) : v.capacity;
                      const tooSmall = pax < rt.stops.length;
                      const blocked = !v.available || v.status !== 'active' || tooSmall;
                      return (
                        <option key={v.id} value={v.id} disabled={blocked && v.id !== rt.vehicleId}>
                          {v.vehicleNumber} ({pax} pax
                          {!v.available || v.status !== 'active'
                            ? ` · ${v.status === 'maintenance' ? 'Maintenance' : 'Unavailable'}`
                            : tooSmall
                            ? ' · Too small'
                            : ''}
                          )
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* Numbered Stops */}
                <div className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                  {rt.stops.map((s, idx) => {
                    const liveEmp = empMap.get(s.employeeId);
                    const unverified = liveEmp && !isStrictVerifiedStatus(resolveEmployeeVerificationStatus(liveEmp));
                    return (
                      <div key={s.employeeId} className="flex items-center justify-between gap-2 py-2 text-xs" onClick={(e) => e.stopPropagation()}>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 truncate font-semibold text-[#0B1F3A]">
                            <span className="font-mono text-[#1D4ED8]">{s.sequence}.</span>
                            <span className="truncate">{s.employeeName}</span>
                            {unverified && (
                              <span title="Employee address needs re-verification" className="text-amber-600">
                                <AlertTriangle className="h-3 w-3" />
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[11px] text-slate-500">
                            {s.locality}, {s.city} · {formatTime12Hour(s.etaTime)}
                            {s.etaDate !== activeRoster.rosterDate && (
                              <span className="ml-1 font-semibold text-amber-700">(+1 day)</span>
                            )}
                          </div>
                        </div>
                        {activeRoster.status !== 'locked' && (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              onClick={() => reorderStopInRoute(activeRoster.id, rt.id, s.employeeId, 'up')}
                              disabled={idx === 0}
                              className="rounded border border-slate-200 p-1 text-slate-500 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                              title="Move earlier"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              onClick={() => reorderStopInRoute(activeRoster.id, rt.id, s.employeeId, 'down')}
                              disabled={idx === rt.stops.length - 1}
                              className="rounded border border-slate-200 p-1 text-slate-500 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                              title="Move later"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            {activeRoster.routes.length > 1 && (
                              <select
                                aria-label="Move employee to cab"
                                value={rt.id}
                                onChange={(e) => moveEmployeeBetweenCabs(activeRoster.id, s.employeeId, rt.id, e.target.value)}
                                className="rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                              >
                                {activeRoster.routes.map((opt) => (
                                  <option key={opt.id} value={opt.id}>{opt.routeLabel}</option>
                                ))}
                              </select>
                            )}
                            <button
                              onClick={() => removeEmployeeFromRoute(activeRoster.id, rt.id, s.employeeId)}
                              title="Remove from cab"
                              className="rounded border border-slate-200 p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                            >
                              <UserMinus className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Add Employee to Route */}
                {activeRoster.status !== 'locked' && rt.stops.length < rt.capacity && eligibleToAdd.length > 0 && (
                  <div className="mt-2 flex items-center gap-1.5 border-t border-slate-100 pt-2" onClick={(e) => e.stopPropagation()}>
                    <select
                      value={pickEmpId}
                      onChange={(e) => setAddEmpPick((prev) => ({ ...prev, [rt.id]: e.target.value }))}
                      className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                    >
                      <option value="">+ Add employee to {rt.routeLabel}...</option>
                      {eligibleToAdd.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name} ({e.locality || e.city})
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => {
                        if (!pickEmpId) return;
                        addEmployeeToRoute(activeRoster.id, rt.id, pickEmpId);
                        setAddEmpPick((prev) => ({ ...prev, [rt.id]: '' }));
                      }}
                      disabled={!pickEmpId}
                      className="inline-flex items-center gap-1 rounded bg-[#1D4ED8] px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40 cursor-pointer"
                    >
                      <UserPlus className="h-3 w-3" /> Add
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {activeRoster.unassigned.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs">
              <div className="font-bold text-amber-900">Unassigned Employees ({activeRoster.unassigned.length})</div>
              <ul className="mt-2 space-y-1 text-[11px] text-amber-900">
                {activeRoster.unassigned.map((u) => (
                  <li key={u.employeeId} className="flex justify-between gap-2">
                    <span className="font-semibold">{u.employeeName}</span>
                    <span className="text-amber-700 text-right">{u.reasonMessage}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="lg:col-span-7">
          <RouteMap
            office={office}
            routes={activeRoster.routes}
            selectedRouteId={selectedCabId}
            onSelectRoute={setSelectedCabId}
            heightClass="h-[720px]"
          />
        </div>
      </div>

      {/* Delete Roster Inline Confirm Modal */}
      {confirmDeleteRoster && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#071426]/65 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-[#0B1F3A]">Delete Roster?</h3>
            <p className="mt-2 text-xs text-slate-600">
              Permanently delete the roster for <span className="font-semibold text-[#0B1F3A]">{activeRoster.rosterDate} — {activeRoster.shiftName}</span> ({activeRoster.routes.length} routes)?
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setConfirmDeleteRoster(false)}
                disabled={deletingRoster}
                className="rounded-md border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleConfirmDeleteRoster()}
                disabled={deletingRoster}
                className="rounded-md bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer disabled:opacity-60"
              >
                {deletingRoster ? 'Deleting...' : 'Delete Roster'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const SettingsHubView: React.FC<{
  initialTab?: 'company' | 'language' | 'billing' | 'notifications' | 'audit' | 'profile';
}> = ({ initialTab = 'company' }) => {
  const { language, setLanguage } = useApp();
  const [tab, setTab] = useState<string>(initialTab);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0B1F3A]">Settings</h1>
        <p className="mt-1 text-sm text-slate-600">
          Update your company profile, language preference, integrations, plan, notifications, and audit history.
        </p>
      </div>
      <TabBar
        tabs={[
          { id: 'company', label: 'Company & Integrations' },
          { id: 'language', label: 'Language' },
          { id: 'billing', label: 'Plan & Billing' },
          { id: 'notifications', label: 'Notifications' },
          { id: 'audit', label: 'Audit Logs' },
          { id: 'profile', label: 'Account' },
        ]}
        active={tab}
        onChange={setTab}
      />
      {tab === 'company' && <SettingsView />}
      {tab === 'language' && (
        <section className="max-w-lg rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Globe className="h-5 w-5 text-[#1D4ED8]" />
            <h2 className="text-base font-bold text-[#0B1F3A]">Display Language</h2>
          </div>
          <p className="text-xs text-slate-600">
            Choose the navigation and action label language for your workspace.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setLanguage('en')}
              className={`rounded-xl border p-4 text-left cursor-pointer ${
                language === 'en' ? 'border-[#1D4ED8] bg-blue-50' : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="text-sm font-bold text-[#0B1F3A]">English</div>
              <div className="text-xs text-slate-500">Default workspace language</div>
            </button>
            <button
              onClick={() => setLanguage('hi')}
              className={`rounded-xl border p-4 text-left cursor-pointer ${
                language === 'hi' ? 'border-[#1D4ED8] bg-blue-50' : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="text-sm font-bold text-[#0B1F3A]">हिन्दी (Hindi)</div>
              <div className="text-xs text-slate-500">Primary labels in Hindi</div>
            </button>
          </div>
        </section>
      )}
      {tab === 'billing' && <SubscriptionsView />}
      {tab === 'notifications' && <NotificationsView />}
      {tab === 'audit' && <AuditLogsView />}
      {tab === 'profile' && <ProfileView />}
    </div>
  );
};
