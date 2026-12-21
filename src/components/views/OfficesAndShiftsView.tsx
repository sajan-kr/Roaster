import React, { useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, MapPin, Pencil, Plus, Trash2, Loader2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { apiFetch } from '../../lib/apiClient.ts';
import { detectCrossesMidnight } from '../../lib/optimizer.ts';
import { formatTime12Hour } from '../../lib/i18n.ts';
import type { Office, Shift } from '../../lib/types.ts';
import { RouteMap } from '../RouteMap.tsx';
import { AddressAutocomplete, type AddressSuggestion } from '../AddressAutocomplete.tsx';

const emptyOffice = (companyId: string): Office => ({
  id: '',
  companyId,
  name: '',
  address: '',
  buildingName: '',
  unitFloorTower: '',
  sectorLocality: '',
  district: '',
  city: '',
  state: '',
  country: 'India',
  pinCode: '',
  pinCodeStatus: 'missing',
  lat: 30.675883,
  lng: 76.740344,
  verificationStatus: 'needs_review',
});

const OfficeStatusBadge: React.FC<{ office: Pick<Office, 'verificationStatus' | 'pinCodeStatus'> }> = ({ office }) => {
  const st = office.verificationStatus || 'needs_review';
  if (st === 'verified') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
        <CheckCircle2 className="h-3 w-3" /> Verified
      </span>
    );
  }
  if (st === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
        <XCircle className="h-3 w-3" /> Verification Failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
      <AlertTriangle className="h-3 w-3" /> Needs Review
    </span>
  );
};

export const OfficesView: React.FC = () => {
  const { offices, activeCompanyId, upsertOffice, deleteOffice, showToast } = useApp();
  const [form, setForm] = useState<Office>(() => emptyOffice(activeCompanyId));
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [candidates, setCandidates] = useState<AddressSuggestion[]>([]);
  const [pinCandidates, setPinCandidates] = useState<{ pinCode: string; postOffice: string; district: string; state: string }[]>([]);
  const [pinMessage, setPinMessage] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const openAdd = () => {
    setForm(emptyOffice(activeCompanyId));
    setCandidates([]);
    setPinCandidates([]);
    setPinMessage('');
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
    setCandidates([]);
    setPinCandidates([]);
    setPinMessage('');
    setFormError(null);
    setShowForm(true);
  };

  const applyCandidate = (s: AddressSuggestion) => {
    setForm((prev) => ({
      ...prev,
      address: prev.address.trim() || s.addressLine || s.displayName,
      buildingName: s.buildingName || prev.buildingName || '',
      unitFloorTower: s.unitFloorTower || prev.unitFloorTower || '',
      sectorLocality: s.sectorLocality || prev.sectorLocality || '',
      district: s.district || prev.district || '',
      city: s.city || prev.city,
      state: s.state || prev.state,
      country: s.country || prev.country || 'India',
      pinCode: s.pinCode || '',
      pinCodeStatus: s.pinCodeStatus || (s.pinCode ? 'verified' : 'verification_required'),
      lat: s.lat,
      lng: s.lng,
      verificationStatus: s.verificationStatus || 'needs_review',
      verificationProvider: s.provider,
      verifiedDisplayName: s.displayName,
      verifiedAt: new Date().toISOString(),
    }));
    setPinCandidates(s.pinCodeCandidates || []);
    setPinMessage(s.pinCodeMessage || '');
  };

  const verifyOfficeLocation = async () => {
    const q = [form.address, form.city, form.state, form.pinCode, form.country].filter(Boolean).join(', ').trim();
    if (q.length < 4) {
      setFormError('Enter the full office address before verifying location.');
      return;
    }
    setVerifying(true);
    setFormError(null);
    setCandidates([]);
    try {
      const res = await apiFetch('/api/geocode/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          expectedCity: form.city || undefined,
          expectedState: form.state || undefined,
          expectedPinCode: form.pinCode || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.primary) {
        setForm((prev) => ({ ...prev, verificationStatus: 'failed' }));
        setFormError(data.error || 'Could not verify this office address.');
        showToast(data.error || 'Office verification failed.', 'error');
        return;
      }
      const list: AddressSuggestion[] = Array.isArray(data.candidates) ? data.candidates : [data.primary];
      setCandidates(list);
      const primary = data.primary as AddressSuggestion;
      applyCandidate(primary);
      // Keep admin's full pasted address intact (do not overwrite Unit/Floor/Tower)
      setForm((prev) => ({
        ...prev,
        address: prev.address.trim() || primary.displayName,
        buildingName: data.parsed?.buildingName || primary.buildingName || prev.buildingName || '',
        unitFloorTower: data.parsed?.unitFloorTower || primary.unitFloorTower || prev.unitFloorTower || '',
        sectorLocality: data.parsed?.sectorLocality || primary.sectorLocality || prev.sectorLocality || '',
      }));
      showToast(
        primary.verificationStatus === 'verified'
          ? `Office verified via ${primary.provider}${primary.pinCode ? ` (PIN ${primary.pinCode})` : ''}.`
          : 'Address matched — review PIN code or pin exact entrance on the map.'
      );
    } catch {
      setFormError('Network error verifying office address. Check API server connection.');
      showToast('Network error verifying office.', 'error');
    } finally {
      setVerifying(false);
    }
  };

  const handleMapPinPick = async (coords: { lat: number; lng: number }) => {
    setForm((prev) => ({
      ...prev,
      lat: coords.lat,
      lng: coords.lng,
      verificationStatus: 'verified',
      verificationProvider: 'manual_map_pin',
      verifiedAt: new Date().toISOString(),
    }));
    setReverseLoading(true);
    try {
      const res = await apiFetch('/api/geocode/reverse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(coords),
      });
      if (res.ok) {
        const data = await res.json();
        const match = data.match as AddressSuggestion | undefined;
        if (match) {
          setForm((prev) => ({
            ...prev,
            city: prev.city || match.city,
            state: prev.state || match.state,
            district: prev.district || match.district,
            sectorLocality: prev.sectorLocality || match.sectorLocality,
            pinCode: prev.pinCode || match.pinCode,
            pinCodeStatus: prev.pinCode ? prev.pinCodeStatus : match.pinCodeStatus,
            verifiedDisplayName: match.displayName,
          }));
          setPinMessage(match.pinCodeMessage || '');
          setPinCandidates(match.pinCodeCandidates || []);
        }
      }
    } catch {
      // keep manual coordinates even if reverse lookup fails
    } finally {
      setReverseLoading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!form.name.trim() || !form.address.trim() || !form.city.trim()) {
      setFormError('Office name, full physical address, and city are required.');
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
        buildingName: form.buildingName?.trim() || '',
        unitFloorTower: form.unitFloorTower?.trim() || '',
        sectorLocality: form.sectorLocality?.trim() || '',
        district: form.district?.trim() || '',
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0B1F3A]">
                {form.id ? 'Edit Office Location' : 'Add New Office Location'}
              </h3>
              <OfficeStatusBadge office={form} />
            </div>

            {formError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {formError}
              </div>
            )}

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                Office Name (separate from physical address)
              </label>
              <input
                required
                placeholder="e.g. Canary Yellow Logistics – Mohali Office"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                Full Physical Address (Autocomplete &amp; Auto-PIN)
              </label>
              <AddressAutocomplete
                value={form.address}
                expectedCity={form.city}
                expectedState={form.state}
                onChange={(val) => setForm((prev) => ({ ...prev, address: val }))}
                onSelect={(s) => applyCandidate(s)}
                placeholder="Unit, floor, tower, building, sector, city, state, India..."
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <input
                placeholder="Unit / Floor / Tower"
                value={form.unitFloorTower || ''}
                onChange={(e) => setForm({ ...form, unitFloorTower: e.target.value })}
                className="rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                placeholder="Building / Complex"
                value={form.buildingName || ''}
                onChange={(e) => setForm({ ...form, buildingName: e.target.value })}
                className="rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                placeholder="Sector / Locality"
                value={form.sectorLocality || ''}
                onChange={(e) => setForm({ ...form, sectorLocality: e.target.value })}
                className="rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                placeholder="District"
                value={form.district || ''}
                onChange={(e) => setForm({ ...form, district: e.target.value })}
                className="rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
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
              <input
                placeholder="Country"
                value={form.country || 'India'}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
                className="rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                placeholder="6-digit PIN"
                value={form.pinCode || ''}
                onChange={(e) => setForm({ ...form, pinCode: e.target.value, pinCodeStatus: e.target.value.length === 6 ? 'verified' : 'verification_required' })}
                className="rounded-md border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </div>

            {pinMessage && (
              <div className={`rounded-md border px-3 py-1.5 text-[11px] ${form.pinCodeStatus === 'verified' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
                {pinMessage}
              </div>
            )}

            {pinCandidates.length > 1 && form.pinCodeStatus !== 'verified' && (
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-slate-600">Select matching India Post PIN code:</div>
                <div className="flex flex-wrap gap-1.5">
                  {pinCandidates.map((pc) => (
                    <button
                      key={`${pc.pinCode}-${pc.postOffice}`}
                      type="button"
                      onClick={() => {
                        setForm((prev) => ({ ...prev, pinCode: pc.pinCode, pinCodeStatus: 'verified' }));
                        setPinMessage(`Selected India Post PO: ${pc.postOffice} (${pc.pinCode})`);
                      }}
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] hover:border-[#1D4ED8] hover:bg-blue-50 cursor-pointer"
                    >
                      <span className="font-mono font-semibold">{pc.pinCode}</span> · {pc.postOffice}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {candidates.length > 1 && (
              <div className="space-y-1 rounded-md border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-[11px] font-semibold text-[#0B1F3A]">Multiple matches found — confirm the right building:</div>
                <div className="max-h-36 space-y-1 overflow-y-auto">
                  {candidates.map((c, idx) => (
                    <button
                      key={`${c.lat}-${c.lng}-${idx}`}
                      type="button"
                      onClick={() => applyCandidate(c)}
                      className="flex w-full items-start justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-left text-[11px] hover:border-[#1D4ED8] hover:bg-blue-50 cursor-pointer"
                    >
                      <span className="truncate font-medium text-[#0B1F3A]">{c.displayName}</span>
                      <span className="shrink-0 font-mono text-[10px] text-slate-500">
                        {c.lat.toFixed(4)}, {c.lng.toFixed(4)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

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
                onClick={() => void verifyOfficeLocation()}
                disabled={verifying}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#F59E0B] px-3.5 py-2 text-xs font-bold text-[#0B1F3A] hover:bg-[#D97706] hover:text-white cursor-pointer disabled:opacity-60"
              >
                {verifying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MapPin className="h-3.5 w-3.5" />}
                {verifying ? 'Verifying...' : 'Verify Location'}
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
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-slate-600">
              <span>Click anywhere on the map to adjust the exact office pickup/drop pin</span>
              {reverseLoading && <span className="text-[#1D4ED8]">Reading pin address...</span>}
            </div>
            <RouteMap
              pickMode
              heightClass="h-[340px]"
              pickedCoords={{ lat: form.lat, lng: form.lng }}
              onPickLocation={(c) => void handleMapPinPick(c)}
            />
            {form.verifiedDisplayName && (
              <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                <span className="font-semibold text-[#0B1F3A]">Matched:</span> {form.verifiedDisplayName}
                {form.verificationProvider && <span className="ml-2 font-mono text-[10px] text-slate-400">({form.verificationProvider})</span>}
              </div>
            )}
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {offices.map((o) => (
          <div key={o.id} className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-[#0B1F3A]">{o.name}</h3>
                  <OfficeStatusBadge office={o} />
                </div>
                <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{o.address}</p>
                {(o.buildingName || o.unitFloorTower || o.sectorLocality) && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    {[o.unitFloorTower, o.buildingName, o.sectorLocality, o.district].filter(Boolean).join(' · ')}
                  </p>
                )}
                <p className="mt-2 font-mono text-[11px] tabular-nums text-slate-500">
                  {[o.city, o.state, o.country].filter(Boolean).join(', ')}
                  {o.pinCode ? ` - ${o.pinCode}` : ' · PIN verification required'} · {o.lat.toFixed(6)}, {o.lng.toFixed(6)}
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
            disabled={saving}
            className="rounded-md bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] cursor-pointer disabled:opacity-60"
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
