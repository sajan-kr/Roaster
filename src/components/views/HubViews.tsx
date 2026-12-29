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
  GripVertical,
  Loader2,
  Lock,
  MapPin,
  Printer,
  RotateCcw,
  Trash2,
  Undo2,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { apiFetch } from '../../lib/apiClient.ts';
import { formatTime12Hour } from '../../lib/i18n.ts';
import { CAB_TYPES } from '../../lib/optimizer.ts';
import { resolveStopDropPriority } from '../../lib/addressRouting.ts';
import { RouteSortingPanel } from '../RouteSortingPanel.tsx';
import type { CabCategoryName, EmployeeDropPriorityOverride, EmployeeFull, RouteSortMode } from '../../lib/types.ts';
import {
  buildAllocationReportRows,
  buildEmployeeReportRows,
  buildRosterExportRows,
  exportCabWiseRosterPdf,
  exportDriverRouteSheetPdf,
  exportRowsToCsv,
  exportRowsToExcel,
  getCabSeatBadge,
  getRouteModeLabel,
  getSequenceMethodLabel,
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
  <div className="flex flex-wrap gap-1.5 border-b border-[#E3E8EF] pb-3">
    {tabs.map((tab) => (
      <button
        key={tab.id}
        onClick={() => onChange(tab.id)}
        className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
          active === tab.id
            ? 'bg-[#17243A] text-white'
            : 'bg-white border border-[#E3E8EF] text-[#202B3C] hover:bg-[#F4F6F9]'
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
        <h1 className="text-xl font-bold tracking-tight text-[#17243A] sm:text-2xl">Cab &amp; Fleet Management</h1>
        <p className="mt-1 text-sm text-[#697586]">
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
        <h1 className="text-xl font-bold tracking-tight text-[#17243A] sm:text-2xl">Shift Management</h1>
        <p className="mt-1 text-sm text-[#697586]">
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
    shifts,
    employees,
    vehicles,
    drivers,
    vendors,
    updateRosterStatus,
    duplicateRoster,
    deleteRoster,
    deleteRouteFromRoster,
    addEmployeeToRoute,
    removeEmployeeFromRoute,
    replaceVehicleInRoster,
    overrideCabTypeInRoster,
    moveEmployeeBetweenCabs,
    reorderStopInRoute,
    moveStopToPositionInRoute,
    restoreOptimizedOrder,
    recalculateRouteSequence,
    changeRouteCapacity,
    sortRosterRoutes,
    updateStopDropPriority,
    refreshWorkspace,
    showToast,
    setView,
  } = useApp();

  const [selectedCabId, setSelectedCabId] = useState<string | null>(null);
  const [compactCards, setCompactCards] = useState(false);
  const [confirmDeleteRoster, setConfirmDeleteRoster] = useState(false);
  const [deletingRoster, setDeletingRoster] = useState(false);
  const [autoAssigning, setAutoAssigning] = useState(false);
  const [retryingUnassigned, setRetryingUnassigned] = useState(false);
  const [addEmpPick, setAddEmpPick] = useState<Record<string, string>>({});
  const [dragState, setDragState] = useState<{ employeeId: string; fromRouteId: string } | null>(null);
  const [dropTargetRouteId, setDropTargetRouteId] = useState<string | null>(null);
  const [dropTargetStopKey, setDropTargetStopKey] = useState<string | null>(null);
  const [recalcRouteId, setRecalcRouteId] = useState<string | null>(null);
  const [changingCapRouteId, setChangingCapRouteId] = useState<string | null>(null);
  const [splitConfirm, setSplitConfirm] = useState<{
    routeId: string;
    newSeats: 4 | 6;
    message: string;
    proposedSplitSizes: number[];
  } | null>(null);
  const [sortBusyMode, setSortBusyMode] = useState<string | null>(null);
  const [sortOverwriteConfirm, setSortOverwriteConfirm] = useState<{
    mode: Exclude<RouteSortMode, 'manual'>;
    routeId?: string;
    message: string;
    manualRouteNames: string[];
  } | null>(null);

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

  const handleRetryEligibleUnassigned = async () => {
    if (!activeRoster || !activeCompanyId || retryingUnassigned) return;
    const targetOffice = offices.find((o) => o.id === activeRoster.officeId) || offices[0];
    const targetShift = shifts.find((s) => s.id === activeRoster.shiftId) || shifts[0];
    if (!targetOffice || !targetShift) {
      showToast('Office or shift configuration missing.', 'error');
      return;
    }
    setRetryingUnassigned(true);
    try {
      const empSource = employees.filter((e) => e.status === 'active' && e.shiftId === targetShift.id);
      const fallbackSource = empSource.length > 0 ? empSource : employees.filter((e) => e.status === 'active');
      const res = await apiFetch('/api/rosters/generate-from-addresses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-company-id': activeCompanyId },
        body: JSON.stringify({
          companyId: activeCompanyId,
          officeId: targetOffice.id,
          shiftId: targetShift.id,
          rosterDate: activeRoster.rosterDate,
          tripType: activeRoster.tripType,
          employeeIds: fallbackSource.map((e) => e.id),
          cabSelectionMode: activeRoster.cabSelectionMode || 'auto',
          preferredMaxGroupSize: activeRoster.cabSelectionMode === '4-seater' ? 4 : 6,
          strictShiftCheck: true,
          useGpsWhenAvailable: true,
          saveDraft: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not regenerate roster from addresses.');
      await refreshWorkspace(activeCompanyId);
      if (data.roster?.id) {
        setActiveRosterId(data.roster.id);
        showToast(
          `Created ${data.roster.rosterNumber || `v${data.roster.versionNumber || 1}`}: ${data.roster.assignedEmployees}/${data.roster.totalEmployees} assigned.`
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Regeneration failed.', 'error');
    } finally {
      setRetryingUnassigned(false);
    }
  };

  const handleCapacitySwitch = async (routeId: string, newSeats: 4 | 6, autoSplit = false) => {
    if (!activeRoster || changingCapRouteId) return;
    setChangingCapRouteId(routeId);
    try {
      const res = await changeRouteCapacity(activeRoster.id, routeId, newSeats, autoSplit);
      if (res.requiresSplitConfirmation) {
        setSplitConfirm({
          routeId,
          newSeats,
          message: res.message || `Switching to ${newSeats}-Seater requires splitting this route.`,
          proposedSplitSizes: res.proposedSplitSizes || [],
        });
      } else {
        setSplitConfirm(null);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not change capacity.', 'error');
    } finally {
      setChangingCapRouteId(null);
    }
  };

  const handleRecalculate = async (routeId?: string, force = false) => {
    if (!activeRoster || recalcRouteId) return;
    setRecalcRouteId(routeId || '__all__');
    try {
      await recalculateRouteSequence(activeRoster.id, routeId, force);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Recalculate failed.', 'error');
    } finally {
      setRecalcRouteId(null);
    }
  };

  const handleSortRoutes = async (
    mode: Exclude<RouteSortMode, 'manual'>,
    routeId?: string,
    force = false
  ) => {
    if (!activeRoster || sortBusyMode) return;
    setSortBusyMode(mode);
    try {
      const res = await sortRosterRoutes(activeRoster.id, mode, routeId, force);
      if (res.requiresConfirmOverwrite) {
        setSortOverwriteConfirm({
          mode,
          routeId,
          message: res.message || 'Some routes have manual stop edits. Re-sorting will overwrite them.',
          manualRouteNames: res.manualRouteNames || [],
        });
      } else {
        setSortOverwriteConfirm(null);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sorting failed.', 'error');
    } finally {
      setSortBusyMode(null);
    }
  };

  if (!activeRoster) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#17243A]">Route Management &amp; Map</h1>
          <p className="mt-1 text-sm text-slate-600">
            View cab pickup/drop routes on the interactive map, manage assignments, and download driver sheets.
          </p>
        </div>
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <MapPin className="h-9 w-9 text-slate-400" />
          <h2 className="mt-3 text-base font-bold text-[#17243A]">No active roster yet</h2>
          <p className="mt-1 max-w-md text-sm text-slate-500">
            Generate your first roster in Route Planning to see color-coded cab routes, numbered pickup stops, and downloadable driver sheets.
          </p>
          <button
            onClick={() => setView('create_roster')}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#17243A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1E2F4A] cursor-pointer"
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
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-[#17243A]">Route Management &amp; Map</h1>
            <span className="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
              {getRouteModeLabel(activeRoster.routingMode)}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {activeRoster.rosterNumber ? `${activeRoster.rosterNumber} · ` : ''}{activeRoster.shiftName} · {activeRoster.rosterDate} · {activeRoster.tripType.toUpperCase()} · {activeRoster.officeName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {rosters.length > 0 && (
            <select
              value={activeRoster.id}
              onChange={(e) => setActiveRosterId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-[#17243A]"
            >
              {rosters.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.rosterNumber || `v${r.versionNumber || 1}`} · {r.rosterDate} — {r.shiftName} ({r.tripType}, {r.status})
                </option>
              ))}
            </select>
          )}
          <button
            onClick={() => setView('create_roster')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#17243A] bg-blue-50 px-3 py-2 text-xs font-semibold text-[#17243A] hover:bg-blue-100 cursor-pointer"
          >
            <CalendarPlus className="h-3.5 w-3.5" /> New
          </button>
          <button
            onClick={() => void duplicateRoster(activeRoster.id)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5" /> Duplicate
          </button>
          {activeRoster.status === 'draft' && (
            <button
              onClick={() => void handleRecalculate(undefined, false)}
              disabled={recalcRouteId !== null}
              title="Recalculate unedited routes (preserves manually adjusted routes)"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
            >
              {recalcRouteId === '__all__' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
              Recalculate
            </button>
          )}
          {activeRoster.status === 'draft' && (
            <button
              onClick={() => void handleAutoAssignCabs()}
              disabled={autoAssigning}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#17243A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1E2F4A] disabled:opacity-60 cursor-pointer"
            >
              {autoAssigning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Car className="h-3.5 w-3.5" />}
              Auto Assign Cabs
            </button>
          )}
          {activeRoster.status === 'draft' && activeRoster.unassigned.length > 0 && (
            <button
              onClick={() => void handleRetryEligibleUnassigned()}
              disabled={retryingUnassigned}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#17243A] bg-white px-3 py-2 text-xs font-semibold text-[#17243A] hover:bg-blue-50 disabled:opacity-60 cursor-pointer"
            >
              {retryingUnassigned ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
              Retry Eligible Unassigned
            </button>
          )}
          {activeRoster.status === 'draft' && (
            <button
              onClick={() => updateRosterStatus(activeRoster.id, 'approved')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Approve
            </button>
          )}
          {activeRoster.status !== 'locked' && (
            <button
              onClick={() => updateRosterStatus(activeRoster.id, 'locked')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#17243A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5" /> Lock
            </button>
          )}
          {activeRoster.status === 'draft' && (
            <button
              onClick={() => setConfirmDeleteRoster(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
              title="Delete Draft Roster"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {(activeRoster.status === 'approved' || activeRoster.status === 'locked') && (
        <div className="rounded-lg border border-slate-300 bg-slate-100 px-4 py-2.5 text-xs text-slate-800 flex items-center gap-2">
          <Lock className="h-3.5 w-3.5 shrink-0 text-[#17243A]" />
          <span>
            <strong>v{activeRoster.versionNumber || 1} ({activeRoster.status.toUpperCase()})</strong> is preserved and read-only. Click <strong>Duplicate</strong> or <strong>New</strong> to create an editable draft version without overwriting history.
          </span>
        </div>
      )}

      {/* Route Management KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] text-slate-500">Total Routes</div>
          <div className="mt-0.5 text-lg font-bold tabular-nums text-[#17243A]">{kpis.totalRoutes}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] text-slate-500">Active</div>
          <div className="mt-0.5 text-lg font-bold tabular-nums text-[#17243A]">{kpis.activeRoutes}</div>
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
          <div className="mt-0.5 text-lg font-bold tabular-nums text-[#17243A]">{kpis.assignedVehicles}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] text-slate-500">Assigned Emp</div>
          <div className="mt-0.5 text-lg font-bold tabular-nums text-[#17243A]">{kpis.assignedEmpCount}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] text-slate-500">Unassigned</div>
          <div className="mt-0.5 text-lg font-bold tabular-nums text-amber-700">{kpis.unassignedEmpCount}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] text-slate-500">Utilization</div>
          <div className="mt-0.5 text-lg font-bold tabular-nums text-[#17243A]">{kpis.utilPct}%</div>
        </div>
      </div>

      {/* Downloads & Print Bar */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => exportRowsToExcel(`smartcab_roster_${activeRoster.rosterDate}.xlsx`, 'Roster', buildRosterExportRows(activeRoster))}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-[#17243A]" /> Excel Roster
        </button>
        <button
          onClick={() =>
            exportCabWiseRosterPdf(activeRoster, activeCompany?.name || 'SmartCab', {
              cin: activeCompany?.cin,
              officeAddress: office?.address,
            })
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-[#17243A]" /> PDF Cab-wise Roster
        </button>
        <button
          onClick={() => exportRowsToExcel(`smartcab_employee_roster_${activeRoster.rosterDate}.xlsx`, 'Employees', buildEmployeeReportRows(employees, [activeRoster]))}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-[#17243A]" /> Employee-wise Roster
        </button>
        <button
          onClick={() => exportDriverRouteSheetPdf(activeRoster, activeCompany?.name || 'SmartCab')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-[#17243A]" /> Driver Route Sheet (PDF)
        </button>
        <button
          onClick={() => exportRowsToCsv(`smartcab_allocation_v${activeRoster.versionNumber || 1}_${activeRoster.rosterDate}.csv`, buildAllocationReportRows(activeRoster, employees))}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5 text-[#17243A]" /> Allocation Report (CSV)
        </button>
        <button
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
        >
          <Printer className="h-3.5 w-3.5 text-slate-600" /> Print View
        </button>
      </div>

      {/* Route Sorting Panel */}
      <RouteSortingPanel
        tripType={activeRoster.tripType}
        femaleFirstEnabled={activeRoster.femaleFirstPolicy !== false}
        disabled={activeRoster.status !== 'draft'}
        busyMode={sortBusyMode}
        onSort={(mode) => void handleSortRoutes(mode)}
        overwriteConfirm={sortOverwriteConfirm}
        onConfirmOverwrite={() => {
          if (!sortOverwriteConfirm) return;
          void handleSortRoutes(sortOverwriteConfirm.mode, sortOverwriteConfirm.routeId, true);
        }}
        onCancelOverwrite={() => setSortOverwriteConfirm(null)}
      />

      {/* Main Split View: Cab Cards + Interactive Map */}
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[#697586]">
          {activeRoster.routes.length} vehicle route{activeRoster.routes.length === 1 ? '' : 's'}
        </span>
        <div className="inline-flex rounded-lg border border-[#E3E8EF] bg-white p-0.5 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setCompactCards(false)}
            className={`rounded-md px-2.5 py-1 cursor-pointer transition-colors ${!compactCards ? 'bg-[#17243A] text-white' : 'text-[#697586] hover:text-[#17243A]'}`}
          >
            Expanded
          </button>
          <button
            type="button"
            onClick={() => setCompactCards(true)}
            className={`rounded-md px-2.5 py-1 cursor-pointer transition-colors ${compactCards ? 'bg-[#17243A] text-white' : 'text-[#697586] hover:text-[#17243A]'}`}
          >
            Compact
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5 max-h-[720px] overflow-y-auto pr-1">
          {activeRoster.routes.map((rt) => {
            const isSelected = selectedCabId === rt.id;
            const isDropHover = dropTargetRouteId === rt.id;
            const overCap = rt.stops.length > rt.capacity;
            const isProv = rt.routingMode === 'address_provisional' || rt.geometrySource === 'address_estimate';
            const pickEmpId = addEmpPick[rt.id] || '';
            return (
              <div
                key={rt.id}
                onClick={() => setSelectedCabId(rt.id)}
                onDragOver={(ev) => {
                  if (activeRoster.status !== 'draft' || !dragState || dragState.fromRouteId === rt.id) return;
                  ev.preventDefault();
                  setDropTargetRouteId(rt.id);
                }}
                onDragLeave={() => {
                  if (dropTargetRouteId === rt.id) setDropTargetRouteId(null);
                }}
                onDrop={(ev) => {
                  ev.preventDefault();
                  setDropTargetRouteId(null);
                  if (activeRoster.status !== 'draft' || !dragState || dragState.fromRouteId === rt.id) return;
                  moveEmployeeBetweenCabs(activeRoster.id, dragState.employeeId, dragState.fromRouteId, rt.id);
                  setDragState(null);
                }}
                className={`rounded-xl border bg-white p-4 transition-colors cursor-pointer ${
                  isDropHover
                    ? 'border-2 border-dashed border-[#17243A] bg-blue-50/40'
                    : isSelected
                    ? 'border-[#17243A] bg-blue-50/20'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: rt.color }} />
                      <span className="text-sm font-bold text-[#17243A]">{rt.routeName || rt.routeLabel}</span>
                      <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-[#17243A]">
                        {getCabSeatBadge(rt.capacity)}
                      </span>
                      <span className={`text-xs font-semibold ${overCap ? 'text-red-700' : 'text-slate-600'}`}>
                        {rt.stops.length}/{rt.capacity} pax
                      </span>
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                        rt.routingMode === 'gps'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : rt.routingMode === 'manual'
                          ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                          : 'border-amber-200 bg-amber-50 text-amber-800'
                      }`}>
                        {getRouteModeLabel(rt.routingMode)}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-600">
                      {rt.cabAssignmentMode === 'cab_type_only' || !rt.vehicleId || rt.vehicleId.startsWith('type:')
                        ? `${getCabSeatBadge(rt.capacity)} · Pending Assignment`
                        : `Cab: ${rt.vehicleNumber} · Driver: ${rt.driverName || 'Pending Assignment'}${rt.driverPhone ? ` · ${rt.driverPhone}` : ''}`}
                      {' · '}
                      <span className="font-medium text-slate-700">{getSequenceMethodLabel(rt.sequenceMethod)}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-[#17243A]/80">
                      {rt.tripType === 'pickup' ? (
                        <>Final destination: <span className="font-semibold">{rt.officeName}</span></>
                      ) : (
                        <>Starting point: <span className="font-semibold">{rt.officeName}</span></>
                      )}
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <div className="text-right font-mono text-xs tabular-nums">
                      {isProv || rt.totalDistanceKm <= 0 ? (
                        <div className="font-sans text-[11px] font-medium text-amber-800">Address-based est.</div>
                      ) : (
                        <>
                          <div className="font-bold text-[#17243A]">{rt.totalDistanceKm} km</div>
                          <div className="text-slate-500">{rt.totalDurationMin} min</div>
                        </>
                      )}
                    </div>
                    {activeRoster.status === 'draft' && (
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
                {rt.tripType === 'drop' && rt.hasPolicyViolation && (
                  <div className="mt-2 flex items-center gap-1.5 rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-medium text-red-700">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    Drop order violates Female-First, Male-Last policy. Use Gender Priority or Optimized Road to fix.
                  </div>
                )}

                {/* Quick 4/6-Seater Switcher + Recalculate / Restore Order */}
                {activeRoster.status === 'draft' && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      disabled={changingCapRouteId === rt.id}
                      onClick={() => void handleCapacitySwitch(rt.id, 4, false)}
                      className={`rounded border px-2 py-1 font-semibold cursor-pointer ${
                        rt.capacity === 4
                          ? 'border-[#17243A] bg-blue-50 text-[#17243A]'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      4-Seater
                    </button>
                    <button
                      type="button"
                      disabled={changingCapRouteId === rt.id}
                      onClick={() => void handleCapacitySwitch(rt.id, 6, false)}
                      className={`rounded border px-2 py-1 font-semibold cursor-pointer ${
                        rt.capacity === 6
                          ? 'border-[#17243A] bg-blue-50 text-[#17243A]'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      6-Seater
                    </button>
                    <button
                      type="button"
                      disabled={recalcRouteId === rt.id}
                      onClick={() => void handleRecalculate(rt.id, true)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      {recalcRouteId === rt.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
                      Recalculate
                    </button>
                    {rt.isManualOrder && rt.optimizedStopIds && rt.optimizedStopIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => restoreOptimizedOrder(activeRoster.id, rt.id)}
                        className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-1 font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                      >
                        <Undo2 className="h-3 w-3" /> Restore Optimized
                      </button>
                    )}
                  </div>
                )}

                {/* Cab Type Override & Replace Vehicle Controls (blocks unavailable/undersized vehicles) */}
                <div className="mt-2.5 space-y-2 text-[11px]" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center gap-2">
                    <span className="w-16 text-slate-500 shrink-0">Cab Type:</span>
                    <select
                      aria-label="Override recommended cab type"
                      value={rt.recommendedCabType || (rt.stops.length > 6 ? 'Tempo Traveller' : rt.stops.length > 4 ? 'SUV' : 'Sedan')}
                      disabled={activeRoster.status !== 'draft'}
                      onChange={(e) =>
                        overrideCabTypeInRoster(activeRoster.id, rt.id, e.target.value as CabCategoryName)
                      }
                      className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium disabled:opacity-60"
                    >
                      {CAB_TYPES.map((spec) => (
                        <option
                          key={spec.id}
                          value={spec.label}
                          disabled={spec.passengerSeats < rt.stops.length}
                        >
                          {spec.label} ({spec.passengerSeats} pax excl. driver
                          {spec.passengerSeats < rt.stops.length ? ' · Too small' : ''})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-16 text-slate-500 shrink-0">Vehicle:</span>
                    <select
                      aria-label="Assign fleet vehicle"
                      value={rt.vehicleId || ''}
                      disabled={activeRoster.status !== 'draft'}
                      onChange={(e) => replaceVehicleInRoster(activeRoster.id, rt.id, e.target.value)}
                      className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium disabled:opacity-60"
                    >
                      <option value={`type:${(rt.recommendedCabType || 'sedan').toLowerCase().includes('tempo') ? 'tempo' : (rt.recommendedCabType || '').toLowerCase().includes('suv') ? 'suv' : 'sedan'}`}>
                        {getCabSeatBadge(rt.capacity)} (Cab type only — unassigned)
                      </option>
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
                </div>

                {/* Numbered Stops with Grouped Drop Policy Headers */}
                {compactCards ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E3E8EF] pt-2.5 text-[11px] text-[#697586]">
                    <span>
                      {rt.stops.length} stop{rt.stops.length === 1 ? '' : 's'}
                      {rt.tripType === 'drop' && (
                        <>
                          {' · '}
                          <span className="font-semibold text-[#17243A]">{rt.femaleCount || 0}F</span>
                          {' / '}
                          <span className="font-semibold text-[#17243A]">{rt.maleCount || 0}M</span>
                          {(rt.unspecifiedGenderCount || 0) > 0 && (
                            <> / <span className="font-semibold text-[#B57B10]">{rt.unspecifiedGenderCount} Review</span></>
                          )}
                        </>
                      )}
                    </span>
                    {rt.tripType === 'drop' && rt.finalDropEmployeeName && (
                      <span className="truncate font-semibold text-[#17243A]">
                        Last: {rt.finalDropEmployeeName}
                      </span>
                    )}
                  </div>
                ) : (
                <div className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                  {rt.stops.map((s, idx) => {
                    const isEst = s.locationSource === 'address_estimate' || s.lat === null || s.lat === undefined;
                    const stopKey = `${rt.id}:${s.employeeId}`;
                    const isStopDropTarget = dropTargetStopKey === stopKey;
                    const isDrop = rt.tripType === 'drop';
                    const dp = resolveStopDropPriority(s);
                    const prevDp = idx > 0 ? resolveStopDropPriority(rt.stops[idx - 1]) : null;
                    const showHdr = isDrop && dp !== prevDp;
                    const isLast = isDrop && (s.isLastDrop || idx === rt.stops.length - 1);
                    return (
                      <React.Fragment key={s.employeeId}>
                        {showHdr && (
                          <div
                            className={`px-2 py-1 text-[10px] font-bold tracking-wider ${
                              dp === 'female_first'
                                ? 'bg-pink-50 text-pink-900'
                                : dp === 'male_last'
                                ? 'bg-slate-100 text-[#17243A]'
                                : 'bg-amber-50 text-amber-900'
                            }`}
                          >
                            {dp === 'female_first'
                              ? 'FEMALE EMPLOYEE DROPS'
                              : dp === 'male_last'
                              ? 'MALE EMPLOYEE DROPS'
                              : 'GENDER REVIEW NEEDED'}
                          </div>
                        )}
                        <div
                          draggable={activeRoster.status === 'draft'}
                          onDragStart={() => setDragState({ employeeId: s.employeeId, fromRouteId: rt.id })}
                          onDragOver={(ev) => {
                            if (activeRoster.status !== 'draft' || !dragState) return;
                            if (dragState.fromRouteId === rt.id && dragState.employeeId !== s.employeeId) {
                              ev.preventDefault();
                              ev.stopPropagation();
                              setDropTargetStopKey(stopKey);
                            }
                          }}
                          onDragLeave={() => {
                            if (dropTargetStopKey === stopKey) setDropTargetStopKey(null);
                          }}
                          onDrop={(ev) => {
                            if (
                              activeRoster.status === 'draft' &&
                              dragState &&
                              dragState.fromRouteId === rt.id &&
                              dragState.employeeId !== s.employeeId
                            ) {
                              ev.preventDefault();
                              ev.stopPropagation();
                              moveStopToPositionInRoute(activeRoster.id, rt.id, dragState.employeeId, s.employeeId);
                              setDragState(null);
                              setDropTargetStopKey(null);
                            }
                          }}
                          onDragEnd={() => {
                            setDragState(null);
                            setDropTargetRouteId(null);
                            setDropTargetStopKey(null);
                          }}
                          className={`flex items-start justify-between gap-2 py-2 text-xs ${
                            isStopDropTarget ? 'border-t-2 border-t-[#17243A] bg-blue-50/40' : ''
                          } ${
                            activeRoster.status === 'draft' ? 'cursor-grab active:cursor-grabbing' : ''
                          }`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-start gap-1.5 min-w-0">
                            {activeRoster.status === 'draft' && (
                              <GripVertical className="h-3.5 w-3.5 mt-0.5 text-slate-300 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#17243A]">
                                <span className="font-mono text-[#17243A]">{s.sequence}.</span>
                                <span>{s.employeeName}</span>
                                {isLast && (
                                  <span className="rounded bg-[#17243A] px-1.5 py-0 text-[9px] font-bold text-[#F4BC36]">
                                    LAST DROP
                                  </span>
                                )}
                                {isDrop && activeRoster.status === 'draft' && (
                                  <select
                                    aria-label={`Gender for ${s.employeeName}`}
                                    value={s.gender || ''}
                                    onChange={(e) => {
                                      void updateStopDropPriority(
                                        activeRoster.id,
                                        rt.id,
                                        s.employeeId,
                                        e.target.value as EmployeeFull['gender'],
                                        'auto' as EmployeeDropPriorityOverride
                                      );
                                    }}
                                    className="rounded border border-slate-200 bg-white px-1 py-0 text-[10px] font-medium text-slate-700"
                                  >
                                    <option value="">Review</option>
                                    <option value="female">Female</option>
                                    <option value="male">Male</option>
                                  </select>
                                )}
                                {(s.phone || s.mobileMasked) && (
                                  <span className="text-[10px] font-normal text-slate-500">{s.phone || s.mobileMasked}</span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-600 break-words">
                                {s.originalAddress || `${s.locality}, ${s.city}`}
                              </div>
                              <div className="font-mono text-[10px] text-slate-500">
                                {isEst
                                  ? `Address-based estimate · Window: ${formatTime12Hour(s.etaTime)}`
                                  : `Home→Office: ${s.directDistanceKm !== undefined ? `${s.directDistanceKm} km / ` : ''}${s.directDurationMin} min · ${formatTime12Hour(s.etaTime)}${
                                      s.etaDate !== activeRoster.rosterDate ? ` (next day, ${s.etaDate})` : ''
                                    }`}
                              </div>
                            </div>
                          </div>
                        {activeRoster.status === 'draft' && (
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
                      </React.Fragment>
                    );
                  })}
                </div>
                )}

                {/* Add Employee to Route */}
                {activeRoster.status === 'draft' && rt.stops.length < rt.capacity && eligibleToAdd.length > 0 && (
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
                      className="inline-flex items-center gap-1 rounded bg-[#17243A] px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40 cursor-pointer"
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
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-amber-900">
                  Unassigned Employees ({activeRoster.unassigned.length})
                </div>
                <button
                  onClick={() => setView('address_verification')}
                  className="text-[11px] font-semibold text-[#17243A] hover:underline cursor-pointer"
                >
                  Open Verification →
                </button>
              </div>
              <ul className="mt-2.5 divide-y divide-amber-200/70 text-[11px] text-amber-900">
                {activeRoster.unassigned.map((u) => {
                  const emp = empMap.get(u.employeeId);
                  const openRoutes = activeRoster.routes.filter((rt) => rt.stops.length < rt.capacity);
                  return (
                    <li key={u.employeeId} className="py-2 first:pt-0 last:pb-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-amber-950">{u.employeeName}</div>
                          <div className="text-amber-800">{u.reasonMessage}</div>
                          {(u.originalAddress || emp?.address?.addressLine) && (
                            <div className="text-[10px] text-slate-600 truncate">
                              {u.originalAddress || emp?.address?.addressLine}
                            </div>
                          )}
                        </div>
                        <button
                          onClick={() => setView('address_verification')}
                          className="shrink-0 rounded border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                        >
                          Optional GPS
                        </button>
                      </div>
                      {activeRoster.status === 'draft' && openRoutes.length > 0 && (
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <select
                            aria-label={`Assign ${u.employeeName} to route`}
                            defaultValue=""
                            onChange={(e) => {
                              const rId = e.target.value;
                              if (rId) {
                                addEmployeeToRoute(activeRoster.id, rId, u.employeeId);
                                e.target.value = '';
                              }
                            }}
                            className="flex-1 rounded border border-amber-300 bg-white px-2 py-0.5 text-[10px] text-[#17243A]"
                          >
                            <option value="">+ Add manually to open route...</option>
                            {openRoutes.map((rt) => (
                              <option key={rt.id} value={rt.id}>
                                {rt.routeLabel} ({rt.stops.length}/{rt.capacity} pax)
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </li>
                  );
                })}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101A2B]/65 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-[#17243A]">Delete Roster?</h3>
            <p className="mt-2 text-xs text-slate-600">
              Permanently delete the roster for <span className="font-semibold text-[#17243A]">{activeRoster.rosterDate} — {activeRoster.shiftName}</span> ({activeRoster.routes.length} routes)?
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

      {/* Capacity Split Inline Confirm Modal */}
      {splitConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101A2B]/65 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-[#17243A]">Confirm Split to 4-Seater Cabs</h3>
                <p className="mt-1.5 text-xs text-slate-600">{splitConfirm.message}</p>
                {splitConfirm.proposedSplitSizes.length > 0 && (
                  <p className="mt-2 text-xs font-medium text-[#17243A]">
                    Proposed balanced cabs: {splitConfirm.proposedSplitSizes.map((sz, i) => `Cab ${i + 1}: ${sz} pax`).join(' · ')}
                  </p>
                )}
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSplitConfirm(null)}
                className="rounded-md border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={changingCapRouteId === splitConfirm.routeId}
                onClick={() => void handleCapacitySwitch(splitConfirm.routeId, splitConfirm.newSeats, true)}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#17243A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E2F4A] cursor-pointer disabled:opacity-60"
              >
                {changingCapRouteId === splitConfirm.routeId && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Split &amp; Re-optimize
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
        <h1 className="text-2xl font-bold tracking-tight text-[#17243A]">Settings</h1>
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
            <Globe className="h-5 w-5 text-[#17243A]" />
            <h2 className="text-base font-bold text-[#17243A]">Display Language</h2>
          </div>
          <p className="text-xs text-slate-600">
            Choose the navigation and action label language for your workspace.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setLanguage('en')}
              className={`rounded-xl border p-4 text-left cursor-pointer ${
                language === 'en' ? 'border-[#17243A] bg-blue-50' : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="text-sm font-bold text-[#17243A]">English</div>
              <div className="text-xs text-slate-500">Default workspace language</div>
            </button>
            <button
              onClick={() => setLanguage('hi')}
              className={`rounded-xl border p-4 text-left cursor-pointer ${
                language === 'hi' ? 'border-[#17243A] bg-blue-50' : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="text-sm font-bold text-[#17243A]">हिन्दी (Hindi)</div>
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
