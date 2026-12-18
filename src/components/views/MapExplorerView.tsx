import React, { useState } from 'react';
import { useApp } from '../../context/AppContext.tsx';
import { RouteMap } from '../RouteMap.tsx';

export const MapExplorerView: React.FC = () => {
  const { activeRoster, offices, employees, setView } = useApp();
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);

  const office = activeRoster
    ? offices.find((o) => o.id === activeRoster.officeId) || offices[0]
    : offices[0];
  const selectedRoute = activeRoster?.routes.find((r) => r.id === selectedRouteId);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="space-y-3 lg:col-span-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0B1F3A]">
              {activeRoster ? `Routes · ${activeRoster.rosterDate}` : 'Verified Employee Pins'}
            </h2>
            {selectedRouteId && (
              <button
                onClick={() => setSelectedRouteId(null)}
                className="text-xs font-medium text-[#D97706] cursor-pointer"
              >
                Show All
              </button>
            )}
          </div>

          {!activeRoster ? (
            <div className="mt-3 space-y-3">
              <p className="text-xs text-slate-600">
                Showing {employees.filter((e) => typeof e.lat === 'number').length} geocoded employee locations across your active workspace. Generate a roster to visualize real road-based cab routes.
              </p>
              <button
                onClick={() => setView('optimizer')}
                className="w-full rounded-md bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Open Route Optimizer
              </button>
            </div>
          ) : (
            <div className="mt-3 max-h-[540px] space-y-2 overflow-y-auto pr-1">
              {activeRoster.routes.map((rt) => (
                <button
                  key={rt.id}
                  onClick={() => setSelectedRouteId(rt.id === selectedRouteId ? null : rt.id)}
                  className={`w-full rounded-md border p-3 text-left text-xs transition-colors cursor-pointer ${
                    selectedRouteId === rt.id
                      ? 'border-[#0B1F3A] bg-slate-50'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-[#0B1F3A]">
                      <span
                        className="mr-2 inline-block h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: rt.color }}
                      />
                      {rt.routeLabel}
                    </span>
                    <span className="font-mono tabular-nums text-slate-600">
                      {rt.stops.length}/{rt.capacity}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-600">
                    {rt.vehicleNumber} · {rt.driverName}
                  </div>
                  <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
                    {rt.totalDistanceKm} km · {rt.totalDurationMin} min · {rt.geometrySource === 'osrm' ? 'OSRM Road' : 'Path Est.'}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {selectedRoute && (
          <div className="rounded-lg border border-slate-200 bg-white p-5">
            <h3 className="text-xs font-bold text-[#0B1F3A]">
              {selectedRoute.routeLabel} Stop Sequence
            </h3>
            <ol className="mt-3 space-y-2 text-xs">
              {selectedRoute.stops.map((s) => (
                <li key={s.employeeId} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2 last:border-b-0">
                  <div>
                    <span className="mr-2 font-mono font-bold text-[#0B1F3A]">#{s.sequence}</span>
                    <span className="font-medium text-slate-800">{s.employeeName}</span>
                    <div className="pl-6 text-[11px] text-slate-500">
                      {s.locality}, {s.city}
                    </div>
                  </div>
                  <span className="font-mono tabular-nums text-slate-600">{s.etaTime}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      <div className="lg:col-span-8">
        <RouteMap
          office={office}
          routes={activeRoster?.routes || []}
          employees={activeRoster ? [] : employees}
          selectedRouteId={selectedRouteId}
          onSelectRoute={setSelectedRouteId}
          heightClass="h-[640px]"
        />
      </div>
    </div>
  );
};
