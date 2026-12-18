import React from 'react';
import {
  ArrowRight,
  FileSpreadsheet,
  MapPin,
  Route,
  Users,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';

export const DashboardView: React.FC = () => {
  const {
    employees,
    vehicles,
    drivers,
    offices,
    shifts,
    rosters,
    activeRoster,
    complaints,
    updateComplaintStatus,
    setView,
    integrations,
  } = useApp();

  const verifiedCount = employees.filter((e) => e.geocodeStatus === 'verified').length;
  const needsReviewCount = employees.filter((e) => e.geocodeStatus !== 'verified').length;
  const availableVehicles = vehicles.filter((v) => v.available && v.status === 'active').length;
  const totalSeats = vehicles
    .filter((v) => v.available && v.status === 'active')
    .reduce((acc, v) => acc + v.capacity, 0);
  const openComplaints = complaints.filter((c) => c.status !== 'resolved');

  return (
    <div className="space-y-6">
      {/* KPI Grid */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Active Employees</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums">
            {employees.length}
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">
            {verifiedCount} verified · {needsReviewCount} pending pin
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Available Fleet</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums">
            {availableVehicles}
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">
            {totalSeats} total seats · {drivers.filter((d) => d.available).length} drivers
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Generated Rosters</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums">
            {rosters.length}
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">
            {offices.length} offices · {shifts.length} shifts
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Open Requests</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums">
            {openComplaints.length}
          </div>
          <div className="mt-1 text-xs text-slate-600">
            Address updates &amp; route feedback
          </div>
        </div>
      </div>

      {/* Quick Action Bar */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <button
          onClick={() => setView('optimizer')}
          className="flex items-center justify-between rounded-lg border border-[#0B1F3A] bg-[#0B1F3A] p-5 text-left text-white hover:bg-[#122B4E] transition-colors cursor-pointer"
        >
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-[#F59E0B]">
              <Route className="h-4 w-4" />
              Optimize Next Roster
            </div>
            <p className="mt-1 text-xs text-slate-200">
              Compute real road distance matrix &amp; generate cab assignments.
            </p>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-[#F59E0B]" />
        </button>

        <button
          onClick={() => setView('import')}
          className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-5 text-left hover:border-[#0B1F3A] transition-colors cursor-pointer"
        >
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-[#0B1F3A]">
              <FileSpreadsheet className="h-4 w-4" />
              Import Employees
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Upload Excel/CSV or load 100 Tricity test records.
            </p>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
        </button>

        <button
          onClick={() => setView('employees')}
          className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-5 text-left hover:border-[#0B1F3A] transition-colors cursor-pointer"
        >
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-[#0B1F3A]">
              <MapPin className="h-4 w-4" />
              Review Flagged Addresses
            </div>
            <p className="mt-1 text-xs text-slate-600 tabular-nums">
              {needsReviewCount} employee location(s) require verification.
            </p>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Latest Roster Summary */}
        <section className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0B1F3A]">Latest Cab Roster</h2>
            <button
              onClick={() => setView(activeRoster ? 'roster' : 'optimizer')}
              className="text-xs font-semibold text-[#D97706] hover:text-[#0B1F3A] cursor-pointer"
            >
              {activeRoster ? 'Open Roster' : 'Generate First Roster'}
            </button>
          </div>

          {!activeRoster ? (
            <div className="mt-6 rounded-lg border border-dashed border-slate-300 p-8 text-center">
              <Users className="mx-auto h-6 w-6 text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-700">No rosters generated yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Run the Route Optimizer to create road-based cab allocations with pickup ETAs.
              </p>
              <button
                onClick={() => setView('optimizer')}
                className="mt-4 rounded-md bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] cursor-pointer"
              >
                Open Route Optimizer
              </button>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                <span className="font-semibold text-[#0B1F3A]">{activeRoster.rosterDate}</span>
                <span>·</span>
                <span>{activeRoster.shiftName}</span>
                <span>·</span>
                <span>{activeRoster.tripType}</span>
                <span>·</span>
                <span>Status: {activeRoster.status}</span>
                <span>·</span>
                <span>{activeRoster.routingProvider}</span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Cab</th>
                      <th className="py-2 pr-3 font-medium">Vehicle</th>
                      <th className="py-2 pr-3 font-medium">Driver</th>
                      <th className="py-2 pr-3 text-right font-medium">Load</th>
                      <th className="py-2 pr-3 text-right font-medium">Road km</th>
                      <th className="py-2 text-right font-medium">Duration</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeRoster.routes.slice(0, 6).map((rt) => (
                      <tr key={rt.id}>
                        <td className="py-2.5 pr-3 font-mono font-semibold text-[#0B1F3A]">
                          {rt.routeLabel}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-slate-700">{rt.vehicleNumber}</td>
                        <td className="py-2.5 pr-3 text-slate-700">{rt.driverName}</td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-700">
                          {rt.stops.length}/{rt.capacity}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-700">
                          {rt.totalDistanceKm}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {rt.totalDurationMin}m
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>

        {/* Open Complaints & Routing Status */}
        <section className="space-y-6 lg:col-span-5">
          <div className="rounded-lg border border-slate-200 bg-white p-6">
            <h2 className="text-base font-bold text-[#0B1F3A]">Pending Requests</h2>
            {openComplaints.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">All transportation requests are resolved.</p>
            ) : (
              <div className="mt-4 divide-y divide-slate-100">
                {openComplaints.slice(0, 4).map((c) => (
                  <div key={c.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-[#0B1F3A]">
                          {c.employeeName || 'Team Member'} · {c.type.replace('_', ' ')}
                        </div>
                        <p className="mt-1 text-xs text-slate-600">{c.summary}</p>
                      </div>
                      <button
                        onClick={() => updateComplaintStatus(c.id, 'resolved', 'Reviewed from dashboard')}
                        className="shrink-0 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
                      >
                        Resolve
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-6">
            <h2 className="text-base font-bold text-[#0B1F3A]">Configured Providers</h2>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Road Matrix</dt>
                <dd className="font-medium text-[#0B1F3A] text-right">{integrations.routingProvider}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">OR-Tools External Service</dt>
                <dd className="font-medium text-slate-700">
                  {integrations.orToolsConfigured ? 'Connected' : 'Built-in CVRPTW Solver'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Billing Gateway</dt>
                <dd className="font-medium text-slate-700">
                  {integrations.paymentsConfigured ? 'Stripe Configured' : 'Setup Required'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Email / WhatsApp Alerts</dt>
                <dd className="font-medium text-slate-700">
                  {integrations.emailConfigured || integrations.whatsappConfigured ? 'Active' : 'In-App Only'}
                </dd>
              </div>
            </dl>
          </div>
        </section>
      </div>
    </div>
  );
};
