import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Download, Lock, RefreshCw } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { apiFetch } from '../../lib/apiClient.ts';
import {
  buildRosterExportRows,
  exportRowsToCsv,
  exportRowsToExcel,
  exportTableToPdf,
} from '../../lib/exports.ts';

export const RosterView: React.FC = () => {
  const {
    rosters,
    activeRoster,
    setActiveRosterId,
    offices,
    vehicles,
    updateRosterStatus,
    replaceVehicleInRoster,
    moveEmployeeBetweenCabs,
    reorderStopInRoute,
    saveRoster,
    setView,
    showToast,
  } = useApp();

  const [recalcId, setRecalcId] = useState<string | null>(null);

  if (!activeRoster) {
    return (
      <div className="rounded-lg border border-dashed border-slate-300 bg-white p-12 text-center">
        <h2 className="text-base font-bold text-[#0B1F3A]">No Cab Roster Yet</h2>
        <p className="mt-2 text-sm text-slate-600">
          Run the Route Optimizer to generate road-based cab allocations, pickup times, and route maps.
        </p>
        <button
          onClick={() => setView('optimizer')}
          className="mt-5 rounded-md bg-[#0B1F3A] px-5 py-2.5 text-xs font-semibold text-white cursor-pointer"
        >
          Go to Route Optimizer
        </button>
      </div>
    );
  }

  const office = offices.find((o) => o.id === activeRoster.officeId);
  const locked = activeRoster.status === 'locked';

  const recalcRoute = async (routeId: string) => {
    if (!office) return;
    const rt = activeRoster.routes.find((x) => x.id === routeId);
    if (!rt || rt.stops.length === 0) return;
    setRecalcId(routeId);
    try {
      const waypoints =
        rt.tripType === 'pickup'
          ? [...rt.stops.map((s) => ({ lat: s.lat, lng: s.lng })), { lat: office.lat, lng: office.lng }]
          : [{ lat: office.lat, lng: office.lng }, ...rt.stops.map((s) => ({ lat: s.lat, lng: s.lng }))];

      const res = await apiFetch('/api/routing/route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ waypoints }),
      });
      const data = await res.json();
      if (res.ok && data.geometry?.length) {
        const updated = {
          ...activeRoster,
          updatedAt: new Date().toISOString(),
          routes: activeRoster.routes.map((x) =>
            x.id === routeId
              ? {
                  ...x,
                  geometry: data.geometry,
                  geometrySource: data.source,
                  totalDistanceKm: data.distanceKm || x.totalDistanceKm,
                  totalDurationMin: data.durationMin || x.totalDurationMin,
                }
              : x
          ),
        };
        saveRoster(updated);
        showToast(`Recalculated ${rt.routeLabel} road geometry (${data.source}).`);
      }
    } catch {
      showToast('Failed to recalculate route geometry.', 'error');
    } finally {
      setRecalcId(null);
    }
  };

  const handleExport = (fmt: 'csv' | 'xlsx' | 'pdf') => {
    const rows = buildRosterExportRows(activeRoster);
    const base = `smartcab_roster_${activeRoster.rosterDate}_${activeRoster.tripType}`;
    if (fmt === 'csv') exportRowsToCsv(`${base}.csv`, rows);
    else if (fmt === 'xlsx') exportRowsToExcel(`${base}.xlsx`, 'CabRoster', rows);
    else {
      exportTableToPdf(
        `${base}.pdf`,
        `Cab Roster (${activeRoster.rosterDate})`,
        `${activeRoster.officeName} · ${activeRoster.shiftName} · ${activeRoster.tripType}`,
        ['Cab', 'Vehicle', 'Driver', 'Seq', 'Employee', 'Locality', 'ETA', 'Ride min'],
        rows.map((r) => [
          r.CabLabel,
          r.Vehicle,
          r.Driver,
          r.StopSeq,
          `${r.EmployeeName} (${r.EmployeeCode})`,
          r.Locality,
          `${r.ETADate} ${r.ETATime}`,
          r.RideMin,
        ])
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#0B1F3A]">
              <span>{activeRoster.rosterDate}</span>
              <span>·</span>
              <span>{activeRoster.shiftName}</span>
              <span>·</span>
              <span className="capitalize">{activeRoster.tripType}</span>
              <span>·</span>
              <span className="capitalize text-[#D97706]">{activeRoster.status}</span>
            </div>
            <div className="mt-1 text-xs text-slate-500 tabular-nums">
              {activeRoster.assignedEmployees}/{activeRoster.totalEmployees} assigned ·{' '}
              {activeRoster.routes.length} cabs · {activeRoster.totalDistanceKm.toFixed(1)} total road km ·{' '}
              {activeRoster.routingProvider}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {rosters.length > 1 && (
              <select
                value={activeRoster.id}
                onChange={(e) => setActiveRosterId(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                {rosters.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.rosterDate} · {r.shiftName} ({r.status})
                  </option>
                ))}
              </select>
            )}

            <button
              onClick={() => handleExport('xlsx')}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Excel
            </button>
            <button
              onClick={() => handleExport('pdf')}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              PDF
            </button>
            <button
              onClick={() => handleExport('csv')}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
            >
              CSV
            </button>

            {activeRoster.status === 'draft' && (
              <button
                onClick={() => updateRosterStatus(activeRoster.id, 'approved')}
                className="rounded-md bg-[#0B1F3A] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                Approve Roster
              </button>
            )}
            {activeRoster.status === 'approved' && (
              <button
                onClick={() => updateRosterStatus(activeRoster.id, 'locked')}
                className="inline-flex items-center gap-1 rounded-md bg-[#F59E0B] px-3.5 py-1.5 text-xs font-bold text-[#0B1F3A] cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" />
                Lock Roster
              </button>
            )}
            <button
              onClick={() => setView('map')}
              className="rounded-md border border-[#0B1F3A] px-3.5 py-1.5 text-xs font-semibold text-[#0B1F3A] cursor-pointer"
            >
              View on Map
            </button>
          </div>
        </div>
      </section>

      {/* Unassigned Employees Explanation */}
      {activeRoster.unassigned.length > 0 && (
        <section className="rounded-lg border border-amber-200 bg-amber-50 p-5">
          <h3 className="text-sm font-bold text-[#0B1F3A]">
            Unassigned Employees ({activeRoster.unassigned.length}) — Hard Constraint Report
          </h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-amber-200 text-amber-950">
                <tr>
                  <th className="py-2 pr-3 font-medium">Employee</th>
                  <th className="py-2 pr-3 font-medium">City</th>
                  <th className="py-2 pr-3 font-medium">Reason</th>
                  <th className="py-2 font-medium">Explanation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-200/60">
                {activeRoster.unassigned.map((u) => (
                  <tr key={u.employeeId}>
                    <td className="py-2 pr-3 font-semibold text-[#0B1F3A]">
                      {u.employeeName} <span className="font-mono text-[11px] font-normal">({u.employeeCode})</span>
                    </td>
                    <td className="py-2 pr-3">{u.city}</td>
                    <td className="py-2 pr-3 font-mono text-[11px]">{u.reasonCode}</td>
                    <td className="py-2">{u.reasonMessage}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Cab-wise Roster Cards */}
      <div className="space-y-4">
        {activeRoster.routes.map((rt) => (
          <section key={rt.id} className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="font-mono text-sm font-bold text-[#0B1F3A]">
                  <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: rt.color }} />
                  {rt.routeLabel}
                </span>
                <span className="font-mono text-slate-700">{rt.vehicleNumber}</span>
                <span className="text-slate-500">·</span>
                <span className="text-slate-700">{rt.driverName} ({rt.driverPhone})</span>
                <span className="text-slate-500">·</span>
                <span className="font-mono tabular-nums text-slate-700">
                  {rt.stops.length}/{rt.capacity} seats ({rt.utilizationPercent}%)
                </span>
                <span className="text-slate-500">·</span>
                <span className="font-mono tabular-nums text-slate-700">
                  {rt.totalDistanceKm} km · {rt.totalDurationMin} min
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!locked && (
                  <>
                    <select
                      aria-label={`Replace vehicle for ${rt.routeLabel}`}
                      value={rt.vehicleId}
                      onChange={(e) => replaceVehicleInRoster(activeRoster.id, rt.id, e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                    >
                      {vehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.vehicleNumber} ({v.capacity} seats)
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => recalcRoute(rt.id)}
                      disabled={recalcId === rt.id}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-[#0B1F3A] hover:bg-slate-100 cursor-pointer"
                    >
                      <RefreshCw className={`h-3 w-3 ${recalcId === rt.id ? 'animate-spin' : ''}`} />
                      Recalculate
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Stop</th>
                    <th className="py-2.5 pr-3 font-medium">Employee</th>
                    <th className="py-2.5 pr-3 font-medium">Locality / City</th>
                    <th className="py-2.5 pr-3 font-medium">ETA</th>
                    <th className="py-2.5 pr-3 text-right font-medium">Ride / Direct</th>
                    <th className="py-2.5 pr-3 text-right font-medium">Detour</th>
                    <th className="py-2.5 pr-3 font-medium">Status</th>
                    {!locked && <th className="px-4 py-2.5 text-right font-medium">Reassign / Order</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rt.stops.map((s) => (
                    <tr key={s.employeeId}>
                      <td className="px-4 py-2.5 font-mono font-bold text-[#0B1F3A]">#{s.sequence}</td>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-[#0B1F3A]">{s.employeeName}</div>
                        <div className="font-mono text-[11px] text-slate-500">{s.employeeCode}</div>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700">
                        {s.locality}, {s.city}
                      </td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-700">
                        {s.etaTime}{' '}
                        <span className="text-[11px] text-slate-400">{s.etaDate}</span>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-700">
                        {s.cumulativeRideMin}m / {s.directDurationMin}m
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-700">
                        {s.detourRatio}x
                      </td>
                      <td className="py-2.5 pr-3 capitalize text-slate-600">
                        {s.pickupStatus.replace('_', ' ')}
                      </td>
                      {!locked && (
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => reorderStopInRoute(activeRoster.id, rt.id, s.employeeId, 'up')}
                              aria-label="Move stop up"
                              className="rounded border border-slate-200 p-1 hover:bg-slate-100 cursor-pointer"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              onClick={() => reorderStopInRoute(activeRoster.id, rt.id, s.employeeId, 'down')}
                              aria-label="Move stop down"
                              className="rounded border border-slate-200 p-1 hover:bg-slate-100 cursor-pointer"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            <select
                              value={rt.id}
                              onChange={(e) =>
                                moveEmployeeBetweenCabs(activeRoster.id, s.employeeId, rt.id, e.target.value)
                              }
                              className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                            >
                              {activeRoster.routes.map((target) => (
                                <option key={target.id} value={target.id}>
                                  {target.routeLabel} ({target.stops.length}/{target.capacity})
                                </option>
                              ))}
                            </select>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};
