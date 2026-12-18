import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import type { Driver, Vehicle, Vendor } from '../../lib/types.ts';

export const VendorsView: React.FC = () => {
  const { vendors, vehicles, drivers, activeCompanyId, upsertVendor, deleteVendor, showToast } = useApp();
  const [name, setName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);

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
        <button type="submit" disabled={saving} className="rounded-md bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-60">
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
                  <h3 className="text-sm font-bold text-[#0B1F3A]">{v.name}</h3>
                  <p className="mt-1 text-xs text-slate-600">
                    {[v.contactPerson, v.phone, v.email].filter(Boolean).join(' · ') || 'No contact info'}
                  </p>
                  <p className="mt-2 font-mono text-xs tabular-nums text-slate-500">
                    {vCount} vehicles · {dCount} drivers · Status: {v.status}
                  </p>
                </div>
                <button
                  onClick={() => deleteVendor(v.id).catch((err) => showToast(err instanceof Error ? err.message : 'Delete failed.', 'error'))}
                  className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}
        {vendors.length === 0 && (
          <div className="col-span-full rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500">
            No vendors registered yet. You can add vehicles and drivers directly without a vendor or add a vendor above.
          </div>
        )}
      </div>
    </div>
  );
};

export const VehiclesView: React.FC = () => {
  const { vehicles, vendors, drivers, activeCompanyId, upsertVehicle, deleteVehicle, showToast } = useApp();
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [vehicleType, setVehicleType] = useState('Sedan (4-Seater)');
  const [capacity, setCapacity] = useState(4);
  const [vendorId, setVendorId] = useState('');
  const [saving, setSaving] = useState(false);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vehicleNumber.trim() || saving) return;
    setSaving(true);
    try {
      await upsertVehicle({
        id: `veh-${Date.now()}`,
        companyId: activeCompanyId,
        vehicleNumber: vehicleNumber.trim().toUpperCase(),
        vehicleType,
        capacity,
        vendorId: vendorId || '',
        available: true,
        status: 'active',
      });
      setVehicleNumber('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save vehicle.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const vendorMap = new Map(vendors.map((v) => [v.id, v.name]));
  const driverMap = new Map(drivers.map((d) => [d.id, d.name]));

  return (
    <div className="space-y-6">
      <form onSubmit={add} className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-5">
        <input required value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} placeholder="Vehicle No (e.g. PB-65-AB-9900)" className="rounded-md border border-slate-300 px-3 py-2 font-mono text-xs" />
        <select value={vehicleType} onChange={(e) => {
          const val = e.target.value;
          setVehicleType(val);
          if (val.includes('4')) setCapacity(4);
          else if (val.includes('6')) setCapacity(6);
          else if (val.includes('7')) setCapacity(7);
          else if (val.includes('12')) setCapacity(12);
        }} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs">
          <option value="Sedan (4-Seater)">Sedan (4-Seater)</option>
          <option value="SUV (6-Seater)">SUV (6-Seater)</option>
          <option value="MUV (7-Seater)">MUV (7-Seater)</option>
          <option value="Tempo Traveller (12)">Tempo Traveller (12)</option>
        </select>
        <input type="number" min={1} max={60} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} className="rounded-md border border-slate-300 px-3 py-2 font-mono text-xs" />
        <select value={vendorId} onChange={(e) => setVendorId(e.target.value)} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs">
          <option value="">Direct / Own Fleet</option>
          {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
        <button type="submit" disabled={saving} className="rounded-md bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-60">
          {saving ? 'Saving...' : 'Add Vehicle'}
        </button>
      </form>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-medium">Vehicle</th>
              <th className="py-3 pr-4 font-medium">Type</th>
              <th className="py-3 pr-4 text-right font-medium">Seats</th>
              <th className="py-3 pr-4 font-medium">Vendor</th>
              <th className="py-3 pr-4 font-medium">Driver</th>
              <th className="py-3 pr-4 font-medium">Available</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {vehicles.map((v: Vehicle) => (
              <tr key={v.id}>
                <td className="px-4 py-3 font-mono font-semibold text-[#0B1F3A]">{v.vehicleNumber}</td>
                <td className="py-3 pr-4 text-slate-700">{v.vehicleType}</td>
                <td className="py-3 pr-4 text-right font-mono tabular-nums text-slate-700">{v.capacity}</td>
                <td className="py-3 pr-4 text-slate-700">{v.vendorId ? vendorMap.get(v.vendorId) || 'Direct' : 'Direct'}</td>
                <td className="py-3 pr-4 text-slate-700">{v.assignedDriverId ? driverMap.get(v.assignedDriverId) || '-' : 'Unassigned'}</td>
                <td className="py-3 pr-4">
                  <button
                    onClick={() => upsertVehicle({ ...v, available: !v.available }).catch((err) => showToast(err instanceof Error ? err.message : 'Update failed.', 'error'))}
                    className={`rounded border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                      v.available
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-red-300 bg-red-50 text-red-700'
                    }`}
                  >
                    {v.available ? 'Available' : 'Unavailable'}
                  </button>
                </td>
                <td className="px-4 py-3 text-right">
                  <button onClick={() => deleteVehicle(v.id).catch((err) => showToast(err instanceof Error ? err.message : 'Delete failed.', 'error'))} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {vehicles.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  No vehicles added yet. Add at least one available vehicle to generate cab routes.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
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
        <button type="submit" disabled={saving} className="rounded-md bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-60">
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
                <td className="px-4 py-3 font-semibold text-[#0B1F3A]">{d.name}</td>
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
                  <button onClick={() => deleteDriver(d.id).catch((err) => showToast(err instanceof Error ? err.message : 'Delete failed.', 'error'))} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {drivers.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  No drivers added yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
