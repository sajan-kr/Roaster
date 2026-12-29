import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  History,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useApp, type VerifySavePayloadItem } from '../../context/AppContext.tsx';
import { apiFetch } from '../../lib/apiClient.ts';
import { exportRowsToCsv, exportRowsToExcel } from '../../lib/exports.ts';
import {
  formatCoords,
  formatEmployeeIdDisplay,
  isAutoEmployeeCode,
  isStrictVerifiedStatus,
  PRECISION_LABELS,
  resolveEmployeeVerificationStatus,
  VERIFICATION_STATUS_LABELS,
  VERIFICATION_STATUS_STYLES,
  verificationToLegacyGeocodeStatus,
} from '../../lib/locationStatus.ts';
import type {
  EmployeeAddressHistory,
  EmployeeFull,
  EmployeeVerificationStatus,
} from '../../lib/types.ts';
import { AddressAutocomplete, type AddressSuggestion } from '../AddressAutocomplete.tsx';
import { RouteMap } from '../RouteMap.tsx';

interface AuditIssue {
  id: string;
  severity: 'error' | 'warning';
  code: string;
  message: string;
}

interface ParsedImportRow extends VerifySavePayloadItem {
  tempId: string;
  duplicateOf?: string;
  duplicateDeleted?: boolean;
  validationError?: string;
}

interface EmployeesViewProps {
  initialAddOpen?: boolean;
}

function pickCell(row: Record<string, unknown>, keys: string[]): string {
  const entries = Object.entries(row);
  for (const k of keys) {
    const target = k.toLowerCase().replace(/[^a-z0-9]/g, '');
    for (const [rk, rv] of entries) {
      const norm = rk.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (norm === target && rv !== undefined && rv !== null) {
        const str = String(rv).trim();
        if (str) return str;
      }
    }
  }
  return '';
}

function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, '').slice(-10);
}

export const EmployeesView: React.FC<EmployeesViewProps> = ({ initialAddOpen = false }) => {
  const {
    employees,
    deletedEmployees,
    offices,
    shifts,
    rosters,
    activeCompanyId,
    upsertEmployee,
    saveVerifiedEmployees,
    deleteEmployee,
    restoreEmployee,
    bulkUpdateEmployeeShift,
    bulkUpdateEmployeeGender,
    refreshWorkspace,
    showToast,
    setView,
  } = useApp();

  const [listTab, setListTab] = useState<'active' | 'deleted'>('active');
  const [query, setQuery] = useState('');
  const [cityFilter, setCityFilter] = useState('all');
  const [sectorFilter, setSectorFilter] = useState('all');
  const [shiftFilter, setShiftFilter] = useState('all');
  const [officeFilter, setOfficeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [geoFilter, setGeoFilter] = useState<'all' | EmployeeVerificationStatus>('all');
  const [assignedFilter, setAssignedFilter] = useState<'all' | 'assigned' | 'unassigned'>('all');

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkShiftId, setBulkShiftId] = useState(shifts[0]?.id || '');
  const [bulkGender, setBulkGender] = useState<'female' | 'male' | 'other' | ''>('female');

  const [editing, setEditing] = useState<EmployeeFull | null>(null);
  const [viewing, setViewing] = useState<EmployeeFull | null>(null);
  const [historyTarget, setHistoryTarget] = useState<EmployeeFull | null>(null);
  const [historyRows, setHistoryRows] = useState<EmployeeAddressHistory[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [verifyingOne, setVerifyingOne] = useState(false);
  const [candidates, setCandidates] = useState<AddressSuggestion[]>([]);
  const [pendingManualPin, setPendingManualPin] = useState<{ lat: number; lng: number; reverseLabel?: string } | null>(null);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<EmployeeFull | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  // Inline CSV/Excel bulk import preview state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importRows, setImportRows] = useState<ParsedImportRow[]>([]);
  const [allowUpdateDupes, setAllowUpdateDupes] = useState(false);
  const [importing, setImporting] = useState(false);

  // Audit & controlled batch verification
  const [auditing, setAuditing] = useState(false);
  const [auditIssues, setAuditIssues] = useState<Record<string, AuditIssue[]>>({});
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
  const cancelBatchRef = useRef(false);
  const [showDuplicates, setShowDuplicates] = useState(false);

  const assignedMap = useMemo(() => {
    const map = new Map<string, { routeLabel: string; rosterDate: string; shiftName: string; vehicleNumber: string }>();
    for (const r of rosters) {
      for (const rt of r.routes) {
        for (const s of rt.stops) {
          if (!map.has(s.employeeId)) {
            map.set(s.employeeId, {
              routeLabel: rt.routeLabel,
              rosterDate: r.rosterDate,
              shiftName: r.shiftName,
              vehicleNumber: rt.vehicleNumber,
            });
          }
        }
      }
    }
    return map;
  }, [rosters]);

  const cities = useMemo(
    () => Array.from(new Set(employees.map((e) => e.city).filter(Boolean))).sort(),
    [employees]
  );

  const sectors = useMemo(
    () =>
      Array.from(
        new Set(
          employees
            .map((e) => (e.address?.sector || e.locality || '').trim())
            .filter(Boolean)
        )
      ).sort(),
    [employees]
  );

  const kpis = useMemo(() => {
    let activeCount = 0;
    let inactiveCount = 0;
    let verifiedCount = 0;
    let needsVerificationCount = 0;
    let assignedCount = 0;
    for (const e of employees) {
      if (e.status === 'active') activeCount += 1;
      else inactiveCount += 1;
      const st = resolveEmployeeVerificationStatus(e);
      if (isStrictVerifiedStatus(st)) verifiedCount += 1;
      else needsVerificationCount += 1;
      if (assignedMap.has(e.id)) assignedCount += 1;
    }
    return {
      total: employees.length,
      active: activeCount,
      inactive: inactiveCount,
      verified: verifiedCount,
      needsVerification: needsVerificationCount,
      assigned: assignedCount,
      unassigned: Math.max(0, employees.length - assignedCount),
    };
  }, [employees, assignedMap]);

  const duplicateGroups = useMemo(() => {
    const byKey = new Map<string, { label: string; reason: string; members: EmployeeFull[] }>();
    const phoneMap = new Map<string, EmployeeFull[]>();
    for (const e of employees) {
      const p = normalizePhone(e.address?.mobile || '');
      if (p.length >= 7) {
        const arr = phoneMap.get(p) || [];
        arr.push(e);
        phoneMap.set(p, arr);
      }
    }
    const groupedIds = new Set<string>();
    for (const [phone, members] of phoneMap.entries()) {
      if (members.length >= 2) {
        byKey.set(`phone:${phone}`, {
          label: members[0].name,
          reason: `Same mobile (${phone})`,
          members,
        });
        for (const m of members) groupedIds.add(m.id);
      }
    }
    const nameMap = new Map<string, EmployeeFull[]>();
    for (const e of employees) {
      if (groupedIds.has(e.id)) continue;
      const n = e.name.toLowerCase().replace(/\s+/g, ' ').trim();
      if (n.length >= 4) {
        const arr = nameMap.get(n) || [];
        arr.push(e);
        nameMap.set(n, arr);
      }
    }
    for (const [name, members] of nameMap.entries()) {
      if (members.length >= 2) {
        byKey.set(`name:${name}`, {
          label: members[0].name,
          reason: 'Same full name',
          members,
        });
      }
    }
    return Array.from(byKey.values());
  }, [employees]);

  const filtered = useMemo(() => {
    return employees.filter((e) => {
      if (cityFilter !== 'all' && e.city !== cityFilter) return false;
      const empSector = (e.address?.sector || e.locality || '').trim();
      if (sectorFilter !== 'all' && empSector !== sectorFilter) return false;
      if (shiftFilter !== 'all' && e.shiftId !== shiftFilter) return false;
      if (officeFilter !== 'all' && e.officeId !== officeFilter) return false;
      if (statusFilter !== 'all' && e.status !== statusFilter) return false;
      const st = resolveEmployeeVerificationStatus(e);
      if (geoFilter !== 'all' && st !== geoFilter) return false;
      const isAssigned = assignedMap.has(e.id);
      if (assignedFilter === 'assigned' && !isAssigned) return false;
      if (assignedFilter === 'unassigned' && isAssigned) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        return (
          e.name.toLowerCase().includes(q) ||
          e.employeeCode.toLowerCase().includes(q) ||
          e.city.toLowerCase().includes(q) ||
          (e.locality || '').toLowerCase().includes(q) ||
          (e.department || '').toLowerCase().includes(q) ||
          (e.address?.addressLine || '').toLowerCase().includes(q) ||
          (e.address?.buildingName || '').toLowerCase().includes(q) ||
          (e.address?.mobile || '').toLowerCase().includes(q) ||
          (e.address?.email || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [employees, query, cityFilter, sectorFilter, shiftFilter, officeFilter, statusFilter, geoFilter, assignedFilter, assignedMap]);

  const filteredDeleted = useMemo(() => {
    if (!query.trim()) return deletedEmployees;
    const q = query.toLowerCase();
    return deletedEmployees.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.employeeCode.toLowerCase().includes(q) ||
        (e.address?.mobile || '').toLowerCase().includes(q) ||
        e.city.toLowerCase().includes(q)
    );
  }, [deletedEmployees, query]);

  const openEditor = (emp: EmployeeFull) => {
    setFormError(null);
    setCandidates([]);
    setPendingManualPin(null);
    setEditing(emp);
  };

  const startNew = () => {
    const id = `emp-${Date.now()}`;
    openEditor({
      id,
      companyId: activeCompanyId,
      employeeCode: '',
      name: '',
      officeId: offices[0]?.id || '',
      shiftId: shifts[0]?.id || '',
      serviceType: 'both',
      status: 'active',
      pickupTime: '',
      dropTime: '',
      gender: '',
      department: '',
      specialInstructions: '',
      city: offices[0]?.city || '',
      locality: '',
      geocodeStatus: 'pending',
      verificationStatus: 'needs_review',
      address: {
        employeeId: id,
        companyId: activeCompanyId,
        mobile: '',
        alternateMobile: '',
        email: '',
        addressLine: '',
        houseNumber: '',
        buildingName: '',
        street: '',
        sector: '',
        district: '',
        city: offices[0]?.city || '',
        state: offices[0]?.state || '',
        pinCode: '',
      },
    });
  };

  useEffect(() => {
    if (initialAddOpen) {
      startNew();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAddOpen]);

  const updateAddressField = (patch: Partial<NonNullable<EmployeeFull['address']>>) => {
    const geoRelevantChange =
      patch.addressLine !== undefined ||
      patch.houseNumber !== undefined ||
      patch.buildingName !== undefined ||
      patch.street !== undefined ||
      patch.sector !== undefined ||
      patch.district !== undefined ||
      patch.city !== undefined ||
      patch.state !== undefined ||
      patch.pinCode !== undefined;
    setEditing((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        ...(geoRelevantChange &&
        (prev.verificationStatus === 'auto_verified' ||
          prev.verificationStatus === 'locality_verified' ||
          prev.verificationStatus === 'manually_verified')
          ? {
              lat: undefined,
              lng: undefined,
              geocodeStatus: 'needs_review',
              verificationStatus: 'needs_review',
              verificationReason: 'Address changed — click "Verify Address" or pin the new location on the map.',
              verificationConfidence: 'low',
              geocodePrecision: 'unknown',
            }
          : {}),
        address: {
          employeeId: prev.id,
          companyId: activeCompanyId,
          mobile: prev.address?.mobile || '',
          alternateMobile: prev.address?.alternateMobile || '',
          email: prev.address?.email || '',
          addressLine: prev.address?.addressLine || '',
          houseNumber: prev.address?.houseNumber || '',
          buildingName: prev.address?.buildingName || '',
          street: prev.address?.street || '',
          sector: prev.address?.sector || '',
          district: prev.address?.district || '',
          city: prev.city,
          state: prev.address?.state || '',
          pinCode: prev.address?.pinCode || '',
          ...patch,
        },
      };
    });
  };

  const buildEmployeeQuery = (emp: EmployeeFull): string => {
    return [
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
  };

  const applyCandidateToEditing = (s: AddressSuggestion) => {
    const strict = s.strictStatus || 'needs_review';
    const acceptCoords =
      (strict === 'auto_verified' || strict === 'locality_verified' || strict === 'approximate') &&
      s.precision !== 'city' &&
      s.precision !== 'unknown';
    setEditing((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        city: acceptCoords ? (s.city || prev.city) : prev.city,
        locality: acceptCoords ? (s.sectorLocality || prev.locality || prev.address?.addressLine || '') : (prev.locality || ''),
        lat: acceptCoords ? s.lat : undefined,
        lng: acceptCoords ? s.lng : undefined,
        geocodeStatus: verificationToLegacyGeocodeStatus(strict),
        verificationStatus: strict,
        verificationReason: s.verificationReason || '',
        verificationConfidence: s.confidence || 'low',
        geocodePrecision: acceptCoords ? (s.precision || 'unknown') : 'unknown',
        pinCodeStatus: acceptCoords ? (s.pinCodeStatus || (s.pinCode ? 'verified' : 'missing')) : prev.pinCodeStatus,
        verificationProvider: s.provider,
        verifiedDisplayName: acceptCoords ? s.displayName : '',
        verifiedAt: new Date().toISOString(),
        address: prev.address
          ? {
              ...prev.address,
              city: acceptCoords ? (s.city || prev.city) : prev.city,
              state: acceptCoords ? (s.state || prev.address.state) : prev.address.state,
              district: acceptCoords ? (s.district || prev.address.district) : prev.address.district,
              sector: acceptCoords ? (s.sectorLocality || prev.address.sector) : prev.address.sector,
              pinCode: acceptCoords ? (s.pinCode || prev.address.pinCode) : prev.address.pinCode,
            }
          : undefined,
      };
    });
    setPendingManualPin(null);
  };

  const handleVerifySingle = async () => {
    if (!editing || verifyingOne) return;
    const q = buildEmployeeQuery(editing);
    if (q.length < 4) {
      showToast('Enter a full address or locality before verifying.', 'error');
      return;
    }
    const refOffice = offices.find((o) => o.id === editing.officeId) || offices[0];
    setVerifyingOne(true);
    setCandidates([]);
    try {
      const res = await apiFetch('/api/geocode/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          expectedCity: editing.city || undefined,
          expectedState: editing.address?.state || undefined,
          expectedPinCode: editing.address?.pinCode || undefined,
          expectedLocality: editing.address?.sector || editing.locality || undefined,
          referenceLat: refOffice?.lat,
          referenceLng: refOffice?.lng,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.primary) {
        setEditing((prev) =>
          prev
            ? {
                ...prev,
                geocodeStatus: 'invalid',
                verificationStatus: 'failed',
                verificationReason: data.verificationReason || data.error || 'Address could not be verified.',
              }
            : prev
        );
        showToast(data.error || 'Geocoding failed.', 'error');
        return;
      }
      const list: AddressSuggestion[] = Array.isArray(data.candidates) ? data.candidates : [data.primary];
      setCandidates(list);
      applyCandidateToEditing(data.primary);
      showToast(
        `${VERIFICATION_STATUS_LABELS[(data.primary.strictStatus || 'needs_review') as EmployeeVerificationStatus]}: ${data.primary.verificationReason || data.primary.displayName}`
      );
    } catch {
      showToast('Network error while verifying address.', 'error');
    } finally {
      setVerifyingOne(false);
    }
  };

  const handlePickMapPin = async (coords: { lat: number; lng: number }) => {
    setPendingManualPin({ lat: coords.lat, lng: coords.lng });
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
          setPendingManualPin({ lat: coords.lat, lng: coords.lng, reverseLabel: data.match.displayName });
        }
      }
    } catch {
      // keep manual coordinates
    } finally {
      setReverseLoading(false);
    }
  };

  const confirmManualPin = () => {
    if (!editing || !pendingManualPin) return;
    setEditing({
      ...editing,
      lat: pendingManualPin.lat,
      lng: pendingManualPin.lng,
      geocodeStatus: 'verified',
      verificationStatus: 'manually_verified',
      verificationReason: pendingManualPin.reverseLabel
        ? `Manually confirmed on map near ${pendingManualPin.reverseLabel}`
        : 'Manually confirmed on map by administrator.',
      verificationConfidence: 'high',
      geocodePrecision: 'manual_pin',
      verificationProvider: 'manual_map_pin',
      verifiedDisplayName: pendingManualPin.reverseLabel || editing.verifiedDisplayName || 'Manual map pin',
      verifiedAt: new Date().toISOString(),
    });
    setPendingManualPin(null);
    showToast('Manual pin confirmed. Click "Save Employee" to persist.');
  };

  const saveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || saving) return;
    if (pendingManualPin) {
      setFormError('Click "Confirm Manual Pin" below the map (or Discard) before saving.');
      return;
    }
    if (!editing.name.trim()) {
      setFormError('Full Name is required.');
      return;
    }
    if (editing.address?.pinCode && !/^\d{6}$/.test(editing.address.pinCode.trim())) {
      setFormError('PIN Code must be a valid 6-digit Indian postal code (or leave blank).');
      return;
    }
    setSaving(true);
    setFormError(null);
    const vStatus = resolveEmployeeVerificationStatus(editing);
    const result = await upsertEmployee({
      ...editing,
      employeeCode: editing.employeeCode.trim(),
      name: editing.name.trim(),
      locality: editing.locality || editing.address?.sector || '',
      address: editing.address ? { ...editing.address, city: editing.city } : undefined,
      verificationStatus: vStatus,
      geocodeStatus: verificationToLegacyGeocodeStatus(vStatus),
    });
    setSaving(false);
    if (!result.ok) {
      setFormError(result.error || 'Could not save employee to database.');
      return;
    }
    setEditing(null);
  };

  const openHistory = async (emp: EmployeeFull) => {
    setHistoryTarget(emp);
    setHistoryRows([]);
    setHistoryLoading(true);
    try {
      const res = await apiFetch(
        `/api/companies/${encodeURIComponent(activeCompanyId)}/employees/${encodeURIComponent(emp.id)}/history`,
        { headers: { 'x-company-id': activeCompanyId } }
      );
      if (res.ok) {
        const data = await res.json();
        setHistoryRows(Array.isArray(data.history) ? data.history : []);
      }
    } catch {
      showToast('Failed to load address history.', 'error');
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleAuditCoordinates = async () => {
    if (auditing || !activeCompanyId) return;
    setAuditing(true);
    try {
      const res = await apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/employees/audit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-company-id': activeCompanyId },
        body: JSON.stringify({ officeId: officeFilter !== 'all' ? officeFilter : offices[0]?.id || '' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Coordinate audit failed.');
      setAuditIssues(data.issues || {});
      showToast(
        data.flaggedCount > 0
          ? `Audit found ${data.flaggedCount} employee record(s) with location warnings.`
          : `All ${data.total} employee coordinates passed basic consistency checks.`,
        data.flaggedCount > 0 ? 'info' : 'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Coordinate audit failed.', 'error');
    } finally {
      setAuditing(false);
    }
  };

  const handleVerifyAllAddresses = async () => {
    if (batchRunning || employees.length === 0) return;
    const targets = employees.filter((e) => resolveEmployeeVerificationStatus(e) !== 'manually_verified');
    if (targets.length === 0) {
      showToast('All employees are already Manually Confirmed.', 'info');
      return;
    }

    cancelBatchRef.current = false;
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
            includeFailed: true,
            officeId: officeFilter !== 'all' ? officeFilter : offices[0]?.id || '',
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Bulk verification failed.');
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
        `Verification complete (${data.processed ?? targets.length}): ${data.verified ?? 0} exact, ${data.localityVerified ?? 0} locality, ${data.approximate ?? 0} approximate, ${data.needsReview ?? 0} needs review, ${data.failed ?? 0} failed.`,
        isPartial ? 'info' : 'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk verification failed.', 'error');
      setBatchProgress(null);
    } finally {
      setBatchRunning(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const ok = await deleteEmployee(deleteTarget.id);
      if (ok) {
        setSelectedIds((prev) => prev.filter((id) => id !== deleteTarget.id));
        setDeleteTarget(null);
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleRestore = async (empId: string) => {
    setRestoringId(empId);
    try {
      await restoreEmployee(empId);
    } finally {
      setRestoringId(null);
    }
  };

  const buildExportRows = () =>
    filtered.map((e) => {
      const assigned = assignedMap.get(e.id);
      return {
        EmployeeID: e.employeeCode,
        FullName: e.name,
        Mobile: e.address?.mobile || '',
        AlternateMobile: e.address?.alternateMobile || '',
        Email: e.address?.email || '',
        Department: e.department || '',
        Gender: e.gender || '',
        Status: e.status,
        ServiceType: e.serviceType,
        PickupTime: e.pickupTime || '',
        DropTime: e.dropTime || '',
        HouseFlat: e.address?.houseNumber || '',
        BuildingSociety: e.address?.buildingName || '',
        Street: e.address?.street || '',
        SectorLocality: e.address?.sector || e.locality || '',
        AddressLine: e.address?.addressLine || '',
        City: e.city,
        State: e.address?.state || '',
        PINCode: e.address?.pinCode || '',
        Latitude: typeof e.lat === 'number' ? e.lat : '',
        Longitude: typeof e.lng === 'number' ? e.lng : '',
        VerificationStatus: VERIFICATION_STATUS_LABELS[resolveEmployeeVerificationStatus(e)],
        AssignedCab: assigned?.routeLabel || 'Unassigned',
        SpecialInstructions: e.specialInstructions || '',
      };
    });

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheetName = wb.SheetNames[0];
      if (!sheetName) {
        showToast('Spreadsheet has no sheets.', 'error');
        return;
      }
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], { defval: '' });
      if (!rawRows.length) {
        showToast('No data rows found in uploaded file.', 'error');
        return;
      }

      const activeByCode = new Map(employees.map((x) => [x.employeeCode.toLowerCase(), x]));
      const deletedByCode = new Map(deletedEmployees.map((x) => [x.employeeCode.toLowerCase(), x]));
      const activeByPhone = new Map(
        employees
          .filter((x) => normalizePhone(x.address?.mobile || '').length >= 10)
          .map((x) => [normalizePhone(x.address?.mobile || ''), x])
      );

      const parsed: ParsedImportRow[] = rawRows.map((row, idx) => {
        const name = pickCell(row, ['FullName', 'Name', 'EmployeeName', 'Employee']);
        const employeeCode = pickCell(row, ['EmployeeID', 'EmployeeCode', 'EmpID', 'Code', 'ID']);
        const phone = pickCell(row, ['Mobile', 'Phone', 'MobileNumber', 'Contact', 'PhoneNumber']);
        const addressLine = pickCell(row, ['Address', 'AddressLine', 'PickupAddress', 'FullAddress']);
        const sector = pickCell(row, ['Sector', 'SectorLocality', 'Locality', 'Area']);
        const city = pickCell(row, ['City', 'Town']) || offices[0]?.city || '';
        const state = pickCell(row, ['State']) || offices[0]?.state || '';
        const pinCode = pickCell(row, ['PINCode', 'Pin', 'Pincode', 'PostalCode']);
        const email = pickCell(row, ['Email', 'EmailAddress']);
        const houseNumber = pickCell(row, ['HouseNumber', 'HouseFlat', 'House', 'Flat']);
        const street = pickCell(row, ['Street', 'Road']);
        const district = pickCell(row, ['District']);
        const latRaw = pickCell(row, ['Latitude', 'Lat']);
        const lngRaw = pickCell(row, ['Longitude', 'Lng', 'Lon']);
        const lat = latRaw && Number.isFinite(Number(latRaw)) ? Number(latRaw) : undefined;
        const lng = lngRaw && Number.isFinite(Number(lngRaw)) ? Number(lngRaw) : undefined;

        const codeHit = employeeCode ? activeByCode.get(employeeCode.toLowerCase()) : undefined;
        const delHit = employeeCode ? deletedByCode.get(employeeCode.toLowerCase()) : undefined;
        const phoneHit = !codeHit && normalizePhone(phone).length >= 10 ? activeByPhone.get(normalizePhone(phone)) : undefined;

        let validationError: string | undefined;
        if (!name) validationError = 'Missing employee name';
        else if (pinCode && !/^\d{6}$/.test(pinCode)) validationError = 'PIN must be 6 digits';
        else if (!addressLine && !sector && !city) validationError = 'Missing pickup address';

        return {
          tempId: `imp-${idx}-${Date.now()}`,
          employeeCode: employeeCode || undefined,
          name,
          phone,
          email,
          addressLine: addressLine || [houseNumber, street, sector, city].filter(Boolean).join(', '),
          houseNumber,
          street,
          sector,
          district,
          city,
          state,
          pinCode,
          lat,
          lng,
          verificationStatus: 'needs_review',
          verificationReason: lat && lng ? 'Imported coordinates require verification before routing.' : 'Pending address verification.',
          sourceFileName: file.name,
          duplicateOf: codeHit?.name || phoneHit?.name || delHit?.name,
          duplicateDeleted: Boolean(delHit && !codeHit),
          validationError,
        };
      });

      setImportFileName(file.name);
      setImportRows(parsed);
      setAllowUpdateDupes(false);
      setImportModalOpen(true);
    } catch {
      showToast('Failed to read CSV/Excel file. Ensure it is a valid .csv or .xlsx workbook.', 'error');
    }
  };

  const confirmImport = async () => {
    const valid = importRows.filter((r) => !r.validationError && !r.duplicateDeleted && (!r.duplicateOf || allowUpdateDupes));
    if (!valid.length) {
      showToast('No eligible rows to import. Resolve validation errors or enable duplicate updates.', 'error');
      return;
    }
    setImporting(true);
    try {
      const resp = await saveVerifiedEmployees(
        offices[0]?.id || '',
        shifts[0]?.id || '',
        valid,
        allowUpdateDupes
      );
      showToast(
        `Imported ${resp.saved.length} employee(s). Skipped duplicates: ${resp.duplicates.length}. Failed: ${resp.failed.length}.`,
        resp.failed.length > 0 ? 'info' : 'success'
      );
      setImportModalOpen(false);
      setImportRows([]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bulk import failed.', 'error');
    } finally {
      setImporting(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const shiftMap = new Map(shifts.map((s) => [s.id, s.name]));
  const officeMap = new Map(offices.map((o) => [o.id, o.name]));

  return (
    <div className="space-y-5">
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.xlsx,.xls"
        onChange={(e) => void handleImportFile(e)}
        className="hidden"
      />

      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#17243A]">Employee Management</h1>
          <p className="mt-1 text-sm text-slate-600">
            Add, edit, soft-delete, restore, and verify employee pickup addresses with full address change history.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5 text-[#17243A]" />
            Import CSV/Excel
          </button>
          <button
            onClick={() => {
              const rows = buildExportRows();
              if (!rows.length) {
                showToast('No employees to export.', 'info');
                return;
              }
              exportRowsToCsv('smartcab_employees.csv', rows);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            onClick={() => exportRowsToExcel('smartcab_employees.xlsx', 'Employees', buildExportRows())}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export Excel
          </button>
          <button
            onClick={() => setView('address_verification')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
          >
            <MapPin className="h-3.5 w-3.5" />
            Address Verification
          </button>
          <button
            onClick={startNew}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#17243A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Add Employee
          </button>
        </div>
      </div>

      {/* KPI Dashboard Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        <button
          onClick={() => { setListTab('active'); setStatusFilter('all'); setGeoFilter('all'); setAssignedFilter('all'); }}
          className="rounded-lg border border-slate-200 bg-white p-3 text-left hover:bg-slate-50 cursor-pointer"
        >
          <div className="text-[11px] font-medium text-slate-500">Total</div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-[#17243A]">{kpis.total}</div>
        </button>
        <button
          onClick={() => { setListTab('active'); setStatusFilter('active'); }}
          className={`rounded-lg border p-3 text-left cursor-pointer ${statusFilter === 'active' ? 'border-emerald-600 bg-emerald-50/50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
        >
          <div className="text-[11px] font-medium text-slate-500">Active</div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-emerald-700">{kpis.active}</div>
        </button>
        <button
          onClick={() => { setListTab('active'); setStatusFilter('inactive'); }}
          className={`rounded-lg border p-3 text-left cursor-pointer ${statusFilter === 'inactive' ? 'border-slate-600 bg-slate-100' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
        >
          <div className="text-[11px] font-medium text-slate-500">Inactive</div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-slate-700">{kpis.inactive}</div>
        </button>
        <button
          onClick={() => { setListTab('active'); setGeoFilter('auto_verified'); }}
          className="rounded-lg border border-slate-200 bg-white p-3 text-left hover:bg-slate-50 cursor-pointer"
        >
          <div className="text-[11px] font-medium text-slate-500">Verified</div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-emerald-700">{kpis.verified}</div>
        </button>
        <button
          onClick={() => { setListTab('active'); setGeoFilter('needs_review'); }}
          className="rounded-lg border border-slate-200 bg-white p-3 text-left hover:bg-slate-50 cursor-pointer"
        >
          <div className="text-[11px] font-medium text-slate-500">Needs Verification</div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-amber-700">{kpis.needsVerification}</div>
        </button>
        <button
          onClick={() => { setListTab('active'); setAssignedFilter(assignedFilter === 'assigned' ? 'all' : 'assigned'); }}
          className={`rounded-lg border p-3 text-left cursor-pointer ${assignedFilter === 'assigned' ? 'border-[#17243A] bg-blue-50/50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
        >
          <div className="text-[11px] font-medium text-slate-500">Assigned</div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-[#17243A]">{kpis.assigned}</div>
        </button>
        <button
          onClick={() => { setListTab('active'); setAssignedFilter(assignedFilter === 'unassigned' ? 'all' : 'unassigned'); }}
          className={`rounded-lg border p-3 text-left cursor-pointer ${assignedFilter === 'unassigned' ? 'border-orange-500 bg-orange-50/50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
        >
          <div className="text-[11px] font-medium text-slate-500">Unassigned</div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-orange-700">{kpis.unassigned}</div>
        </button>
      </div>

      {/* Tabs: Active Directory vs Deleted (Restorable) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            onClick={() => setListTab('active')}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer ${
              listTab === 'active' ? 'bg-[#17243A] text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Directory ({employees.length})
          </button>
          <button
            onClick={() => setListTab('deleted')}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer ${
              listTab === 'deleted' ? 'bg-[#17243A] text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Deleted ({deletedEmployees.length})
          </button>
        </div>

        {listTab === 'active' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => void handleAuditCoordinates()}
              disabled={auditing || employees.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#17243A] hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              {auditing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />}
              Audit Coordinates
            </button>
            <button
              onClick={() => void handleVerifyAllAddresses()}
              disabled={batchRunning || employees.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#17243A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1E2F4A] disabled:opacity-50 cursor-pointer"
            >
              {batchRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              {batchRunning ? 'Verifying...' : 'Verify All Addresses'}
            </button>
          </div>
        )}
      </div>

      {/* Live Batch Progress Bar */}
      {batchProgress && (batchRunning || batchProgress.done > 0) && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-[#17243A]">
              {batchRunning
                ? `Verifying ${Math.min(batchProgress.done + 1, batchProgress.total)} of ${batchProgress.total}: ${batchProgress.currentName}`
                : `Last batch finished: ${batchProgress.done}/${batchProgress.total} processed`}
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-[11px] text-slate-700">
                Exact: {batchProgress.autoVerified} · Locality: {batchProgress.localityVerified} · Approx: {batchProgress.approximate} · Review: {batchProgress.needsReview} · Failed: {batchProgress.failed}
              </span>
              {batchRunning ? (
                <button
                  onClick={() => {
                    cancelBatchRef.current = true;
                  }}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 cursor-pointer"
                >
                  Stop
                </button>
              ) : (
                <button
                  onClick={() => setBatchProgress(null)}
                  className="text-slate-500 hover:text-slate-800 cursor-pointer"
                >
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

      {/* Duplicate Employee Detection Banner (read-only until user confirms delete) */}
      {listTab === 'active' && duplicateGroups.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-amber-950">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                {duplicateGroups.length} possible duplicate employee group{duplicateGroups.length === 1 ? '' : 's'} detected ({duplicateGroups.reduce((s, g) => s + g.members.length - 1, 0)} extra record{duplicateGroups.reduce((s, g) => s + g.members.length - 1, 0) === 1 ? '' : 's'}). No records are deleted automatically.
              </span>
            </div>
            <button
              onClick={() => setShowDuplicates((prev) => !prev)}
              className="rounded-md border border-amber-300 bg-white px-3 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
            >
              {showDuplicates ? 'Hide Duplicates' : 'Review Duplicates'}
            </button>
          </div>
          {showDuplicates && (
            <div className="mt-3 space-y-2.5 max-h-[280px] overflow-y-auto">
              {duplicateGroups.map((grp, gIdx) => (
                <div key={`${grp.label}-${gIdx}`} className="rounded-lg border border-amber-200 bg-white p-3">
                  <div className="font-semibold text-[#17243A] mb-1.5">
                    {grp.label} <span className="font-normal text-amber-700">· {grp.reason} ({grp.members.length} records)</span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {grp.members.map((m) => {
                      const st = resolveEmployeeVerificationStatus(m);
                      return (
                        <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                          <div className="min-w-0 flex-1">
                            <span className="font-medium text-slate-800">{m.name}</span>
                            <span className="ml-2 font-mono text-[10px] text-slate-400">{m.employeeCode}</span>
                            <span className="ml-2 text-[11px] text-slate-600">{m.address?.addressLine || m.locality || '-'}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${VERIFICATION_STATUS_STYLES[st]}`}>
                              {VERIFICATION_STATUS_LABELS[st]}
                            </span>
                            <span className="font-mono text-[10px] text-slate-500">{formatCoords(m.lat, m.lng)}</span>
                            <button
                              onClick={() => setDeleteTarget(m)}
                              className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" /> Delete Duplicate
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Search & Filters Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, phone, ID, address..."
              className="w-60 rounded-md border border-slate-300 pl-8 pr-3 py-2 text-xs focus:border-[#17243A] focus:outline-none"
            />
          </div>

          {listTab === 'active' && (
            <>
              <select
                value={officeFilter}
                onChange={(e) => setOfficeFilter(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="all">All Offices</option>
                {offices.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>

              <select
                value={shiftFilter}
                onChange={(e) => setShiftFilter(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="all">All Shifts</option>
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>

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

              <select
                value={sectorFilter}
                onChange={(e) => setSectorFilter(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="all">All Sectors</option>
                {sectors.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="all">All Status</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>

              <select
                value={geoFilter}
                onChange={(e) => setGeoFilter(e.target.value as 'all' | EmployeeVerificationStatus)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
              >
                <option value="all">All Verification</option>
                {(['auto_verified', 'locality_verified', 'manually_verified', 'approximate', 'needs_review', 'failed'] as EmployeeVerificationStatus[]).map((st) => (
                  <option key={st} value={st}>{VERIFICATION_STATUS_LABELS[st]}</option>
                ))}
              </select>
            </>
          )}
        </div>

        {listTab === 'active' && selectedIds.length > 0 && (
          <div className="flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs">
            <span className="font-semibold text-[#17243A]">{selectedIds.length} selected</span>
            <select
              value={bulkShiftId || shifts[0]?.id || ''}
              onChange={(e) => setBulkShiftId(e.target.value)}
              className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
            >
              {shifts.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <button
              onClick={async () => {
                const targetShift = bulkShiftId || shifts[0]?.id;
                if (!targetShift) return;
                try {
                  await bulkUpdateEmployeeShift(selectedIds, targetShift);
                  setSelectedIds([]);
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Bulk update failed.', 'error');
                }
              }}
              className="rounded bg-[#17243A] px-2 py-1 text-[11px] font-semibold text-white cursor-pointer"
            >
              Assign Shift
            </button>
            <span className="text-slate-300">|</span>
            <select
              value={bulkGender}
              onChange={(e) => setBulkGender(e.target.value as 'female' | 'male' | 'other' | '')}
              className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
            >
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
              <option value="">Unspecified</option>
            </select>
            <button
              onClick={async () => {
                try {
                  await bulkUpdateEmployeeGender(
                    selectedIds.map((id) => ({ id, gender: bulkGender, dropPriority: 'auto' }))
                  );
                  setSelectedIds([]);
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Bulk gender update failed.', 'error');
                }
              }}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
            >
              Set Gender
            </button>
          </div>
        )}
      </div>

      {/* Active Employee Data Table */}
      {listTab === 'active' ? (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="w-9 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={filtered.length > 0 && selectedIds.length === filtered.length}
                    onChange={(e) => setSelectedIds(e.target.checked ? filtered.map((x) => x.id) : [])}
                  />
                </th>
                <th className="py-3 pr-4 font-medium">Employee</th>
                <th className="py-3 pr-4 font-medium">Address / Sector</th>
                <th className="py-3 pr-4 font-medium">Shift / Assignment</th>
                <th className="py-3 pr-4 font-medium">Status</th>
                <th className="py-3 pr-4 font-medium">Verification</th>
                <th className="py-3 pr-4 font-medium">Coordinates</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((emp) => {
                const vStatus = resolveEmployeeVerificationStatus(emp);
                const rowIssues = auditIssues[emp.id] || [];
                const assignment = assignedMap.get(emp.id);
                return (
                  <tr key={emp.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(emp.id)}
                        onChange={() => toggleSelect(emp.id)}
                      />
                    </td>
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-[#17243A]">{emp.name}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {formatEmployeeIdDisplay(emp.employeeCode)}
                        {emp.address?.mobile ? ` · ${emp.address.mobile}` : ''}
                      </div>
                      {emp.department && (
                        <div className="text-[10px] text-slate-400">{emp.department}</div>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-slate-700 max-w-[250px]">
                      <div className="truncate">{emp.address?.addressLine || emp.locality || '-'}</div>
                      <div className="text-[11px] text-slate-500">
                        {[emp.address?.sector || emp.locality, emp.city, emp.address?.pinCode].filter(Boolean).join(', ')}
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-slate-700">
                      <div className="font-medium">{shiftMap.get(emp.shiftId) || '-'}</div>
                      <div className="text-[11px] text-slate-500">
                        {assignment ? (
                          <span className="font-semibold text-[#17243A]">{assignment.routeLabel} ({assignment.vehicleNumber})</span>
                        ) : (
                          'Unassigned'
                        )}
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                          emp.status === 'active'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-slate-200 bg-slate-100 text-slate-600'
                        }`}
                      >
                        {emp.status}
                      </span>
                    </td>
                    <td className="py-3 pr-4 max-w-[230px]">
                      <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold ${VERIFICATION_STATUS_STYLES[vStatus]}`}>
                        {isStrictVerifiedStatus(vStatus) ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <AlertTriangle className="h-3 w-3" />
                        )}
                        {VERIFICATION_STATUS_LABELS[vStatus]}
                      </span>
                      {emp.verificationReason && (
                        <div className="mt-1 text-[10px] text-slate-500 leading-snug line-clamp-2">{emp.verificationReason}</div>
                      )}
                      {rowIssues.map((iss, idx) => (
                        <div key={idx} className={`mt-1 text-[10px] font-medium ${iss.severity === 'error' ? 'text-red-600' : 'text-amber-700'}`}>
                          Audit: {iss.message}
                        </div>
                      ))}
                    </td>
                    <td className="py-3 pr-4 font-mono text-[11px] tabular-nums text-slate-600">
                      <div>{formatCoords(emp.lat, emp.lng)}</div>
                      {emp.geocodePrecision && emp.geocodePrecision !== 'unknown' && (
                        <div className="text-[10px] font-sans text-slate-400">{PRECISION_LABELS[emp.geocodePrecision]}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => setViewing(emp)}
                          title="View Details"
                          className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-[#17243A] cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => void openHistory(emp)}
                          title="Address Change History"
                          className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-[#17243A] cursor-pointer"
                        >
                          <History className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => openEditor(emp)}
                          className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-[#17243A] hover:bg-slate-50 cursor-pointer"
                        >
                          Edit / Address
                        </button>
                        <button
                          onClick={() => setDeleteTarget(emp)}
                          aria-label={`Delete ${emp.name}`}
                          title="Soft Delete (Restorable)"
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
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                    {employees.length === 0
                      ? 'No employees saved in this workspace yet. Click "Add Employee" or "Import CSV/Excel" to add employees.'
                      : 'No employees match your current filters.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        /* Deleted (Restorable) Table */
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 font-medium">Employee</th>
                <th className="py-3 pr-4 font-medium">Last Address</th>
                <th className="py-3 pr-4 font-medium">Deleted On</th>
                <th className="px-4 py-3 text-right font-medium">Restore</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDeleted.map((emp) => (
                <tr key={emp.id} className="bg-slate-50/40">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-700">{emp.name}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {formatEmployeeIdDisplay(emp.employeeCode)}
                      {emp.address?.mobile ? ` · ${emp.address.mobile}` : ''}
                    </div>
                  </td>
                  <td className="py-3 pr-4 text-slate-600">
                    {[emp.address?.addressLine, emp.city, emp.address?.pinCode].filter(Boolean).join(', ') || '-'}
                  </td>
                  <td className="py-3 pr-4 font-mono text-[11px] text-slate-500">
                    {emp.deletedAt ? new Date(emp.deletedAt).toLocaleString() : '-'}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => void handleRestore(emp.id)}
                      disabled={restoringId === emp.id}
                      className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {restoringId === emp.id ? 'Restoring...' : 'Restore'}
                    </button>
                  </td>
                </tr>
              ))}
              {filteredDeleted.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-slate-500">
                    No deleted employees. Soft-deleted employees can be restored here at any time.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Soft Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101A2B]/65 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-[#17243A]">Delete Employee?</h3>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              Move <span className="font-semibold text-[#17243A]">{deleteTarget.name}</span> ({deleteTarget.employeeCode}) to the <span className="font-semibold">Deleted</span> tab?
              They will be marked inactive and removed from any unlocked active cab routes automatically. You can restore them anytime from the Deleted tab.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="rounded-md border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={confirmDelete}
                disabled={deleting}
                className="rounded-md bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer disabled:opacity-60"
              >
                {deleting ? 'Deleting...' : 'Move to Deleted'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Employee Details Drawer/Modal */}
      {viewing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101A2B]/65 p-4">
          <div className="w-full max-w-2xl rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-[#17243A]">{viewing.name}</h2>
                <div className="font-mono text-xs text-slate-500">
                  {viewing.employeeCode} · {viewing.status.toUpperCase()}
                </div>
              </div>
              <button onClick={() => setViewing(null)} className="rounded p-1 text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
                <div className="font-semibold text-[#17243A]">Contact &amp; Role</div>
                <div>Mobile: {viewing.address?.mobile || '-'}</div>
                <div>Alt Mobile: {viewing.address?.alternateMobile || '-'}</div>
                <div>Email: {viewing.address?.email || '-'}</div>
                <div>Department: {viewing.department || '-'}</div>
                <div>Gender: {viewing.gender || '-'}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
                <div className="font-semibold text-[#17243A]">Transport &amp; Shift</div>
                <div>Office: {officeMap.get(viewing.officeId) || '-'}</div>
                <div>Shift: {shiftMap.get(viewing.shiftId) || '-'}</div>
                <div>Service: {viewing.serviceType}</div>
                <div>Pickup Time: {viewing.pickupTime || 'Auto (by route)'}</div>
                <div>Drop Time: {viewing.dropTime || 'Auto (by route)'}</div>
                <div>Assigned Cab: {assignedMap.get(viewing.id)?.routeLabel || 'Unassigned'}</div>
              </div>
              <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1">
                <div className="font-semibold text-[#17243A]">Pickup Address &amp; Verification</div>
                <div>
                  {[
                    viewing.address?.houseNumber,
                    viewing.address?.buildingName,
                    viewing.address?.street,
                    viewing.address?.addressLine,
                    viewing.address?.sector || viewing.locality,
                    viewing.city,
                    viewing.address?.state,
                    viewing.address?.pinCode,
                  ]
                    .filter(Boolean)
                    .join(', ') || '-'}
                </div>
                <div className="font-mono text-[11px] text-slate-600">Coords: {formatCoords(viewing.lat, viewing.lng)}</div>
                <div>
                  Status: <span className="font-semibold">{VERIFICATION_STATUS_LABELS[resolveEmployeeVerificationStatus(viewing)]}</span>
                </div>
                {viewing.verificationReason && <div className="text-slate-600">Reason: {viewing.verificationReason}</div>}
                {viewing.specialInstructions && (
                  <div className="text-slate-700 pt-1">
                    <span className="font-semibold">Notes:</span> {viewing.specialInstructions}
                  </div>
                )}
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => {
                  const target = viewing;
                  setViewing(null);
                  void openHistory(target);
                }}
                className="rounded-md border border-slate-300 px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
              >
                Address History
              </button>
              <button
                onClick={() => {
                  const target = viewing;
                  setViewing(null);
                  openEditor(target);
                }}
                className="rounded-md bg-[#17243A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E2F4A] cursor-pointer"
              >
                Edit Employee
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Address Change History Modal */}
      {historyTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101A2B]/65 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-base font-bold text-[#17243A]">Address Change History</h2>
                <p className="text-xs text-slate-500">
                  {historyTarget.name} ({historyTarget.employeeCode})
                </p>
              </div>
              <button onClick={() => setHistoryTarget(null)} className="rounded p-1 text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4">
              {historyLoading ? (
                <div className="flex items-center justify-center py-8 text-xs text-slate-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading history...
                </div>
              ) : historyRows.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500">
                  No prior address changes recorded yet. Previous addresses are automatically archived whenever an address is edited.
                </div>
              ) : (
                <div className="space-y-3">
                  {historyRows.map((h) => (
                    <div key={h.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#17243A]">Changed {new Date(h.changedAt).toLocaleString()}</span>
                        <span className="text-[11px] text-slate-500">by {h.changedBy || 'admin'}</span>
                      </div>
                      <div className="text-slate-700">
                        <span className="font-medium">Previous Address:</span>{' '}
                        {[h.oldAddress, h.oldCity, h.oldPinCode].filter(Boolean).join(', ') || '-'}
                      </div>
                      <div className="text-slate-700">
                        <span className="font-medium">Updated Address:</span>{' '}
                        {[h.newAddress, h.newCity, h.newPinCode].filter(Boolean).join(', ') || '-'}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        Previous Status: {h.oldVerificationStatus || 'unknown'} · Coords: {formatCoords(h.oldLat, h.oldLng)}
                      </div>
                      {h.reason && <div className="text-[11px] text-slate-500">{h.reason}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Bulk CSV/Excel Import Preview Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101A2B]/65 p-4">
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-bold text-[#17243A]">Preview CSV / Excel Import</h2>
                <p className="text-xs text-slate-500">
                  {importFileName} · {importRows.length} rows detected. Duplicates are skipped unless you opt in to update existing records.
                </p>
              </div>
              <button onClick={() => setImportModalOpen(false)} className="rounded p-1 text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <label className="mt-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <input
                type="checkbox"
                checked={allowUpdateDupes}
                onChange={(e) => setAllowUpdateDupes(e.target.checked)}
              />
              Allow updating existing active employees matched by Employee ID or phone (never silently overwrites otherwise).
            </label>

            <div className="mt-4 max-h-80 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-medium">ID</th>
                    <th className="px-3 py-2 font-medium">Name</th>
                    <th className="px-3 py-2 font-medium">Phone</th>
                    <th className="px-3 py-2 font-medium">Address</th>
                    <th className="px-3 py-2 font-medium">Check</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {importRows.map((r) => (
                    <tr key={r.tempId}>
                      <td className="px-3 py-2 font-mono">{r.employeeCode || 'Auto'}</td>
                      <td className="px-3 py-2 font-semibold text-[#17243A]">{r.name || '-'}</td>
                      <td className="px-3 py-2 font-mono">{r.phone || '-'}</td>
                      <td className="px-3 py-2 max-w-[260px] truncate">{[r.addressLine, r.city, r.pinCode].filter(Boolean).join(', ')}</td>
                      <td className="px-3 py-2">
                        {r.validationError ? (
                          <span className="font-semibold text-red-700">{r.validationError}</span>
                        ) : r.duplicateDeleted ? (
                          <span className="font-semibold text-amber-700">Matches deleted ({r.duplicateOf}) — restore instead</span>
                        ) : r.duplicateOf ? (
                          <span className="font-semibold text-amber-700">
                            Duplicate ({r.duplicateOf}) — {allowUpdateDupes ? 'Will update' : 'Will skip'}
                          </span>
                        ) : (
                          <span className="font-semibold text-emerald-700">Ready</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setImportModalOpen(false)}
                className="rounded-md border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => void confirmImport()}
                disabled={importing}
                className="rounded-md bg-[#17243A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E2F4A] disabled:opacity-60 cursor-pointer"
              >
                {importing ? 'Importing...' : 'Confirm Import'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit + Extended Fields + Strict Location Verification & Confirmed Manual Pin Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101A2B]/65 p-4">
          <div className="max-h-[94vh] w-full max-w-6xl overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-[#17243A]">
                    {employees.some((x) => x.id === editing.id) ? 'Edit Employee & Address' : 'Add Employee'}
                  </h2>
                  <span className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold ${VERIFICATION_STATUS_STYLES[resolveEmployeeVerificationStatus(editing)]}`}>
                    {VERIFICATION_STATUS_LABELS[resolveEmployeeVerificationStatus(editing)]}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Editing an employee address automatically archives the previous address and requires re-verification before routing.
                </p>
              </div>
              <button
                onClick={() => setEditing(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {formError}
              </div>
            )}

            <form onSubmit={saveForm} className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-6">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Employee ID (Optional)</label>
                    <input
                      value={isAutoEmployeeCode(editing.employeeCode) ? '' : editing.employeeCode}
                      onChange={(e) => setEditing({ ...editing, employeeCode: e.target.value })}
                      placeholder="Optional — leave blank if unassigned"
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Full Name *</label>
                    <input
                      required
                      value={editing.name}
                      onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700">Mobile</label>
                    <input
                      value={editing.address?.mobile || ''}
                      onChange={(e) => updateAddressField({ mobile: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700">Alt Mobile</label>
                    <input
                      value={editing.address?.alternateMobile || ''}
                      onChange={(e) => updateAddressField({ alternateMobile: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700">Email</label>
                    <input
                      type="email"
                      value={editing.address?.email || ''}
                      onChange={(e) => updateAddressField({ email: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700">Department</label>
                    <input
                      value={editing.department || ''}
                      onChange={(e) => setEditing({ ...editing, department: e.target.value })}
                      placeholder="Operations, IT..."
                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700">Gender</label>
                    <select
                      value={editing.gender || ''}
                      onChange={(e) => setEditing({ ...editing, gender: e.target.value as EmployeeFull['gender'] })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="">Not specified</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700">Drop Priority</label>
                    <select
                      value={editing.dropPriority || 'auto'}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          dropPriority: e.target.value as NonNullable<EmployeeFull['dropPriority']>,
                        })
                      }
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="auto">Auto (from Gender)</option>
                      <option value="female_first">Female-First</option>
                      <option value="male_last">Male-Last</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700">Status</label>
                    <select
                      value={editing.status}
                      onChange={(e) => setEditing({ ...editing, status: e.target.value as 'active' | 'inactive' })}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Complete Pickup Address (Search or Paste)
                  </label>
                  <AddressAutocomplete
                    value={editing.address?.addressLine || ''}
                    expectedCity={editing.city}
                    expectedState={editing.address?.state}
                    onChange={(val) => updateAddressField({ addressLine: val })}
                    onSelect={(s) => applyCandidateToEditing(s)}
                    placeholder="House / Society / Building / Sector / Locality / City..."
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <input
                    placeholder="House / Flat No."
                    value={editing.address?.houseNumber || ''}
                    onChange={(e) => updateAddressField({ houseNumber: e.target.value })}
                    className="rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  />
                  <input
                    placeholder="Building / Society"
                    value={editing.address?.buildingName || ''}
                    onChange={(e) => updateAddressField({ buildingName: e.target.value })}
                    className="rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  />
                  <input
                    placeholder="Street / Road"
                    value={editing.address?.street || ''}
                    onChange={(e) => updateAddressField({ street: e.target.value })}
                    className="rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  />
                  <input
                    placeholder="Sector / Block"
                    value={editing.address?.sector || ''}
                    onChange={(e) => updateAddressField({ sector: e.target.value })}
                    className="rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <input
                    placeholder="Locality"
                    value={editing.locality || ''}
                    onChange={(e) => setEditing({ ...editing, locality: e.target.value })}
                    className="rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  />
                  <input
                    placeholder="City"
                    value={editing.city}
                    onChange={(e) => setEditing({ ...editing, city: e.target.value })}
                    className="rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  />
                  <input
                    placeholder="State"
                    value={editing.address?.state || ''}
                    onChange={(e) => updateAddressField({ state: e.target.value })}
                    className="rounded-md border border-slate-300 px-2.5 py-2 text-xs"
                  />
                  <input
                    placeholder="6-digit PIN"
                    value={editing.address?.pinCode || ''}
                    onChange={(e) => updateAddressField({ pinCode: e.target.value })}
                    className="rounded-md border border-slate-300 px-2.5 py-2 text-xs font-mono"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <select
                    value={editing.officeId}
                    onChange={(e) => setEditing({ ...editing, officeId: e.target.value })}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    {offices.map((o) => (
                      <option key={o.id} value={o.id}>{o.name}</option>
                    ))}
                  </select>
                  <select
                    value={editing.shiftId}
                    onChange={(e) => setEditing({ ...editing, shiftId: e.target.value })}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    {shifts.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                  <select
                    value={editing.serviceType}
                    onChange={(e) => setEditing({ ...editing, serviceType: e.target.value as EmployeeFull['serviceType'] })}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="both">Pickup &amp; Drop</option>
                    <option value="pickup">Pickup Only</option>
                    <option value="drop">Drop Only</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700">Preferred Pickup Time</label>
                    <input
                      type="time"
                      value={editing.pickupTime || ''}
                      onChange={(e) => setEditing({ ...editing, pickupTime: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700">Preferred Drop Time</label>
                    <input
                      type="time"
                      value={editing.dropTime || ''}
                      onChange={(e) => setEditing({ ...editing, dropTime: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label className="block text-[11px] font-medium text-slate-700">Special Instructions</label>
                    <input
                      value={editing.specialInstructions || ''}
                      onChange={(e) => setEditing({ ...editing, specialInstructions: e.target.value })}
                      placeholder="Gate #, landmark..."
                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>

                {candidates.length > 1 && (
                  <div className="space-y-1 rounded-md border border-slate-200 bg-slate-50 p-2.5">
                    <div className="text-[11px] font-semibold text-[#17243A]">Select matching address candidate:</div>
                    <div className="max-h-32 space-y-1 overflow-y-auto">
                      {candidates.map((c, idx) => (
                        <button
                          key={`${c.lat}-${c.lng}-${idx}`}
                          type="button"
                          onClick={() => applyCandidateToEditing(c)}
                          className="flex w-full items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2.5 py-1.5 text-left text-[11px] hover:border-[#17243A] hover:bg-blue-50 cursor-pointer"
                        >
                          <span className="truncate">{c.displayName}</span>
                          <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${VERIFICATION_STATUS_STYLES[c.strictStatus || 'needs_review']}`}>
                            {VERIFICATION_STATUS_LABELS[c.strictStatus || 'needs_review']}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-end gap-2 pt-1">
                  <div className="flex-1">
                    <label className="block text-[11px] text-slate-500">Latitude</label>
                    <input
                      type="number"
                      step="any"
                      value={editing.lat ?? ''}
                      onChange={(e) => setEditing({ ...editing, lat: e.target.value ? Number(e.target.value) : undefined })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div className="flex-1">
                    <label className="block text-[11px] text-slate-500">Longitude</label>
                    <input
                      type="number"
                      step="any"
                      value={editing.lng ?? ''}
                      onChange={(e) => setEditing({ ...editing, lng: e.target.value ? Number(e.target.value) : undefined })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleVerifySingle()}
                    disabled={verifyingOne}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#F59E0B] px-3 py-2 text-xs font-bold text-[#17243A] hover:bg-[#D97706] hover:text-white cursor-pointer disabled:opacity-60"
                  >
                    {verifyingOne ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MapPin className="h-3.5 w-3.5" />}
                    {verifyingOne ? 'Verifying...' : 'Verify Address'}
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
                    disabled={saving}
                    className="rounded-md bg-[#17243A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] cursor-pointer disabled:opacity-60"
                  >
                    {saving ? 'Saving...' : 'Save Employee'}
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6 space-y-2.5">
                <div className="text-[11px] font-medium text-slate-600">
                  Click anywhere on the map to adjust the pickup pin. Explicit confirmation is required before saving as Manually Verified.
                </div>
                <RouteMap
                  office={offices.find((o) => o.id === editing.officeId)}
                  pickMode
                  heightClass="h-[420px]"
                  pickedCoords={
                    pendingManualPin
                      ? { lat: pendingManualPin.lat, lng: pendingManualPin.lng }
                      : typeof editing.lat === 'number' && typeof editing.lng === 'number'
                      ? { lat: editing.lat, lng: editing.lng }
                      : null
                  }
                  onPickLocation={(coords) => void handlePickMapPin(coords)}
                />
                {pendingManualPin && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs space-y-2">
                    <div className="font-semibold text-[#17243A]">
                      Confirm Manual Pickup Pin ({pendingManualPin.lat.toFixed(6)}, {pendingManualPin.lng.toFixed(6)})
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {reverseLoading
                        ? 'Checking nearest street/locality...'
                        : pendingManualPin.reverseLabel || 'Exact coordinates selected on map.'}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={confirmManualPin}
                        className="rounded-md bg-[#17243A] px-3 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                      >
                        Confirm Manual Pin (Manually Verified)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingManualPin(null)}
                        className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer"
                      >
                        Discard
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
