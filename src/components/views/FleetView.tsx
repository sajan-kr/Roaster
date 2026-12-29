import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import type { Driver, Vehicle, Vendor } from '../../lib/types.ts';
import { ConfirmModal } from '../ui/Primitives.tsx';

export const VendorsView: React.FC = () => {
  const { vendors, vehicles, drivers, activeCompanyId, upsertVendor, deleteVendor, showToast } = useApp();
  const [name, setName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Vendor | null>(null);
  const [deleting, setDeleting] = useState(false);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      await upsertVendor({
        id: `vnd-${Date.now()}`,
        companyId: activeCompanyId,
        name: name.trim(),
        contactPerson: contactPerson.trim() || 'Operations Lead',
        phone: phone.trim(),
        email: email.trim(),
        status: 'active',
      });
      setName('');
      setContactPerson('');
      setPhone('');
      setEmail('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save vendor.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={add} className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-5">
        <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Vendor Name" className="rounded-md border border-slate-300 px-3 py-2 text-xs" />
        <input value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} placeholder="Contact Person" className="rounded-md border border-slate-300 px-3 py-2 text-xs" />
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone" className="rounded-md border border-slate-300 px-3 py-2 text-xs" />
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Dispatch Email" className="rounded-md border border-slate-300 px-3 py-2 text-xs" />
        <button type="submit" disabled={saving} className="rounded-md bg-[#17243A] px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-60">
          {saving ? 'Saving...' : 'Add Vendor'}
        </button>
      </form>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {vendors.map((v: Vendor) => {
          const vCount = vehicles.filter((x) => x.vendorId === v.id).length;
          const dCount = drivers.filter((x) => x.vendorId === v.id).length;
          return (
            <div key={v.id} className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#17243A]">{v.name}</h3>
                  <p className="mt-1 text-xs text-slate-600">
                    {[v.contactPerson, v.phone, v.email].filter(Boolean).join(' · ') || 'No contact info'}
                  </p>
                  <p className="mt-2 font-mono text-xs tabular-nums text-slate-500">
                    {vCount} vehicles · {dCount} drivers · Status: {v.status}
                  </p>
                </div>
                <button
                  onClick={() => setDeleteTarget(v)}
                  title="Delete vendor"
                  className="rounded p-1.5 text-slate-400 hover:bg-[#FDF0F0] hover:text-[#D9534F] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}
        {vendors.length === 0 && (
          <div className="col-span-full rounded-lg border border-dashed border-[#E3E8EF] bg-white p-6 text-center text-xs text-[#697586]">
            No vendors registered yet. You can add vehicles and drivers directly without a vendor or add a vendor above.
          </div>
        )}
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Vendor?"
        message={`Remove "${deleteTarget?.name || ''}" from the transport vendor list?`}
        confirmLabel="Delete Vendor"
        busy={deleting}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            await deleteVendor(deleteTarget.id);
            setDeleteTarget(null);
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
          } finally {
            setDeleting(false);
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

function getPassengerSeats(v: Vehicle): number {
  if (v.includesDriverInCapacity) return Math.max(1, v.capacity - 1);
  return Math.max(1, v.capacity);
}

export const VehiclesView: React.FC = () => {
  const {
    vehicles,
    vendors,
    drivers,
    shifts,
    rosters,
    activeCompanyId,
    upsertVehicle,
    deleteVehicle,
    showToast,
  } = useApp();

  const [typeFilter, setTypeFilter] = useState<'all' | '4' | '6' | 'other'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'maintenance' | 'inactive'>('all');
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Vehicle | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Occupied seats & assignment map across active (non-archived) rosters
  const assignedMap = React.useMemo(() => {
    const map = new Map<string, { routes: number; occupied: number; labels: string[] }>();
    for (const r of rosters) {
      for (const rt of r.routes) {
        const cur = map.get(rt.vehicleId) || { routes: 0, occupied: 0, labels: [] };
        cur.routes += 1;
        cur.occupied += rt.stops.length;
        cur.labels.push(rt.routeLabel);
        map.set(rt.vehicleId, cur);
      }
    }
    return map;
  }, [rosters]);

  const kpis = React.useMemo(() => {
    let available = 0;
    let assigned = 0;
    let fourSeaters = 0;
    let sixSeaters = 0;
    let totalSeats = 0;
    let occupiedSeats = 0;
    for (const v of vehicles) {
      const pax = getPassengerSeats(v);
      const isAvail = v.available && v.status === 'active';
      if (isAvail) available += 1;
      if (assignedMap.has(v.id)) {
        assigned += 1;
        occupiedSeats += Math.min(pax, assignedMap.get(v.id)!.occupied);
      }
      if (v.capacity === 4 || v.vehicleType.includes('4')) fourSeaters += 1;
      else if (v.capacity === 6 || v.vehicleType.includes('6')) sixSeaters += 1;
      if (isAvail) totalSeats += pax;
    }
    return {
      total: vehicles.length,
      available,
      assigned,
      fourSeaters,
      sixSeaters,
      occupiedSeats,
      availableSeats: Math.max(0, totalSeats - occupiedSeats),
    };
  }, [vehicles, assignedMap]);

  const filtered = React.useMemo(() => {
    return vehicles.filter((v) => {
      if (statusFilter !== 'all' && v.status !== statusFilter) return false;
      const is4 = v.capacity === 4 || v.vehicleType.includes('4');
      const is6 = v.capacity === 6 || v.vehicleType.includes('6');
      if (typeFilter === '4' && !is4) return false;
      if (typeFilter === '6' && !is6) return false;
      if (typeFilter === 'other' && (is4 || is6)) return false;
      return true;
    });
  }, [vehicles, typeFilter, statusFilter]);

  const startNew = (presetType: '4' | '6' = '4') => {
    setEditing({
      id: `veh-${Date.now()}`,
      companyId: activeCompanyId,
      vehicleNumber: '',
      vehicleModel: '',
      vehicleType: presetType === '6' ? '6-Seater Cab (SUV/MUV)' : '4-Seater Cab (Sedan)',
      capacity: presetType === '6' ? 6 : 4,
      includesDriverInCapacity: false,
      vendorId: '',
      driverName: '',
      driverMobile: '',
      assignedDriverId: '',
      assignedShiftId: '',
      available: true,
      status: 'active',
    });
  };

  const saveEditing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || saving) return;
    if (!editing.vehicleNumber.trim()) {
      showToast('Vehicle registration number is required.', 'error');
      return;
    }
    if (editing.capacity < 1 || editing.capacity > 60) {
      showToast('Capacity must be between 1 and 60 seats.', 'error');
      return;
    }
    if (editing.includesDriverInCapacity && editing.capacity < 2) {
      showToast('If capacity includes driver seat, total capacity must be at least 2.', 'error');
      return;
    }
    setSaving(true);
    try {
      await upsertVehicle({
        ...editing,
        vehicleNumber: editing.vehicleNumber.trim().toUpperCase(),
        vehicleModel: editing.vehicleModel?.trim() || '',
        driverName: editing.driverName?.trim() || '',
        driverMobile: editing.driverMobile?.trim() || '',
      });
      setEditing(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save vehicle.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteVehicle(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const vendorMap = new Map(vendors.map((v) => [v.id, v.name]));
  const driverMap = new Map(drivers.map((d) => [d.id, d]));
  const shiftMap = new Map(shifts.map((s) => [s.id, s.name]));

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] font-medium text-slate-500">Total Cabs</div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-[#17243A]">{kpis.total}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] font-medium text-slate-500">Available</div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-emerald-700">{kpis.available}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] font-medium text-slate-500">Assigned</div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-[#17243A]">{kpis.assigned}</div>
        </div>
        <button
          onClick={() => setTypeFilter(typeFilter === '4' ? 'all' : '4')}
          className={`rounded-lg border p-3 text-left cursor-pointer ${typeFilter === '4' ? 'border-[#17243A] bg-blue-50/40' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
        >
          <div className="text-[11px] font-medium text-slate-500">4-Seater Cabs</div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-[#17243A]">{kpis.fourSeaters}</div>
        </button>
        <button
          onClick={() => setTypeFilter(typeFilter === '6' ? 'all' : '6')}
          className={`rounded-lg border p-3 text-left cursor-pointer ${typeFilter === '6' ? 'border-[#17243A] bg-blue-50/40' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
        >
          <div className="text-[11px] font-medium text-slate-500">6-Seater Cabs</div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-[#17243A]">{kpis.sixSeaters}</div>
        </button>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] font-medium text-slate-500">Occupied Seats</div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-amber-700">{kpis.occupiedSeats}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-3">
          <div className="text-[11px] font-medium text-slate-500">Available Seats</div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-emerald-700">{kpis.availableSeats}</div>
        </div>
      </div>

      {/* Action & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | '4' | '6' | 'other')}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
          >
            <option value="all">All Cab Types</option>
            <option value="4">4-Seater Cabs</option>
            <option value="6">6-Seater Cabs</option>
            <option value="other">Other Capacities</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'maintenance' | 'inactive')}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
          >
            <option value="all">All Status</option>
            <option value="active">Active</option>
            <option value="maintenance">Maintenance</option>
            <option value="inactive">Disabled / Inactive</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => startNew('4')}
            className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
          >
            + Add 4-Seater Cab
          </button>
          <button
            onClick={() => startNew('6')}
            className="rounded-md bg-[#17243A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] cursor-pointer"
          >
            + Add 6-Seater Cab
          </button>
        </div>
      </div>

      {/* Fleet Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-medium">Vehicle / Model</th>
              <th className="py-3 pr-4 font-medium">Type</th>
              <th className="py-3 pr-4 text-right font-medium">Passenger Seats</th>
              <th className="py-3 pr-4 font-medium">Driver</th>
              <th className="py-3 pr-4 font-medium">Shift / Vendor</th>
              <th className="py-3 pr-4 font-medium">Status</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((v: Vehicle) => {
              const pax = getPassengerSeats(v);
              const linked = v.assignedDriverId ? driverMap.get(v.assignedDriverId) : undefined;
              const dName = linked?.name || v.driverName || 'Unassigned';
              const dPhone = linked?.phone || v.driverMobile || '';
              const assignment = assignedMap.get(v.id);
              const isBlocked = !v.available || v.status !== 'active';
              return (
                <tr key={v.id} className={isBlocked ? 'bg-slate-50/70' : ''}>
                  <td className="px-4 py-3">
                    <div className="font-mono font-semibold text-[#17243A]">{v.vehicleNumber}</div>
                    {v.vehicleModel && <div className="text-[11px] text-slate-500">{v.vehicleModel}</div>}
                  </td>
                  <td className="py-3 pr-4 text-slate-700">{v.vehicleType}</td>
                  <td className="py-3 pr-4 text-right">
                    <div className="font-mono font-semibold tabular-nums text-[#17243A]">{pax} pax</div>
                    <div className="text-[10px] text-slate-500">
                      {v.includesDriverInCapacity ? `(${v.capacity} incl. driver)` : 'excl. driver'}
                    </div>
                  </td>
                  <td className="py-3 pr-4 text-slate-700">
                    <div>{dName}</div>
                    {dPhone && <div className="font-mono text-[11px] text-slate-500">{dPhone}</div>}
                  </td>
                  <td className="py-3 pr-4 text-slate-700">
                    <div>{v.assignedShiftId ? shiftMap.get(v.assignedShiftId) || 'All Shifts' : 'All Shifts'}</div>
                    <div className="text-[11px] text-slate-500">
                      {v.vendorId ? vendorMap.get(v.vendorId) || 'Direct' : 'Direct'}
                      {assignment ? ` · Assigned (${assignment.labels.join(', ')})` : ''}
                    </div>
                  </td>
                  <td className="py-3 pr-4">
                    <button
                      onClick={() => {
                        const nextAvail = !(v.available && v.status === 'active');
                        upsertVehicle({
                          ...v,
                          available: nextAvail,
                          status: nextAvail ? 'active' : v.status === 'maintenance' ? 'maintenance' : 'inactive',
                        }).catch((err) => showToast(err instanceof Error ? err.message : 'Update failed.', 'error'));
                      }}
                      className={`rounded border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                        !isBlocked
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          : v.status === 'maintenance'
                          ? 'border-amber-300 bg-amber-50 text-amber-800'
                          : 'border-red-300 bg-red-50 text-red-700'
                      }`}
                    >
                      {!isBlocked ? 'Available' : v.status === 'maintenance' ? 'Maintenance' : 'Disabled'}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        onClick={() => setEditing({ ...v })}
                        className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => setDeleteTarget(v)}
                        aria-label={`Delete ${v.vehicleNumber}`}
                        className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  {vehicles.length === 0
                    ? 'No cabs added yet. Add 4-seater or 6-seater cabs above to enable automatic route optimization.'
                    : 'No cabs match the selected filter.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Cab Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101A2B]/65 p-4">
          <div className="w-full max-w-xl rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-[#17243A]">
              {vehicles.some((x) => x.id === editing.id) ? 'Edit Cab / Vehicle' : 'Add Cab / Vehicle'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Clearly distinguish passenger seats from the driver seat so route optimization never overbooks a vehicle.
            </p>
            <form onSubmit={(e) => void saveEditing(e)} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700">Registration Number *</label>
                  <input
                    required
                    value={editing.vehicleNumber}
                    onChange={(e) => setEditing({ ...editing, vehicleNumber: e.target.value })}
                    placeholder="PB-65-AB-9900"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Cab Model</label>
                  <input
                    value={editing.vehicleModel || ''}
                    onChange={(e) => setEditing({ ...editing, vehicleModel: e.target.value })}
                    placeholder="Dzire, Ertiga, Innova..."
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700">Vehicle Type</label>
                  <select
                    value={editing.vehicleType}
                    onChange={(e) => {
                      const val = e.target.value;
                      let nextCap = editing.capacity;
                      if (val.includes('4')) nextCap = 4;
                      else if (val.includes('6')) nextCap = 6;
                      else if (val.includes('7')) nextCap = 7;
                      else if (val.includes('12')) nextCap = 12;
                      setEditing({ ...editing, vehicleType: val, capacity: nextCap });
                    }}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2"
                  >
                    <option value="4-Seater Cab (Sedan)">4-Seater Cab (Sedan)</option>
                    <option value="6-Seater Cab (SUV/MUV)">6-Seater Cab (SUV/MUV)</option>
                    <option value="MUV (7-Seater)">MUV (7-Seater)</option>
                    <option value="Tempo Traveller (12)">Tempo Traveller (12)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Seat Count</label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={editing.capacity}
                    onChange={(e) => setEditing({ ...editing, capacity: Number(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50/60 p-3">
                <input
                  type="checkbox"
                  checked={Boolean(editing.includesDriverInCapacity)}
                  onChange={(e) => setEditing({ ...editing, includesDriverInCapacity: e.target.checked })}
                  className="mt-0.5"
                />
                <span>
                  <span className="font-semibold text-[#17243A]">Seat count includes the driver seat.</span>{' '}
                  <span className="text-slate-600">
                    Effective passenger capacity for routing:{' '}
                    <span className="font-mono font-bold text-[#17243A]">{getPassengerSeats(editing)} employees</span>.
                  </span>
                </span>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700">Driver Name (inline)</label>
                  <input
                    value={editing.driverName || ''}
                    onChange={(e) => setEditing({ ...editing, driverName: e.target.value })}
                    placeholder="Optional if linked below"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Driver Mobile</label>
                  <input
                    value={editing.driverMobile || ''}
                    onChange={(e) => setEditing({ ...editing, driverMobile: e.target.value })}
                    placeholder="+91 ..."
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700">Link Existing Driver</label>
                  <select
                    value={editing.assignedDriverId || ''}
                    onChange={(e) => setEditing({ ...editing, assignedDriverId: e.target.value || '' })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2"
                  >
                    <option value="">None (use inline details)</option>
                    {drivers.map((d) => (
                      <option key={d.id} value={d.id}>{d.name} ({d.phone})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Assigned Shift</label>
                  <select
                    value={editing.assignedShiftId || ''}
                    onChange={(e) => setEditing({ ...editing, assignedShiftId: e.target.value || '' })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2"
                  >
                    <option value="">All Shifts</option>
                    {shifts.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700">Vendor</label>
                  <select
                    value={editing.vendorId || ''}
                    onChange={(e) => setEditing({ ...editing, vendorId: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2"
                  >
                    <option value="">Direct / Own Fleet</option>
                    {vendors.map((vnd) => (
                      <option key={vnd.id} value={vnd.id}>{vnd.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700">Operational Status</label>
                  <select
                    value={editing.status}
                    onChange={(e) => {
                      const st = e.target.value as Vehicle['status'];
                      setEditing({ ...editing, status: st, available: st === 'active' });
                    }}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2"
                  >
                    <option value="active">Active (Available for Routing)</option>
                    <option value="maintenance">Maintenance (Blocked)</option>
                    <option value="inactive">Disabled / Inactive (Blocked)</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="rounded-md border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-md bg-[#17243A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Cab'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101A2B]/65 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-[#17243A]">Delete Cab?</h3>
            <p className="mt-2 text-xs text-slate-600">
              Remove <span className="font-mono font-semibold text-[#17243A]">{deleteTarget.vehicleNumber}</span> ({deleteTarget.vehicleType}) from your fleet? To temporarily exclude a cab from routing, set its status to Maintenance or Disabled instead.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="rounded-md border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => void confirmDelete()}
                disabled={deleting}
                className="rounded-md bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer disabled:opacity-60"
              >
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const DriversView: React.FC = () => {
  const { drivers, vendors, vehicles, activeCompanyId, upsertDriver, deleteDriver, showToast } = useApp();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [licenseStatus, setLicenseStatus] = useState<Driver['licenseStatus']>('verified');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Driver | null>(null);
  const [deleting, setDeleting] = useState(false);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      await upsertDriver({
        id: `drv-${Date.now()}`,
        companyId: activeCompanyId,
        name: name.trim(),
        phone: phone.trim(),
        vendorId: vendorId || '',
        licenseStatus,
        available: true,
        status: 'active',
      });
      setName('');
      setPhone('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save driver.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const vendorMap = new Map(vendors.map((v) => [v.id, v.name]));
  const vehMap = new Map(vehicles.map((v) => [v.id, v.vehicleNumber]));

  return (
    <div className="space-y-6">
      <form onSubmit={add} className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-5">
        <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Driver Name" className="rounded-md border border-slate-300 px-3 py-2 text-xs" />
        <input required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Mobile Number" className="rounded-md border border-slate-300 px-3 py-2 text-xs" />
        <select value={vendorId} onChange={(e) => setVendorId(e.target.value)} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs">
          <option value="">Direct / Own Fleet</option>
          {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
        <select value={licenseStatus} onChange={(e) => setLicenseStatus(e.target.value as Driver['licenseStatus'])} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs">
          <option value="verified">License Verified</option>
          <option value="pending">Pending Verification</option>
          <option value="expired">Expired</option>
        </select>
        <button type="submit" disabled={saving} className="rounded-md bg-[#17243A] px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-60">
          {saving ? 'Saving...' : 'Add Driver'}
        </button>
      </form>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-medium">Driver</th>
              <th className="py-3 pr-4 font-medium">Phone</th>
              <th className="py-3 pr-4 font-medium">Vendor</th>
              <th className="py-3 pr-4 font-medium">Vehicle</th>
              <th className="py-3 pr-4 font-medium">License</th>
              <th className="py-3 pr-4 font-medium">Availability</th>
              <th className="px-4 py-3 text-right font-medium">Remove</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {drivers.map((d) => (
              <tr key={d.id}>
                <td className="px-4 py-3 font-semibold text-[#17243A]">{d.name}</td>
                <td className="py-3 pr-4 font-mono text-slate-700">{d.phone}</td>
                <td className="py-3 pr-4 text-slate-700">{d.vendorId ? vendorMap.get(d.vendorId) || 'Direct' : 'Direct'}</td>
                <td className="py-3 pr-4 font-mono text-slate-700">{d.assignedVehicleId ? vehMap.get(d.assignedVehicleId) || '-' : 'Unassigned'}</td>
                <td className={`py-3 pr-4 font-medium capitalize ${d.licenseStatus === 'verified' ? 'text-emerald-700' : d.licenseStatus === 'expired' ? 'text-red-700' : 'text-amber-700'}`}>
                  {d.licenseStatus}
                </td>
                <td className="py-3 pr-4">
                  <button
                    onClick={() => upsertDriver({ ...d, available: !d.available }).catch((err) => showToast(err instanceof Error ? err.message : 'Update failed.', 'error'))}
                    className={`rounded border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                      d.available
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-red-300 bg-red-50 text-red-700'
                    }`}
                  >
                    {d.available ? 'Available' : 'Off Duty'}
                  </button>
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    onClick={() => setDeleteTarget(d)}
                    title="Delete driver"
                    className="rounded p-1 text-slate-400 hover:bg-[#FDF0F0] hover:text-[#D9534F] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {drivers.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-[#697586]">
                  No drivers added yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Driver?"
        message={`Remove driver "${deleteTarget?.name || ''}" from the fleet directory?`}
        confirmLabel="Delete Driver"
        busy={deleting}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            await deleteDriver(deleteTarget.id);
            setDeleteTarget(null);
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
          } finally {
            setDeleting(false);
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
