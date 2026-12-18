import React, { useState } from 'react';
import { ExternalLink, Download } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { buildRosterExportRows, exportRowsToExcel } from '../../lib/exports.ts';
import { RouteMap } from '../RouteMap.tsx';

export const EmployeePortalView: React.FC = () => {
  const {
    employees,
    activeRoster,
    offices,
    selectedEmployeePortalId,
    setSelectedEmployeePortalId,
    addComplaint,
  } = useApp();

  const [reqType, setReqType] = useState<'address_correction' | 'missed_pickup' | 'route_feedback'>('address_correction');
  const [summary, setSummary] = useState('');
  const [proposedAddress, setProposedAddress] = useState('');

  const emp = employees.find((e) => e.id === selectedEmployeePortalId) || employees[0];
  let matchedRoute = undefined;
  let matchedStop = undefined;
  if (activeRoster && emp) {
    for (const rt of activeRoster.routes) {
      const stop = rt.stops.find((s) => s.employeeId === emp.id);
      if (stop) {
        matchedRoute = rt;
        matchedStop = stop;
        break;
      }
    }
  }
  const office = activeRoster ? offices.find((o) => o.id === activeRoster.officeId) : offices[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary.trim() || !emp) return;
    addComplaint({
      employeeId: emp.id,
      employeeName: emp.name,
      type: reqType,
      summary: summary.trim(),
      proposedAddress: reqType === 'address_correction' ? proposedAddress.trim() || undefined : undefined,
    });
    setSummary('');
    setProposedAddress('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4">
        <div className="text-xs text-slate-600">Previewing commuter portal as:</div>
        <select
          value={emp?.id || ''}
          onChange={(e) => setSelectedEmployeePortalId(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0B1F3A]"
        >
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name} ({e.employeeCode} · {e.city})
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-5">
          <section className="rounded-lg border border-slate-200 bg-white p-6">
            <h2 className="text-base font-bold text-[#0B1F3A]">Assigned Cab &amp; Pickup</h2>
            {!matchedRoute || !matchedStop ? (
              <p className="mt-3 text-xs text-slate-600">
                No active cab assignment found for {emp?.name || 'this employee'}. Once a roster is generated and includes this employee, vehicle, driver, and ETA details will appear here.
              </p>
            ) : (
              <dl className="mt-4 space-y-3 text-xs">
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">Cab &amp; Vehicle</dt>
                  <dd className="font-mono font-bold text-[#0B1F3A]">
                    {matchedRoute.routeLabel} · {matchedRoute.vehicleNumber}
                  </dd>
                </div>
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">Vehicle Type</dt>
                  <dd className="text-slate-800">{matchedRoute.vehicleType}</dd>
                </div>
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">Pickup Stop &amp; ETA</dt>
                  <dd className="font-mono font-semibold text-[#0B1F3A]">
                    Stop #{matchedStop.sequence} · {matchedStop.etaDate} {matchedStop.etaTime}
                  </dd>
                </div>
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <dt className="text-slate-500">Driver</dt>
                  <dd className="font-medium text-slate-800">
                    {matchedRoute.driverName} · {matchedRoute.driverPhone}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Estimated Ride</dt>
                  <dd className="font-mono tabular-nums text-slate-800">
                    {matchedStop.cumulativeRideMin} min (Office {matchedRoute.officeArrivalTime})
                  </dd>
                </div>
              </dl>
            )}
          </section>

          <form onSubmit={handleSubmit} className="rounded-lg border border-slate-200 bg-white p-6 space-y-3">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Address Update / Report Issue</h3>
            <select
              value={reqType}
              onChange={(e) => setReqType(e.target.value as typeof reqType)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="address_correction">Request Address Correction</option>
              <option value="missed_pickup">Report Missed Pickup</option>
              <option value="route_feedback">Report Route / Timing Issue</option>
            </select>
            {reqType === 'address_correction' && (
              <input
                value={proposedAddress}
                onChange={(e) => setProposedAddress(e.target.value)}
                placeholder="New complete address, landmark & PIN code"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            )}
            <textarea
              required
              rows={3}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Describe the update or transportation issue..."
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              className="w-full rounded-md bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Submit Request
            </button>
          </form>
        </div>

        <div className="lg:col-span-7">
          <RouteMap
            office={office}
            routes={matchedRoute ? [matchedRoute] : []}
            employees={matchedRoute ? [] : emp && typeof emp.lat === 'number' ? [emp] : []}
            heightClass="h-[520px]"
          />
        </div>
      </div>
    </div>
  );
};

export const DriverPortalView: React.FC = () => {
  const {
    drivers,
    activeRoster,
    selectedDriverPortalId,
    setSelectedDriverPortalId,
    updateStopPickupStatus,
    startTrip,
    completeTrip,
  } = useApp();

  const drv = drivers.find((d) => d.id === selectedDriverPortalId) || drivers[0];
  const assignedRoute = activeRoster?.routes.find((rt) => rt.driverId === drv?.id) || activeRoster?.routes[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4">
        <div className="text-xs text-slate-600">Previewing driver portal as:</div>
        <select
          value={drv?.id || ''}
          onChange={(e) => setSelectedDriverPortalId(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0B1F3A]"
        >
          {drivers.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} ({d.phone})
            </option>
          ))}
        </select>
      </div>

      {!activeRoster || !assignedRoute ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-600">
          No trips assigned yet. Generate a roster in the Route Optimizer to activate driver trip sheets.
        </div>
      ) : (
        <div className="mx-auto max-w-2xl space-y-4">
          <section className="rounded-lg border border-[#0B1F3A] bg-[#0B1F3A] p-5 text-white">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-mono text-lg font-bold text-[#F59E0B]">
                  {assignedRoute.routeLabel} · {assignedRoute.vehicleNumber}
                </div>
                <div className="mt-1 text-xs text-slate-200">
                  {activeRoster.rosterDate} · {activeRoster.shiftName} · {assignedRoute.officeName}
                </div>
              </div>
              <div className="text-right font-mono text-xs tabular-nums">
                <div>{assignedRoute.totalDistanceKm} km</div>
                <div className="text-slate-300 capitalize">{assignedRoute.tripStatus.replace('_', ' ')}</div>
              </div>
            </div>
            {assignedRoute.tripStatus === 'scheduled' && (
              <button
                onClick={() => startTrip(activeRoster.id, assignedRoute.id)}
                className="mt-4 w-full rounded-lg bg-[#1D4ED8] py-2.5 text-sm font-bold text-white hover:bg-[#1E40AF] cursor-pointer"
              >
                Start Trip
              </button>
            )}
          </section>

          <div className="space-y-3">
            {assignedRoute.stops.map((s) => (
              <div key={s.employeeId} className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-[#0B1F3A]">
                      Stop #{s.sequence} · {s.employeeName}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-600">
                      {s.locality}, {s.city} · ETA {s.etaTime} ({s.etaDate})
                    </div>
                  </div>
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${s.lat}&mlon=${s.lng}#map=16/${s.lat}/${s.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-[#0B1F3A] hover:bg-slate-50"
                  >
                    Navigate
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => updateStopPickupStatus(activeRoster.id, assignedRoute.id, s.employeeId, 'reached_pickup')}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      s.pickupStatus === 'reached_pickup'
                        ? 'bg-[#1D4ED8] text-white'
                        : 'border border-blue-300 text-[#1D4ED8] hover:bg-blue-50'
                    }`}
                  >
                    Reached Pickup
                  </button>
                  <button
                    onClick={() => updateStopPickupStatus(activeRoster.id, assignedRoute.id, s.employeeId, 'picked_up')}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      s.pickupStatus === 'picked_up'
                        ? 'bg-emerald-700 text-white'
                        : 'border border-emerald-600 text-emerald-700 hover:bg-emerald-50'
                    }`}
                  >
                    Employee Onboard
                  </button>
                  <button
                    onClick={() => updateStopPickupStatus(activeRoster.id, assignedRoute.id, s.employeeId, 'no_show')}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      s.pickupStatus === 'no_show'
                        ? 'bg-red-700 text-white'
                        : 'border border-red-300 text-red-700 hover:bg-red-50'
                    }`}
                  >
                    Employee No-Show
                  </button>
                </div>
              </div>
            ))}
          </div>

          <button
            onClick={() => completeTrip(activeRoster.id, assignedRoute.id)}
            disabled={assignedRoute.tripStatus === 'completed'}
            className="w-full rounded-lg bg-[#F5C518] py-3 text-sm font-bold text-[#0B1F3A] hover:bg-[#EAB308] disabled:opacity-60 cursor-pointer"
          >
            {assignedRoute.tripStatus === 'completed' ? 'Trip Completed' : 'Complete Trip'}
          </button>
        </div>
      )}
    </div>
  );
};

export const VendorPortalView: React.FC = () => {
  const {
    vendors,
    vehicles,
    drivers,
    activeRoster,
    selectedVendorPortalId,
    setSelectedVendorPortalId,
    addComplaint,
  } = useApp();

  const [reason, setReason] = useState('');
  const vendor = vendors.find((v) => v.id === selectedVendorPortalId) || vendors[0];
  const vVehicles = vehicles.filter((v) => v.vendorId === vendor?.id);
  const vDrivers = drivers.filter((d) => d.vendorId === vendor?.id);
  const vRoutes = activeRoster?.routes.filter((r) => r.vendorId === vendor?.id) || [];

  const submitReplacement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim() || !vendor) return;
    addComplaint({
      type: 'replacement_request',
      employeeName: vendor.name,
      summary: `Vehicle replacement request from ${vendor.name}: ${reason.trim()}`,
    });
    setReason('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4">
        <div className="text-xs text-slate-600">Previewing vendor portal as:</div>
        <select
          value={vendor?.id || ''}
          onChange={(e) => setSelectedVendorPortalId(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#0B1F3A]"
        >
          {vendors.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Authorized Vehicles</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums">{vVehicles.length}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Registered Drivers</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums">{vDrivers.length}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">Assigned Active Routes</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums">{vRoutes.length}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0B1F3A]">Assigned Routes</h2>
            {activeRoster && vRoutes.length > 0 && (
              <button
                onClick={() =>
                  exportRowsToExcel(
                    `vendor_routes_${vendor?.name?.replace(/\s+/g, '_')}.xlsx`,
                    'Routes',
                    buildRosterExportRows({ ...activeRoster, routes: vRoutes })
                  )
                }
                className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-[#0B1F3A] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Download Route Sheet
              </button>
            )}
          </div>
          {vRoutes.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">No routes assigned in the active roster yet.</p>
          ) : (
            <div className="mt-4 divide-y divide-slate-100 text-xs">
              {vRoutes.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <div className="font-mono font-bold text-[#0B1F3A]">
                      {r.routeLabel} · {r.vehicleNumber}
                    </div>
                    <div className="text-slate-600">{r.driverName} · {r.stops.length}/{r.capacity} passengers</div>
                  </div>
                  <div className="font-mono tabular-nums text-slate-600">
                    {r.totalDistanceKm} km · {r.totalDurationMin}m
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <form onSubmit={submitReplacement} className="rounded-lg border border-slate-200 bg-white p-6 space-y-3 lg:col-span-5">
          <h2 className="text-base font-bold text-[#0B1F3A]">Request Vehicle Replacement</h2>
          <p className="text-xs text-slate-600">
            Notify the Company Admin if a scheduled cab requires maintenance replacement.
          </p>
          <textarea
            required
            rows={4}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Specify affected vehicle number, reason, and proposed backup cab..."
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
          />
          <button type="submit" className="w-full rounded-md bg-[#0B1F3A] py-2 text-xs font-semibold text-white cursor-pointer">
            Submit Replacement Request
          </button>
        </form>
      </div>
    </div>
  );
};
