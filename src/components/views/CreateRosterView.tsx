import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Building2,
  Car,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  GripVertical,
  Loader2,
  Lock,
  MapPin,
  Plus,
  Printer,
  RotateCcw,
  Route as RouteIcon,
  Search,
  ShieldCheck,
  Trash2,
  Undo2,
  UploadCloud,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { apiFetch } from '../../lib/apiClient.ts';
import {
  extractAddressLocation,
  getOriginalEmployeeAddress,
  resolveEmployeeDropPriority,
  resolveStopDropPriority,
} from '../../lib/addressRouting.ts';
import { RouteSortingPanel } from '../RouteSortingPanel.tsx';
import { formatTime12Hour } from '../../lib/i18n.ts';
import { isStrictVerifiedStatus, resolveEmployeeVerificationStatus } from '../../lib/locationStatus.ts';
import { CAB_TYPES, getKolkataTodayDate } from '../../lib/optimizer.ts';
import {
  buildAllocationReportRows,
  buildEmployeeReportRows,
  buildRosterExportRows,
  downloadSampleEmployeeTemplate,
  exportCabWiseRosterPdf,
  exportDriverRouteSheetPdf,
  exportRowsToCsv,
  exportRowsToExcel,
  getCabSeatBadge,
  getRouteModeLabel,
  getSequenceMethodLabel,
} from '../../lib/exports.ts';
import type { CabCategoryName, CabSelectionMode, EmployeeDropPriorityOverride, EmployeeFull, Roster, RouteSortMode } from '../../lib/types.ts';
import { RouteMap } from '../RouteMap.tsx';

type WizardStep = 1 | 2 | 3 | 4 | 5;
type InputTab = 'image' | 'spreadsheet' | 'manual';

const STEPS: { num: WizardStep; title: string; subtitle: string }[] = [
  { num: 1, title: 'Select Employees', subtitle: 'Pick staff from directory' },
  { num: 2, title: 'Shift & Date', subtitle: 'Date, shift, office & cab size' },
  { num: 3, title: 'Generate Roster', subtitle: 'Instant address-based grouping' },
  { num: 4, title: 'Review & Edit', subtitle: 'Drag, swap, reorder & undo' },
  { num: 5, title: 'Save & Export', subtitle: 'Approve, lock & download' },
];

function getModeBadgeClasses(mode?: string): string {
  if (mode === 'gps') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (mode === 'hybrid') return 'border-blue-200 bg-blue-50 text-blue-700';
  if (mode === 'manual') return 'border-indigo-200 bg-indigo-50 text-indigo-700';
  return 'border-amber-200 bg-amber-50 text-amber-800';
}

export const CreateRosterView: React.FC<{ initialInputTab?: InputTab }> = ({ initialInputTab }) => {
  const {
    activeCompany,
    activeCompanyId,
    offices,
    shifts,
    employees,
    vehicles,
    rosters,
    hydratePersistedRoster,
    updateRosterStatus,
    moveEmployeeBetweenCabs,
    removeEmployeeFromRoute,
    addEmployeeToRoute,
    deleteRouteFromRoster,
    reorderStopInRoute,
    moveStopToPositionInRoute,
    restoreOptimizedOrder,
    recalculateRouteSequence,
    changeRouteCapacity,
    overrideCabTypeInRoster,
    replaceVehicleInRoster,
    applyRosterSnapshot,
    upsertEmployee,
    bulkAddEmployees,
    bulkUpdateEmployeeShift,
    bulkUpdateEmployeeGender,
    updateStopDropPriority,
    sortRosterRoutes,
    setActiveRosterId,
    setView,
    showToast,
  } = useApp();

  const [step, setStep] = useState<WizardStep>(1);

  // Step 1 — Employee Selection
  const activeEmployees = useMemo(() => employees.filter((e) => e.status === 'active'), [employees]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const selectionInitializedRef = useRef(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [shiftFilter, setShiftFilter] = useState<string>('all');
  const [cityFilter, setCityFilter] = useState<string>('all');
  const [serviceFilter, setServiceFilter] = useState<'all' | 'pickup' | 'drop' | 'both'>('all');
  const [genderFilter, setGenderFilter] = useState<'all' | 'female' | 'male' | 'unspecified'>('all');

  // Optional Add / Import Drawer
  const [showImportDrawer, setShowImportDrawer] = useState(Boolean(initialInputTab === 'manual' || initialInputTab === 'spreadsheet'));
  const [drawerTab, setDrawerTab] = useState<'add' | 'import'>(initialInputTab === 'spreadsheet' ? 'import' : 'add');
  const [newEmpName, setNewEmpName] = useState('');
  const [newEmpCode, setNewEmpCode] = useState('');
  const [newEmpPhone, setNewEmpPhone] = useState('');
  const [newEmpAddress, setNewEmpAddress] = useState('');
  const [newEmpCity, setNewEmpCity] = useState('Mohali');
  const [newEmpService, setNewEmpService] = useState<'pickup' | 'drop' | 'both'>('pickup');
  const [addingEmp, setAddingEmp] = useState(false);
  const [importingFile, setImportingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Step 2 — Shift & Date Configuration
  const [officeId, setOfficeId] = useState<string>(offices[0]?.id || '');
  const [shiftId, setShiftId] = useState<string>(shifts[1]?.id || shifts[0]?.id || '');
  const [rosterDate, setRosterDate] = useState<string>(getKolkataTodayDate());
  const [tripType, setTripType] = useState<'pickup' | 'drop'>('pickup');
  const [cabSelectionMode, setCabSelectionMode] = useState<CabSelectionMode>(
    activeCompany?.settings?.defaultCabPreference ?? 'auto'
  );
  const [strictShiftCheck, setStrictShiftCheck] = useState<boolean>(true);
  const [femaleFirstPolicy, setFemaleFirstPolicy] = useState<boolean>(
    activeCompany?.settings?.femaleFirstDropPolicy ?? true
  );
  const preferredMaxGroupSize = cabSelectionMode === '4-seater' ? 4 : 6;

  // Step 3 — Generation options
  const [useGpsWhenAvailable, setUseGpsWhenAvailable] = useState<boolean>(true);
  const [generating, setGenerating] = useState<boolean>(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [genSummary, setGenSummary] = useState<{
    totalProcessed: number;
    assignedCount: number;
    unassignedCount: number;
    totalRoutes: number;
    cabSelectionMode?: CabSelectionMode;
    routingMode: string;
    gpsEmployeeCount: number;
    addressEstimateCount: number;
    osrmEnrichedRoutes: number;
  } | null>(null);

  // Step 4 — Review & Edit state (active generated roster ID synced with AppContext!)
  const [generatedRosterId, setGeneratedRosterId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<Roster[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<{ employeeId: string; fromRouteId: string } | null>(null);
  const [dropTargetRouteId, setDropTargetRouteId] = useState<string | null>(null);
  const [dropTargetStopKey, setDropTargetStopKey] = useState<string | null>(null);
  const [addEmpPick, setAddEmpPick] = useState<Record<string, string>>({});
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [recalcRouteId, setRecalcRouteId] = useState<string | null>(null);
  const [splitConfirm, setSplitConfirm] = useState<{
    routeId: string;
    newSeats: 4 | 6;
    message: string;
    proposedSplitSizes: number[];
  } | null>(null);
  const [changingCapRouteId, setChangingCapRouteId] = useState<string | null>(null);
  const [sortBusyMode, setSortBusyMode] = useState<string | null>(null);
  const [sortOverwriteConfirm, setSortOverwriteConfirm] = useState<{
    mode: Exclude<RouteSortMode, 'manual'>;
    routeId?: string;
    message: string;
    manualRouteNames: string[];
  } | null>(null);

  // Sync default office/shift when loaded
  useEffect(() => {
    if (!officeId && offices[0]?.id) setOfficeId(offices[0].id);
  }, [officeId, offices]);
  useEffect(() => {
    if (!shiftId && shifts.length > 0) {
      // Prefer Shift 2 if it holds more employees, else first shift
      const byCount = [...shifts].sort(
        (a, b) =>
          activeEmployees.filter((e) => e.shiftId === b.id).length -
          activeEmployees.filter((e) => e.shiftId === a.id).length
      );
      setShiftId(byCount[0].id);
    }
  }, [shiftId, shifts, activeEmployees]);

  // Auto-select all active employees once loaded from database
  useEffect(() => {
    if (!selectionInitializedRef.current && activeEmployees.length > 0) {
      setSelectedIds(new Set(activeEmployees.map((e) => e.id)));
      selectionInitializedRef.current = true;
    }
  }, [activeEmployees]);

  const activeRoster = useMemo(() => {
    if (!generatedRosterId) return null;
    return rosters.find((r) => r.id === generatedRosterId) || null;
  }, [rosters, generatedRosterId]);

  const selectedOffice = offices.find((o) => o.id === officeId) || offices[0];
  const selectedShift = shifts.find((s) => s.id === shiftId) || shifts[0];

  const cityOptions = useMemo(() => {
    const set = new Set<string>();
    for (const e of activeEmployees) {
      const c = (e.city || '').trim();
      if (c) set.add(c);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeEmployees]);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeEmployees.filter((e) => {
      if (shiftFilter === 'unassigned' && e.shiftId) return false;
      if (shiftFilter !== 'all' && shiftFilter !== 'unassigned' && e.shiftId !== shiftFilter) return false;
      if (cityFilter !== 'all' && (e.city || '').trim().toLowerCase() !== cityFilter.toLowerCase()) return false;
      if (serviceFilter !== 'all' && e.serviceType !== serviceFilter) return false;
      if (genderFilter !== 'all') {
        const dp = resolveEmployeeDropPriority(e);
        if (genderFilter === 'female' && dp !== 'female_first') return false;
        if (genderFilter === 'male' && dp !== 'male_last') return false;
        if (genderFilter === 'unspecified' && dp !== 'unspecified') return false;
      }
      if (q) {
        const hay = `${e.name} ${e.employeeCode} ${e.address?.addressLine || ''} ${e.locality || ''} ${e.city || ''} ${e.address?.mobile || ''}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [activeEmployees, searchQuery, shiftFilter, cityFilter, serviceFilter, genderFilter]);

  const selectedEmployees = useMemo(
    () => activeEmployees.filter((e) => selectedIds.has(e.id)),
    [activeEmployees, selectedIds]
  );

  const readinessPreview = useMemo(() => {
    let exactGps = 0;
    let addrEstimate = 0;
    let missingAddr = 0;
    let missingShift = 0;
    let missingGender = 0;
    let femaleCount = 0;
    let maleCount = 0;
    for (const e of selectedEmployees) {
      const parsed = extractAddressLocation(e);
      if (parsed.matchBasis === 'insufficient_address') missingAddr += 1;
      else if (parsed.hasExactGps) exactGps += 1;
      else addrEstimate += 1;
      if (!e.shiftId) missingShift += 1;
      const dp = resolveEmployeeDropPriority(e);
      if (dp === 'female_first') femaleCount += 1;
      else if (dp === 'male_last') maleCount += 1;
      else missingGender += 1;
    }
    return { exactGps, addrEstimate, missingAddr, missingShift, missingGender, femaleCount, maleCount };
  }, [selectedEmployees]);

  const toggleEmployee = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const e of filteredEmployees) next.add(e.id);
      return next;
    });
  };

  const clearAllSelection = () => {
    setSelectedIds(new Set());
  };

  const handleAssignMissingShiftInline = async (empId: string, newShiftId: string) => {
    if (!newShiftId) return;
    await bulkUpdateEmployeeShift([empId], newShiftId);
  };

  const handleQuickAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmpName.trim() || !newEmpAddress.trim()) {
      showToast('Enter employee name and residential address.', 'error');
      return;
    }
    setAddingEmp(true);
    try {
      const newEmpId = `emp-${Date.now()}`;
      const payload: EmployeeFull = {
        id: newEmpId,
        companyId: activeCompanyId,
        employeeCode: newEmpCode.trim() || `AUTO-${Date.now().toString().slice(-4)}`,
        name: newEmpName.trim(),
        officeId: selectedOffice?.id || offices[0]?.id || '',
        shiftId: selectedShift?.id || shifts[0]?.id || '',
        serviceType: newEmpService,
        status: 'active',
        city: newEmpCity.trim() || 'Mohali',
        locality: newEmpAddress.trim(),
        geocodeStatus: 'pending',
        verificationStatus: 'needs_review',
        address: {
          employeeId: newEmpId,
          companyId: activeCompanyId,
          mobile: newEmpPhone.trim(),
          email: '',
          addressLine: newEmpAddress.trim(),
          city: newEmpCity.trim() || 'Mohali',
          state: 'Punjab',
          pinCode: '',
        },
      };
      const res = await upsertEmployee(payload);
      if (res.ok) {
        setSelectedIds((prev) => new Set(prev).add(res.employee.id));
        setNewEmpName('');
        setNewEmpCode('');
        setNewEmpPhone('');
        setNewEmpAddress('');
      }
    } finally {
      setAddingEmp(false);
    }
  };

  const handleSpreadsheetImport = async (file: File) => {
    setImportingFile(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
      if (!rows.length) {
        showToast('No employee rows found in spreadsheet.', 'error');
        return;
      }
      const mapped: EmployeeFull[] = rows
        .map((row, idx): EmployeeFull | null => {
          const get = (keys: string[]) => {
            for (const k of Object.keys(row)) {
              const norm = k.toLowerCase().replace(/[^a-z0-9]/g, '');
              if (keys.some((t) => norm.includes(t))) return String(row[k] ?? '').trim();
            }
            return '';
          };
          const name = get(['employeename', 'fullname', 'name']);
          const addressLine = get(['address', 'pickupaddress', 'location', 'locality']);
          if (!name) return null;
          const city = get(['city']) || 'Mohali';
          const svcRaw = get(['service', 'pickupordrop', 'trip']).toLowerCase();
          const serviceType: 'pickup' | 'drop' | 'both' = svcRaw.includes('drop') && !svcRaw.includes('both')
            ? 'drop'
            : svcRaw.includes('both')
            ? 'both'
            : 'pickup';
          const impId = `imp-${Date.now()}-${idx}`;
          return {
            id: impId,
            companyId: activeCompanyId,
            employeeCode: get(['employeeid', 'empid', 'code']) || `AUTO-${Date.now().toString().slice(-3)}${idx}`,
            name,
            officeId: selectedOffice?.id || offices[0]?.id || '',
            shiftId: selectedShift?.id || shifts[0]?.id || '',
            serviceType,
            status: 'active',
            city,
            locality: addressLine || city,
            geocodeStatus: 'pending',
            verificationStatus: 'needs_review',
            address: {
              employeeId: impId,
              companyId: activeCompanyId,
              mobile: get(['mobile', 'phone', 'contact']),
              email: get(['email']),
              addressLine: addressLine || city,
              city,
              state: get(['state']) || 'Punjab',
              pinCode: get(['pin', 'postal', 'zip']),
            },
          };
        })
        .filter((x): x is EmployeeFull => x !== null);

      if (!mapped.length) {
        showToast('Could not detect Employee Name column. Download the sample template for column names.', 'error');
        return;
      }
      const res = await bulkAddEmployees(mapped);
      if (res.savedIds.length > 0) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (const id of res.savedIds) next.add(id);
          return next;
        });
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to read Excel/CSV file.', 'error');
    } finally {
      setImportingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleGenerateRoster = async () => {
    if (!activeCompanyId) return;
    if (selectedIds.size === 0) {
      setGenError('Select at least one employee in Step 1 before generating a roster.');
      return;
    }
    if (!selectedShift) {
      setGenError('Configure at least one shift before generating a roster.');
      return;
    }
    setGenerating(true);
    setGenError(null);
    try {
      const resp = await apiFetch('/api/rosters/generate-from-addresses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-company-id': activeCompanyId },
        body: JSON.stringify({
          companyId: activeCompanyId,
          officeId: selectedOffice?.id || '',
          shiftId: selectedShift.id,
          rosterDate,
          tripType,
          employeeIds: Array.from(selectedIds),
          cabSelectionMode,
          preferredMaxGroupSize,
          strictShiftCheck,
          useGpsWhenAvailable,
          femaleFirstPolicy,
          saveDraft: true,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data.error || `Failed to generate roster (HTTP ${resp.status}).`);
      }
      const savedRoster: Roster = data.roster;
      hydratePersistedRoster(savedRoster);
      setGeneratedRosterId(savedRoster.id);
      setActiveRosterId(savedRoster.id);
      setSelectedRouteId(savedRoster.routes[0]?.id || null);
      setUndoStack([]);
      setGenSummary(data.summary || null);
      setStep(4);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate roster.';
      setGenError(msg);
      showToast(msg, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const pushUndoSnapshot = () => {
    if (!activeRoster) return;
    const clone: Roster = JSON.parse(JSON.stringify(activeRoster));
    setUndoStack((prev) => [clone, ...prev].slice(0, 20));
  };

  const handleUndo = () => {
    const [latest, ...rest] = undoStack;
    if (!latest) return;
    applyRosterSnapshot(latest);
    setUndoStack(rest);
  };

  const handleStatusChange = async (status: Roster['status']) => {
    if (!activeRoster || updatingStatus) return;
    setUpdatingStatus(true);
    try {
      await updateRosterStatus(activeRoster.id, status);
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleCapacitySwitch = async (routeId: string, newSeats: 4 | 6, autoSplit = false) => {
    if (!activeRoster || changingCapRouteId) return;
    setChangingCapRouteId(routeId);
    try {
      pushUndoSnapshot();
      const res = await changeRouteCapacity(activeRoster.id, routeId, newSeats, autoSplit);
      if (res.requiresSplitConfirmation) {
        setSplitConfirm({
          routeId,
          newSeats,
          message: res.message || `Switching to ${newSeats}-Seater requires splitting this route.`,
          proposedSplitSizes: res.proposedSplitSizes || [],
        });
      } else {
        setSplitConfirm(null);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not change route capacity.', 'error');
    } finally {
      setChangingCapRouteId(null);
    }
  };

  const handleRecalculate = async (routeId?: string, force = false) => {
    if (!activeRoster || recalcRouteId) return;
    setRecalcRouteId(routeId || '__all__');
    try {
      pushUndoSnapshot();
      await recalculateRouteSequence(activeRoster.id, routeId, force);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Recalculate failed.', 'error');
    } finally {
      setRecalcRouteId(null);
    }
  };

  const handleSortRoutes = async (
    mode: Exclude<RouteSortMode, 'manual'>,
    routeId?: string,
    force = false
  ) => {
    if (!activeRoster || sortBusyMode) return;
    setSortBusyMode(mode);
    try {
      if (!force) pushUndoSnapshot();
      const res = await sortRosterRoutes(activeRoster.id, mode, routeId, force);
      if (res.requiresConfirmOverwrite) {
        setSortOverwriteConfirm({
          mode,
          routeId,
          message: res.message || 'Some routes have manual stop edits. Re-sorting will overwrite them.',
          manualRouteNames: res.manualRouteNames || [],
        });
      } else {
        setSortOverwriteConfirm(null);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sorting failed.', 'error');
    } finally {
      setSortBusyMode(null);
    }
  };

  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const gpsRouteCount = useMemo(
    () =>
      activeRoster
        ? activeRoster.routes.filter(
            (rt) => rt.geometrySource === 'osrm' && rt.geometry.length >= 2
          ).length
        : 0,
    [activeRoster]
  );

  const openRoutesForAssign = useMemo(
    () => (activeRoster ? activeRoster.routes.filter((rt) => rt.stops.length < rt.capacity) : []),
    [activeRoster]
  );

  const totalSeatsInRoster = useMemo(
    () => (activeRoster ? activeRoster.routes.reduce((s, rt) => s + rt.capacity, 0) : 0),
    [activeRoster]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#17243A]">Create Cab Roster</h1>
          <p className="mt-1 text-sm text-slate-600">
            Generate a complete, editable cab roster directly from employee residential addresses — address verification is optional.
          </p>
        </div>
        <button
          onClick={() => setView('map')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
        >
          <RouteIcon className="h-3.5 w-3.5 text-[#17243A]" />
          Open Saved Rosters ({rosters.length})
        </button>
      </div>

      {/* 5-Step Progress Bar */}
      <nav aria-label="Roster creation steps" className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {STEPS.map((s) => {
          const isActive = step === s.num;
          const isDone = s.num < step || (s.num === 4 && Boolean(activeRoster)) || (s.num === 5 && Boolean(activeRoster && activeRoster.status !== 'draft'));
          const disabled = (s.num === 4 || s.num === 5) && !activeRoster;
          return (
            <button
              key={s.num}
              disabled={disabled}
              onClick={() => setStep(s.num)}
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors ${
                isActive
                  ? 'border-[#17243A] bg-blue-50/70'
                  : disabled
                  ? 'border-slate-200 bg-slate-50 opacity-55 cursor-not-allowed'
                  : 'border-slate-200 bg-white hover:border-slate-300 cursor-pointer'
              }`}
            >
              <span
                className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold ${
                  isActive
                    ? 'bg-[#17243A] text-white'
                    : isDone
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {isDone && !isActive ? <Check className="h-3.5 w-3.5" /> : s.num}
              </span>
              <div className="min-w-0">
                <div className={`text-xs font-bold truncate ${isActive ? 'text-[#17243A]' : 'text-[#17243A]'}`}>
                  {s.title}
                </div>
                <div className="text-[11px] text-slate-500 truncate">{s.subtitle}</div>
              </div>
            </button>
          );
        })}
      </nav>

      {/* ================= STEP 1: SELECT EMPLOYEES ================= */}
      {step === 1 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#17243A]">Step 1 — Select Employees</h2>
              <p className="text-xs text-slate-500">
                Showing {activeEmployees.length} active employees saved in your database.{' '}
                <span className="font-semibold text-[#17243A]">{selectedIds.size} selected</span> for this roster.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={selectAllFiltered}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
              >
                Select All ({filteredEmployees.length})
              </button>
              <button
                onClick={clearAllSelection}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Clear
              </button>
              <button
                onClick={() => setShowImportDrawer((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#17243A] bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#17243A] hover:bg-blue-100 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                {showImportDrawer ? 'Hide Add / Import' : 'Add / Import (Optional)'}
              </button>
            </div>
          </div>

          {/* Optional Add / Excel Import Drawer */}
          {showImportDrawer && (
            <div className="rounded-xl border border-slate-200 bg-[#F4F6F9] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex gap-2">
                  <button
                    onClick={() => setDrawerTab('add')}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      drawerTab === 'add' ? 'bg-[#17243A] text-white' : 'bg-white border border-slate-200 text-slate-700'
                    }`}
                  >
                    Quick Add Employee
                  </button>
                  <button
                    onClick={() => setDrawerTab('import')}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      drawerTab === 'import' ? 'bg-[#17243A] text-white' : 'bg-white border border-slate-200 text-slate-700'
                    }`}
                  >
                    Import Excel / CSV
                  </button>
                </div>
                <button
                  onClick={() => setShowImportDrawer(false)}
                  className="rounded p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Close drawer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {drawerTab === 'add' ? (
                <form onSubmit={(e) => void handleQuickAddEmployee(e)} className="grid grid-cols-1 gap-3 sm:grid-cols-6">
                  <input
                    value={newEmpName}
                    onChange={(e) => setNewEmpName(e.target.value)}
                    placeholder="Employee name *"
                    className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    required
                  />
                  <input
                    value={newEmpPhone}
                    onChange={(e) => setNewEmpPhone(e.target.value)}
                    placeholder="Mobile number"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                  <input
                    value={newEmpCode}
                    onChange={(e) => setNewEmpCode(e.target.value)}
                    placeholder="Code (optional)"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                  <input
                    value={newEmpCity}
                    onChange={(e) => setNewEmpCity(e.target.value)}
                    placeholder="City"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                  <select
                    value={newEmpService}
                    onChange={(e) => setNewEmpService(e.target.value as 'pickup' | 'drop' | 'both')}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="pickup">Pickup</option>
                    <option value="drop">Drop</option>
                    <option value="both">Both</option>
                  </select>
                  <input
                    value={newEmpAddress}
                    onChange={(e) => setNewEmpAddress(e.target.value)}
                    placeholder="Complete residential address (kept verbatim) *"
                    className="sm:col-span-5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    required
                  />
                  <button
                    type="submit"
                    disabled={addingEmp}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#17243A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1E2F4A] disabled:opacity-60 cursor-pointer"
                  >
                    {addingEmp ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
                    Save &amp; Select
                  </button>
                </form>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-slate-600">
                    <FileSpreadsheet className="h-4 w-4 text-[#17243A]" />
                    <span>Upload an Excel (.xlsx) or CSV sheet. Addresses are saved exactly as written — no geocoding needed.</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={downloadSampleEmployeeTemplate}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" /> Template
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleSpreadsheetImport(f);
                      }}
                    />
                    <button
                      type="button"
                      disabled={importingFile}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#17243A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1E2F4A] disabled:opacity-60 cursor-pointer"
                    >
                      {importingFile ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UploadCloud className="h-3.5 w-3.5" />}
                      Upload Sheet
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Filters */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, address, phone..."
                className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-2 text-xs"
              />
            </div>
            <select
              value={shiftFilter}
              onChange={(e) => setShiftFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="all">All Shifts</option>
              {shifts.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
              <option value="unassigned">Missing Shift</option>
            </select>
            <select
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="all">All Cities / Localities</option>
              {cityOptions.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select
              value={serviceFilter}
              onChange={(e) => setServiceFilter(e.target.value as 'all' | 'pickup' | 'drop' | 'both')}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="all">All Service Types</option>
              <option value="pickup">Pickup</option>
              <option value="drop">Drop</option>
              <option value="both">Both</option>
            </select>
            <select
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value as 'all' | 'female' | 'male' | 'unspecified')}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="all">All Gender / Priority</option>
              <option value="female">Female (Drop First)</option>
              <option value="male">Male (Drop Last)</option>
              <option value="unspecified">Missing Gender</option>
            </select>
          </div>

          {/* Employee Table */}
          <div className="max-h-[420px] overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="w-10 px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label="Toggle all visible employees"
                      checked={filteredEmployees.length > 0 && filteredEmployees.every((e) => selectedIds.has(e.id))}
                      onChange={(ev) => {
                        if (ev.target.checked) selectAllFiltered();
                        else {
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            for (const e of filteredEmployees) next.delete(e.id);
                            return next;
                          });
                        }
                      }}
                    />
                  </th>
                  <th className="px-3 py-2 font-semibold">Employee</th>
                  <th className="px-3 py-2 font-semibold">Residential Address (Original)</th>
                  <th className="px-3 py-2 font-semibold">City</th>
                  <th className="px-3 py-2 font-semibold">Gender</th>
                  <th className="px-3 py-2 font-semibold">Shift</th>
                  <th className="px-3 py-2 font-semibold">Location Basis</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEmployees.map((emp) => {
                  const checked = selectedIds.has(emp.id);
                  const orig = getOriginalEmployeeAddress(emp);
                  const status = resolveEmployeeVerificationStatus(emp);
                  const hasGps = isStrictVerifiedStatus(status) && typeof emp.lat === 'number' && typeof emp.lng === 'number';
                  return (
                    <tr
                      key={emp.id}
                      onClick={() => toggleEmployee(emp.id)}
                      className={`cursor-pointer transition-colors ${checked ? 'bg-blue-50/40' : 'hover:bg-slate-50'}`}
                    >
                      <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleEmployee(emp.id)}
                          aria-label={`Select ${emp.name}`}
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[#17243A]">{emp.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {emp.address?.mobile || 'No phone'}
                          {!emp.employeeCode.startsWith('AUTO-') ? ` · ${emp.employeeCode}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 max-w-xs">
                        <div className="truncate text-slate-700" title={orig}>
                          {orig || <span className="text-red-600 font-medium">Missing address</span>}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{emp.city || '-'}</td>
                      <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <select
                          aria-label={`Gender for ${emp.name}`}
                          value={emp.gender || ''}
                          onChange={(e) => {
                            void bulkUpdateEmployeeGender([
                              { id: emp.id, gender: e.target.value as EmployeeFull['gender'], dropPriority: 'auto' },
                            ]);
                          }}
                          className={`rounded border px-1.5 py-1 text-[11px] bg-white ${
                            !emp.gender && (!emp.dropPriority || emp.dropPriority === 'auto')
                              ? 'border-amber-300 text-amber-800'
                              : emp.gender === 'female'
                              ? 'border-pink-200 text-pink-800'
                              : 'border-slate-200 text-slate-700'
                          }`}
                        >
                          <option value="">Unspecified</option>
                          <option value="female">Female</option>
                          <option value="male">Male</option>
                          <option value="other">Other</option>
                        </select>
                      </td>
                      <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <select
                          value={emp.shiftId || ''}
                          onChange={(e) => void handleAssignMissingShiftInline(emp.id, e.target.value)}
                          className={`rounded border px-2 py-1 text-[11px] bg-white ${
                            !emp.shiftId ? 'border-amber-400 text-amber-800' : 'border-slate-200 text-slate-700'
                          }`}
                        >
                          <option value="">Assign shift...</option>
                          {shifts.map((s) => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`text-[11px] font-medium ${
                            hasGps ? 'text-emerald-700' : 'text-slate-600'
                          }`}
                        >
                          {hasGps ? 'GPS Available' : 'Address-based'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {filteredEmployees.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                      No employees match your filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="text-xs text-slate-600">
              <strong className="text-[#17243A]">{selectedIds.size}</strong> employee(s) selected ·{' '}
              <span className="text-emerald-700 font-medium">{readinessPreview.exactGps} GPS</span> ·{' '}
              <span className="text-amber-700 font-medium">{readinessPreview.addrEstimate} address-based</span>
              {readinessPreview.missingAddr > 0 && (
                <span className="ml-1 text-red-600 font-medium">· {readinessPreview.missingAddr} missing address</span>
              )}
            </div>
            <button
              disabled={selectedIds.size === 0}
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#17243A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1E2F4A] disabled:opacity-50 cursor-pointer"
            >
              Next: Shift &amp; Date
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </section>
      )}

      {/* ================= STEP 2: SHIFT & DATE ================= */}
      {step === 2 && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div>
            <h2 className="text-base font-bold text-[#17243A]">Step 2 — Shift, Date &amp; Target Cab Size</h2>
            <p className="text-xs text-slate-500">
              Configure the shift window, destination office, trip direction, and vehicle passenger capacity (driver excluded).
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#17243A]">Roster Date (Asia/Kolkata)</span>
              <input
                type="date"
                value={rosterDate}
                onChange={(e) => setRosterDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#17243A]">Company Office Destination</span>
              <select
                value={officeId}
                onChange={(e) => setOfficeId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
              >
                {offices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} — {o.city}
                  </option>
                ))}
              </select>
              {selectedOffice && (
                <p className="text-[11px] text-slate-500 flex items-start gap-1 pt-0.5">
                  <Building2 className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400" />
                  <span>{selectedOffice.address}</span>
                </p>
              )}
            </label>

            <div className="space-y-1.5 md:col-span-2">
              <span className="text-xs font-semibold text-[#17243A]">Shift Window</span>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {shifts.map((s) => {
                  const active = shiftId === s.id;
                  const count = selectedEmployees.filter((e) => e.shiftId === s.id).length;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setShiftId(s.id)}
                      className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                        active ? 'border-[#17243A] bg-blue-50/70' : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-bold text-[#17243A]">
                          <Clock className="h-4 w-4 text-[#17243A]" />
                          {s.name}
                        </div>
                        <span className="font-mono text-xs font-semibold text-slate-600">{count} selected</span>
                      </div>
                      <div className="mt-1 text-xs text-slate-600">
                        {formatTime12Hour(s.startTime)} – {formatTime12Hour(s.endTime)}
                        {s.crossesMidnight && (
                          <span className="ml-2 font-semibold text-amber-700">Overnight (ends next day)</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#17243A]">Trip Direction</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTripType('pickup')}
                  className={`rounded-lg border px-3 py-2.5 text-xs font-semibold cursor-pointer ${
                    tripType === 'pickup' ? 'border-[#17243A] bg-blue-50 text-[#17243A]' : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  Pickup (Home → Office)
                </button>
                <button
                  type="button"
                  onClick={() => setTripType('drop')}
                  className={`rounded-lg border px-3 py-2.5 text-xs font-semibold cursor-pointer ${
                    tripType === 'drop' ? 'border-[#17243A] bg-blue-50 text-[#17243A]' : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  Drop (Office → Home)
                </button>
              </div>
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <span className="text-xs font-semibold text-[#17243A]">Cab Capacity Selection (driver excluded — applied before generation)</span>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {[
                  {
                    id: '4-seater' as CabSelectionMode,
                    title: '4-Seater Cab',
                    cap: 'Max 4 employees',
                    desc: 'Balanced 4-seater sedans for every route. Groups above 4 split cleanly by locality.',
                  },
                  {
                    id: '6-seater' as CabSelectionMode,
                    title: '6-Seater Cab',
                    cap: 'Max 6 employees',
                    desc: 'Higher-capacity 6-seater SUVs. Groups above 6 split evenly within the same zone.',
                  },
                  {
                    id: 'auto' as CabSelectionMode,
                    title: 'Automatic Cab Selection',
                    cap: 'Recommended',
                    desc: '1–4 → 4-Seater · 5–6 → 6-Seater · 7–8 → split 4-Seaters · 9–12 → balanced split.',
                  },
                ].map((opt) => {
                  const active = cabSelectionMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCabSelectionMode(opt.id)}
                      className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                        active ? 'border-[#17243A] bg-blue-50/70' : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#17243A]">{opt.title}</span>
                        <span className={`font-mono text-[10px] font-semibold ${active ? 'text-[#17243A]' : 'text-slate-500'}`}>
                          {opt.cap}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-600 leading-snug">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-[#F4F6F9] p-3 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={strictShiftCheck}
                onChange={(e) => setStrictShiftCheck(e.target.checked)}
                className="mt-0.5"
              />
              <div>
                <div className="font-semibold text-[#17243A]">Strictly separate employees assigned to a different shift</div>
                <div className="text-slate-500">
                  When enabled, employees assigned to another shift stay in Unassigned instead of joining {selectedShift?.name || 'this shift'}.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-[#F4F6F9] p-3 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={femaleFirstPolicy}
                onChange={(e) => setFemaleFirstPolicy(e.target.checked)}
                className="mt-0.5"
              />
              <div>
                <div className="flex items-center gap-1.5 font-semibold text-[#17243A]">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  Apply Female-First, Male-Last Drop Policy
                </div>
                <div className="text-slate-500">
                  On drop trips, every vehicle drops all female employees before male employees and keeps a male employee as the final stop whenever any male is assigned. Missing gender is never guessed from names.
                </div>
              </div>
            </label>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <button
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </button>
            <button
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#17243A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1E2F4A] cursor-pointer"
            >
              Next: Generate Roster
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </section>
      )}

      {/* ================= STEP 3: GENERATE ROSTER ================= */}
      {step === 3 && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div>
            <h2 className="text-base font-bold text-[#17243A]">Step 3 — Generate Cab Roster</h2>
            <p className="text-xs text-slate-500">
              No address verification or map pin is required. Every selected employee with a residential address is grouped by Tricity locality into balanced, capacity-respecting cabs.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-[#F4F6F9] p-4">
              <div className="text-[11px] font-medium text-slate-500">Selected Employees</div>
              <div className="mt-1 font-mono text-2xl font-bold text-[#17243A]">{selectedEmployees.length}</div>
              <div className="mt-0.5 text-[11px] text-slate-500">{tripType.toUpperCase()} · {rosterDate}</div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
              <div className="text-[11px] font-medium text-emerald-700">GPS Available</div>
              <div className="mt-1 font-mono text-2xl font-bold text-emerald-700">{readinessPreview.exactGps}</div>
              <div className="mt-0.5 text-[11px] text-emerald-700/80">Optional road routing</div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
              <div className="text-[11px] font-medium text-amber-800">Address-Based Grouping</div>
              <div className="mt-1 font-mono text-2xl font-bold text-amber-800">{readinessPreview.addrEstimate}</div>
              <div className="mt-0.5 text-[11px] text-amber-800/80">No geocoding required</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-[#F4F6F9] p-4">
              <div className="text-[11px] font-medium text-slate-500">Cab Selection Mode</div>
              <div className="mt-1 font-mono text-xl font-bold text-[#17243A]">
                {cabSelectionMode === '4-seater' ? '4-Seater' : cabSelectionMode === '6-seater' ? '6-Seater' : 'Automatic'}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">{vehicles.filter((v) => v.available && v.status === 'active').length} fleet cabs ready</div>
            </div>
          </div>

          <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-2 text-xs text-slate-700">
            <div className="font-bold text-[#17243A]">Summary before generation</div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              <div><strong>Company:</strong> {activeCompany?.name}</div>
              <div><strong>Office:</strong> {selectedOffice?.name}</div>
              <div><strong>Shift:</strong> {selectedShift?.name} ({selectedShift ? `${formatTime12Hour(selectedShift.startTime)} – ${formatTime12Hour(selectedShift.endTime)}` : ''})</div>
              <div>
                <strong>Direction:</strong>{' '}
                {tripType === 'pickup'
                  ? 'Pickup (Independent order → Final destination: Office)'
                  : 'Drop (Starting point: Office → Independent drop order)'}
              </div>
              <div>
                <strong>Cab Policy:</strong>{' '}
                {cabSelectionMode === '4-seater'
                  ? '4-Seater only (max 4 pax excl. driver)'
                  : cabSelectionMode === '6-seater'
                  ? '6-Seater only (max 6 pax excl. driver)'
                  : 'Automatic (1–4→4S, 5–6→6S, 7–8→split 4S, 9–12→split)'}
              </div>
              <div><strong>Shift Separation:</strong> {strictShiftCheck ? 'Strict (different shifts excluded)' : 'Flexible'}</div>
              <div>
                <strong>Drop Safety Policy:</strong>{' '}
                {tripType === 'drop'
                  ? femaleFirstPolicy
                    ? 'Female-First, Male-Last Enabled'
                    : 'Standard Optimized Order'
                  : 'Pickup (optimized independently)'}
              </div>
            </div>
          </div>

          {tripType === 'drop' && femaleFirstPolicy && readinessPreview.missingGender > 0 && (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <strong>{readinessPreview.missingGender} selected employee(s) have unspecified gender</strong> ({readinessPreview.femaleCount} Female, {readinessPreview.maleCount} Male confirmed). Generation is <strong>not blocked</strong>; SmartCab never guesses gender from names and places unspecified riders in the <em>Review Needed</em> section for your confirmation.
              </div>
            </div>
          )}

          <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white p-3.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={useGpsWhenAvailable}
              onChange={(e) => setUseGpsWhenAvailable(e.target.checked)}
              className="mt-0.5"
            />
            <div>
              <div className="font-semibold text-[#17243A]">Use verified GPS &amp; OSRM road routing when available (optional)</div>
              <div className="text-slate-500">
                If a route contains any un-geocoded employee, or if OSRM is unavailable, it automatically stays an honest <strong>Address-based provisional route</strong> with zero fabricated distances or map lines.
              </div>
            </div>
          </label>

          {genError && (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{genError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <button
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </button>
            <button
              onClick={() => void handleGenerateRoster()}
              disabled={generating || selectedIds.size === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-[#17243A] px-6 py-3 text-sm font-bold text-white hover:bg-[#1E2F4A] disabled:opacity-60 cursor-pointer"
            >
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Car className="h-4 w-4" />}
              {generating ? 'Generating Roster...' : `Generate Roster Now (${selectedIds.size} Employees)`}
            </button>
          </div>
        </section>
      )}

      {/* ================= STEP 4: REVIEW & EDIT ROUTES ================= */}
      {step === 4 && activeRoster && (
        <div className="space-y-4">
          {/* Summary Banner */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[#17243A]">
                  {activeRoster.rosterNumber || `v${activeRoster.versionNumber || 1}`}
                </h2>
                <span className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold ${getModeBadgeClasses(activeRoster.routingMode)}`}>
                  {getRouteModeLabel(activeRoster.routingMode)}
                </span>
                <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold uppercase text-slate-600">
                  {activeRoster.status}
                </span>
              </div>
              <div className="text-xs text-slate-600">
                <strong>{activeRoster.assignedEmployees}/{activeRoster.totalEmployees}</strong> assigned across{' '}
                <strong>{activeRoster.routes.length}</strong> vehicles ({totalSeatsInRoster} seats) ·{' '}
                <strong>{activeRoster.unassigned.length}</strong> unassigned · {activeRoster.shiftName} · {activeRoster.rosterDate} ({activeRoster.tripType})
                {genSummary ? ` · ${genSummary.gpsEmployeeCount} GPS / ${genSummary.addressEstimateCount} address-based` : ''}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeRoster.status === 'draft' && (
                <button
                  onClick={() => void handleRecalculate(undefined, false)}
                  disabled={recalcRouteId !== null}
                  title="Recalculate unedited routes (preserves manually adjusted routes)"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#17243A] hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  {recalcRouteId === '__all__' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                  Recalculate Order
                </button>
              )}
              <button
                onClick={handleUndo}
                disabled={undoStack.length === 0 || activeRoster.status !== 'draft'}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#17243A] hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" /> Undo ({undoStack.length})
              </button>
              <button
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Regenerate
              </button>
              <button
                onClick={() => setStep(5)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#17243A] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1E2F4A] cursor-pointer"
              >
                Save &amp; Export
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Route Sorting Panel */}
          <RouteSortingPanel
            tripType={activeRoster.tripType}
            femaleFirstEnabled={activeRoster.femaleFirstPolicy !== false}
            disabled={activeRoster.status !== 'draft'}
            busyMode={sortBusyMode}
            onSort={(mode) => void handleSortRoutes(mode)}
            overwriteConfirm={sortOverwriteConfirm}
            onConfirmOverwrite={() => {
              if (!sortOverwriteConfirm) return;
              void handleSortRoutes(sortOverwriteConfirm.mode, sortOverwriteConfirm.routeId, true);
            }}
            onCancelOverwrite={() => setSortOverwriteConfirm(null)}
          />

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Editable Route Cards */}
            <div className="space-y-4 lg:col-span-7 max-h-[760px] overflow-y-auto pr-1">
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <GripVertical className="h-3.5 w-3.5 text-slate-400" />
                Tip: Drag a stop onto another stop to reorder inside the cab, or onto another route card to move it.
              </div>

              {activeRoster.routes.map((rt) => {
                const isSelected = selectedRouteId === rt.id;
                const isDropHover = dropTargetRouteId === rt.id;
                const overCap = rt.stops.length > rt.capacity;
                const isProv = rt.routingMode === 'address_provisional' || rt.geometrySource === 'address_estimate';
                const pickEmpId = addEmpPick[rt.id] || '';
                const availableToAdd = activeEmployees.filter(
                  (e) => !activeRoster.routes.some((r) => r.stops.some((s) => s.employeeId === e.id))
                );

                return (
                  <div
                    key={rt.id}
                    onClick={() => setSelectedRouteId(rt.id)}
                    onDragOver={(ev) => {
                      if (activeRoster.status !== 'draft' || !dragState || dragState.fromRouteId === rt.id) return;
                      ev.preventDefault();
                      setDropTargetRouteId(rt.id);
                    }}
                    onDragLeave={() => {
                      if (dropTargetRouteId === rt.id) setDropTargetRouteId(null);
                    }}
                    onDrop={(ev) => {
                      ev.preventDefault();
                      setDropTargetRouteId(null);
                      if (activeRoster.status !== 'draft' || !dragState || dragState.fromRouteId === rt.id) return;
                      pushUndoSnapshot();
                      moveEmployeeBetweenCabs(activeRoster.id, dragState.employeeId, dragState.fromRouteId, rt.id);
                      setDragState(null);
                    }}
                    className={`rounded-xl border bg-white p-4 transition-colors ${
                      isDropHover
                        ? 'border-2 border-dashed border-[#17243A] bg-blue-50/50'
                        : isSelected
                        ? 'border-[#17243A] bg-blue-50/15'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-block h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: rt.color }} />
                          <span className="text-sm font-bold text-[#17243A]">{rt.routeName || rt.routeLabel}</span>
                          <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-[#17243A]">
                            {getCabSeatBadge(rt.capacity)}
                          </span>
                          <span className={`font-mono text-xs font-semibold ${overCap ? 'text-red-700' : 'text-slate-600'}`}>
                            {rt.stops.length}/{rt.capacity} pax
                          </span>
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${getModeBadgeClasses(rt.routingMode)}`}>
                            {getRouteModeLabel(rt.routingMode)}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600">
                          <span>
                            {rt.cabAssignmentMode === 'cab_type_only' || !rt.vehicleId || rt.vehicleId.startsWith('type:')
                              ? `${getCabSeatBadge(rt.capacity)} · Pending vehicle/driver assignment`
                              : `${rt.vehicleNumber} · Driver: ${rt.driverName || 'Pending Assignment'}${rt.driverPhone ? ` (${rt.driverPhone})` : ''}`}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="font-medium text-slate-700">{getSequenceMethodLabel(rt.sequenceMethod)}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] font-medium text-[#17243A]/80">
                          {rt.tripType === 'pickup' ? (
                            <>Final destination: <span className="font-semibold">{rt.officeName}</span></>
                          ) : (
                            <>Starting point: <span className="font-semibold">{rt.officeName}</span></>
                          )}
                        </div>
                      </div>
                      <div className="flex items-start gap-2 shrink-0">
                        <div className="text-right text-[11px]">
                          {isProv || rt.totalDistanceKm <= 0 ? (
                            <div className="font-medium text-amber-800">Address-based estimate</div>
                          ) : (
                            <div className="font-mono font-bold text-[#17243A]">
                              {rt.totalDistanceKm} km · {rt.totalDurationMin} min
                            </div>
                          )}
                          <div className="text-slate-500">
                            {rt.tripType === 'pickup' ? 'Reach office' : 'Depart office'}: {formatTime12Hour(rt.officeArrivalTime)}
                          </div>
                        </div>
                        {activeRoster.status === 'draft' && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              pushUndoSnapshot();
                              deleteRouteFromRoster(activeRoster.id, rt.id);
                            }}
                            title="Delete route (moves stops to Unassigned)"
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {overCap && (
                      <div className="mt-2 flex items-center gap-1.5 rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-medium text-red-700">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        Over capacity ({rt.stops.length}/{rt.capacity}). Upgrade to 6-Seater or drag a stop to another route.
                      </div>
                    )}
                    {rt.tripType === 'drop' && rt.hasPolicyViolation && (
                      <div className="mt-2 flex items-center gap-1.5 rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-medium text-red-700">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        Drop order violates Female-First, Male-Last policy. Click Gender Priority or Optimized Road to fix.
                      </div>
                    )}

                    {/* Quick 4/6-Seater Switcher + Recalculate / Restore Controls */}
                    {activeRoster.status === 'draft' && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          disabled={changingCapRouteId === rt.id}
                          onClick={() => void handleCapacitySwitch(rt.id, 4, false)}
                          className={`rounded border px-2 py-1 font-semibold cursor-pointer ${
                            rt.capacity === 4
                              ? 'border-[#17243A] bg-blue-50 text-[#17243A]'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          4-Seater
                        </button>
                        <button
                          type="button"
                          disabled={changingCapRouteId === rt.id}
                          onClick={() => void handleCapacitySwitch(rt.id, 6, false)}
                          className={`rounded border px-2 py-1 font-semibold cursor-pointer ${
                            rt.capacity === 6
                              ? 'border-[#17243A] bg-blue-50 text-[#17243A]'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          6-Seater
                        </button>
                        <button
                          type="button"
                          disabled={recalcRouteId === rt.id}
                          onClick={() => void handleRecalculate(rt.id, true)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          {recalcRouteId === rt.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
                          Recalculate
                        </button>
                        {rt.isManualOrder && rt.optimizedStopIds && rt.optimizedStopIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              pushUndoSnapshot();
                              restoreOptimizedOrder(activeRoster.id, rt.id);
                            }}
                            className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-1 font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                          >
                            <Undo2 className="h-3 w-3" /> Restore Optimized
                          </button>
                        )}
                      </div>
                    )}

                    {/* Cab Type & Vehicle Override */}
                    <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 text-[11px]" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-500 shrink-0">Cab:</span>
                        <select
                          value={rt.recommendedCabType || (rt.stops.length > 6 ? 'Tempo Traveller' : rt.stops.length > 4 ? 'SUV' : 'Sedan')}
                          disabled={activeRoster.status !== 'draft'}
                          onChange={(e) => {
                            pushUndoSnapshot();
                            overrideCabTypeInRoster(activeRoster.id, rt.id, e.target.value as CabCategoryName);
                          }}
                          className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] disabled:opacity-60"
                        >
                          {CAB_TYPES.map((spec) => (
                            <option key={spec.id} value={spec.label} disabled={spec.passengerSeats < rt.stops.length}>
                              {spec.label} ({spec.passengerSeats} pax)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-500 shrink-0">Fleet:</span>
                        <select
                          value={rt.vehicleId || ''}
                          disabled={activeRoster.status !== 'draft'}
                          onChange={(e) => {
                            pushUndoSnapshot();
                            replaceVehicleInRoster(activeRoster.id, rt.id, e.target.value);
                          }}
                          className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] disabled:opacity-60"
                        >
                          <option value={`type:${(rt.recommendedCabType || 'sedan').toLowerCase().includes('tempo') ? 'tempo' : (rt.recommendedCabType || '').toLowerCase().includes('suv') ? 'suv' : 'sedan'}`}>
                            Pending Assignment ({getCabSeatBadge(rt.capacity)})
                          </option>
                          {vehicles.map((v) => {
                            const pax = v.includesDriverInCapacity ? Math.max(1, v.capacity - 1) : v.capacity;
                            const blocked = !v.available || v.status !== 'active' || pax < rt.stops.length;
                            return (
                              <option key={v.id} value={v.id} disabled={blocked && v.id !== rt.vehicleId}>
                                {v.vehicleNumber} ({pax} pax{blocked ? ' · N/A' : ''})
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    </div>

                    {/* Stops List with Drag & Drop + Drop Group Sections */}
                    <div className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                      {rt.stops.map((s, idx) => {
                        const isEst = s.locationSource === 'address_estimate' || s.lat === null || s.lat === undefined;
                        const stopKey = `${rt.id}:${s.employeeId}`;
                        const isStopDropTarget = dropTargetStopKey === stopKey;
                        const isDrop = rt.tripType === 'drop';
                        const dp = resolveStopDropPriority(s);
                        const prevDp = idx > 0 ? resolveStopDropPriority(rt.stops[idx - 1]) : null;
                        const showGroupHeader = isDrop && dp !== prevDp;
                        const isLast = isDrop && (s.isLastDrop || idx === rt.stops.length - 1);
                        return (
                          <React.Fragment key={s.employeeId}>
                            {showGroupHeader && (
                              <div
                                className={`px-2 py-1 text-[10px] font-bold tracking-wider ${
                                  dp === 'female_first'
                                    ? 'bg-pink-50 text-pink-900'
                                    : dp === 'male_last'
                                    ? 'bg-slate-100 text-[#17243A]'
                                    : 'bg-amber-50 text-amber-900'
                                }`}
                              >
                                {dp === 'female_first'
                                  ? 'FEMALE EMPLOYEE DROPS'
                                  : dp === 'male_last'
                                  ? 'MALE EMPLOYEE DROPS'
                                  : 'GENDER REVIEW NEEDED (UNSPECIFIED)'}
                              </div>
                            )}
                            <div
                              draggable={activeRoster.status === 'draft'}
                              onDragStart={() => setDragState({ employeeId: s.employeeId, fromRouteId: rt.id })}
                              onDragOver={(ev) => {
                                if (activeRoster.status !== 'draft' || !dragState) return;
                                if (dragState.fromRouteId === rt.id && dragState.employeeId !== s.employeeId) {
                                  ev.preventDefault();
                                  ev.stopPropagation();
                                  setDropTargetStopKey(stopKey);
                                }
                              }}
                              onDragLeave={() => {
                                if (dropTargetStopKey === stopKey) setDropTargetStopKey(null);
                              }}
                              onDrop={(ev) => {
                                if (
                                  activeRoster.status === 'draft' &&
                                  dragState &&
                                  dragState.fromRouteId === rt.id &&
                                  dragState.employeeId !== s.employeeId
                                ) {
                                  ev.preventDefault();
                                  ev.stopPropagation();
                                  pushUndoSnapshot();
                                  moveStopToPositionInRoute(activeRoster.id, rt.id, dragState.employeeId, s.employeeId);
                                  setDragState(null);
                                  setDropTargetStopKey(null);
                                }
                              }}
                              onDragEnd={() => {
                                setDragState(null);
                                setDropTargetRouteId(null);
                                setDropTargetStopKey(null);
                              }}
                              onClick={(e) => e.stopPropagation()}
                              className={`flex items-start justify-between gap-2 py-2.5 text-xs ${
                                isStopDropTarget ? 'border-t-2 border-t-[#17243A] bg-blue-50/40' : ''
                              } ${
                                activeRoster.status === 'draft' ? 'cursor-grab active:cursor-grabbing hover:bg-slate-50/80' : ''
                              }`}
                            >
                              <div className="flex items-start gap-2 min-w-0">
                                {activeRoster.status === 'draft' && (
                                  <GripVertical className="h-3.5 w-3.5 mt-0.5 text-slate-300 shrink-0" />
                                )}
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#17243A]">
                                    <span className="font-mono text-[#17243A]">{s.sequence}.</span>
                                    <span>{s.employeeName}</span>
                                    {isLast && (
                                      <span className="rounded bg-[#17243A] px-1.5 py-0 text-[9px] font-bold text-[#F4BC36]">
                                        LAST DROP
                                      </span>
                                    )}
                                    <span className="text-[11px] font-normal text-slate-500">
                                      {s.phone || s.mobileMasked || ''}
                                    </span>
                                    {isDrop && activeRoster.status === 'draft' && (
                                      <select
                                        aria-label={`Gender for ${s.employeeName}`}
                                        value={s.gender || ''}
                                        onChange={(e) => {
                                          void updateStopDropPriority(
                                            activeRoster.id,
                                            rt.id,
                                            s.employeeId,
                                            e.target.value as EmployeeFull['gender'],
                                            'auto' as EmployeeDropPriorityOverride
                                          );
                                        }}
                                        className="rounded border border-slate-200 bg-white px-1 py-0 text-[10px] font-medium text-slate-700"
                                      >
                                        <option value="">Review</option>
                                        <option value="female">Female</option>
                                        <option value="male">Male</option>
                                      </select>
                                    )}
                                    <span className="text-[10px] font-normal text-slate-400">
                                      {isEst ? 'Address-based' : 'GPS'}
                                    </span>
                                  </div>
                                  <div className="mt-0.5 text-[11px] text-slate-600 break-words">
                                    {s.originalAddress || `${s.locality}, ${s.city}`}
                                  </div>
                                  {!isEst && s.directDistanceKm !== undefined && (
                                    <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                                      Home→Office: {s.directDistanceKm} km · {s.directDurationMin} min
                                    </div>
                                  )}
                                </div>
                              </div>

                            {activeRoster.status === 'draft' && (
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  onClick={() => {
                                    pushUndoSnapshot();
                                    reorderStopInRoute(activeRoster.id, rt.id, s.employeeId, 'up');
                                  }}
                                  disabled={idx === 0}
                                  className="rounded border border-slate-200 p-1 text-slate-500 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                                  title="Move earlier"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </button>
                                <button
                                  onClick={() => {
                                    pushUndoSnapshot();
                                    reorderStopInRoute(activeRoster.id, rt.id, s.employeeId, 'down');
                                  }}
                                  disabled={idx === rt.stops.length - 1}
                                  className="rounded border border-slate-200 p-1 text-slate-500 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                                  title="Move later"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </button>
                                {activeRoster.routes.length > 1 && (
                                  <select
                                    aria-label={`Move ${s.employeeName} to route`}
                                    value={rt.id}
                                    onChange={(e) => {
                                      pushUndoSnapshot();
                                      moveEmployeeBetweenCabs(activeRoster.id, s.employeeId, rt.id, e.target.value);
                                    }}
                                    className="rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px]"
                                  >
                                    {activeRoster.routes.map((opt) => (
                                      <option key={opt.id} value={opt.id}>{opt.routeLabel}</option>
                                    ))}
                                  </select>
                                )}
                                <button
                                  onClick={() => {
                                    pushUndoSnapshot();
                                    removeEmployeeFromRoute(activeRoster.id, rt.id, s.employeeId);
                                  }}
                                  title="Move to Unassigned"
                                  className="rounded border border-slate-200 p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                >
                                  <UserMinus className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                          </div>
                          </React.Fragment>
                        );
                      })}
                    </div>

                    {/* Add unassigned employee */}
                    {activeRoster.status === 'draft' && rt.stops.length < rt.capacity && availableToAdd.length > 0 && (
                      <div className="mt-2 flex items-center gap-1.5 border-t border-slate-100 pt-2" onClick={(e) => e.stopPropagation()}>
                        <select
                          value={pickEmpId}
                          onChange={(e) => setAddEmpPick((prev) => ({ ...prev, [rt.id]: e.target.value }))}
                          className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                        >
                          <option value="">+ Add employee to {rt.routeLabel}...</option>
                          {availableToAdd.map((e) => (
                            <option key={e.id} value={e.id}>
                              {e.name} ({e.locality || e.city})
                            </option>
                          ))}
                        </select>
                        <button
                          onClick={() => {
                            if (!pickEmpId) return;
                            pushUndoSnapshot();
                            addEmployeeToRoute(activeRoster.id, rt.id, pickEmpId);
                            setAddEmpPick((prev) => ({ ...prev, [rt.id]: '' }));
                          }}
                          disabled={!pickEmpId}
                          className="inline-flex items-center gap-1 rounded bg-[#17243A] px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-40 cursor-pointer"
                        >
                          <UserPlus className="h-3 w-3" /> Add
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Unassigned Employees Panel */}
              {activeRoster.unassigned.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs space-y-2">
                  <div className="font-bold text-amber-900">
                    Unassigned Employees ({activeRoster.unassigned.length})
                  </div>
                  <ul className="divide-y divide-amber-200/70">
                    {activeRoster.unassigned.map((u) => {
                      const emp = empMap.get(u.employeeId);
                      return (
                        <li key={u.employeeId} className="py-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold text-amber-950">{u.employeeName}</div>
                            <div className="text-[11px] text-amber-800">{u.reasonMessage}</div>
                            {(u.originalAddress || emp?.address?.addressLine) && (
                              <div className="text-[11px] text-slate-600 truncate max-w-md">
                                {u.originalAddress || emp?.address?.addressLine}
                              </div>
                            )}
                          </div>
                          {activeRoster.status === 'draft' && openRoutesForAssign.length > 0 && (
                            <select
                              defaultValue=""
                              onChange={(e) => {
                                const rId = e.target.value;
                                if (rId) {
                                  pushUndoSnapshot();
                                  addEmployeeToRoute(activeRoster.id, rId, u.employeeId);
                                  e.target.value = '';
                                }
                              }}
                              className="rounded border border-amber-300 bg-white px-2 py-1 text-[11px]"
                            >
                              <option value="">+ Assign to route...</option>
                              {openRoutesForAssign.map((rt) => (
                                <option key={rt.id} value={rt.id}>
                                  {rt.routeLabel} ({rt.stops.length}/{rt.capacity} pax)
                                </option>
                              ))}
                            </select>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>

            {/* Map Panel (honest: plots GPS routes only, never fake lines!) */}
            <div className="lg:col-span-5 space-y-3">
              {gpsRouteCount < activeRoster.routes.length && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
                  <MapPin className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                  <div>
                    <strong>Honest Map Display:</strong> {gpsRouteCount} of {activeRoster.routes.length} routes have full GPS road polylines. Address-based provisional routes are intentionally <strong>not</strong> drawn with fabricated pins or straight lines.
                  </div>
                </div>
              )}
              <RouteMap
                office={selectedOffice}
                routes={activeRoster.routes}
                selectedRouteId={selectedRouteId}
                onSelectRoute={setSelectedRouteId}
                heightClass="h-[640px]"
              />
            </div>
          </div>
        </div>
      )}

      {/* ================= STEP 5: SAVE FINAL ROSTER & EXPORT ================= */}
      {step === 5 && activeRoster && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                <h2 className="text-lg font-bold text-[#17243A]">
                  Final Roster: {activeRoster.rosterNumber || `v${activeRoster.versionNumber || 1}`}
                </h2>
                <span className={`rounded border px-2 py-0.5 text-[11px] font-semibold uppercase ${
                  activeRoster.status === 'locked'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : activeRoster.status === 'approved'
                    ? 'border-blue-200 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-slate-100 text-slate-700'
                }`}>
                  {activeRoster.status}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                {activeCompany?.name} · {activeRoster.officeName} · {activeRoster.shiftName} · {activeRoster.rosterDate} ({activeRoster.tripType.toUpperCase()}) · {getRouteModeLabel(activeRoster.routingMode)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeRoster.status === 'draft' && (
                <button
                  disabled={updatingStatus}
                  onClick={() => void handleStatusChange('approved')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Approve Roster
                </button>
              )}
              {activeRoster.status !== 'locked' && (
                <button
                  disabled={updatingStatus}
                  onClick={() => void handleStatusChange('locked')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#17243A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] disabled:opacity-60 cursor-pointer"
                >
                  <Lock className="h-3.5 w-3.5" /> Lock Final Roster
                </button>
              )}
              <button
                onClick={() => {
                  setActiveRosterId(activeRoster.id);
                  setView('map');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
              >
                Open in Routes &amp; Map
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-[#F4F6F9] p-4">
              <div className="text-[11px] text-slate-500">Employees Processed</div>
              <div className="mt-1 font-mono text-2xl font-bold text-[#17243A]">{activeRoster.totalEmployees}</div>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4">
              <div className="text-[11px] text-emerald-700">Assigned</div>
              <div className="mt-1 font-mono text-2xl font-bold text-emerald-700">{activeRoster.assignedEmployees}</div>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-4">
              <div className="text-[11px] text-amber-800">Unassigned</div>
              <div className="mt-1 font-mono text-2xl font-bold text-amber-800">{activeRoster.unassigned.length}</div>
            </div>
            <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-4">
              <div className="text-[11px] text-[#17243A]">Total Vehicles / Routes</div>
              <div className="mt-1 font-mono text-2xl font-bold text-[#17243A]">{activeRoster.routes.length}</div>
            </div>
          </div>

          {/* Export Buttons */}
          <div className="space-y-2">
            <div className="text-xs font-bold text-[#17243A]">Export &amp; Print Final Roster</div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => exportRowsToExcel(`smartcab_roster_${activeRoster.rosterNumber || activeRoster.rosterDate}.xlsx`, 'Roster', buildRosterExportRows(activeRoster))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-[#17243A]" /> Excel Roster (Vehicle-wise)
              </button>
              <button
                onClick={() =>
                  exportCabWiseRosterPdf(activeRoster, activeCompany?.name || 'SmartCab', {
                    cin: activeCompany?.cin,
                    officeAddress: selectedOffice?.address,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-[#17243A]" /> PDF Cab-wise Roster
              </button>
              <button
                onClick={() => exportDriverRouteSheetPdf(activeRoster, activeCompany?.name || 'SmartCab')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-[#17243A]" /> Driver Route Sheet (PDF)
              </button>
              <button
                onClick={() => exportRowsToExcel(`smartcab_employee_wise_${activeRoster.rosterDate}.xlsx`, 'Employees', buildEmployeeReportRows(employees, [activeRoster]))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-[#17243A]" /> Employee-wise Excel
              </button>
              <button
                onClick={() => exportRowsToCsv(`smartcab_allocation_${activeRoster.rosterDate}.csv`, buildAllocationReportRows(activeRoster, employees))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-[#17243A]" /> Allocation CSV
              </button>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5 text-slate-600" /> Print View
              </button>
            </div>
          </div>

          {/* Printable Driver-Ready Vehicle-Wise Breakdown */}
          <div className="space-y-3 border-t border-slate-100 pt-4">
            <div className="text-xs font-bold text-[#17243A]">Driver-Ready Vehicle-Wise Roster</div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {activeRoster.routes.map((rt, rIdx) => {
                const sortedStops = [...rt.stops].sort((a, b) => a.sequence - b.sequence);
                const isDrop = activeRoster.tripType === 'drop';
                return (
                  <div key={rt.id} className="rounded-lg border border-slate-200 bg-white p-4 text-xs">
                    <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-200">
                      <div>
                        <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          VEHICLE {String(rIdx + 1).padStart(2, '0')} — {getCabSeatBadge(rt.capacity).toUpperCase()}
                        </div>
                        <div className="font-bold text-[#17243A]">{rt.routeName || rt.routeLabel}</div>
                      </div>
                      <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-600">
                        {sortedStops.length}/{rt.capacity} pax
                      </span>
                    </div>
                    <div className="mt-1.5 text-[11px] text-slate-500">
                      Reg: {rt.vehicleNumber || 'Pending'} · Driver: {rt.driverName || 'Pending'}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-[#17243A]/85">
                      {isDrop
                        ? `Starting point: ${selectedOffice?.address || rt.officeName}`
                        : `Final destination: ${selectedOffice?.address || rt.officeName}`}
                    </div>
                    <div className="mt-2.5 space-y-1.5">
                      {sortedStops.map((s, sIdx) => {
                        const dp = resolveStopDropPriority(s);
                        const prevDp = sIdx > 0 ? resolveStopDropPriority(sortedStops[sIdx - 1]) : null;
                        const showHdr = isDrop && dp !== prevDp;
                        const isLast = isDrop && (s.isLastDrop || sIdx === sortedStops.length - 1);
                        return (
                          <React.Fragment key={s.employeeId}>
                            {showHdr && (
                              <div
                                className={`mt-2 px-2 py-0.5 text-[10px] font-bold tracking-wider ${
                                  dp === 'female_first'
                                    ? 'bg-pink-50 text-pink-900'
                                    : dp === 'male_last'
                                    ? 'bg-slate-100 text-[#17243A]'
                                    : 'bg-amber-50 text-amber-900'
                                }`}
                              >
                                {dp === 'female_first'
                                  ? 'FEMALE DROPS'
                                  : dp === 'male_last'
                                  ? 'MALE DROPS'
                                  : 'REVIEW NEEDED'}
                              </div>
                            )}
                            <div className="flex items-start justify-between gap-2 text-slate-700">
                              <div>
                                <span className="font-mono font-semibold text-[#17243A] mr-1.5">{s.sequence}.</span>
                                <span className="font-semibold text-[#17243A]">{s.employeeName}</span>
                                <span className="text-slate-500"> — {s.originalAddress || `${s.locality}, ${s.city}`}</span>
                              </div>
                              {isLast && (
                                <span className="shrink-0 rounded bg-[#17243A] px-1.5 py-0.5 text-[9px] font-bold text-[#F4BC36]">
                                  LAST DROP
                                </span>
                              )}
                            </div>
                          </React.Fragment>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <button
              onClick={() => setStep(4)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#17243A] hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Edit Routes
            </button>
            <button
              onClick={() => {
                setGeneratedRosterId(null);
                setGenSummary(null);
                setUndoStack([]);
                setStep(1);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#17243A] bg-blue-50 px-4 py-2 text-xs font-semibold text-[#17243A] hover:bg-blue-100 cursor-pointer"
            >
              <Users className="h-3.5 w-3.5" /> Create Another Roster
            </button>
          </div>
        </section>
      )}

      {/* Inline Capacity Split Confirmation Modal */}
      {splitConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-[#17243A]">Confirm Split to 4-Seater Cabs</h3>
                <p className="mt-1 text-xs text-slate-600">{splitConfirm.message}</p>
                {splitConfirm.proposedSplitSizes.length > 0 && (
                  <p className="mt-2 text-xs font-medium text-[#17243A]">
                    Proposed balanced cabs: {splitConfirm.proposedSplitSizes.map((sz, i) => `Cab ${i + 1}: ${sz} pax`).join(' · ')}
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSplitConfirm(null)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={changingCapRouteId === splitConfirm.routeId}
                onClick={() => void handleCapacitySwitch(splitConfirm.routeId, splitConfirm.newSeats, true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#17243A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E2F4A] disabled:opacity-60 cursor-pointer"
              >
                {changingCapRouteId === splitConfirm.routeId && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Split &amp; Re-optimize
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
