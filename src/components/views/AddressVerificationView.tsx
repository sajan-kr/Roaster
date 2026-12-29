import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { apiFetch } from '../../lib/apiClient.ts';
import {
  formatCoords,
  formatEmployeeIdDisplay,
  getMatchTierLabel,
  isStrictVerifiedStatus,
  PRECISION_LABELS,
  resolveEmployeeVerificationStatus,
  VERIFICATION_STATUS_LABELS,
  VERIFICATION_STATUS_STYLES,
} from '../../lib/locationStatus.ts';
import type { EmployeeFull, EmployeeVerificationStatus } from '../../lib/types.ts';
import { AddressAutocomplete, type AddressSuggestion } from '../AddressAutocomplete.tsx';
import { RouteMap } from '../RouteMap.tsx';

interface AuditIssue {
  id: string;
  severity: 'error' | 'warning';
  code: string;
  message: string;
}

export const AddressVerificationView: React.FC = () => {
  const { employees, offices, activeCompanyId, refreshWorkspace, showToast } = useApp();

  const [statusFilter, setStatusFilter] = useState<'all' | EmployeeVerificationStatus>('all');
  const [cityFilter, setCityFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [auditing, setAuditing] = useState(false);
  const [auditIssues, setAuditIssues] = useState<Record<string, AuditIssue[]>>({});
  const [retryingId, setRetryingId] = useState<string | null>(null);

  // Batch verify
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    done: number;
    total: number;
    autoVerified: number;
    localityVerified: number;
    approximate: number;
    needsReview: number;
    failed: number;
    currentName: string;
  } | null>(null);
  const cancelRef = useRef(false);

  // Pin adjustment modal
  const [pinTarget, setPinTarget] = useState<EmployeeFull | null>(null);
  const [pinAddressText, setPinAddressText] = useState('');
  const [pinCandidates, setPinCandidates] = useState<AddressSuggestion[]>([]);
  const [pendingPin, setPendingPin] = useState<{ lat: number; lng: number; reverseLabel?: string } | null>(null);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [savingPin, setSavingPin] = useState(false);

  const cities = useMemo(
    () => Array.from(new Set(employees.map((e) => e.city).filter(Boolean))).sort(),
    [employees]
  );

  const counts = useMemo(() => {
    const out: Record<EmployeeVerificationStatus, number> = {
      auto_verified: 0,
      locality_verified: 0,
      manually_verified: 0,
      approximate: 0,
      needs_review: 0,
      failed: 0,
    };
    for (const e of employees) out[resolveEmployeeVerificationStatus(e)] += 1;
    return out;
  }, [employees]);

  const coordShareMeta = useMemo(() => {
    const buckets = new Map<string, EmployeeFull[]>();
    for (const e of employees) {
      if (typeof e.lat !== 'number' || typeof e.lng !== 'number' || !Number.isFinite(e.lat) || !Number.isFinite(e.lng)) continue;
      const key = `${e.lat.toFixed(4)},${e.lng.toFixed(4)}`;
      const list = buckets.get(key) || [];
      list.push(e);
      buckets.set(key, list);
    }
    const meta: Record<string, { type: 'shared_home' | 'different_addresses'; count: number }> = {};
    for (const [, list] of buckets) {
      if (list.length < 2) continue;
      const normAddrs = new Set(
        list.map((e) =>
          `${e.address?.houseNumber || ''} ${e.address?.buildingName || ''} ${e.address?.sector || ''} ${e.address?.addressLine || e.locality || ''}`
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '')
        )
      );
      const isSharedHome = normAddrs.size === 1;
      for (const e of list) {
        meta[e.id] = {
          type: isSharedHome ? 'shared_home' : 'different_addresses',
          count: list.length,
        };
      }
    }
    return meta;
  }, [employees]);

  const filtered = useMemo(() => {
    return employees.filter((e) => {
      const st = resolveEmployeeVerificationStatus(e);
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (cityFilter !== 'all' && e.city !== cityFilter) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        return (
          e.name.toLowerCase().includes(q) ||
          e.employeeCode.toLowerCase().includes(q) ||
          e.city.toLowerCase().includes(q) ||
          (e.locality || '').toLowerCase().includes(q) ||
          (e.address?.addressLine || '').toLowerCase().includes(q) ||
          (e.address?.pinCode || '').includes(q)
        );
      }
      return true;
    });
  }, [employees, statusFilter, cityFilter, query]);

  const buildQuery = (emp: EmployeeFull): string =>
    [
      emp.address?.houseNumber,
      emp.address?.buildingName,
      emp.address?.street,
      emp.address?.sector,
      emp.address?.addressLine,
      emp.locality && emp.locality !== emp.address?.addressLine ? emp.locality : '',
      emp.address?.district,
      emp.city,
      emp.address?.state,
      emp.address?.pinCode,
      'India',
    ]
      .filter((x) => x && x.trim())
      .join(', ');

  const verifyEmployee = async (emp: EmployeeFull): Promise<EmployeeVerificationStatus> => {
    const refOffice = offices.find((o) => o.id === emp.officeId) || offices[0];
    const q = buildQuery(emp);
    if (q.length < 4) {
      await apiFetch(
        `/api/companies/${encodeURIComponent(activeCompanyId)}/employees/${encodeURIComponent(emp.id)}/verification`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'x-company-id': activeCompanyId },
          body: JSON.stringify({
            verificationStatus: 'failed',
            verificationReason: 'Address is too short or missing locality/city.',
            geocodePrecision: 'unknown',
          }),
        }
      );
      return 'failed';
    }
    const res = await apiFetch('/api/geocode/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: q,
        expectedCity: emp.city || undefined,
        expectedState: emp.address?.state || undefined,
        expectedPinCode: emp.address?.pinCode || undefined,
        expectedLocality: emp.address?.sector || emp.locality || undefined,
        referenceLat: refOffice?.lat,
        referenceLng: refOffice?.lng,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.primary) {
      await apiFetch(
        `/api/companies/${encodeURIComponent(activeCompanyId)}/employees/${encodeURIComponent(emp.id)}/verification`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'x-company-id': activeCompanyId },
          body: JSON.stringify({
            verificationStatus: 'failed',
            verificationReason: data.verificationReason || data.error || 'No matching address found.',
            geocodePrecision: 'unknown',
          }),
        }
      );
      return 'failed';
    }
    const p = data.primary as AddressSuggestion;
    const strict: EmployeeVerificationStatus = p.strictStatus || 'needs_review';
    const acceptCoords =
      (strict === 'auto_verified' || strict === 'locality_verified' || strict === 'approximate') &&
      p.precision !== 'city' &&
      p.precision !== 'unknown';
    const acceptPin = acceptCoords && Boolean(p.pinCode);
    await apiFetch(
      `/api/companies/${encodeURIComponent(activeCompanyId)}/employees/${encodeURIComponent(emp.id)}/verification`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-company-id': activeCompanyId },
        body: JSON.stringify({
          lat: acceptCoords ? p.lat : null,
          lng: acceptCoords ? p.lng : null,
          verificationStatus: strict,
          verificationReason: p.verificationReason || '',
          verificationConfidence: p.confidence || 'low',
          geocodePrecision: acceptCoords ? (p.precision || 'unknown') : 'unknown',
          pinCode: acceptPin ? p.pinCode : undefined,
          pinCodeStatus: acceptPin ? (p.pinCodeStatus || undefined) : undefined,
          verificationProvider: p.provider,
          verifiedDisplayName: acceptCoords ? p.displayName : '',
        }),
      }
    );
    return strict;
  };

  const handleRetryOne = async (emp: EmployeeFull) => {
    setRetryingId(emp.id);
    try {
      const strict = await verifyEmployee(emp);
      await refreshWorkspace(activeCompanyId);
      showToast(`${emp.name}: ${VERIFICATION_STATUS_LABELS[strict]}`);
    } catch {
      showToast('Network error retrying address verification.', 'error');
    } finally {
      setRetryingId(null);
    }
  };

  const handleAudit = async () => {
    if (auditing || employees.length === 0) return;
    setAuditing(true);
    try {
      const res = await apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/employees/audit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-company-id': activeCompanyId },
        body: JSON.stringify({ officeId: offices[0]?.id || '' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Audit failed.');
      setAuditIssues(data.issues || {});
      showToast(
        data.flaggedCount > 0
          ? `Audit flagged ${data.flaggedCount} record(s) with location mismatches or missing coordinates.`
          : `All ${data.total} coordinates passed consistency checks.`,
        data.flaggedCount > 0 ? 'info' : 'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Coordinate audit failed.', 'error');
    } finally {
      setAuditing(false);
    }
  };

  const handleVerifyAll = async (onlyFailed = false) => {
    if (batchRunning || employees.length === 0) return;
    const targets = employees.filter((e) => {
      const st = resolveEmployeeVerificationStatus(e);
      if (onlyFailed) return st === 'failed' || st === 'needs_review';
      return st !== 'manually_verified';
    });
    if (targets.length === 0) {
      showToast(onlyFailed ? 'No failed or unreviewed addresses left.' : 'All employees are already Manually Confirmed.', 'info');
      return;
    }
    cancelRef.current = false;
    setBatchRunning(true);
    setBatchProgress({
      done: 0,
      total: targets.length,
      autoVerified: 0,
      localityVerified: 0,
      approximate: 0,
      needsReview: 0,
      failed: 0,
      currentName: `Processing ${targets.length} addresses on server...`,
    });
    try {
      const res = await apiFetch(
        `/api/companies/${encodeURIComponent(activeCompanyId)}/employees/bulk-verify`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-company-id': activeCompanyId },
          body: JSON.stringify({
            onlyFailedOrReview: onlyFailed,
            includeFailed: true,
            officeId: offices[0]?.id || '',
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Bulk verification failed.');
      }
      setBatchProgress({
        done: data.processed ?? targets.length,
        total: data.processed ?? targets.length,
        autoVerified: data.verified ?? 0,
        localityVerified: data.localityVerified ?? 0,
        approximate: data.approximate ?? 0,
        needsReview: data.needsReview ?? 0,
        failed: data.failed ?? 0,
        currentName: 'Done',
      });
      await refreshWorkspace(activeCompanyId);
      const isPartial = Boolean(data.partialFailure) || (data.failed ?? 0) > 0 || (data.needsReview ?? 0) > 0;
      showToast(
        `Processed ${data.processed ?? targets.length} employee(s): ${data.verified ?? 0} exact, ${data.localityVerified ?? 0} locality, ${data.approximate ?? 0} approximate, ${data.needsReview ?? 0} needs review, ${data.failed ?? 0} failed.`,
        isPartial ? 'info' : 'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk verification failed.', 'error');
      setBatchProgress(null);
    } finally {
      setBatchRunning(false);
    }
  };

  const openPinModal = (emp: EmployeeFull) => {
    setPinTarget(emp);
    setPinAddressText(emp.address?.addressLine || emp.locality || '');
    setPinCandidates([]);
    setPendingPin(null);
  };

  const handleSearchPin = async (overrideQuery?: string) => {
    const qText = (overrideQuery ?? pinAddressText).trim();
    if (!pinTarget || !qText) return;
    if (overrideQuery) setPinAddressText(overrideQuery);
    const refOffice = offices.find((o) => o.id === pinTarget.officeId) || offices[0];
    try {
      const res = await apiFetch('/api/geocode/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: qText,
          expectedCity: pinTarget.city || undefined,
          expectedState: pinTarget.address?.state || undefined,
          expectedPinCode: pinTarget.address?.pinCode || undefined,
          expectedLocality: pinTarget.address?.sector || pinTarget.locality || undefined,
          referenceLat: refOffice?.lat,
          referenceLng: refOffice?.lng,
        }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.candidates)) {
        setPinCandidates(data.candidates);
      } else {
        showToast(data.error || 'No candidates found.', 'error');
      }
    } catch {
      showToast('Search failed.', 'error');
    }
  };

  const buildShorterLocalityQuery = (emp: EmployeeFull): string => {
    const sector = emp.address?.sector || '';
    const loc = emp.locality || '';
    const cleaned = [sector, loc]
      .find((part) => part && part.trim())
      ?.replace(/\b(?:h\.?\s*no\.?|house\s*no\.?|flat\s*no\.?|plot\s*no\.?|#|shop\s*no\.?|floor|room)\s*[a-z0-9\-\/]+,?\s*/gi, '')
      .replace(/\b(?:near|opp\.?|opposite|behind|beside)\b[^,]*/gi, '')
      .trim() || '';
    return [cleaned, emp.city, emp.address?.state, 'India'].filter(Boolean).join(', ');
  };

  const handlePickMap = async (coords: { lat: number; lng: number }) => {
    setPendingPin({ lat: coords.lat, lng: coords.lng });
    setReverseLoading(true);
    try {
      const res = await apiFetch('/api/geocode/reverse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(coords),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.match?.displayName) {
          setPendingPin({ lat: coords.lat, lng: coords.lng, reverseLabel: data.match.displayName });
        }
      }
    } catch {
      // ignore
    } finally {
      setReverseLoading(false);
    }
  };

  const saveConfirmedPin = async (mode: 'manual' | 'candidate', candidate?: AddressSuggestion) => {
    if (!pinTarget || savingPin) return;
    setSavingPin(true);
    try {
      const payload =
        mode === 'candidate' && candidate
          ? {
              lat: candidate.lat,
              lng: candidate.lng,
              verificationStatus: candidate.strictStatus || 'needs_review',
              verificationReason: candidate.verificationReason || '',
              verificationConfidence: candidate.confidence || 'low',
              geocodePrecision: candidate.precision || 'unknown',
              pinCode: candidate.pinCode || undefined,
              pinCodeStatus: candidate.pinCodeStatus || undefined,
              verificationProvider: candidate.provider,
              verifiedDisplayName: candidate.displayName,
            }
          : pendingPin
          ? {
              lat: pendingPin.lat,
              lng: pendingPin.lng,
              verificationStatus: 'manually_verified',
              verificationReason: pendingPin.reverseLabel
                ? `Manually confirmed on map near ${pendingPin.reverseLabel}`
                : 'Manually confirmed on map by administrator.',
              verificationConfidence: 'high',
              geocodePrecision: 'manual_pin',
              verificationProvider: 'manual_map_pin',
              verifiedDisplayName: pendingPin.reverseLabel || 'Manual map pin',
            }
          : null;
      if (!payload) return;
      const res = await apiFetch(
        `/api/companies/${encodeURIComponent(activeCompanyId)}/employees/${encodeURIComponent(pinTarget.id)}/verification`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'x-company-id': activeCompanyId },
          body: JSON.stringify(payload),
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Could not save verification.');
      }
      await refreshWorkspace(activeCompanyId);
      showToast(`Saved ${VERIFICATION_STATUS_LABELS[payload.verificationStatus as EmployeeVerificationStatus]} for ${pinTarget.name}.`);
      setPinTarget(null);
      setPendingPin(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save pin.', 'error');
    } finally {
      setSavingPin(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#17243A]">Address Verification</h1>
          <p className="mt-1 text-sm text-slate-600">
            Multi-strategy geocoding with strict city, state, sector, block, and PIN validation. Approximate or mismatched results never auto-verify.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void handleAudit()}
            disabled={auditing || employees.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            {auditing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />}
            Audit Coordinates
          </button>
          <button
            onClick={() => void handleVerifyAll(true)}
            disabled={batchRunning || employees.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry Failed Only
          </button>
          <button
            onClick={() => void handleVerifyAll(false)}
            disabled={batchRunning || employees.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#17243A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E2F4A] disabled:opacity-50 cursor-pointer"
          >
            {batchRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            {batchRunning ? 'Verifying...' : 'Verify All Employee Addresses'}
          </button>
        </div>
      </div>

      {/* 6-State Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        <button
          onClick={() => setStatusFilter('all')}
          className={`rounded-lg border p-3 text-left cursor-pointer ${statusFilter === 'all' ? 'border-[#17243A] bg-slate-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
        >
          <div className="text-[11px] font-medium text-slate-500">All Employees</div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-[#17243A]">{employees.length}</div>
        </button>
        {(['auto_verified', 'locality_verified', 'manually_verified', 'approximate', 'needs_review', 'failed'] as EmployeeVerificationStatus[]).map((st) => (
          <button
            key={st}
            onClick={() => setStatusFilter(statusFilter === st ? 'all' : st)}
            className={`rounded-lg border p-3 text-left cursor-pointer ${statusFilter === st ? 'border-[#17243A] ring-1 ring-[#17243A]' : 'border-slate-200 hover:bg-slate-50'} bg-white`}
          >
            <div className="text-[11px] font-medium text-slate-500 truncate">{VERIFICATION_STATUS_LABELS[st]}</div>
            <div className="mt-0.5 text-xl font-bold tabular-nums text-[#17243A]">{counts[st]}</div>
          </button>
        ))}
      </div>

      {batchProgress && (batchRunning || batchProgress.done > 0) && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-[#17243A]">
              {batchRunning
                ? `Verifying ${Math.min(batchProgress.done + 1, batchProgress.total)} of ${batchProgress.total}: ${batchProgress.currentName}`
                : `Finished verifying ${batchProgress.done}/${batchProgress.total} addresses`}
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-[11px] text-slate-700">
                Exact: {batchProgress.autoVerified} · Locality: {batchProgress.localityVerified} · Approx: {batchProgress.approximate} · Review: {batchProgress.needsReview} · Failed: {batchProgress.failed}
              </span>
              {batchRunning ? (
                <button
                  onClick={() => {
                    cancelRef.current = true;
                  }}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 cursor-pointer"
                >
                  Stop
                </button>
              ) : (
                <button onClick={() => setBatchProgress(null)} className="text-slate-500 hover:text-slate-800 cursor-pointer">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-blue-100">
            <div
              className="h-full bg-[#17243A] transition-all"
              style={{ width: `${batchProgress.total > 0 ? Math.round((batchProgress.done / batchProgress.total) * 100) : 0}%` }}
            />
          </div>
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search employee, locality, PIN..."
            className="w-64 rounded-md border border-slate-300 pl-8 pr-3 py-2 text-xs focus:border-[#17243A] focus:outline-none"
          />
        </div>
        <select
          value={cityFilter}
          onChange={(e) => setCityFilter(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
        >
          <option value="all">All Cities</option>
          {cities.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-medium">Employee</th>
              <th className="py-3 pr-4 font-medium">Input Address</th>
              <th className="py-3 pr-4 font-medium">Matched Result / Reason</th>
              <th className="py-3 pr-4 font-medium">Status</th>
              <th className="py-3 pr-4 font-medium">Coordinates</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((emp) => {
              const st = resolveEmployeeVerificationStatus(emp);
              const issues = auditIssues[emp.id] || [];
              return (
                <tr key={emp.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[#17243A]">{emp.name}</div>
                    <div className="font-mono text-[11px] text-slate-500">{formatEmployeeIdDisplay(emp.employeeCode)}</div>
                  </td>
                  <td className="py-3 pr-4 max-w-[230px]">
                    <div className="truncate text-slate-700">{emp.address?.addressLine || emp.locality || '-'}</div>
                    <div className="text-[11px] text-slate-500">
                      {[emp.address?.sector, emp.city, emp.address?.state, emp.address?.pinCode].filter(Boolean).join(', ')}
                    </div>
                  </td>
                  <td className="py-3 pr-4 max-w-[270px]">
                    {emp.verifiedDisplayName && (
                      <div className="text-[11px] font-medium text-slate-700 truncate">{emp.verifiedDisplayName}</div>
                    )}
                    <div className="text-[11px] text-slate-500">{emp.verificationReason || 'Not yet verified'}</div>
                    {issues.map((iss, idx) => (
                      <div key={idx} className={`mt-1 text-[10px] font-medium ${iss.severity === 'error' ? 'text-red-600' : 'text-amber-700'}`}>
                        Audit: {iss.message}
                      </div>
                    ))}
                  </td>
                  <td className="py-3 pr-4">
                    <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold ${VERIFICATION_STATUS_STYLES[st]}`}>
                      {isStrictVerifiedStatus(st) ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                      {getMatchTierLabel(st, emp.geocodePrecision)}
                    </span>
                  </td>
                  <td className="py-3 pr-4 font-mono text-[11px] tabular-nums text-slate-600">
                    <div>{formatCoords(emp.lat, emp.lng)}</div>
                    {emp.geocodePrecision && emp.geocodePrecision !== 'unknown' && (
                      <div className="font-sans text-[10px] text-slate-400">{PRECISION_LABELS[emp.geocodePrecision]}</div>
                    )}
                    {coordShareMeta[emp.id] && (
                      <div
                        className={`mt-0.5 font-sans text-[10px] font-medium ${
                          coordShareMeta[emp.id].type === 'shared_home' ? 'text-teal-700' : 'text-amber-700'
                        }`}
                      >
                        {coordShareMeta[emp.id].type === 'shared_home'
                          ? `Shared Home (${coordShareMeta[emp.id].count})`
                          : `Shared Coords (${coordShareMeta[emp.id].count} diff addrs)`}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        onClick={() => void handleRetryOne(emp)}
                        disabled={retryingId === emp.id}
                        className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-[#17243A] hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                      >
                        {retryingId === emp.id ? 'Checking...' : 'Retry'}
                      </button>
                      <button
                        onClick={() => openPinModal(emp)}
                        className="inline-flex items-center gap-1 rounded bg-[#17243A] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1E2F4A] cursor-pointer"
                      >
                        <MapPin className="h-3 w-3" /> Pin on Map
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                  {employees.length === 0
                    ? 'No employees in this workspace yet. Add or import employees first to verify their pickup addresses.'
                    : 'No employees match the selected verification filter.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Interactive Pin Adjustment Modal */}
      {pinTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101A2B]/65 p-4">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-bold text-[#17243A]">Adjust &amp; Confirm Pickup Pin</h2>
                <p className="text-xs text-slate-500">
                  {pinTarget.name} ({formatEmployeeIdDisplay(pinTarget.employeeCode)}) · {[pinTarget.address?.addressLine, pinTarget.city, pinTarget.address?.pinCode].filter(Boolean).join(', ')}
                </p>
              </div>
              <button onClick={() => setPinTarget(null)} className="rounded p-1 text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <div className="min-w-[240px] flex-1">
                <AddressAutocomplete
                  value={pinAddressText}
                  expectedCity={pinTarget.city}
                  expectedState={pinTarget.address?.state}
                  onChange={setPinAddressText}
                  onSelect={(s) => void saveConfirmedPin('candidate', s)}
                  placeholder="Search building, society, sector, or PIN code..."
                />
              </div>
              <button
                onClick={() => void handleSearchPin()}
                className="rounded-md bg-[#F59E0B] px-4 py-2 text-xs font-bold text-[#17243A] cursor-pointer"
              >
                Search Candidates
              </button>
              <button
                type="button"
                onClick={() => void handleSearchPin(buildShorterLocalityQuery(pinTarget))}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
              >
                Search Shorter Locality
              </button>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              <span className="font-semibold text-[#17243A]">Original Address:</span>{' '}
              {[pinTarget.address?.addressLine, pinTarget.locality, pinTarget.city, pinTarget.address?.state, pinTarget.address?.pinCode]
                .filter(Boolean)
                .join(', ')}
              {pinTarget.verifiedDisplayName && (
                <div className="mt-0.5">
                  <span className="font-semibold text-[#17243A]">Current Saved Match:</span> {pinTarget.verifiedDisplayName}
                </div>
              )}
            </div>

            {pinCandidates.length > 0 && (
              <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-slate-200 bg-slate-50 p-2.5">
                {pinCandidates.map((c, idx) => (
                  <div key={`${c.lat}-${c.lng}-${idx}`} className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-[#17243A]">{c.displayName}</div>
                      <div className="text-[10px] text-slate-500">{c.verificationReason}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${VERIFICATION_STATUS_STYLES[c.strictStatus || 'needs_review']}`}>
                        {VERIFICATION_STATUS_LABELS[c.strictStatus || 'needs_review']}
                      </span>
                      <button
                        onClick={() => void saveConfirmedPin('candidate', c)}
                        disabled={savingPin}
                        className="rounded bg-[#17243A] px-2.5 py-1 text-[10px] font-semibold text-white cursor-pointer"
                      >
                        Use
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <RouteMap
              office={offices.find((o) => o.id === pinTarget.officeId)}
              pickMode
              heightClass="h-[380px]"
              pickedCoords={
                pendingPin
                  ? { lat: pendingPin.lat, lng: pendingPin.lng }
                  : typeof pinTarget.lat === 'number' && typeof pinTarget.lng === 'number'
                  ? { lat: pinTarget.lat, lng: pinTarget.lng }
                  : null
              }
              onPickLocation={(coords) => void handlePickMap(coords)}
            />

            {pendingPin ? (
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs space-y-2">
                <div className="font-semibold text-[#17243A]">
                  Pending Manual Pin: {pendingPin.lat.toFixed(6)}, {pendingPin.lng.toFixed(6)}
                </div>
                <div className="text-[11px] text-slate-600">
                  {reverseLoading ? 'Looking up nearby street...' : pendingPin.reverseLabel || 'Exact point selected on map.'}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void saveConfirmedPin('manual')}
                    disabled={savingPin}
                    className="rounded-md bg-[#17243A] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                  >
                    {savingPin ? 'Saving...' : 'Confirm & Save as Manually Confirmed'}
                  </button>
                  <button
                    onClick={() => setPendingPin(null)}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancel Pin
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-[11px] text-slate-500">
                Click or drag the marker to the exact pickup point on the map above, then confirm to save it as Manually Confirmed.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
