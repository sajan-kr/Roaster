import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarPlus,
  Download,
  Globe,
  Lock,
  CheckCircle2,
  MapPin,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { formatTime12Hour } from '../../lib/i18n.ts';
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
        <h1 className="text-2xl font-bold tracking-tight text-[#0B1F3A]">Vehicles &amp; Drivers</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage your cabs, seating capacities, drivers, and transport vendors in one place.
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
    rosters,
    activeRoster,
    setActiveRosterId,
    offices,
    employees,
    vehicles,
    updateRosterStatus,
    replaceVehicleInRoster,
    moveEmployeeBetweenCabs,
    reorderStopInRoute,
    setView,
  } = useApp();

  const [selectedCabId, setSelectedCabId] = useState<string | null>(null);
  const office = activeRoster
    ? offices.find((o) => o.id === activeRoster.officeId) || offices[0]
    : offices[0];

  if (!activeRoster) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B1F3A]">Routes &amp; Map</h1>
          <p className="mt-1 text-sm text-slate-600">
            View cab pickup routes on the map, adjust stops or vehicles, and download trip sheets.
          </p>
        </div>
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <MapPin className="h-9 w-9 text-slate-400" />
          <h2 className="mt-3 text-base font-bold text-[#0B1F3A]">No active roster yet</h2>
          <p className="mt-1 max-w-md text-sm text-slate-500">
            Create your first roster to see color-coded cab routes, numbered pickup stops, and downloadable driver sheets here.
          </p>
          <button
            onClick={() => setView('create_roster')}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
          >
            <CalendarPlus className="h-4 w-4" />
            Create New Roster
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B1F3A]">Routes &amp; Map</h1>
          <p className="mt-1 text-sm text-slate-600">
            {activeRoster.shiftName} · {activeRoster.rosterDate} · {activeRoster.officeName} ({activeRoster.assignedEmployees} assigned across {activeRoster.routes.length} cabs)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {rosters.length > 1 && (
            <select
              value={activeRoster.id}
              onChange={(e) => setActiveRosterId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-[#0B1F3A]"
            >
              {rosters.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.rosterDate} — {r.shiftName} ({r.status})
                </option>
              ))}
            </select>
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
        </div>
      </div>

      {/* Downloads Bar */}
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
          <Download className="h-3.5 w-3.5 text-[#1D4ED8]" /> Driver-wise Route Sheet
        </button>
      </div>

      {/* Main Split View: Cab Cards + Interactive Map */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5 max-h-[680px] overflow-y-auto pr-1">
          {activeRoster.routes.map((rt) => {
            const isSelected = selectedCabId === rt.id;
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
                    <div className="flex items-center gap-2">
                      <span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: rt.color }} />
                      <span className="font-mono text-sm font-bold text-[#0B1F3A]">{rt.routeLabel}</span>
                      <span className="text-xs font-semibold text-slate-600">{rt.stops.length}/{rt.capacity} seats</span>
                    </div>
                    <div className="mt-1 text-xs text-slate-600">Driver: {rt.driverName} · {rt.driverPhone}</div>
                  </div>
                  <div className="text-right font-mono text-xs tabular-nums">
                    <div className="font-bold text-[#0B1F3A]">{rt.totalDistanceKm} km</div>
                    <div className="text-slate-500">{rt.totalDurationMin} min</div>
                  </div>
                </div>

                {/* Replace Vehicle Control */}
                <div className="mt-3 flex items-center gap-2 text-[11px]" onClick={(e) => e.stopPropagation()}>
                  <span className="text-slate-500 shrink-0">Vehicle:</span>
                  <select
                    value={rt.vehicleId}
                    onChange={(e) => replaceVehicleInRoster(activeRoster.id, rt.id, e.target.value)}
                    className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium"
                  >
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.vehicleNumber} ({v.vehicleType}, {v.capacity} seats)
                      </option>
                    ))}
                  </select>
                </div>

                {/* Numbered Stops */}
                <div className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                  {rt.stops.map((s, idx) => (
                    <div key={s.employeeId} className="flex items-center justify-between gap-2 py-2 text-xs" onClick={(e) => e.stopPropagation()}>
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-[#0B1F3A]">
                          <span className="mr-1.5 font-mono text-[#1D4ED8]">{s.sequence}.</span>
                          {s.employeeName}
                        </div>
                        <div className="truncate text-[11px] text-slate-500">
                          {s.locality}, {s.city} · {formatTime12Hour(s.etaTime)}
                          {s.etaDate !== activeRoster.rosterDate && (
                            <span className="ml-1 font-semibold text-amber-700">(+1 day)</span>
                          )}
                        </div>
                      </div>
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
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div className="lg:col-span-7">
          <RouteMap
            office={office}
            routes={activeRoster.routes}
            selectedRouteId={selectedCabId}
            onSelectRoute={setSelectedCabId}
            heightClass="h-[680px]"
          />
        </div>
      </div>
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
