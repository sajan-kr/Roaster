import React, { useState } from 'react';
import { MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { detectCrossesMidnight } from '../../lib/optimizer.ts';
import { formatTime12Hour } from '../../lib/i18n.ts';
import type { Office, Shift } from '../../lib/types.ts';
import { RouteMap } from '../RouteMap.tsx';
import { AddressAutocomplete } from '../AddressAutocomplete.tsx';

const emptyOffice = (companyId: string): Office => ({
  id: '',
  companyId,
  name: '',
  address: '',
  city: 'Mohali',
  state: 'Punjab',
  country: 'India',
  pinCode: '',
  lat: 30.675883,
  lng: 76.740344,
});

export const OfficesView: React.FC = () => {
  const { offices, activeCompanyId, upsertOffice, deleteOffice, showToast } = useApp();
  const [form, setForm] = useState<Office>(() => emptyOffice(activeCompanyId));
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const openAdd = () => {
    setForm(emptyOffice(activeCompanyId));
    setFormError(null);
    setShowForm(true);
  };

  const openEdit = (office: Office) => {
    setForm({
      ...office,
      country: office.country || 'India',
      state: office.state || '',
      pinCode: office.pinCode || '',
    });
    setFormError(null);
    setShowForm(true);
  };

  const geocodeOffice = async () => {
    const q = [form.address, form.city, form.state, form.pinCode, form.country].filter(Boolean).join(', ').trim();
    if (q.length < 4) return;
    setGeocoding(true);
    try {
      const res = await fetch('/api/geocode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not geocode office address.', 'error');
        return;
      }
      setForm((prev) => ({ ...prev, lat: data.lat, lng: data.lng }));
      showToast(`Office pin updated via ${data.provider}.`);
    } catch {
      showToast('Network error geocoding office.', 'error');
    } finally {
      setGeocoding(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!form.name.trim() || !form.address.trim() || !form.city.trim()) {
      setFormError('Office name, full address, and city are required.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await upsertOffice({
        ...form,
        id: form.id || `off-${Date.now()}`,
        companyId: activeCompanyId,
        name: form.name.trim(),
        address: form.address.trim(),
        city: form.city.trim(),
        state: form.state?.trim() || '',
        country: form.country?.trim() || 'India',
        pinCode: form.pinCode?.trim() || '',
      });
      setShowForm(false);
      setForm(emptyOffice(activeCompanyId));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save office to database.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Office depots serve as the origin or destination anchor for road-matrix optimization.
        </p>
        <button
          onClick={openAdd}
          className="inline-flex items-center gap-1.5 rounded-md bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Add Office
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSave} className="grid grid-cols-1 gap-6 rounded-lg border border-slate-200 bg-white p-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-6">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0B1F3A]">
                {form.id ? 'Edit Office Location' : 'Add New Office Location'}
              </h3>
              <span className="text-[11px] text-slate-500">Type to search real addresses</span>
            </div>

            {formError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {formError}
              </div>
            )}

            <input
              required
              placeholder="Office Campus Name (e.g. Mohali HQ)"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
            />
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                Office Address (Autocomplete)
              </label>
              <AddressAutocomplete
                value={form.address}
                onChange={(val) => setForm((prev) => ({ ...prev, address: val }))}
                onSelect={(s) =>
                  setForm((prev) => ({
                    ...prev,
                    address: s.addressLine || s.displayName,
                    city: s.city || prev.city,
                    state: s.state || prev.state,
                    country: s.country || prev.country || 'India',
                    pinCode: s.pinCode || prev.pinCode,
                    lat: s.lat,
                    lng: s.lng,
                  }))
                }
                placeholder="Search building, sector, road, city..."
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                required
                placeholder="City"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                placeholder="State"
                value={form.state || ''}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                className="rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                placeholder="Country"
                value={form.country || 'India'}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
                className="rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                placeholder="PIN Code"
                value={form.pinCode || ''}
                onChange={(e) => setForm({ ...form, pinCode: e.target.value })}
                className="rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label className="text-[11px] text-slate-500">Latitude</label>
                <input
                  type="number"
                  step="any"
                  value={form.lat}
                  onChange={(e) => setForm({ ...form, lat: Number(e.target.value) })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
              <div className="flex-1">
                <label className="text-[11px] text-slate-500">Longitude</label>
                <input
                  type="number"
                  step="any"
                  value={form.lng}
                  onChange={(e) => setForm({ ...form, lng: Number(e.target.value) })}
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
              <button
                type="button"
                onClick={geocodeOffice}
                disabled={geocoding}
                className="inline-flex items-center gap-1 rounded-md bg-[#F59E0B] px-3 py-2 text-xs font-bold text-[#0B1F3A] cursor-pointer disabled:opacity-60"
              >
                <MapPin className="h-3.5 w-3.5" />
                {geocoding ? 'Locating...' : 'Geocode'}
              </button>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setFormError(null);
                }}
                className="rounded-md border border-slate-300 px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-md bg-[#0B1F3A] px-5 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving...' : form.id ? 'Update Office' : 'Save Office'}
              </button>
            </div>
          </div>
          <div className="lg:col-span-6">
            <div className="mb-1.5 text-[11px] font-medium text-slate-600">
              Click anywhere on the map to adjust the exact office pickup/drop pin
            </div>
            <RouteMap
              pickMode
              heightClass="h-[290px]"
              pickedCoords={{ lat: form.lat, lng: form.lng }}
              onPickLocation={(c) => setForm((prev) => ({ ...prev, lat: c.lat, lng: c.lng }))}
            />
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {offices.map((o) => (
          <div key={o.id} className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#0B1F3A]">{o.name}</h3>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">{o.address}</p>
                <p className="mt-2 font-mono text-[11px] tabular-nums text-slate-500">
                  {[o.city, o.state, o.country].filter(Boolean).join(', ')}
                  {o.pinCode ? ` - ${o.pinCode}` : ''} · {o.lat.toFixed(5)}, {o.lng.toFixed(5)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  onClick={() => openEdit(o)}
                  aria-label={`Edit ${o.name}`}
                  className="rounded p-1.5 text-slate-500 hover:bg-blue-50 hover:text-[#1D4ED8] cursor-pointer"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  onClick={() => setConfirmDeleteId(o.id)}
                  aria-label={`Delete ${o.name}`}
                  className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
            {confirmDeleteId === o.id && (
              <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                <span>Remove this office from the database?</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setConfirmDeleteId(null)}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={async () => {
                      await deleteOffice(o.id).catch((err) =>
                        showToast(err instanceof Error ? err.message : 'Delete failed.', 'error')
                      );
                      setConfirmDeleteId(null);
                    }}
                    className="rounded bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    Confirm Delete
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
        {offices.length === 0 && (
          <div className="col-span-full rounded-lg border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-xs text-slate-500">
            No offices added yet. Click &ldquo;Add Office&rdquo; to configure a pickup/drop depot.
          </div>
        )}
      </div>
    </div>
  );
};

export const ShiftsView: React.FC = () => {
  const { shifts, activeCompanyId, upsertShift, deleteShift, showToast } = useApp();
  const [name, setName] = useState('');
  const [type, setType] = useState<Shift['type']>('custom');
  const [startTime, setStartTime] = useState('22:00');
  const [endTime, setEndTime] = useState('07:00');
  const [reportingTime, setReportingTime] = useState('21:45');
  const [pickupWindowMinutes, setPickupWindowMinutes] = useState(60);
  const [saving, setSaving] = useState(false);

  const crosses = detectCrossesMidnight(startTime, endTime);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      await upsertShift({
        id: `shift-${Date.now()}`,
        companyId: activeCompanyId,
        name: name.trim(),
        type,
        startTime,
        endTime,
        reportingTime,
        crossesMidnight: crosses,
        pickupWindowMinutes,
      });
      setName('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save shift.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleAdd} className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[#0B1F3A]">Create Shift Schedule</h2>
          <span className={`text-xs font-medium ${crosses ? 'text-[#D97706]' : 'text-slate-500'}`}>
            {crosses
              ? 'Overnight shift detected — drop ETAs roll automatically to the next calendar day'
              : 'Same-day operating shift'}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <input
            required
            placeholder="Shift Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-xs lg:col-span-2"
          />
          <select
            value={type}
            onChange={(e) => setType(e.target.value as Shift['type'])}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
          >
            <option value="morning">Morning</option>
            <option value="general">General</option>
            <option value="evening">Evening</option>
            <option value="night">Night</option>
            <option value="custom">Custom</option>
          </select>
          <input
            type="time"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            aria-label="Start time"
            className="rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
          />
          <input
            type="time"
            value={endTime}
            onChange={(e) => setEndTime(e.target.value)}
            aria-label="End time"
            className="rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
          />
          <button
            type="submit"
            className="rounded-md bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] cursor-pointer"
          >
            Add Shift
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-600">
          <label className="flex items-center gap-2">
            Office Reporting:
            <input
              type="time"
              value={reportingTime}
              onChange={(e) => setReportingTime(e.target.value)}
              className="rounded border border-slate-300 px-2 py-1 font-mono text-xs"
            />
          </label>
          <label className="flex items-center gap-2">
            Pickup Window (min):
            <input
              type="number"
              min={15}
              max={180}
              value={pickupWindowMinutes}
              onChange={(e) => setPickupWindowMinutes(Number(e.target.value))}
              className="w-20 rounded border border-slate-300 px-2 py-1 font-mono text-xs"
            />
          </label>
        </div>
      </form>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-medium">Shift</th>
              <th className="py-3 pr-4 font-medium">Type</th>
              <th className="py-3 pr-4 font-medium">Start – End</th>
              <th className="py-3 pr-4 font-medium">Reporting</th>
              <th className="py-3 pr-4 font-medium">Window</th>
              <th className="py-3 pr-4 font-medium">Date Handling</th>
              <th className="px-4 py-3 text-right font-medium">Remove</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shifts.map((s) => (
              <tr key={s.id}>
                <td className="px-4 py-3 font-semibold text-[#0B1F3A]">{s.name}</td>
                <td className="py-3 pr-4 capitalize text-slate-700">{s.type}</td>
                <td className="py-3 pr-4 font-mono tabular-nums text-slate-700">
                  {formatTime12Hour(s.startTime)} – {formatTime12Hour(s.endTime)}
                </td>
                <td className="py-3 pr-4 font-mono tabular-nums text-slate-700">
                  {formatTime12Hour(s.reportingTime)}
                </td>
                <td className="py-3 pr-4 font-mono tabular-nums text-slate-700">
                  {s.pickupWindowMinutes} min
                </td>
                <td className={`py-3 pr-4 font-medium ${s.crossesMidnight ? 'text-amber-700' : 'text-slate-600'}`}>
                  {s.crossesMidnight ? 'Overnight (+1 day)' : 'Same day'}
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    onClick={() => deleteShift(s.id)}
                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
