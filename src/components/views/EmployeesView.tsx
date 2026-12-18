import React, { useMemo, useState } from 'react';
import { MapPin, Plus, Search, Trash2, X } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import type { EmployeeFull } from '../../lib/types.ts';
import { RouteMap } from '../RouteMap.tsx';

export const EmployeesView: React.FC = () => {
  const {
    employees,
    offices,
    shifts,
    activeCompanyId,
    upsertEmployee,
    deleteEmployee,
    bulkUpdateEmployeeShift,
    showToast,
  } = useApp();

  const [query, setQuery] = useState('');
  const [cityFilter, setCityFilter] = useState('all');
  const [geoFilter, setGeoFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkShiftId, setBulkShiftId] = useState(shifts[0]?.id || '');
  const [editing, setEditing] = useState<EmployeeFull | null>(null);
  const [geocoding, setGeocoding] = useState(false);

  const cities = useMemo(
    () => Array.from(new Set(employees.map((e) => e.city))).sort(),
    [employees]
  );

  const filtered = useMemo(() => {
    return employees.filter((e) => {
      if (cityFilter !== 'all' && e.city !== cityFilter) return false;
      if (geoFilter !== 'all' && e.geocodeStatus !== geoFilter) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        return (
          e.name.toLowerCase().includes(q) ||
          e.employeeCode.toLowerCase().includes(q) ||
          e.city.toLowerCase().includes(q) ||
          (e.locality || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [employees, query, cityFilter, geoFilter]);

  const startNew = () => {
    const id = `emp-${Date.now()}`;
    setEditing({
      id,
      companyId: activeCompanyId,
      employeeCode: `EMP-${Math.floor(1000 + Math.random() * 9000)}`,
      name: '',
      officeId: offices[0]?.id || '',
      shiftId: shifts[0]?.id || '',
      serviceType: 'both',
      status: 'active',
      city: 'Mohali',
      locality: '',
      geocodeStatus: 'pending',
      address: {
        employeeId: id,
        companyId: activeCompanyId,
        mobile: '',
        email: '',
        addressLine: '',
        city: 'Mohali',
        state: 'Punjab',
        pinCode: '',
      },
    });
  };

  const handleGeocode = async () => {
    if (!editing) return;
    const parts = [
      editing.address?.addressLine,
      editing.locality,
      editing.city,
      editing.address?.state,
      editing.address?.pinCode,
    ].filter(Boolean);
    const q = parts.join(', ');
    if (q.length < 4) {
      showToast('Enter an address or city before geocoding.', 'error');
      return;
    }
    setGeocoding(true);
    try {
      const res = await fetch('/api/geocode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Geocoding failed.', 'error');
        return;
      }
      setEditing({
        ...editing,
        lat: data.lat,
        lng: data.lng,
        geocodeStatus: 'verified',
      });
      showToast(`Geocoded via ${data.provider}: ${data.lat}, ${data.lng}`);
    } catch {
      showToast('Network error while geocoding.', 'error');
    } finally {
      setGeocoding(false);
    }
  };

  const saveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!editing.name.trim() || !editing.employeeCode.trim()) return;
    const hasCoords = typeof editing.lat === 'number' && typeof editing.lng === 'number';
    upsertEmployee({
      ...editing,
      geocodeStatus: hasCoords ? 'verified' : editing.geocodeStatus === 'invalid' ? 'invalid' : 'needs_review',
    });
    setEditing(null);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const shiftMap = new Map(shifts.map((s) => [s.id, s.name]));

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, ID, locality..."
              className="w-56 rounded-md border border-slate-300 pl-8 pr-3 py-2 text-xs focus:border-[#0B1F3A] focus:outline-none"
            />
          </div>

          <select
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
          >
            <option value="all">All Cities</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={geoFilter}
            onChange={(e) => setGeoFilter(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
          >
            <option value="all">All GPS States</option>
            <option value="verified">Verified</option>
            <option value="needs_review">Needs Review</option>
            <option value="invalid">Invalid</option>
            <option value="pending">Pending</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.length > 0 && (
            <div className="flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs">
              <span className="font-semibold text-[#0B1F3A]">{selectedIds.length} selected</span>
              <select
                value={bulkShiftId}
                onChange={(e) => setBulkShiftId(e.target.value)}
                className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
              >
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button
                onClick={() => {
                  bulkUpdateEmployeeShift(selectedIds, bulkShiftId);
                  setSelectedIds([]);
                }}
                className="rounded bg-[#0B1F3A] px-2 py-1 text-[11px] font-semibold text-white cursor-pointer"
              >
                Assign Shift
              </button>
            </div>
          )}
          <button
            onClick={startNew}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Add Employee
          </button>
        </div>
      </div>

      {/* Employee Data Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="w-9 px-4 py-3">
                <input
                  type="checkbox"
                  checked={filtered.length > 0 && selectedIds.length === filtered.length}
                  onChange={(e) =>
                    setSelectedIds(e.target.checked ? filtered.map((x) => x.id) : [])
                  }
                />
              </th>
              <th className="py-3 pr-4 font-medium">Employee</th>
              <th className="py-3 pr-4 font-medium">Locality / City</th>
              <th className="py-3 pr-4 font-medium">Shift</th>
              <th className="py-3 pr-4 font-medium">Service</th>
              <th className="py-3 pr-4 font-medium">GPS Status</th>
              <th className="py-3 pr-4 font-medium">Coordinates</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((emp) => (
              <tr key={emp.id} className="hover:bg-slate-50/70">
                <td className="px-4 py-3">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(emp.id)}
                    onChange={() => toggleSelect(emp.id)}
                  />
                </td>
                <td className="py-3 pr-4">
                  <div className="font-semibold text-[#0B1F3A]">{emp.name}</div>
                  <div className="font-mono text-[11px] text-slate-500">{emp.employeeCode}</div>
                </td>
                <td className="py-3 pr-4 text-slate-700">
                  <div>{emp.locality || '-'}</div>
                  <div className="text-[11px] text-slate-500">{emp.city}</div>
                </td>
                <td className="py-3 pr-4 text-slate-700">{shiftMap.get(emp.shiftId) || '-'}</td>
                <td className="py-3 pr-4 capitalize text-slate-700">{emp.serviceType}</td>
                <td className="py-3 pr-4">
                  <span
                    className={`font-medium capitalize ${
                      emp.geocodeStatus === 'verified'
                        ? 'text-emerald-700'
                        : emp.geocodeStatus === 'invalid'
                        ? 'text-red-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {emp.geocodeStatus.replace('_', ' ')}
                  </span>
                </td>
                <td className="py-3 pr-4 font-mono text-[11px] tabular-nums text-slate-600">
                  {typeof emp.lat === 'number' && typeof emp.lng === 'number'
                    ? `${emp.lat.toFixed(4)}, ${emp.lng.toFixed(4)}`
                    : 'Missing'}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-2">
                    <button
                      onClick={() => setEditing(emp)}
                      className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
                    >
                      Edit / Pin
                    </button>
                    <button
                      onClick={() => deleteEmployee(emp.id)}
                      aria-label={`Delete ${emp.name}`}
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                  No employees match your current filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit + Manual Map Pin Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#071426]/65 p-4">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-bold text-[#0B1F3A]">
                  {employees.some((x) => x.id === editing.id) ? 'Edit Employee & GPS Pin' : 'Add Employee'}
                </h2>
                <p className="text-xs text-slate-500">
                  Residential addresses are stored separately from operational routing records.
                </p>
              </div>
              <button
                onClick={() => setEditing(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={saveForm} className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-6">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Employee ID</label>
                    <input
                      required
                      value={editing.employeeCode}
                      onChange={(e) => setEditing({ ...editing, employeeCode: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Full Name</label>
                    <input
                      required
                      value={editing.name}
                      onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Mobile (Private)</label>
                    <input
                      value={editing.address?.mobile || ''}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          address: {
                            employeeId: editing.id,
                            companyId: activeCompanyId,
                            email: editing.address?.email || '',
                            addressLine: editing.address?.addressLine || '',
                            city: editing.city,
                            state: editing.address?.state || '',
                            pinCode: editing.address?.pinCode || '',
                            mobile: e.target.value,
                          },
                        })
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Email (Private)</label>
                    <input
                      type="email"
                      value={editing.address?.email || ''}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          address: {
                            employeeId: editing.id,
                            companyId: activeCompanyId,
                            mobile: editing.address?.mobile || '',
                            addressLine: editing.address?.addressLine || '',
                            city: editing.city,
                            state: editing.address?.state || '',
                            pinCode: editing.address?.pinCode || '',
                            email: e.target.value,
                          },
                        })
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">Residential Address</label>
                  <input
                    value={editing.address?.addressLine || ''}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        address: {
                          employeeId: editing.id,
                          companyId: activeCompanyId,
                          mobile: editing.address?.mobile || '',
                          email: editing.address?.email || '',
                          city: editing.city,
                          state: editing.address?.state || '',
                          pinCode: editing.address?.pinCode || '',
                          addressLine: e.target.value,
                        },
                      })
                    }
                    placeholder="House / Street / Sector / Locality"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <input
                    placeholder="Locality"
                    value={editing.locality || ''}
                    onChange={(e) => setEditing({ ...editing, locality: e.target.value })}
                    className="rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                  <input
                    placeholder="City"
                    value={editing.city}
                    onChange={(e) => setEditing({ ...editing, city: e.target.value })}
                    className="rounded-md border border-slate-300 px-3 py-2 text-xs"
                  />
                  <input
                    placeholder="PIN Code"
                    value={editing.address?.pinCode || ''}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        address: {
                          employeeId: editing.id,
                          companyId: activeCompanyId,
                          mobile: editing.address?.mobile || '',
                          email: editing.address?.email || '',
                          addressLine: editing.address?.addressLine || '',
                          city: editing.city,
                          state: editing.address?.state || '',
                          pinCode: e.target.value,
                        },
                      })
                    }
                    className="rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={editing.officeId}
                    onChange={(e) => setEditing({ ...editing, officeId: e.target.value })}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    {offices.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={editing.shiftId}
                    onChange={(e) => setEditing({ ...editing, shiftId: e.target.value })}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    {shifts.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={editing.serviceType}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        serviceType: e.target.value as EmployeeFull['serviceType'],
                      })
                    }
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="both">Pickup &amp; Drop</option>
                    <option value="pickup">Pickup Only</option>
                    <option value="drop">Drop Only</option>
                  </select>
                </div>

                <div className="flex items-end gap-2 pt-1">
                  <div className="flex-1">
                    <label className="block text-[11px] text-slate-500">Latitude</label>
                    <input
                      type="number"
                      step="any"
                      value={editing.lat ?? ''}
                      onChange={(e) =>
                        setEditing({ ...editing, lat: e.target.value ? Number(e.target.value) : undefined })
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div className="flex-1">
                    <label className="block text-[11px] text-slate-500">Longitude</label>
                    <input
                      type="number"
                      step="any"
                      value={editing.lng ?? ''}
                      onChange={(e) =>
                        setEditing({ ...editing, lng: e.target.value ? Number(e.target.value) : undefined })
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleGeocode}
                    disabled={geocoding}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#F59E0B] px-3 py-2 text-xs font-bold text-[#0B1F3A] hover:bg-[#D97706] hover:text-white cursor-pointer disabled:opacity-60"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    {geocoding ? 'Locating...' : 'Geocode'}
                  </button>
                </div>

                <div className="flex items-center justify-end gap-2 pt-3">
                  <button
                    type="button"
                    onClick={() => setEditing(null)}
                    className="rounded-md border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-md bg-[#0B1F3A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] cursor-pointer"
                  >
                    Save Employee
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6">
                <RouteMap
                  office={offices.find((o) => o.id === editing.officeId)}
                  pickMode
                  heightClass="h-[340px]"
                  pickedCoords={
                    typeof editing.lat === 'number' && typeof editing.lng === 'number'
                      ? { lat: editing.lat, lng: editing.lng }
                      : null
                  }
                  onPickLocation={(coords) =>
                    setEditing({ ...editing, lat: coords.lat, lng: coords.lng, geocodeStatus: 'verified' })
                  }
                />
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
