import React, { useState } from 'react';
import { ArrowRight, Check, Route as RouteIcon } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { apiFetch } from '../../lib/apiClient.ts';
import { getKolkataTodayDate } from '../../lib/optimizer.ts';
import type {
  OptimizationConstraints,
  OptimizationWeights,
  Roster,
  RosterAlternative,
} from '../../lib/types.ts';
import { RouteMap } from '../RouteMap.tsx';

export const OptimizerView: React.FC = () => {
  const {
    offices,
    shifts,
    employees,
    vehicles,
    drivers,
    vendors,
    activeCompanyId,
    saveRoster,
    setView,
    showToast,
  } = useApp();

  const [officeId, setOfficeId] = useState(offices[0]?.id || '');
  const [shiftId, setShiftId] = useState(shifts[0]?.id || '');
  const [rosterDate, setRosterDate] = useState(() => getKolkataTodayDate());
  const [tripType, setTripType] = useState<'pickup' | 'drop'>('pickup');
  const [includeAllShifts, setIncludeAllShifts] = useState(true);

  const [constraints, setConstraints] = useState<OptimizationConstraints>({
    maxRideDurationMin: 60,
    maxDetourRatio: 2.2,
    pickupWindowMinutes: 60,
    bufferBeforeReportingMin: 10,
    serviceTimePerStopMin: 2,
  });

  const [weights, setWeights] = useState<OptimizationWeights>({
    distanceWeight: 35,
    durationWeight: 30,
    detourWeight: 20,
    balanceWeight: 15,
  });

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultMeta, setResultMeta] = useState<{
    routingProvider: string;
    solverEngine: string;
    matrixNote?: string;
  } | null>(null);
  const [alternatives, setAlternatives] = useState<RosterAlternative[]>([]);
  const [selectedAltIdx, setSelectedAltIdx] = useState(0);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);

  const selectedOffice = offices.find((o) => o.id === officeId) || offices[0];
  const selectedShift = shifts.find((s) => s.id === shiftId) || shifts[0];
  const eligibleEmployees = employees.filter(
    (e) =>
      e.status === 'active' &&
      (includeAllShifts || e.shiftId === selectedShift?.id) &&
      (e.serviceType === 'both' || e.serviceType === tripType)
  );
  const availableFleet = vehicles.filter((v) => v.available && v.status === 'active');
  const totalSeats = availableFleet.reduce((s, v) => s + v.capacity, 0);

  const runOptimization = async () => {
    if (!selectedOffice || !selectedShift) {
      showToast('Configure at least one office and one shift first.', 'error');
      return;
    }
    if (eligibleEmployees.length === 0) {
      showToast('No active employees match the selected shift and trip type.', 'error');
      return;
    }
    setRunning(true);
    setError(null);
    setSelectedRouteId(null);

    try {
      const res = await apiFetch('/api/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          office: selectedOffice,
          employees: eligibleEmployees.map((e) => ({
            id: e.id,
            companyId: e.companyId,
            employeeCode: e.employeeCode,
            name: e.name,
            officeId: e.officeId,
            shiftId: e.shiftId,
            serviceType: e.serviceType,
            status: e.status,
            city: e.city,
            locality: e.locality,
            lat: e.lat,
            lng: e.lng,
            geocodeStatus: e.geocodeStatus,
          })),
          vehicles,
          drivers,
          vendors,
          shift: selectedShift,
          rosterDate,
          tripType,
          constraints,
          weights,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Optimization failed.');
        return;
      }
      setResultMeta({
        routingProvider: data.routingProvider,
        solverEngine: data.solverEngine,
        matrixNote: data.matrixNote,
      });
      setAlternatives(data.alternatives || []);
      setSelectedAltIdx(0);
      showToast('Generated 3 optimized roster alternatives.');
    } catch {
      setError('Could not reach optimization backend. Please try again.');
    } finally {
      setRunning(false);
    }
  };

  const activeAlt = alternatives[selectedAltIdx];

  const adoptPlan = () => {
    if (!activeAlt || !selectedOffice || !selectedShift || !resultMeta) return;
    const now = new Date().toISOString();
    const roster: Roster = {
      id: `rst-${Date.now()}`,
      companyId: activeCompanyId,
      officeId: selectedOffice.id,
      officeName: selectedOffice.name,
      shiftId: selectedShift.id,
      shiftName: selectedShift.name,
      shiftCrossesMidnight: selectedShift.crossesMidnight,
      rosterDate,
      tripType,
      status: 'draft',
      routingProvider: resultMeta.routingProvider,
      solverEngine: resultMeta.solverEngine,
      totalEmployees: eligibleEmployees.length,
      assignedEmployees: activeAlt.assignedEmployees,
      totalDistanceKm: activeAlt.totalDistanceKm,
      totalDurationMin: activeAlt.totalDurationMin,
      routes: activeAlt.routes,
      unassigned: activeAlt.unassigned,
      constraints,
      weights,
      createdAt: now,
      updatedAt: now,
      isDemoData: true,
    };
    saveRoster(roster);
    setView('roster');
  };

  return (
    <div className="space-y-6">
      {/* Configuration Form */}
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#17243A]">Optimization Parameters</h2>
            <p className="text-xs text-slate-600 tabular-nums">
              {eligibleEmployees.length} eligible employees · {availableFleet.length} active vehicles ({totalSeats} seats)
            </p>
          </div>
          <button
            onClick={runOptimization}
            disabled={running}
            className="inline-flex items-center gap-2 rounded-md bg-[#F59E0B] px-5 py-2.5 text-sm font-bold text-[#17243A] hover:bg-[#D97706] hover:text-white transition-colors disabled:opacity-60 cursor-pointer"
          >
            <RouteIcon className="h-4 w-4" />
            {running ? 'Optimizing Road Routes...' : 'Generate Optimized Roster'}
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">Office Destination</label>
            <select
              value={officeId}
              onChange={(e) => setOfficeId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {offices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Shift</label>
            <select
              value={shiftId}
              onChange={(e) => setShiftId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {shifts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.startTime}–{s.endTime})
                </option>
              ))}
            </select>
            {selectedShift?.crossesMidnight && (
              <p className="mt-1 text-[11px] font-medium text-[#D97706]">
                Crosses midnight: drop ETAs roll into next day.
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Roster Date</label>
            <input
              type="date"
              value={rosterDate}
              onChange={(e) => setRosterDate(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Operation Type</label>
            <div className="mt-1 flex rounded-md bg-slate-100 p-1">
              {(['pickup', 'drop'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTripType(t)}
                  className={`flex-1 rounded px-3 py-1.5 text-xs font-semibold capitalize cursor-pointer ${
                    tripType === t ? 'bg-white text-[#17243A] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        </div>

        <label className="mt-3 inline-flex items-center gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={includeAllShifts}
            onChange={(e) => setIncludeAllShifts(e.target.checked)}
          />
          Include all active employees in this optimization run (uncheck to strictly filter by selected shift)
        </label>

        {/* Hard Constraints & Objective Weights */}
        <div className="mt-5 grid grid-cols-1 gap-6 border-t border-slate-200 pt-5 lg:grid-cols-2">
          <div>
            <h3 className="text-xs font-bold text-[#17243A]">Hard Constraints (Never Violated)</h3>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <label className="text-xs text-slate-600">
                Max Ride (min)
                <input
                  type="number"
                  min={20}
                  max={180}
                  value={constraints.maxRideDurationMin}
                  onChange={(e) =>
                    setConstraints({ ...constraints, maxRideDurationMin: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                />
              </label>
              <label className="text-xs text-slate-600">
                Max Detour Ratio
                <input
                  type="number"
                  step={0.1}
                  min={1.1}
                  max={4.0}
                  value={constraints.maxDetourRatio}
                  onChange={(e) =>
                    setConstraints({ ...constraints, maxDetourRatio: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                />
              </label>
              <label className="text-xs text-slate-600">
                Arrival Buffer (m)
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={constraints.bufferBeforeReportingMin}
                  onChange={(e) =>
                    setConstraints({
                      ...constraints,
                      bufferBeforeReportingMin: Number(e.target.value),
                    })
                  }
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                />
              </label>
            </div>
          </div>

          <div>
            <h3 className="text-xs font-bold text-[#17243A]">Objective Weights</h3>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  ['distanceWeight', 'Distance'],
                  ['durationWeight', 'Drive Time'],
                  ['detourWeight', 'Low Detour'],
                  ['balanceWeight', 'Utilization'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="text-xs text-slate-600">
                  {label}: <span className="font-mono">{weights[key]}</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={weights[key]}
                    onChange={(e) =>
                      setWeights({ ...weights, [key]: Number(e.target.value) })
                    }
                    className="mt-1 w-full accent-[#17243A]"
                  />
                </label>
              ))}
            </div>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
            {error}
          </div>
        )}
      </section>

      {/* Optimization Results & Plan Comparison */}
      {alternatives.length > 0 && activeAlt && resultMeta && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <div>
              <span className="font-semibold text-[#17243A]">Routing Provider:</span>{' '}
              {resultMeta.routingProvider}
              <span className="mx-2">·</span>
              <span className="font-semibold text-[#17243A]">Solver:</span> {resultMeta.solverEngine}
            </div>
            {resultMeta.matrixNote && <div className="text-slate-500">{resultMeta.matrixNote}</div>}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {alternatives.map((alt, idx) => {
              const active = idx === selectedAltIdx;
              return (
                <button
                  key={alt.id}
                  onClick={() => {
                    setSelectedAltIdx(idx);
                    setSelectedRouteId(null);
                  }}
                  className={`rounded-lg border p-5 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-[#17243A] bg-[#17243A] text-white'
                      : 'border-slate-200 bg-white text-[#17243A] hover:border-[#17243A]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`text-sm font-bold ${active ? 'text-[#F59E0B]' : 'text-[#17243A]'}`}>
                      {alt.name}
                    </span>
                    {active && <Check className="h-4 w-4 text-[#F59E0B]" />}
                  </div>
                  <p className={`mt-1 text-xs ${active ? 'text-slate-200' : 'text-slate-500'}`}>
                    {alt.description}
                  </p>
                  <div className={`mt-4 grid grid-cols-3 gap-2 border-t pt-3 font-mono text-xs tabular-nums ${active ? 'border-white/15' : 'border-slate-200'}`}>
                    <div>
                      <div className={`text-[10px] ${active ? 'text-slate-300' : 'text-slate-500'}`}>Road km</div>
                      <div className="font-bold">{alt.totalDistanceKm}</div>
                    </div>
                    <div>
                      <div className={`text-[10px] ${active ? 'text-slate-300' : 'text-slate-500'}`}>Cabs</div>
                      <div className="font-bold">{alt.totalCabs}</div>
                    </div>
                    <div>
                      <div className={`text-[10px] ${active ? 'text-slate-300' : 'text-slate-500'}`}>Assigned</div>
                      <div className="font-bold">
                        {alt.assignedEmployees}/{alt.assignedEmployees + alt.unassignedCount}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Interactive Map Preview + Save Action */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <RouteMap
                office={selectedOffice}
                routes={activeAlt.routes}
                selectedRouteId={selectedRouteId}
                onSelectRoute={setSelectedRouteId}
                heightClass="h-[460px]"
              />
            </div>

            <div className="flex flex-col rounded-lg border border-slate-200 bg-white p-5 lg:col-span-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#17243A]">
                  Plan Summary ({activeAlt.totalCabs} cabs)
                </h3>
                {selectedRouteId && (
                  <button
                    onClick={() => setSelectedRouteId(null)}
                    className="text-[11px] font-medium text-[#D97706] cursor-pointer"
                  >
                    Show All
                  </button>
                )}
              </div>

              <div className="mt-3 max-h-[290px] flex-1 space-y-2 overflow-y-auto pr-1">
                {activeAlt.routes.map((rt) => (
                  <button
                    key={rt.id}
                    onClick={() => setSelectedRouteId(rt.id === selectedRouteId ? null : rt.id)}
                    className={`w-full rounded-md border p-3 text-left text-xs cursor-pointer ${
                      selectedRouteId === rt.id
                        ? 'border-[#17243A] bg-slate-50'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-[#17243A]">
                        <span
                          className="mr-2 inline-block h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: rt.color }}
                        />
                        {rt.routeLabel} · {rt.vehicleNumber}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {rt.stops.length}/{rt.capacity}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
                      {rt.totalDistanceKm} km · {rt.totalDurationMin} min · {rt.officeArrivalTime}
                    </div>
                  </button>
                ))}
              </div>

              {activeAlt.unassigned.length > 0 && (
                <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <strong>{activeAlt.unassigned.length} unassigned</strong> due to hard constraint limits. Review exact reasons after saving draft.
                </div>
              )}

              <button
                onClick={adoptPlan}
                className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-md bg-[#17243A] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#122B4E] cursor-pointer"
              >
                Save as Draft Roster &amp; Review
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
