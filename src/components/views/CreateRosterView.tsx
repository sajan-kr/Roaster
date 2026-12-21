import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Camera,
  Car,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  MapPin,
  Merge,
  Plus,
  RefreshCw,
  Route as RouteIcon,
  Save,
  Trash2,
  UploadCloud,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { apiFetch } from '../../lib/apiClient.ts';
import {
  formatEmployeeIdDisplay,
  getMatchTierLabel,
  isStrictVerifiedStatus,
  PRECISION_LABELS,
  resolveEmployeeVerificationStatus,
  VERIFICATION_STATUS_STYLES,
  verificationToLegacyGeocodeStatus,
} from '../../lib/locationStatus.ts';
import { formatTime12Hour } from '../../lib/i18n.ts';
import { CAB_TYPES, detectCrossesMidnight, getVehiclePassengerCapacity, recommendCabType } from '../../lib/optimizer.ts';
import { evaluateRosterReadiness, type StepStatus } from '../../lib/rosterReadiness.ts';
import {
  autoDetectSpreadsheetMapping,
  buildGeocodeQuery,
  formatFileSize,
  mergeDuplicateDrafts,
  normalizeAddressString,
  normalizeMimeType,
  parseSpreadsheetRowsToDrafts,
  recomputeDraftValidation,
  validateUploadFile,
} from '../../lib/smartUploadUtils.ts';
import {
  buildEmployeeReportRows,
  buildRosterExportRows,
  downloadSampleEmployeeTemplate,
  exportCabWiseRosterPdf,
  exportDriverRouteSheetPdf,
  exportRowsToExcel,
} from '../../lib/exports.ts';
import type {
  EmployeeFull,
  ExtractedEmployeeDraft,
  Roster,
  Shift,
  SpreadsheetColumnMapping,
} from '../../lib/types.ts';
import { RouteMap } from '../RouteMap.tsx';
import { AddressAutocomplete } from '../AddressAutocomplete.tsx';

type WizardStep = 1 | 2 | 3 | 4 | 5;
type InputTab = 'image' | 'spreadsheet' | 'manual';

interface UploadQueueItem {
  id: string;
  file: File;
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  previewUrl?: string;
  serverUploadId?: string;
  privateFileUrl?: string;
  status: 'queued' | 'uploading' | 'processing' | 'done' | 'error';
  progress: number;
  error?: string;
  extractedCount: number;
  pagesDetected?: number;
}

interface SaveFeedback {
  savedCount: number;
  duplicates: { name: string; employeeCode: string; reason: string }[];
  failed: { tempId?: string; name: string; employeeCode: string; reason: string }[];
  error?: string;
}

const STEPS: { num: WizardStep; title: string }[] = [
  { num: 1, title: 'Company & Office' },
  { num: 2, title: 'Shift & Date' },
  { num: 3, title: 'Add Employees' },
  { num: 4, title: 'Verify Locations' },
  { num: 5, title: 'Cab Routes' },
];

const STATUS_BADGE: Record<StepStatus, { label: string; cls: string }> = {
  not_started: { label: 'Not Started', cls: 'text-slate-500' },
  in_progress: { label: 'In Progress', cls: 'text-blue-700' },
  ready_for_review: { label: 'Ready for Review', cls: 'text-indigo-700' },
  completed: { label: 'Completed', cls: 'text-emerald-700' },
  needs_attention: { label: 'Needs Attention', cls: 'text-amber-700' },
};

export const CreateRosterView: React.FC<{ initialInputTab?: InputTab }> = ({ initialInputTab = 'image' }) => {
  const {
    companies,
    activeCompanyId,
    setActiveCompanyId,
    activeCompany,
    offices,
    shifts,
    vehicles,
    drivers,
    vendors,
    employees,
    integrations,
    registerCompany,
    upsertOffice,
    upsertShift,
    upsertVehicle,
    upsertEmployee,
    saveVerifiedEmployees,
    saveRoster,
    hydratePersistedRoster,
    updateRosterStatus,
    addDocumentUpload,
    showToast,
    setView,
    t,
  } = useApp();

  const [step, setStep] = useState<WizardStep>(1);
  const [inputTab, setInputTab] = useState<InputTab>(initialInputTab);

  // Step 1: Dynamic Company & Office selections + inline creation forms
  const [selectedOfficeId, setSelectedOfficeId] = useState<string>(offices[0]?.id || '');
  const [showNewCompany, setShowNewCompany] = useState(false);
  const [savingCompany, setSavingCompany] = useState(false);
  const [newCompany, setNewCompany] = useState({
    name: '',
    contactPerson: '',
    contactNumber: '',
    contactEmail: '',
    country: 'India',
    state: '',
    city: '',
  });

  const [showNewOffice, setShowNewOffice] = useState(false);
  const [savingOffice, setSavingOffice] = useState(false);
  const [newOffice, setNewOffice] = useState({
    name: '',
    address: '',
    country: 'India',
    state: '',
    city: '',
    pinCode: '',
    lat: 30.675883,
    lng: 76.740344,
    coordsResolved: false,
  });

  // Step 2: Shift & Date
  const [selectedShiftId, setSelectedShiftId] = useState<string>(shifts[0]?.id || '');
  const [rosterDate, setRosterDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [tripType, setTripType] = useState<'pickup' | 'drop'>('pickup');
  const [maxRideMin, setMaxRideMin] = useState<number>(activeCompany?.settings?.maxRideDurationMin ?? 60);

  const [showAddShift, setShowAddShift] = useState(false);
  const [savingShift, setSavingShift] = useState(false);
  const [newShiftName, setNewShiftName] = useState('');
  const [newShiftStart, setNewShiftStart] = useState('17:30');
  const [newShiftEnd, setNewShiftEnd] = useState('02:30');
  const [newShiftReporting, setNewShiftReporting] = useState('17:15');

  // Step 3: Drafts + Real Save Verified Employees tracking
  const [drafts, setDrafts] = useState<ExtractedEmployeeDraft[]>([]);
  const [savedDbIdsByTemp, setSavedDbIdsByTemp] = useState<Record<string, string>>({});
  const [savingVerified, setSavingVerified] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<SaveFeedback | null>(null);
  const [draftHydrated, setDraftHydrated] = useState(false);

  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [uploadSessionId] = useState<string>(() => `sess_${Date.now()}_${Math.floor(Math.random() * 10000)}`);
  const [privacyConsent, setPrivacyConsent] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [activePreviewFileId, setActivePreviewFileId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sheetInputRef = useRef<HTMLInputElement | null>(null);

  // Spreadsheet mapping
  const [sheetHeaders, setSheetHeaders] = useState<string[]>([]);
  const [sheetRows, setSheetRows] = useState<Record<string, unknown>[]>([]);
  const [sheetFileName, setSheetFileName] = useState('');
  const [sheetMapping, setSheetMapping] = useState<SpreadsheetColumnMapping | null>(null);

  // Manual employee quick form
  const [manualName, setManualName] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [manualMobile, setManualMobile] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [manualCity, setManualCity] = useState(activeCompany?.city || '');
  const [manualState, setManualState] = useState(activeCompany?.state || '');
  const [manualPin, setManualPin] = useState('');

  // Step 4: Location verification (strict 5-state + controlled batch + confirmed manual pin)
  const [geocodingAll, setGeocodingAll] = useState(false);
  const [geocodingRowId, setGeocodingRowId] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number; currentName: string } | null>(null);
  const cancelBatchRef = useRef(false);
  const [pinModalDraftId, setPinModalDraftId] = useState<string | null>(null);
  const [pinSearchQuery, setPinSearchQuery] = useState('');
  const [pinSearching, setPinSearching] = useState(false);
  const [pendingDraftPin, setPendingDraftPin] = useState<{ lat: number; lng: number; label?: string } | null>(null);

  // Step 5: Route generation + post-route cab assignment (NO vehicle registration required first!)
  const [optimizing, setOptimizing] = useState(false);
  const [generatedRoster, setGeneratedRoster] = useState<Roster | null>(null);
  const [optError, setOptError] = useState<string | null>(null);
  const [selectedCabId, setSelectedCabId] = useState<string | null>(null);
  const [includeApproximate, setIncludeApproximate] = useState(true);
  const [preferredMaxGroupSize, setPreferredMaxGroupSize] = useState<number>(6);
  const [autoAssigning, setAutoAssigning] = useState(false);
  const [assignWarnings, setAssignWarnings] = useState<string[]>([]);
  const [savingEdits, setSavingEdits] = useState(false);
  const [showQuickAddVehicle, setShowQuickAddVehicle] = useState(false);
  const [quickVehNum, setQuickVehNum] = useState('');
  const [quickVehCap, setQuickVehCap] = useState(4);
  const [quickVehType, setQuickVehType] = useState('Sedan (4-Seater)');
  const [addingVeh, setAddingVeh] = useState(false);

  // Keep office/shift synced when company changes
  useEffect(() => {
    setSelectedOfficeId((prev) => (offices.some((o) => o.id === prev) ? prev : offices[0]?.id || ''));
  }, [offices]);

  useEffect(() => {
    setSelectedShiftId((prev) => (shifts.some((s) => s.id === prev) ? prev : shifts[0]?.id || ''));
  }, [shifts]);

  // Load persisted unfinished roster draft on company switch/page refresh
  useEffect(() => {
    if (!activeCompanyId) return;
    let cancelled = false;
    setDraftHydrated(false);
    apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/roster-draft`, {
      headers: { 'x-company-id': activeCompanyId },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        const d = data?.draft;
        if (d) {
          if (d.officeId) setSelectedOfficeId(d.officeId);
          if (d.shiftId) setSelectedShiftId(d.shiftId);
          if (d.rosterDate) setRosterDate(d.rosterDate);
          if (d.tripType === 'pickup' || d.tripType === 'drop') setTripType(d.tripType);
          if (Number.isFinite(d.maxRideMin)) setMaxRideMin(d.maxRideMin);
          if (Array.isArray(d.drafts)) setDrafts(d.drafts);
          if (d.currentStep >= 1 && d.currentStep <= 5) setStep(d.currentStep);
        } else {
          setDrafts([]);
        }
        setDraftHydrated(true);
      })
      .catch(() => {
        if (!cancelled) setDraftHydrated(true);
      });
    return () => {
      cancelled = true;
    };
  }, [activeCompanyId]);

  // Debounced auto-save of unfinished roster draft into SQLite
  useEffect(() => {
    if (!draftHydrated || !activeCompanyId) return;
    const timer = window.setTimeout(() => {
      apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/roster-draft`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-company-id': activeCompanyId,
        },
        body: JSON.stringify({
          officeId: selectedOfficeId,
          shiftId: selectedShiftId,
          rosterDate,
          tripType,
          maxRideMin,
          currentStep: step,
          drafts,
        }),
      }).catch(() => {});
    }, 850);
    return () => window.clearTimeout(timer);
  }, [draftHydrated, activeCompanyId, selectedOfficeId, selectedShiftId, rosterDate, tripType, maxRideMin, step, drafts]);

  const selectedOffice = offices.find((o) => o.id === selectedOfficeId) || offices[0];
  const selectedShift = shifts.find((s) => s.id === selectedShiftId) || shifts[0];

  const selectedDrafts = useMemo(() => drafts.filter((d) => d.selected && d.validationStatus !== 'rejected'), [drafts]);

  // Track which selected drafts are actually saved in the real database
  const unsavedDrafts = useMemo(
    () =>
      selectedDrafts.filter((d) => {
        if (savedDbIdsByTemp[d.tempId]) return false;
        const code = d.employeeCode.trim().toLowerCase();
        if (code && employees.some((e) => e.employeeCode.trim().toLowerCase() === code)) return false;
        if (employees.some((e) => e.id === d.tempId)) return false;
        return true;
      }),
    [selectedDrafts, savedDbIdsByTemp, employees]
  );

  // Relevant saved employees for this shift/office roster
  const savedEmployeesForRoster = useMemo(() => {
    if (employees.length === 0) return [];
    const byShiftAndOffice = employees.filter(
      (e) =>
        e.status === 'active' &&
        (!selectedOffice || !e.officeId || e.officeId === selectedOffice.id) &&
        (!selectedShift || !e.shiftId || e.shiftId === selectedShift.id)
    );
    return byShiftAndOffice.length > 0 ? byShiftAndOffice : employees.filter((e) => e.status === 'active');
  }, [employees, selectedOffice, selectedShift]);

  const verifiedDrafts = useMemo(
    () =>
      selectedDrafts.filter(
        (d) =>
          typeof d.lat === 'number' &&
          typeof d.lng === 'number' &&
          isStrictVerifiedStatus(resolveEmployeeVerificationStatus(d))
      ),
    [selectedDrafts]
  );
  const needsVerificationDrafts = useMemo(
    () =>
      selectedDrafts.filter(
        (d) =>
          !(
            typeof d.lat === 'number' &&
            typeof d.lng === 'number' &&
            isStrictVerifiedStatus(resolveEmployeeVerificationStatus(d))
          )
      ),
    [selectedDrafts]
  );

  // Centralized Readiness Validator (drives Step statuses AND Step 5 button state + explanation!)
  const readiness = useMemo(
    () =>
      evaluateRosterReadiness({
        companyId: activeCompanyId,
        office: selectedOffice,
        shift: selectedShift,
        rosterDate,
        savedEmployees: savedEmployeesForRoster,
        selectedDraftCount: selectedDrafts.length,
        unsavedDraftCount: unsavedDrafts.length,
        vehicles,
        integrations,
        hasGeneratedRoster: Boolean(generatedRoster),
        assignedCount: generatedRoster ? generatedRoster.assignedEmployees : undefined,
        unassignedCount: generatedRoster ? generatedRoster.unassigned.length : undefined,
        routingAvailable: true,
        includeApproximate,
      }),
    [activeCompanyId, selectedOffice, selectedShift, rosterDate, savedEmployeesForRoster, selectedDrafts.length, unsavedDrafts.length, vehicles, integrations, generatedRoster, includeApproximate]
  );

  const duplicateCount = useMemo(() => drafts.filter((d) => d.isDuplicate).length, [drafts]);
  const activePreviewFile = useMemo(
    () => uploadQueue.find((q) => q.id === activePreviewFileId) || uploadQueue.find((q) => Boolean(q.previewUrl)),
    [uploadQueue, activePreviewFileId]
  );
  const pinModalDraft = drafts.find((d) => d.tempId === pinModalDraftId) || null;

  // --- Handlers ---
  const handleCreateCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCompany.name.trim()) return;
    setSavingCompany(true);
    try {
      const created = await registerCompany({
        name: newCompany.name.trim(),
        contactPerson: newCompany.contactPerson.trim(),
        contactNumber: newCompany.contactNumber.trim(),
        contactEmail: newCompany.contactEmail.trim(),
        country: newCompany.country.trim() || 'India',
        state: newCompany.state.trim(),
        city: newCompany.city.trim(),
        status: 'active',
        planId: 'growth',
      });
      setActiveCompanyId(created.id);
      setNewCompany({ name: '', contactPerson: '', contactNumber: '', contactEmail: '', country: 'India', state: '', city: '' });
      setShowNewCompany(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create company.', 'error');
    } finally {
      setSavingCompany(false);
    }
  };

  const handleSaveNewOffice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCompanyId) {
      showToast('Select or create a company first.', 'error');
      return;
    }
    if (!newOffice.name.trim() || !newOffice.address.trim() || !newOffice.city.trim()) {
      showToast('Office name, complete address, and city are required.', 'error');
      return;
    }
    setSavingOffice(true);
    try {
      const saved = await upsertOffice({
        id: '',
        companyId: activeCompanyId,
        name: newOffice.name.trim(),
        address: newOffice.address.trim(),
        country: newOffice.country.trim() || 'India',
        state: newOffice.state.trim(),
        city: newOffice.city.trim(),
        pinCode: newOffice.pinCode.trim(),
        lat: Number(newOffice.lat),
        lng: Number(newOffice.lng),
      });
      setSelectedOfficeId(saved.id);
      setShowNewOffice(false);
      setNewOffice({ name: '', address: '', country: 'India', state: '', city: '', pinCode: '', lat: 30.675883, lng: 76.740344, coordsResolved: false });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save office.', 'error');
    } finally {
      setSavingOffice(false);
    }
  };

  const handleCreateCustomShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newShiftName.trim()) return;
    setSavingShift(true);
    try {
      const crosses = detectCrossesMidnight(newShiftStart, newShiftEnd);
      const created = await upsertShift({
        id: '',
        companyId: activeCompanyId,
        name: newShiftName.trim(),
        type: crosses ? 'night' : 'custom',
        startTime: newShiftStart,
        endTime: newShiftEnd,
        reportingTime: newShiftReporting,
        crossesMidnight: crosses,
        pickupWindowMinutes: 60,
      });
      setSelectedShiftId(created.id);
      setNewShiftName('');
      setShowAddShift(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save shift.', 'error');
    } finally {
      setSavingShift(false);
    }
  };

  const updateDraftField = (tempId: string, patch: Partial<ExtractedEmployeeDraft>) => {
    setDrafts((prev) =>
      recomputeDraftValidation(
        prev.map((d) => (d.tempId === tempId ? { ...d, ...patch } : d)),
        employees
      )
    );
    // If coordinates updated on an already-saved DB employee, sync immediately to SQLite!
    const dbId = savedDbIdsByTemp[tempId] || employees.find((e) => e.id === tempId)?.id;
    if (dbId && (typeof patch.lat === 'number' || typeof patch.lng === 'number')) {
      const emp = employees.find((e) => e.id === dbId);
      if (emp) {
        void upsertEmployee({
          ...emp,
          lat: patch.lat ?? emp.lat,
          lng: patch.lng ?? emp.lng,
          geocodeStatus: patch.geocodeStatus || 'verified',
        });
      }
    }
  };

  const removeDraft = (tempId: string) => {
    setDrafts((prev) => prev.filter((d) => d.tempId !== tempId));
  };

  const handleMergeDuplicates = () => {
    const res = mergeDuplicateDrafts(drafts);
    setDrafts(recomputeDraftValidation(res.merged, employees));
    showToast(
      res.removedCount > 0
        ? `Merged ${res.removedCount} duplicate employee record${res.removedCount === 1 ? '' : 's'}.`
        : 'No duplicate records found.'
    );
  };

  const handleLoadExistingShiftEmployees = () => {
    if (employees.length === 0) {
      showToast('No saved employees found in the database for this company yet.', 'info');
      return;
    }
    const matching = employees.filter((e) => !selectedShift || e.shiftId === selectedShift.id);
    const source = matching.length > 0 ? matching : employees;
    const imported: ExtractedEmployeeDraft[] = source.map((e) => {
      const hasCoords = typeof e.lat === 'number' && typeof e.lng === 'number';
      return {
        tempId: e.id,
        sourceFileId: 'directory',
        sourceFileName: 'Saved Employees',
        employeeCode: e.employeeCode,
        name: e.name,
        phone: e.address?.mobile || '',
        email: e.address?.email || '',
        addressLine: e.address?.addressLine || e.locality || '',
        city: e.city,
        state: e.address?.state || '',
        pinCode: e.address?.pinCode || '',
        shiftName: selectedShift?.name || '',
        pickupOrDrop: e.serviceType,
        officeName: selectedOffice?.name || '',
        confidence: 'high',
        uncertainFields: [],
        issues: [],
        validationStatus: hasCoords ? 'valid' : 'needs_review',
        isDuplicate: false,
        selected: true,
        lat: e.lat,
        lng: e.lng,
        geocodeStatus: hasCoords ? 'verified' : 'needs_review',
      };
    });
    const mapPatch: Record<string, string> = {};
    source.forEach((e) => { mapPatch[e.id] = e.id; });
    setSavedDbIdsByTemp((prev) => ({ ...prev, ...mapPatch }));
    setDrafts(recomputeDraftValidation(imported, employees));
    showToast(`Loaded ${imported.length} saved employee${imported.length === 1 ? '' : 's'} from database.`);
  };

  const handleAddManualEmployee = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualName.trim() || !manualAddress.trim() || !manualCity.trim()) {
      showToast('Please enter Name, Residential Address, and City.', 'error');
      return;
    }
    const entry: ExtractedEmployeeDraft = {
      tempId: `man-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      sourceFileId: 'manual',
      sourceFileName: 'Manual Entry',
      employeeCode: manualCode.trim(),
      name: manualName.trim(),
      phone: manualMobile.trim(),
      addressLine: normalizeAddressString(manualAddress),
      city: manualCity.trim(),
      state: manualState.trim(),
      pinCode: manualPin.trim(),
      shiftName: selectedShift?.name || '',
      pickupOrDrop: tripType,
      officeName: selectedOffice?.name || '',
      confidence: 'high',
      uncertainFields: [],
      issues: [],
      validationStatus: 'valid',
      isDuplicate: false,
      selected: true,
      geocodeStatus: 'pending',
    };
    setDrafts((prev) => recomputeDraftValidation([entry, ...prev], employees));
    setManualName('');
    setManualCode('');
    setManualMobile('');
    setManualAddress('');
    setManualPin('');
    showToast(`Added "${entry.name}". Click "Save Verified Employees" to save to database.`);
  };

  // Real multipart/form-data upload + server-side OCR
  const processOcrItem = async (item: UploadQueueItem) => {
    if (!privacyConsent) {
      showToast('Confirm privacy authorization before uploading employee documents.', 'error');
      return;
    }

    setUploadQueue((prev) =>
      prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading', progress: 5, error: undefined } : q))
    );

    try {
      const formData = new FormData();
      formData.append('file', item.file, item.fileName);
      formData.append('companyId', activeCompanyId);
      formData.append('uploadSessionId', uploadSessionId);
      formData.append('consentConfirmed', 'true');
      formData.append('mode', item.mimeType === 'application/pdf' ? 'document' : 'image');
      formData.append('knownShifts', JSON.stringify(shifts.map((s) => s.name)));
      formData.append('knownOffices', JSON.stringify(offices.map((o) => o.name)));

      const result = await new Promise<{ ok: boolean; status: number; data: Record<string, unknown> }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/smart-upload/extract', true);
        xhr.setRequestHeader('x-company-id', activeCompanyId);

        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable) {
            const pct = Math.min(60, Math.max(8, Math.round((evt.loaded / evt.total) * 60)));
            setUploadQueue((prev) =>
              prev.map((q) => (q.id === item.id ? { ...q, status: pct >= 58 ? 'processing' : 'uploading', progress: pct } : q))
            );
          }
        };
        xhr.upload.onload = () => {
          setUploadQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, status: 'processing', progress: 72 } : q))
          );
        };
        xhr.onerror = () => reject(new Error('Network error while uploading file.'));
        xhr.ontimeout = () => reject(new Error('Upload timed out. Please retry with a clearer or smaller file.'));
        xhr.timeout = 90000;
        xhr.onload = () => {
          let parsed: Record<string, unknown> = {};
          try {
            parsed = JSON.parse(xhr.responseText || '{}');
          } catch {
            parsed = { error: `Unexpected server response (HTTP ${xhr.status}).` };
          }
          resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data: parsed });
        };
        xhr.send(formData);
      });

      const data = result.data;
      if (!result.ok) {
        const errMsg = String(data.error || `Could not extract employee rows (HTTP ${result.status}).`);
        setUploadQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: 'error',
                  progress: 0,
                  error: errMsg,
                  serverUploadId: typeof data.uploadId === 'string' ? data.uploadId : q.serverUploadId,
                  privateFileUrl: typeof data.privateFileUrl === 'string' ? data.privateFileUrl : q.privateFileUrl,
                }
              : q
          )
        );
        return;
      }

      const rawRecords: Array<Record<string, unknown>> = Array.isArray(data.records)
        ? (data.records as Array<Record<string, unknown>>)
        : [];
      const detectedMime = String(data.detectedMimeType || item.mimeType);
      const serverUploadId = typeof data.uploadId === 'string' ? data.uploadId : undefined;
      const privateFileUrl = typeof data.privateFileUrl === 'string' ? data.privateFileUrl : undefined;
      const pagesDetected = Number(data.pagesDetected) || 1;

      const extracted: ExtractedEmployeeDraft[] = rawRecords.map((rec, idx) => ({
        tempId: `ocr-${item.id}-${idx}`,
        sourceFileId: item.id,
        sourceFileName: String(data.fileName || item.fileName),
        pageNumber: Number(rec.pageNumber) || 1,
        employeeCode: String(rec.employeeCode || '').trim(),
        name: String(rec.name || '').trim(),
        phone: String(rec.phone || '').trim(),
        email: String(rec.email || '').trim(),
        addressLine: normalizeAddressString(String(rec.addressLine || '')),
        city: String(rec.city || '').trim(),
        state: String(rec.state || '').trim(),
        pinCode: String(rec.pinCode || '').trim(),
        shiftName: String(rec.shiftName || selectedShift?.name || '').trim(),
        pickupOrDrop: rec.pickupOrDrop === 'pickup' || rec.pickupOrDrop === 'drop' ? rec.pickupOrDrop : tripType,
        officeName: String(rec.officeName || selectedOffice?.name || '').trim(),
        confidence: rec.confidence === 'high' || rec.confidence === 'medium' ? rec.confidence : 'low',
        uncertainFields: Array.isArray(rec.uncertainFields) ? rec.uncertainFields.map(String) : [],
        issues: Array.isArray(rec.issues) ? rec.issues.map(String) : [],
        validationStatus: 'needs_review',
        isDuplicate: false,
        selected: true,
        geocodeStatus: 'pending',
      }));

      setDrafts((prev) => recomputeDraftValidation([...prev, ...extracted], employees));
      setUploadQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? { ...q, mimeType: detectedMime, serverUploadId, privateFileUrl, pagesDetected, status: 'done', progress: 100, extractedCount: extracted.length }
            : q
        )
      );
      addDocumentUpload({
        fileName: String(data.fileName || item.fileName),
        fileSizeBytes: Number(data.sizeBytes || item.sizeBytes),
        mimeType: detectedMime,
        mode: detectedMime === 'application/pdf' ? 'document' : 'image',
        status: extracted.length > 0 ? 'completed' : 'partial',
        extractedCount: extracted.length,
        verifiedCount: 0,
        rejectedCount: 0,
        retentionPolicy: '30d',
        pagesDetected,
      });
      showToast(
        extracted.length > 0
          ? `Extracted ${extracted.length} employee row${extracted.length === 1 ? '' : 's'} from ${item.fileName}. Review and click "Save Verified Employees".`
          : `Uploaded ${item.fileName}, but no readable employee rows were found.`
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Network error while uploading the document.';
      setUploadQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'error', progress: 0, error: errMsg } : q))
      );
    }
  };

  const removeUploadItem = async (item: UploadQueueItem) => {
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    if (item.serverUploadId) {
      apiFetch(`/api/uploads/${encodeURIComponent(activeCompanyId)}/${encodeURIComponent(item.serverUploadId)}?companyId=${encodeURIComponent(activeCompanyId)}`, {
        method: 'DELETE',
        headers: { 'x-company-id': activeCompanyId },
      }).catch(() => {});
    }
    setUploadQueue((prev) => prev.filter((q) => q.id !== item.id));
    setDrafts((prev) => prev.filter((d) => d.sourceFileId !== item.id));
    if (activePreviewFileId === item.id) setActivePreviewFileId(null);
    showToast(`Removed "${item.fileName}".`);
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);

    for (const file of files) {
      const check = validateUploadFile(file);
      if (!check.valid || !check.mode) {
        showToast(check.error || 'Unsupported file.', 'error');
        continue;
      }
      if (check.mode === 'spreadsheet') {
        try {
          const buf = await file.arrayBuffer();
          const wb = XLSX.read(buf, { type: 'array' });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
          if (!rows.length) {
            showToast(`"${file.name}" has no data rows.`, 'error');
            continue;
          }
          setSheetFileName(file.name);
          setSheetHeaders(Object.keys(rows[0]));
          setSheetRows(rows);
          setSheetMapping(autoDetectSpreadsheetMapping(Object.keys(rows[0])));
          setInputTab('spreadsheet');
          showToast(`Loaded ${rows.length} rows from ${file.name}. Confirm columns and click Import.`);
        } catch {
          showToast(`Could not read spreadsheet "${file.name}".`, 'error');
        }
        continue;
      }
      if (!privacyConsent) {
        showToast('Please check the privacy permission box before uploading images or PDFs.', 'error');
        return;
      }
      const id = `upl-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
      const mimeType = normalizeMimeType(file);
      const previewUrl =
        mimeType.startsWith('image/') || mimeType === 'application/pdf' ? URL.createObjectURL(file) : undefined;
      const item: UploadQueueItem = {
        id,
        file,
        fileName: file.name,
        sizeBytes: file.size,
        mimeType,
        previewUrl,
        status: 'queued',
        progress: 0,
        extractedCount: 0,
      };
      setUploadQueue((prev) => [item, ...prev]);
      if (previewUrl) setActivePreviewFileId(id);
      await processOcrItem(item);
    }
  };

  const handleApplySheetMapping = () => {
    if (!sheetMapping || !sheetRows.length) return;
    const mapped = parseSpreadsheetRowsToDrafts(sheetRows, sheetMapping, `xls-${Date.now()}`, sheetFileName);
    setDrafts((prev) => recomputeDraftValidation([...prev, ...mapped], employees));
    setSheetRows([]);
    setSheetHeaders([]);
    setSheetMapping(null);
    showToast(`Added ${mapped.length} rows from ${sheetFileName}. Review and click "Save Verified Employees".`);
  };

  // REAL Save Verified Employees (transactional DB write, double-click locked, per-record feedback)
  const handleSaveVerifiedEmployees = async (allowUpdateExisting = false) => {
    if (savingVerified) return;
    if (!selectedOffice) {
      showToast('Select or add an office in Step 1 before saving employees.', 'error');
      return;
    }
    if (!selectedShift) {
      showToast('Select or add a shift in Step 2 before saving employees.', 'error');
      return;
    }
    if (selectedDrafts.length === 0) {
      showToast('Select at least one employee record to save.', 'error');
      return;
    }

    setSavingVerified(true);
    setSaveFeedback(null);
    try {
      const payload = selectedDrafts.map((d) => ({
        tempId: d.tempId,
        employeeCode: d.employeeCode.trim(),
        name: d.name.trim(),
        phone: d.phone.trim(),
        email: d.email?.trim() || '',
        addressLine: d.addressLine.trim(),
        city: d.city.trim(),
        state: d.state.trim(),
        pinCode: d.pinCode.trim(),
        serviceType: d.pickupOrDrop || tripType,
        lat: typeof d.lat === 'number' ? d.lat : undefined,
        lng: typeof d.lng === 'number' ? d.lng : undefined,
        verificationStatus: resolveEmployeeVerificationStatus(d),
        verificationReason: d.verificationReason || '',
        verificationConfidence: d.verificationConfidence,
        geocodePrecision: d.geocodePrecision || 'unknown',
        pinCodeStatus: d.pinCodeStatus,
        verificationProvider: d.verificationProvider || '',
        verifiedDisplayName: d.geocodeDisplayName || '',
        sourceFileName: d.sourceFileName,
      }));

      const res = await saveVerifiedEmployees(selectedOffice.id, selectedShift.id, payload, allowUpdateExisting);
      const idPatch: Record<string, string> = {};
      const codePatch: Record<string, string> = {};
      res.saved.forEach((emp) => {
        const matched = selectedDrafts.find(
          (d) =>
            (d.employeeCode && d.employeeCode.toLowerCase() === emp.employeeCode.toLowerCase()) ||
            (d.name.toLowerCase() === emp.name.toLowerCase() && d.addressLine.toLowerCase() === (emp.address?.addressLine || '').toLowerCase())
        );
        if (matched) {
          idPatch[matched.tempId] = emp.id;
          codePatch[matched.tempId] = emp.employeeCode;
        }
      });

      if (Object.keys(idPatch).length > 0) {
        setSavedDbIdsByTemp((prev) => ({ ...prev, ...idPatch }));
        setDrafts((prev) =>
          recomputeDraftValidation(
            prev.map((d) => (idPatch[d.tempId] ? { ...d, employeeCode: codePatch[d.tempId] || d.employeeCode } : d)),
            [...employees, ...res.saved]
          )
        );
      }

      setSaveFeedback({
        savedCount: res.saved.length,
        duplicates: res.duplicates.map((x) => ({ name: x.name, employeeCode: x.employeeCode, reason: x.reason })),
        failed: res.failed,
      });

      if (res.saved.length > 0) {
        showToast(
          `Saved ${res.saved.length} employee${res.saved.length === 1 ? '' : 's'} to database.${
            res.failed.length ? ` ${res.failed.length} failed.` : ''
          }${res.duplicates.length ? ` ${res.duplicates.length} duplicate(s) skipped.` : ''}`
        );
      } else if (res.duplicates.length > 0 && res.failed.length === 0) {
        showToast(`${res.duplicates.length} record(s) already exist in the database. Click "Update Existing" if you want to overwrite them.`, 'info');
      } else if (res.failed.length > 0) {
        showToast(`${res.failed.length} record(s) failed validation. Check details below.`, 'error');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Database save failed.';
      setSaveFeedback({ savedCount: 0, duplicates: [], failed: [], error: msg });
      showToast(msg, 'error');
    } finally {
      setSavingVerified(false);
    }
  };

  // Step 4: Strict geocoding + persisting coordinates to DB when employee is already saved
  const geocodeSingleDraft = async (draft: ExtractedEmployeeDraft, customQuery?: string) => {
    const query = (customQuery || buildGeocodeQuery(draft)).trim();
    if (query.length < 4) {
      updateDraftField(draft.tempId, {
        geocodeStatus: 'invalid',
        verificationStatus: 'failed',
        verificationReason: 'Address too short to verify.',
        geocodeError: 'Address too short to search',
      });
      return 'failed' as const;
    }
    setGeocodingRowId(draft.tempId);
    try {
      const res = await apiFetch('/api/geocode/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          expectedCity: draft.city || undefined,
          expectedState: draft.state || undefined,
          expectedPinCode: draft.pinCode || undefined,
          expectedLocality: draft.sector || undefined,
          referenceLat: selectedOffice?.lat,
          referenceLng: selectedOffice?.lng,
        }),
      });
      const data = await res.json();
      const primary = data?.primary;
      if (!res.ok || !primary) {
        updateDraftField(draft.tempId, {
          geocodeStatus: 'invalid',
          verificationStatus: 'failed',
          verificationReason: data?.verificationReason || data?.error || 'Location not found',
          geocodeError: data?.error || 'Location not found',
        });
        return 'failed' as const;
      }
      const strict = (primary.strictStatus || 'needs_review') as NonNullable<ExtractedEmployeeDraft['verificationStatus']>;
      const acceptCoords = strict !== 'failed';
      const acceptPin = (strict === 'auto_verified' || strict === 'approximate') && Boolean(primary.pinCode);
      updateDraftField(draft.tempId, {
        lat: acceptCoords ? Number(primary.lat) : undefined,
        lng: acceptCoords ? Number(primary.lng) : undefined,
        geocodeStatus: verificationToLegacyGeocodeStatus(strict),
        verificationStatus: strict,
        verificationReason: primary.verificationReason || '',
        verificationConfidence: primary.confidence || 'low',
        geocodePrecision: acceptCoords ? (primary.precision || 'unknown') : 'unknown',
        pinCode: acceptPin ? primary.pinCode : draft.pinCode,
        pinCodeStatus: acceptPin ? (primary.pinCodeStatus || draft.pinCodeStatus) : draft.pinCodeStatus,
        verificationProvider: primary.provider || '',
        geocodeDisplayName: primary.displayName || query,
        geocodeError: acceptCoords ? undefined : primary.verificationReason || 'Rejected invalid match.',
      });
      // Also persist immediately to SQLite if this draft corresponds to an already-saved employee
      const dbId = savedDbIdsByTemp[draft.tempId];
      if (dbId) {
        apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/employees/${encodeURIComponent(dbId)}/verification`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'x-company-id': activeCompanyId },
          body: JSON.stringify({
            lat: acceptCoords ? Number(primary.lat) : null,
            lng: acceptCoords ? Number(primary.lng) : null,
            verificationStatus: strict,
            verificationReason: primary.verificationReason || '',
            verificationConfidence: primary.confidence || 'low',
            geocodePrecision: acceptCoords ? (primary.precision || 'unknown') : 'unknown',
            pinCode: acceptPin ? primary.pinCode : undefined,
            pinCodeStatus: acceptPin ? (primary.pinCodeStatus || undefined) : undefined,
            verificationProvider: primary.provider || '',
            verifiedDisplayName: primary.displayName || query,
          }),
        }).catch(() => {});
      }
      return strict;
    } catch {
      updateDraftField(draft.tempId, {
        geocodeStatus: 'needs_review',
        verificationStatus: 'needs_review',
        verificationReason: 'Network error while searching address.',
        geocodeError: 'Network error while searching address',
      });
      return 'failed' as const;
    } finally {
      setGeocodingRowId(null);
    }
  };

  const handleBatchGeocode = async (onlyFailed = false) => {
    if (geocodingAll) return;
    const targets = selectedDrafts.filter((d) => {
      const st = resolveEmployeeVerificationStatus(d);
      if (onlyFailed) return st === 'failed' || st === 'needs_review';
      return st !== 'manually_verified' && !isStrictVerifiedStatus(st);
    });
    if (targets.length === 0) {
      showToast(
        onlyFailed
          ? 'No failed or unreviewed addresses remaining.'
          : 'All selected employee addresses are already strictly verified.',
        'info'
      );
      return;
    }
    cancelBatchRef.current = false;
    setGeocodingAll(true);
    setBatchProgress({ done: 0, total: targets.length, currentName: '' });
    let autoOk = 0;
    let approx = 0;
    let review = 0;
    let failed = 0;
    for (let i = 0; i < targets.length; i++) {
      if (cancelBatchRef.current) break;
      const d = targets[i];
      setBatchProgress({ done: i, total: targets.length, currentName: d.name });
      const status = await geocodeSingleDraft(d);
      if (status === 'auto_verified' || status === 'manually_verified') autoOk += 1;
      else if (status === 'approximate') approx += 1;
      else if (status === 'failed') failed += 1;
      else review += 1;
      setBatchProgress({ done: i + 1, total: targets.length, currentName: d.name });
      if (!cancelBatchRef.current && i < targets.length - 1) {
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    setGeocodingAll(false);
    showToast(
      `Checked ${autoOk + approx + review + failed}/${targets.length}: ${autoOk} matched, ${approx} approximate, ${review} needs review, ${failed} failed.`
    );
  };

  const handleQuickAddVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickVehNum.trim()) return;
    setAddingVeh(true);
    try {
      await upsertVehicle({
        id: '',
        companyId: activeCompanyId,
        vehicleNumber: quickVehNum.trim().toUpperCase(),
        vehicleType: quickVehType,
        capacity: Math.max(1, Math.min(60, Number(quickVehCap) || 4)),
        vendorId: vendors[0]?.id || '',
        available: true,
        status: 'active',
      });
      setQuickVehNum('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add vehicle.', 'error');
    } finally {
      setAddingVeh(false);
    }
  };

  // Step 5: Generate Optimized Routes (calls real backend job, OSRM matrix, saves roster in SQLite!)
  const handleGenerateRoutes = async () => {
    if (!readiness.ready) {
      setOptError(readiness.primaryReason || 'Complete the required steps before generating routes.');
      return;
    }
    if (!selectedOffice || !selectedShift) return;

    setOptimizing(true);
    setOptError(null);
    setAssignWarnings([]);
    try {
      const empSource = savedEmployeesForRoster.filter((e) => e.status === 'active');
      const availableVehicles = vehicles.filter((v) => v.available && v.status === 'active');
      const constraints = {
        maxRideDurationMin: maxRideMin,
        maxDetourRatio: activeCompany?.settings?.maxDetourRatio ?? 1.8,
        pickupWindowMinutes: selectedShift.pickupWindowMinutes || 60,
        bufferBeforeReportingMin: 15,
        serviceTimePerStopMin: 2,
      };
      const weights = { distanceWeight: 70, durationWeight: 80, detourWeight: 60, balanceWeight: 50 };

      const res = await apiFetch('/api/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-company-id': activeCompanyId },
        body: JSON.stringify({
          office: selectedOffice,
          shift: selectedShift,
          rosterDate,
          tripType,
          includeApproximate,
          preferredMaxGroupSize,
          employees: empSource.map(({ address: _addr, ...rest }) => rest),
          vehicles: availableVehicles,
          drivers,
          vendors,
          constraints,
          weights,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOptError(data.error || 'Could not generate automatic routes.');
        return;
      }

      const roster: Roster | null = data.roster || null;
      if (roster) {
        setGeneratedRoster(roster);
        setSelectedCabId(roster.routes[0]?.id || null);
        // Already persisted inside /api/optimize SQLite transaction — hydrate state without double-POSTing
        hydratePersistedRoster(roster);
        return;
      }

      const primary = Array.isArray(data.alternatives) ? data.alternatives[0] : null;
      if (!primary) {
        setOptError('The routing engine returned no feasible cab routes. Check locations and vehicle capacity.');
        return;
      }
      const now = new Date().toISOString();
      const built: Roster = {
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
        routingProvider: String(data.routingProvider || 'OSRM Road Matrix'),
        solverEngine: String(data.solverEngine || 'SmartCab Routing Engine'),
        totalEmployees: empSource.length,
        assignedEmployees: primary.assignedEmployees,
        totalDistanceKm: primary.totalDistanceKm,
        totalDurationMin: primary.totalDurationMin,
        routes: primary.routes,
        unassigned: primary.unassigned,
        constraints,
        weights,
        createdAt: now,
        updatedAt: now,
      };
      const saved = await saveRoster(built);
      setGeneratedRoster(saved);
      setSelectedCabId(saved.routes[0]?.id || null);
    } catch {
      setOptError('Network error while contacting the routing server. Please retry.');
    } finally {
      setOptimizing(false);
    }
  };

  const usesFallbackGeometry = useMemo(
    () => Boolean(generatedRoster?.routes.some((rt) => rt.geometrySource === 'straight_fallback')),
    [generatedRoster]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B1F3A]">Create New Roster</h1>
          <p className="mt-1 text-sm text-slate-600">
            Configure company, office, shift, saved employees, verified locations, and generate real road-based cab routes.
          </p>
        </div>
        {generatedRoster && (
          <button
            onClick={() => setView('map')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
          >
            Open Full Routes &amp; Map
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* 5-Step Progress Indicator (reflects actual saved DB data!) */}
      <nav aria-label="Roster creation steps" className="rounded-xl border border-slate-200 bg-white p-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
          {STEPS.map((st) => {
            const active = step === st.num;
            const status = readiness.stepStatuses[st.num];
            const badge = STATUS_BADGE[status];
            return (
              <button
                key={st.num}
                onClick={() => setStep(st.num)}
                className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                  active
                    ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
                    : status === 'completed'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : status === 'needs_attention'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span
                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold ${
                    active
                      ? 'bg-[#F5C518] text-[#0B1F3A]'
                      : status === 'completed'
                      ? 'bg-emerald-600 text-white'
                      : status === 'needs_attention'
                      ? 'bg-amber-500 text-white'
                      : 'bg-slate-300 text-slate-700'
                  }`}
                >
                  {status === 'completed' ? <Check className="h-3 w-3" /> : st.num}
                </span>
                <div className="min-w-0">
                  <div className="truncate font-semibold">{st.title}</div>
                  <div className={`text-[10px] font-medium ${active ? 'text-blue-100' : badge.cls}`}>
                    {badge.label}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </nav>

      {/* STEP 1: DYNAMIC COMPANY & OFFICE */}
      {step === 1 && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div>
            <h2 className="text-base font-bold text-[#0B1F3A]">Step 1 — Company &amp; Office Location</h2>
            <p className="mt-1 text-xs text-slate-500">Select an existing company and office, or add new ones directly to the database.</p>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {/* Company Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wide text-slate-600">Company</label>
                <button
                  type="button"
                  onClick={() => setShowNewCompany(!showNewCompany)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" /> Add New Company
                </button>
              </div>
              <select
                value={activeCompanyId}
                onChange={(e) => setActiveCompanyId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#0B1F3A] focus:border-[#1D4ED8] focus:outline-none"
              >
                {companies.length === 0 && <option value="">No companies yet</option>}
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}{c.city ? ` (${c.city})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Office Selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wide text-slate-600">Office Location</label>
                <button
                  type="button"
                  onClick={() => setShowNewOffice(!showNewOffice)}
                  disabled={!activeCompanyId}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" /> Add New Office
                </button>
              </div>
              <select
                value={selectedOffice?.id || ''}
                onChange={(e) => setSelectedOfficeId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-[#0B1F3A] focus:border-[#1D4ED8] focus:outline-none"
              >
                {offices.length === 0 && <option value="">No offices added for this company</option>}
                {offices.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} — {o.city}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Add New Company Inline Form */}
          {showNewCompany && (
            <form onSubmit={handleCreateCompany} className="rounded-xl border border-blue-200 bg-blue-50/40 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#0B1F3A]">Add New Company</h3>
                <button type="button" onClick={() => setShowNewCompany(false)} className="text-slate-500 hover:text-slate-800 cursor-pointer">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <input required value={newCompany.name} onChange={(e) => setNewCompany({ ...newCompany, name: e.target.value })} placeholder="Company Name *" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
                <input value={newCompany.contactPerson} onChange={(e) => setNewCompany({ ...newCompany, contactPerson: e.target.value })} placeholder="Contact Person (optional)" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
                <input value={newCompany.contactNumber} onChange={(e) => setNewCompany({ ...newCompany, contactNumber: e.target.value })} placeholder="Contact Number (optional)" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
                <input type="email" value={newCompany.contactEmail} onChange={(e) => setNewCompany({ ...newCompany, contactEmail: e.target.value })} placeholder="Email (optional)" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
                <input value={newCompany.country} onChange={(e) => setNewCompany({ ...newCompany, country: e.target.value })} placeholder="Country" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
                <input value={newCompany.state} onChange={(e) => setNewCompany({ ...newCompany, state: e.target.value })} placeholder="State" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
                <input value={newCompany.city} onChange={(e) => setNewCompany({ ...newCompany, city: e.target.value })} placeholder="City" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowNewCompany(false)} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold cursor-pointer">Cancel</button>
                <button type="submit" disabled={savingCompany} className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-5 py-2 text-xs font-semibold text-white disabled:opacity-60 cursor-pointer">
                  {savingCompany && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save Company
                </button>
              </div>
            </form>
          )}

          {/* Add New Office Inline Form with Address Autocomplete & Map Pin */}
          {showNewOffice && (
            <form onSubmit={handleSaveNewOffice} className="rounded-xl border border-blue-200 bg-blue-50/40 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#0B1F3A]">Add New Office (with Address Autocomplete)</h3>
                <button type="button" onClick={() => setShowNewOffice(false)} className="text-slate-500 hover:text-slate-800 cursor-pointer">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <div className="space-y-3 lg:col-span-6">
                  <input required value={newOffice.name} onChange={(e) => setNewOffice({ ...newOffice, name: e.target.value })} placeholder="Office Name * (e.g. Mohali HQ)" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600">Complete Office Address (type for suggestions)</label>
                    <AddressAutocomplete
                      value={newOffice.address}
                      onChange={(val) => setNewOffice({ ...newOffice, address: val })}
                      onSelect={(s) =>
                        setNewOffice({
                          ...newOffice,
                          address: s.addressLine,
                          country: s.country || newOffice.country,
                          state: s.state || newOffice.state,
                          city: s.city || newOffice.city,
                          pinCode: s.pinCode || newOffice.pinCode,
                          lat: s.lat,
                          lng: s.lng,
                          coordsResolved: true,
                        })
                      }
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input value={newOffice.country} onChange={(e) => setNewOffice({ ...newOffice, country: e.target.value })} placeholder="Country" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
                    <input value={newOffice.state} onChange={(e) => setNewOffice({ ...newOffice, state: e.target.value })} placeholder="State" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
                    <input required value={newOffice.city} onChange={(e) => setNewOffice({ ...newOffice, city: e.target.value })} placeholder="City *" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
                    <input value={newOffice.pinCode} onChange={(e) => setNewOffice({ ...newOffice, pinCode: e.target.value })} placeholder="PIN Code" className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input type="number" step="any" required value={newOffice.lat} onChange={(e) => setNewOffice({ ...newOffice, lat: Number(e.target.value) })} placeholder="Latitude" className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
                    <input type="number" step="any" required value={newOffice.lng} onChange={(e) => setNewOffice({ ...newOffice, lng: Number(e.target.value) })} placeholder="Longitude" className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button type="button" onClick={() => setShowNewOffice(false)} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold cursor-pointer">Cancel</button>
                    <button type="submit" disabled={savingOffice} className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-5 py-2 text-xs font-semibold text-white disabled:opacity-60 cursor-pointer">
                      {savingOffice && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save Office
                    </button>
                  </div>
                </div>
                <div className="lg:col-span-6">
                  <RouteMap
                    pickMode
                    heightClass="h-[260px]"
                    pickedCoords={{ lat: newOffice.lat, lng: newOffice.lng }}
                    onPickLocation={(c) => setNewOffice((prev) => ({ ...prev, lat: c.lat, lng: c.lng, coordsResolved: true }))}
                  />
                </div>
              </div>
            </form>
          )}

          {selectedOffice && (
            <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-[#F8FAFC] p-4">
              <Building2 className="h-5 w-5 text-[#1D4ED8] shrink-0 mt-0.5" />
              <div className="text-xs text-slate-700">
                <div className="font-bold text-[#0B1F3A]">{selectedOffice.name}</div>
                <div className="mt-0.5">
                  {selectedOffice.address}
                  {selectedOffice.city && !selectedOffice.address.includes(selectedOffice.city) ? `, ${selectedOffice.city}` : ''}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500">
                  GPS: {selectedOffice.lat.toFixed(6)}, {selectedOffice.lng.toFixed(6)}
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              onClick={() => setStep(2)}
              disabled={!activeCompanyId || !selectedOffice}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
            >
              Continue to Shift Selection
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {/* STEP 2: SHIFT & DATE */}
      {step === 2 && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0B1F3A]">Step 2 — Select Shift &amp; Trip Date</h2>
              <p className="mt-1 text-xs text-slate-500">
                Overnight shifts automatically place drop timings on the next calendar day ({activeCompany?.settings?.timezone || 'Asia/Kolkata'}).
              </p>
            </div>
            <button
              onClick={() => setShowAddShift(!showAddShift)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Add New Shift
            </button>
          </div>

          {showAddShift && (
            <form onSubmit={handleCreateCustomShift} className="rounded-lg border border-blue-200 bg-blue-50/50 p-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <input required value={newShiftName} onChange={(e) => setNewShiftName(e.target.value)} placeholder="Shift Name (e.g. Shift 3)" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs lg:col-span-2" />
                <input type="time" value={newShiftStart} onChange={(e) => setNewShiftStart(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
                <input type="time" value={newShiftEnd} onChange={(e) => setNewShiftEnd(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
                <button type="submit" disabled={savingShift} className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white cursor-pointer">
                  {savingShift ? 'Saving...' : 'Save Shift'}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                <label className="flex items-center gap-2">
                  Reporting Time:
                  <input type="time" value={newShiftReporting} onChange={(e) => setNewShiftReporting(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs" />
                </label>
                {detectCrossesMidnight(newShiftStart, newShiftEnd) && (
                  <span className="font-semibold text-amber-800">Overnight shift detected — end time rolls to next day.</span>
                )}
              </div>
            </form>
          )}

          {shifts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-600">
              No shifts configured for this company yet. Click <strong>Add New Shift</strong> above.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {shifts.map((s) => {
                const active = selectedShift?.id === s.id;
                return (
                  <button
                    key={s.id}
                    onClick={() => setSelectedShiftId(s.id)}
                    className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                      active ? 'border-[#1D4ED8] bg-blue-50/60' : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-sm font-bold text-[#0B1F3A]">
                        <Clock className={`h-4 w-4 ${active ? 'text-[#1D4ED8]' : 'text-slate-400'}`} />
                        {s.name}
                      </span>
                      {active && <CheckCircle2 className="h-4 w-4 text-[#1D4ED8]" />}
                    </div>
                    <div className="mt-1.5 font-mono text-sm font-semibold text-[#0B1F3A] tabular-nums">
                      {formatTime12Hour(s.startTime)} – {formatTime12Hour(s.endTime)}
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      {s.crossesMidnight ? 'Overnight shift (end time is next calendar day)' : 'Same-day shift'}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Roster Date</label>
              <input type="date" value={rosterDate} onChange={(e) => setRosterDate(e.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Trip Direction</label>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                {(['pickup', 'drop'] as const).map((dir) => (
                  <button
                    key={dir}
                    onClick={() => setTripType(dir)}
                    className={`rounded-lg border py-2 text-xs font-semibold cursor-pointer ${
                      tripType === dir ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {dir === 'pickup' ? 'Home → Office' : 'Office → Home'}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Max Ride Time (minutes)</label>
              <input type="number" min={20} max={150} value={maxRideMin} onChange={(e) => setMaxRideMin(Number(e.target.value) || 60)} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button onClick={() => setStep(1)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </button>
            <button onClick={() => setStep(3)} disabled={!selectedShift} className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer">
              Continue to Add Employees
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {/* STEP 3: ADD EMPLOYEES */}
      {step === 3 && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {[
              { id: 'image' as const, title: 'Upload Image / PDF', desc: 'Photos, WhatsApp screenshots, multi-page PDFs', icon: Camera },
              { id: 'spreadsheet' as const, title: 'Upload Excel / CSV', desc: 'Spreadsheets parsed securely in browser', icon: FileSpreadsheet },
              { id: 'manual' as const, title: 'Add Manually / Load Saved', desc: 'Type details or pull from database', icon: UserPlus },
            ].map((opt) => {
              const Icon = opt.icon;
              const active = inputTab === opt.id;
              return (
                <button
                  key={opt.id}
                  onClick={() => setInputTab(opt.id)}
                  className={`flex items-start gap-3 rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                    active ? 'border-[#1D4ED8] bg-blue-50/60' : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${active ? 'bg-[#1D4ED8] text-white' : 'bg-slate-100 text-[#0B1F3A]'}`}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="text-sm font-bold text-[#0B1F3A]">{opt.title}</div>
                    <div className="mt-0.5 text-xs text-slate-500">{opt.desc}</div>
                  </div>
                </button>
              );
            })}
          </div>

          {inputTab === 'image' && (
            <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <label className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950 cursor-pointer">
                <input type="checkbox" checked={privacyConsent} onChange={(e) => setPrivacyConsent(e.target.checked)} className="mt-0.5" />
                <span>I confirm permission to read employee names, phone numbers, and residential addresses from the uploaded images or PDFs.</span>
              </label>

              <div
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => { e.preventDefault(); setIsDragging(false); void handleFilesSelected(e.dataTransfer.files); }}
                className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-9 text-center transition-colors ${
                  isDragging ? 'border-[#1D4ED8] bg-blue-50' : 'border-slate-300 bg-[#F8FAFC] hover:border-[#1D4ED8]/60'
                }`}
              >
                <UploadCloud className="h-8 w-8 text-[#1D4ED8]" />
                <div className="mt-2 text-sm font-bold text-[#0B1F3A]">Drop employee photos, WhatsApp screenshots, or PDFs here</div>
                <div className="mt-1 text-xs text-slate-500">Supports multiple JPG, JPEG, PNG, WEBP, or PDF files (up to 10 MB each)</div>
                <button type="button" onClick={() => fileInputRef.current?.click()} className="mt-4 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer">
                  Browse Files
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".jpg,.jpeg,.png,.webp,.pdf,application/pdf,image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => { void handleFilesSelected(e.target.files); e.target.value = ''; }}
                />
              </div>

              {uploadQueue.length > 0 && (
                <div className="space-y-2">
                  {uploadQueue.map((q) => (
                    <div key={q.id} className="rounded-lg border border-slate-200 bg-white p-3 text-xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <button type="button" onClick={() => setActivePreviewFileId(q.id)} className="flex items-center gap-2 text-left cursor-pointer">
                          <FileText className="h-4 w-4 text-[#1D4ED8] shrink-0" />
                          <span className="font-semibold text-[#0B1F3A]">{q.fileName}</span>
                          <span className="text-slate-500">{formatFileSize(q.sizeBytes)}</span>
                        </button>
                        <div className="flex items-center gap-2">
                          {(q.status === 'uploading' || q.status === 'processing') && (
                            <span className="inline-flex items-center gap-1 text-[#1D4ED8] font-medium">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              {q.status === 'uploading' ? `Uploading (${q.progress}%)...` : 'Extracting records...'}
                            </span>
                          )}
                          {q.status === 'done' && (
                            <span className="text-emerald-700 font-semibold">
                              {q.extractedCount} row{q.extractedCount === 1 ? '' : 's'} extracted
                            </span>
                          )}
                          {q.status === 'error' && (
                            <button type="button" onClick={() => void processOcrItem(q)} className="inline-flex items-center gap-1 rounded border border-[#1D4ED8] px-2 py-0.5 text-[11px] font-semibold text-[#1D4ED8] hover:bg-blue-50 cursor-pointer">
                              <RefreshCw className="h-3 w-3" /> Retry
                            </button>
                          )}
                          <button type="button" onClick={() => void removeUploadItem(q)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer" aria-label={`Remove ${q.fileName}`}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      {(q.status === 'uploading' || q.status === 'processing') && (
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full bg-[#1D4ED8] transition-all duration-200" style={{ width: `${q.progress}%` }} />
                        </div>
                      )}
                      {q.status === 'error' && q.error && (
                        <div className="rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-800">{q.error}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {inputTab === 'spreadsheet' && (
            <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0B1F3A]">Upload Excel or CSV</h3>
                  <p className="text-xs text-slate-500">Parsed directly in your browser. Review before saving to the database.</p>
                </div>
                <button onClick={downloadSampleEmployeeTemplate} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer">
                  <Download className="h-3.5 w-3.5" /> Download Sample Excel
                </button>
              </div>
              <button onClick={() => sheetInputRef.current?.click()} className="flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-[#F8FAFC] p-8 text-center hover:border-[#1D4ED8]/60 cursor-pointer">
                <FileSpreadsheet className="h-8 w-8 text-[#1D4ED8]" />
                <div className="mt-2 text-sm font-bold text-[#0B1F3A]">Select .xlsx, .xls, or .csv file</div>
                <input ref={sheetInputRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { void handleFilesSelected(e.target.files); e.target.value = ''; }} />
              </button>

              {sheetMapping && sheetHeaders.length > 0 && (
                <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold text-[#0B1F3A]">Match Columns for {sheetFileName} ({sheetRows.length} rows)</div>
                    <button onClick={handleApplySheetMapping} className="rounded-lg bg-[#1D4ED8] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer">Import {sheetRows.length} Rows</button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {([
                      ['name', 'Employee Name'], ['addressLine', 'Address'], ['city', 'City'], ['pinCode', 'PIN Code'],
                      ['phone', 'Mobile'], ['employeeCode', 'Employee ID'], ['state', 'State'], ['lat', 'Latitude'],
                    ] as [keyof SpreadsheetColumnMapping, string][]).map(([key, label]) => (
                      <label key={key} className="text-[11px] text-slate-600">
                        {label}
                        <select value={sheetMapping[key]} onChange={(e) => setSheetMapping({ ...sheetMapping, [key]: e.target.value })} className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs">
                          <option value="">-- Skip --</option>
                          {sheetHeaders.map((h) => <option key={h} value={h}>{h}</option>)}
                        </select>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {inputTab === 'manual' && (
            <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0B1F3A]">Add Employee Manually</h3>
                  <p className="text-xs text-slate-500">Enter employee details or load employees already saved in the database.</p>
                </div>
                <button onClick={handleLoadExistingShiftEmployees} className="inline-flex items-center gap-1.5 rounded-lg border border-[#1D4ED8] bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100 cursor-pointer">
                  <Users className="h-3.5 w-3.5" /> Load Saved Employees ({employees.length})
                </button>
              </div>
              <form onSubmit={handleAddManualEmployee} className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <input required value={manualName} onChange={(e) => setManualName(e.target.value)} placeholder="Employee Name *" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                <input value={manualCode} onChange={(e) => setManualCode(e.target.value)} placeholder="Employee ID (auto if blank)" className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono" />
                <input value={manualMobile} onChange={(e) => setManualMobile(e.target.value)} placeholder="Mobile Number" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                <input required value={manualAddress} onChange={(e) => setManualAddress(e.target.value)} placeholder="Complete Residential Address *" className="rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-2" />
                <input required value={manualCity} onChange={(e) => setManualCity(e.target.value)} placeholder="City *" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                <input value={manualState} onChange={(e) => setManualState(e.target.value)} placeholder="State" className="rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                <input value={manualPin} onChange={(e) => setManualPin(e.target.value)} placeholder="PIN Code" className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono" />
                <button type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer">
                  <Plus className="h-3.5 w-3.5" /> Add to Review List
                </button>
              </form>
            </section>
          )}

          {/* Save Feedback Panel */}
          {saveFeedback && (
            <div className={`rounded-xl border p-4 text-xs space-y-2 ${saveFeedback.error || saveFeedback.failed.length > 0 ? 'border-red-200 bg-red-50 text-red-900' : saveFeedback.savedCount > 0 ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
              <div className="font-bold">
                {saveFeedback.error
                  ? `Save failed: ${saveFeedback.error}`
                  : `Database confirmation: ${saveFeedback.savedCount} saved · ${saveFeedback.duplicates.length} duplicate(s) · ${saveFeedback.failed.length} failed`}
              </div>
              {saveFeedback.failed.length > 0 && (
                <ul className="list-disc pl-5 space-y-0.5">
                  {saveFeedback.failed.map((f, i) => (
                    <li key={i}><strong>{f.name || f.employeeCode}</strong>: {f.reason}</li>
                  ))}
                </ul>
              )}
              {saveFeedback.duplicates.length > 0 && (
                <div className="space-y-1.5">
                  <ul className="list-disc pl-5 space-y-0.5">
                    {saveFeedback.duplicates.slice(0, 6).map((d, i) => (
                      <li key={i}><strong>{d.name}</strong> ({d.employeeCode}): {d.reason}</li>
                    ))}
                  </ul>
                  <button type="button" onClick={() => void handleSaveVerifiedEmployees(true)} className="rounded bg-[#0B1F3A] px-3 py-1 text-[11px] font-semibold text-white cursor-pointer">
                    Update Existing Records
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Editable Review Table + Preview */}
          {drafts.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0B1F3A]">
                    Review Employee Details ({selectedDrafts.length} selected · {unsavedDrafts.length} unsaved)
                  </h3>
                  <p className="text-xs text-slate-500">Edit uncertain fields, then click <strong>Save Verified Employees</strong> to save into the database.</p>
                </div>
                {duplicateCount > 0 && (
                  <button onClick={handleMergeDuplicates} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 cursor-pointer">
                    <Merge className="h-3.5 w-3.5" /> Merge {duplicateCount} Duplicate{duplicateCount === 1 ? '' : 's'}
                  </button>
                )}
              </div>

              <div className={`grid grid-cols-1 gap-4 ${activePreviewFile?.previewUrl || activePreviewFile?.privateFileUrl ? 'lg:grid-cols-12' : ''}`}>
                {(activePreviewFile?.previewUrl || activePreviewFile?.privateFileUrl) && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 lg:col-span-4">
                    <div className="mb-1.5 truncate text-[11px] font-semibold text-slate-600">Original: {activePreviewFile.fileName}</div>
                    {activePreviewFile.mimeType === 'application/pdf' ? (
                      <iframe title={`Preview ${activePreviewFile.fileName}`} src={activePreviewFile.previewUrl || activePreviewFile.privateFileUrl} className="h-[400px] w-full rounded border border-slate-200 bg-white" />
                    ) : (
                      <img src={activePreviewFile.previewUrl || activePreviewFile.privateFileUrl} alt="Uploaded employee list" className="max-h-[400px] w-full rounded object-contain" />
                    )}
                  </div>
                )}

                <div className={`overflow-x-auto ${activePreviewFile?.previewUrl || activePreviewFile?.privateFileUrl ? 'lg:col-span-8' : ''}`}>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="p-2 w-8">Use</th>
                        <th className="p-2">Name</th>
                        <th className="p-2">Mobile</th>
                        <th className="p-2">Address</th>
                        <th className="p-2">City</th>
                        <th className="p-2">PIN</th>
                        <th className="p-2">DB Status</th>
                        <th className="p-2 w-8"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {drafts.map((d) => {
                        const isSaved = Boolean(savedDbIdsByTemp[d.tempId] || employees.some((e) => e.id === d.tempId || (d.employeeCode && e.employeeCode.toLowerCase() === d.employeeCode.toLowerCase())));
                        return (
                          <tr key={d.tempId} className={d.validationStatus === 'duplicate' ? 'bg-amber-50/50' : ''}>
                            <td className="p-2"><input type="checkbox" checked={d.selected} onChange={(e) => updateDraftField(d.tempId, { selected: e.target.checked })} /></td>
                            <td className="p-1.5"><input value={d.name} onChange={(e) => updateDraftField(d.tempId, { name: e.target.value })} className={`w-32 rounded border px-2 py-1 text-xs ${d.uncertainFields.includes('name') ? 'border-amber-400 bg-amber-50' : 'border-slate-200'}`} /></td>
                            <td className="p-1.5"><input value={d.phone} onChange={(e) => updateDraftField(d.tempId, { phone: e.target.value })} className="w-28 rounded border border-slate-200 px-2 py-1 font-mono text-xs" /></td>
                            <td className="p-1.5"><input value={d.addressLine} onChange={(e) => updateDraftField(d.tempId, { addressLine: e.target.value })} className={`w-48 rounded border px-2 py-1 text-xs ${d.uncertainFields.includes('addressLine') ? 'border-amber-400 bg-amber-50' : 'border-slate-200'}`} /></td>
                            <td className="p-1.5"><input value={d.city} onChange={(e) => updateDraftField(d.tempId, { city: e.target.value })} className="w-24 rounded border border-slate-200 px-2 py-1 text-xs" /></td>
                            <td className="p-1.5"><input value={d.pinCode} onChange={(e) => updateDraftField(d.tempId, { pinCode: e.target.value })} className="w-20 rounded border border-slate-200 px-2 py-1 font-mono text-xs" /></td>
                            <td className="p-2 whitespace-nowrap font-semibold">
                              {isSaved ? <span className="text-emerald-700">Saved</span> : <span className="text-amber-700">Unsaved</span>}
                            </td>
                            <td className="p-2">
                              <button onClick={() => removeDraft(d.tempId)} className="text-slate-400 hover:text-red-600 cursor-pointer" aria-label="Remove"><Trash2 className="h-3.5 w-3.5" /></button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}

          {/* Footer CTA */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button onClick={() => setStep(2)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </button>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleSaveVerifiedEmployees(false)}
                disabled={savingVerified || selectedDrafts.length === 0}
                className="inline-flex items-center gap-2 rounded-lg border border-[#1D4ED8] bg-white px-4 py-2.5 text-sm font-semibold text-[#1D4ED8] hover:bg-blue-50 disabled:opacity-50 cursor-pointer"
              >
                {savingVerified ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {savingVerified ? 'Saving to Database...' : 'Save Verified Employees'}
              </button>
              <button
                onClick={() => setStep(4)}
                disabled={selectedDrafts.length === 0 && savedEmployeesForRoster.length === 0}
                className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer"
              >
                Continue to Verify Locations
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 4: VERIFY LOCATIONS */}
      {step === 4 && (
        <div className="space-y-5">
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#0B1F3A]">Step 4 — Verify Employee Locations on Map</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Saved DB: {readiness.verifiedCount} verified · {readiness.approximateCount} approximate · {readiness.needsReviewCount} needs review · {readiness.failedCount} search failed ({savedEmployeesForRoster.length} active total).
                  {unsavedDrafts.length > 0 && (
                    <span className="ml-1 font-semibold text-amber-700">
                      · {unsavedDrafts.length} unsaved draft row{unsavedDrafts.length === 1 ? '' : 's'} (save in Step 3 to sync counts)
                    </span>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {geocodingAll && (
                  <button
                    onClick={() => {
                      cancelBatchRef.current = true;
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Stop
                  </button>
                )}
                <button
                  onClick={() => void handleBatchGeocode(true)}
                  disabled={geocodingAll || selectedDrafts.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry Failed Only
                </button>
                <button onClick={() => void handleBatchGeocode(false)} disabled={geocodingAll || selectedDrafts.length === 0} className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] disabled:opacity-50 cursor-pointer">
                  {geocodingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MapPin className="h-3.5 w-3.5" />}
                  {geocodingAll
                    ? `Verifying ${batchProgress ? `${batchProgress.done}/${batchProgress.total}` : '...'}`
                    : 'Verify All Employee Addresses'}
                </button>
              </div>
            </div>

            {batchProgress && geocodingAll && (
              <div className="mt-3 space-y-1">
                <div className="text-[11px] font-medium text-slate-600">
                  Checking: {batchProgress.currentName} ({batchProgress.done}/{batchProgress.total})
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-blue-100">
                  <div
                    className="h-full bg-[#1D4ED8] transition-all"
                    style={{ width: `${batchProgress.total > 0 ? Math.round((batchProgress.done / batchProgress.total) * 100) : 0}%` }}
                  />
                </div>
              </div>
            )}

            {selectedDrafts.length === 0 ? (
              <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-600">
                No employees loaded in this draft. Go to Step 3 to add or load saved employees.
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
                <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200 lg:col-span-6">
                  {selectedDrafts.map((d) => {
                    const vStatus = resolveEmployeeVerificationStatus(d);
                    return (
                      <div key={d.tempId} className="flex items-start justify-between gap-3 p-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-bold text-[#0B1F3A]">{d.name}</div>
                          <div className="text-slate-600">{d.addressLine}, {d.city} {d.pinCode}</div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold ${VERIFICATION_STATUS_STYLES[vStatus]}`}>
                              {getMatchTierLabel(vStatus, d.geocodePrecision)}
                            </span>
                            {typeof d.lat === 'number' && typeof d.lng === 'number' && (
                              <span className="font-mono text-[10px] text-slate-500">
                                {d.lat.toFixed(5)}, {d.lng.toFixed(5)}
                              </span>
                            )}
                            {d.geocodePrecision && d.geocodePrecision !== 'unknown' && (
                              <span className="text-[10px] text-slate-400">· {PRECISION_LABELS[d.geocodePrecision]}</span>
                            )}
                          </div>
                          {d.verificationReason && <div className="mt-0.5 text-[10px] text-slate-500">{d.verificationReason}</div>}
                          {d.geocodeError && <div className="text-[11px] text-red-600">{d.geocodeError}</div>}
                        </div>
                        <div className="flex shrink-0 flex-col gap-1.5">
                          <button onClick={() => void geocodeSingleDraft(d)} disabled={geocodingRowId === d.tempId} className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer">
                            {geocodingRowId === d.tempId ? 'Finding...' : 'Find Pin'}
                          </button>
                          <button
                            onClick={() => {
                              setPendingDraftPin(null);
                              setPinModalDraftId(d.tempId);
                              setPinSearchQuery(buildGeocodeQuery(d));
                            }}
                            className="rounded border border-[#1D4ED8] px-2.5 py-1 text-[11px] font-semibold text-[#1D4ED8] hover:bg-blue-50 cursor-pointer"
                          >
                            Pin on Map
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="lg:col-span-6">
                  <RouteMap
                    office={selectedOffice}
                    employees={selectedDrafts
                      .filter((d) => typeof d.lat === 'number' && typeof d.lng === 'number')
                      .map((d) => {
                        const vStatus = resolveEmployeeVerificationStatus(d);
                        return {
                          id: d.tempId,
                          companyId: activeCompanyId,
                          employeeCode: d.employeeCode,
                          name: d.name,
                          officeId: selectedOffice?.id || '',
                          shiftId: selectedShift?.id || '',
                          serviceType: d.pickupOrDrop,
                          status: 'active',
                          city: d.city,
                          locality: d.addressLine,
                          lat: d.lat,
                          lng: d.lng,
                          geocodeStatus: verificationToLegacyGeocodeStatus(vStatus),
                          verificationStatus: vStatus,
                        };
                      })}
                    heightClass="h-[420px]"
                  />
                </div>
              </div>
            )}
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button onClick={() => setStep(3)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </button>
            <button onClick={() => setStep(5)} className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1E40AF] cursor-pointer">
              Continue to Cab Routes
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 5: AUTOMATIC ROUTE GENERATION FIRST -> CAB SELECTION & AUTO-ASSIGN AFTER */}
      {step === 5 && (
        <div className="space-y-5">
          {/* 5A: Route Generation Summary (NO vehicle registration required!) */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-[#0B1F3A]">Step 5 — Generate Automatic Routes & Assign Cabs</h2>
                <p className="mt-1 text-xs text-slate-600">
                  {selectedOffice?.name || 'No office'} · {selectedShift?.name || 'No shift'} · {rosterDate} ·{' '}
                  <strong className="text-emerald-700">{readiness.usableCount} routable</strong>{' '}
                  ({readiness.verifiedCount} verified{readiness.approximateCount > 0 ? `, ${readiness.approximateCount} approximate` : ''}) ·{' '}
                  {readiness.activeVehicleCount > 0
                    ? `${readiness.activeVehicleCount} fleet cab${readiness.activeVehicleCount === 1 ? '' : 's'} (${readiness.totalVehicleSeats} pax seats)`
                    : 'No vehicles added yet — cab types auto-recommended'}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <button
                  onClick={() => void handleGenerateRoutes()}
                  disabled={optimizing || !readiness.ready}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-6 py-3 text-sm font-bold text-white hover:bg-[#1E40AF] disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed cursor-pointer"
                >
                  {optimizing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RouteIcon className="h-4 w-4" />}
                  {optimizing ? 'Grouping Locations & Routing...' : generatedRoster ? 'REGENERATE AUTOMATIC ROUTES' : 'GENERATE AUTOMATIC ROUTES'}
                </button>
                {!readiness.ready && readiness.primaryReason && (
                  <span className="text-xs font-semibold text-amber-800">{readiness.primaryReason}</span>
                )}
              </div>
            </div>

            {/* Planning Options (No forced vehicle registration!) */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
              <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeApproximate}
                  onChange={(e) => setIncludeApproximate(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#1D4ED8]"
                />
                <span>Include approximate / locality-level matches with a review flag</span>
              </label>
              <div className="flex items-center gap-2">
                <span className="font-medium text-slate-600">Target Route Size:</span>
                <select
                  value={preferredMaxGroupSize}
                  onChange={(e) => setPreferredMaxGroupSize(Number(e.target.value))}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#0B1F3A]"
                >
                  <option value={4}>Sedan — Max 4 pax</option>
                  <option value={6}>SUV — Max 6 pax (Recommended)</option>
                  <option value={12}>Tempo Traveller — Max 12 pax</option>
                </select>
              </div>
            </div>

            {/* Hard blockers only (missing office/shift/0 usable coords) */}
            {!readiness.ready && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                  <AlertTriangle className="h-4 w-4" /> Complete these items to enable route generation:
                </div>
                <ul className="space-y-1.5 text-xs text-amber-900">
                  {readiness.blockers.map((b, i) => (
                    <li key={i} className="flex flex-wrap items-center justify-between gap-2">
                      <span>• {b.message}</span>
                      {b.step !== 5 && (
                        <button type="button" onClick={() => setStep(b.step)} className="rounded border border-amber-400 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer">
                          Fix in Step {b.step}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Non-blocking informational warnings */}
            {readiness.ready && readiness.warnings.length > 0 && (
              <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-[#0B1F3A] space-y-1">
                {readiness.warnings.map((w, i) => (
                  <div key={i} className="flex flex-wrap items-center justify-between gap-2">
                    <span>• {w.message}</span>
                    {w.step === 4 && (
                      <button type="button" onClick={() => setStep(4)} className="text-[11px] font-semibold text-[#1D4ED8] hover:underline cursor-pointer">
                        Review Locations
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {optError && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">{optError}</div>
            )}
          </section>

          {generatedRoster && (
            <div className="space-y-5">
              {/* Toolbar: Auto Assign Cabs + Save + Approve + Exports */}
              <div className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${usesFallbackGeometry ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
                <div>
                  {usesFallbackGeometry
                    ? 'Live road routing was temporarily unavailable; road-adjusted distance estimates are shown.'
                    : `Routes calculated via ${generatedRoster.routingProvider} (${generatedRoster.solverEngine}).`}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={async () => {
                      setAutoAssigning(true);
                      setAssignWarnings([]);
                      try {
                        const res = await apiFetch(
                          `/api/companies/${encodeURIComponent(activeCompanyId)}/rosters/${encodeURIComponent(generatedRoster.id)}/auto-assign-cabs`,
                          { method: 'POST', headers: { 'x-company-id': activeCompanyId } }
                        );
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.error || 'Could not auto-assign cabs.');
                        setGeneratedRoster(data.roster);
                        hydratePersistedRoster(data.roster);
                        setAssignWarnings(Array.isArray(data.warnings) ? data.warnings : []);
                        showToast(
                          data.fleetAssignedCount > 0
                            ? `Auto-assigned ${data.fleetAssignedCount} fleet vehicle(s); ${data.typeOnlyCount} route(s) set to recommended cab type.`
                            : `Recommended suitable cab types (Sedan 4 / SUV 6 / Tempo 12) for all ${data.typeOnlyCount} route(s).`
                        );
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : 'Auto-assign failed.', 'error');
                      } finally {
                        setAutoAssigning(false);
                      }
                    }}
                    disabled={autoAssigning}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#D97706] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#B45309] cursor-pointer"
                  >
                    {autoAssigning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Car className="h-3.5 w-3.5" />}
                    AUTO ASSIGN CABS
                  </button>
                  <button
                    onClick={async () => {
                      setSavingEdits(true);
                      try {
                        const saved = await saveRoster(generatedRoster);
                        setGeneratedRoster(saved);
                        showToast('Route changes saved.');
                      } catch {
                        showToast('Failed to save route edits.', 'error');
                      } finally {
                        setSavingEdits(false);
                      }
                    }}
                    disabled={savingEdits}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5" /> {savingEdits ? 'Saving...' : 'Save Routes'}
                  </button>
                  <button onClick={() => void updateRosterStatus(generatedRoster.id, 'approved')} className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer">Approve</button>
                  <button onClick={() => void updateRosterStatus(generatedRoster.id, 'locked')} className="rounded-md bg-[#0B1F3A] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer">Lock</button>
                </div>
              </div>

              {assignWarnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                  <div className="font-semibold">Cab Assignment Notes:</div>
                  {assignWarnings.map((w, i) => <div key={i}>• {w}</div>)}
                </div>
              )}

              {/* Export Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => exportRowsToExcel(`smartcab_roster_${generatedRoster.rosterDate}.xlsx`, 'Roster', buildRosterExportRows(generatedRoster))} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"><Download className="h-3.5 w-3.5 text-[#1D4ED8]" /> Excel Roster</button>
                  <button onClick={() => exportCabWiseRosterPdf(generatedRoster, activeCompany?.name || 'SmartCab')} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"><Download className="h-3.5 w-3.5 text-[#1D4ED8]" /> PDF Cab-wise Roster</button>
                  <button onClick={() => exportRowsToExcel(`smartcab_employee_roster_${generatedRoster.rosterDate}.xlsx`, 'Employees', buildEmployeeReportRows(employees, [generatedRoster]))} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"><Download className="h-3.5 w-3.5 text-[#1D4ED8]" /> Employee-wise Roster</button>
                  <button onClick={() => exportDriverRouteSheetPdf(generatedRoster, activeCompany?.name || 'SmartCab')} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 cursor-pointer"><Download className="h-3.5 w-3.5 text-[#1D4ED8]" /> Driver-wise Route Sheet</button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowQuickAddVehicle((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Fleet Vehicle (Optional)
                </button>
              </div>

              {showQuickAddVehicle && (
                <form onSubmit={handleQuickAddVehicle} className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#0B1F3A]">
                      <Car className="h-4 w-4 text-[#1D4ED8]" /> Add Fleet Vehicle (Optional — for real vehicle numbers & drivers)
                    </div>
                    <button type="button" onClick={() => setShowQuickAddVehicle(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer"><X className="h-4 w-4" /></button>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                    <input required value={quickVehNum} onChange={(e) => setQuickVehNum(e.target.value)} placeholder="Vehicle No (e.g. PB-65-AB-1001)" className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
                    <select value={quickVehType} onChange={(e) => {
                      const val = e.target.value;
                      setQuickVehType(val);
                      if (val.includes('4')) setQuickVehCap(4);
                      else if (val.includes('6')) setQuickVehCap(6);
                      else if (val.includes('12')) setQuickVehCap(12);
                    }} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                      <option>Sedan (4-Seater)</option>
                      <option>SUV (6-Seater)</option>
                      <option>Tempo Traveller (12)</option>
                    </select>
                    <input type="number" min={1} max={60} value={quickVehCap} onChange={(e) => setQuickVehCap(Number(e.target.value))} placeholder="Passenger Seats" className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs" />
                    <button type="submit" disabled={addingVeh} className="rounded-lg bg-[#0B1F3A] px-4 py-2 text-xs font-semibold text-white cursor-pointer">
                      {addingVeh ? 'Adding...' : 'Add Vehicle'}
                    </button>
                  </div>
                </form>
              )}

              {/* KPI Strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                {[
                  ['Total Employees', generatedRoster.totalEmployees],
                  ['Assigned', generatedRoster.assignedEmployees],
                  ['Unassigned', generatedRoster.unassigned.length],
                  ['Routes / Cabs', generatedRoster.routes.length],
                  ['Total Distance', `${generatedRoster.totalDistanceKm} km`],
                  ['Total Duration', `${generatedRoster.totalDurationMin} min`],
                ].map(([label, val]) => (
                  <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="text-[11px] text-slate-500">{label}</div>
                    <div className="mt-1 font-mono text-lg font-bold text-[#0B1F3A] tabular-nums">{val}</div>
                  </div>
                ))}
              </div>

              {/* Route Cards + Map */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <div className="space-y-3 lg:col-span-5">
                  {generatedRoster.routes.map((rt) => {
                    const rec = recommendCabType(rt.stops.length);
                    return (
                      <div key={rt.id} onClick={() => setSelectedCabId(rt.id)} className={`rounded-xl border bg-white p-4 space-y-3 cursor-pointer ${selectedCabId === rt.id ? 'border-[#1D4ED8] bg-blue-50/25' : 'border-slate-200 hover:border-slate-300'}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: rt.color }} />
                              <input
                                value={rt.routeName || rt.routeLabel}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => {
                                  const nextName = e.target.value;
                                  setGeneratedRoster((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          routes: prev.routes.map((r) => (r.id === rt.id ? { ...r, routeName: nextName } : r)),
                                        }
                                      : prev
                                  );
                                }}
                                aria-label="Route Name"
                                className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-sm font-bold text-[#0B1F3A] hover:border-slate-300 focus:border-[#1D4ED8] focus:bg-white focus:outline-none"
                              />
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                              <span className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold ${rt.cabAssignmentMode === 'fleet_vehicle' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-blue-200 bg-blue-50 text-blue-800'}`}>
                                {rt.cabAssignmentMode === 'fleet_vehicle' ? rt.vehicleNumber : `Suggested: ${rt.recommendedCabType || rec.label} (${rt.capacity} pax)`}
                              </span>
                              <span>· {rt.stops.length}/{rt.capacity} pax</span>
                              <span>
                                · {rt.tripType === 'drop' ? 'Drop Departure' : 'Office Arrival'} {rt.officeArrivalDate ? `${rt.officeArrivalDate}, ` : ''}{formatTime12Hour(rt.officeArrivalTime)}
                              </span>
                              {(rt.approximateStopCount || 0) > 0 && (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                  {rt.approximateStopCount} approx pin
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="shrink-0 text-right font-mono text-xs tabular-nums text-slate-700">
                            <div>{rt.totalDistanceKm} km</div>
                            <div className="text-slate-500">{rt.totalDurationMin} min</div>
                          </div>
                        </div>

                        {/* Cab Type Selection / Optional Fleet Assignment */}
                        <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-2.5 text-[11px]" onClick={(e) => e.stopPropagation()}>
                          <select
                            value={rt.recommendedCabType || rec.label}
                            onChange={(e) => {
                              const spec = CAB_TYPES.find((c) => c.label === e.target.value);
                              if (!spec) return;
                              if (rt.stops.length > spec.passengerSeats) {
                                showToast(`Cannot pick ${spec.label} (${spec.passengerSeats} pax) for ${rt.stops.length} passengers.`, 'error');
                                return;
                              }
                              setGeneratedRoster((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      routes: prev.routes.map((r) =>
                                        r.id === rt.id
                                          ? {
                                              ...r,
                                              recommendedCabType: spec.label,
                                              recommendedCabCapacity: spec.passengerSeats,
                                              vehicleType: `${spec.label} (${spec.passengerSeats} pax)`,
                                              capacity: spec.passengerSeats,
                                              vehicleId: '',
                                              vehicleNumber: 'Assign Cab',
                                              cabAssignmentMode: 'cab_type_only',
                                              utilizationPercent: Math.round((r.stops.length / spec.passengerSeats) * 100),
                                            }
                                          : r
                                      ),
                                    }
                                  : prev
                              );
                            }}
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-[#0B1F3A]"
                          >
                            {CAB_TYPES.map((c) => (
                              <option key={c.id} value={c.label} disabled={rt.stops.length > c.passengerSeats}>
                                {c.label} ({c.passengerSeats} pax){rt.stops.length > c.passengerSeats ? ' — Too small' : ''}
                              </option>
                            ))}
                          </select>
                          <select
                            value={rt.vehicleId || ''}
                            onChange={(e) => {
                              const vId = e.target.value;
                              if (!vId) {
                                setGeneratedRoster((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        routes: prev.routes.map((r) =>
                                          r.id === rt.id
                                            ? { ...r, vehicleId: '', vehicleNumber: 'Assign Cab', cabAssignmentMode: 'cab_type_only' }
                                            : r
                                        ),
                                      }
                                    : prev
                                );
                                return;
                              }
                              const v = vehicles.find((x) => x.id === vId);
                              if (!v) return;
                              const cap = getVehiclePassengerCapacity(v);
                              if (rt.stops.length > cap) {
                                showToast(`${v.vehicleNumber} holds ${cap} passengers, fewer than ${rt.stops.length} assigned.`, 'error');
                                return;
                              }
                              if (!v.available || v.status !== 'active') {
                                showToast(`${v.vehicleNumber} is marked ${v.status} / unavailable.`, 'error');
                                return;
                              }
                              setGeneratedRoster((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      routes: prev.routes.map((r) =>
                                        r.id === rt.id
                                          ? {
                                              ...r,
                                              vehicleId: v.id,
                                              vehicleNumber: v.vehicleNumber,
                                              vehicleType: v.vehicleType,
                                              capacity: cap,
                                              driverName: v.driverName || 'Driver TBD',
                                              driverPhone: v.driverMobile || '',
                                              cabAssignmentMode: 'fleet_vehicle',
                                              utilizationPercent: Math.round((r.stops.length / Math.max(1, cap)) * 100),
                                            }
                                          : r
                                      ),
                                    }
                                  : prev
                              );
                            }}
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-700"
                          >
                            <option value="">Vehicle No (Optional / TBD)</option>
                            {vehicles.map((v) => {
                              const cap = getVehiclePassengerCapacity(v);
                              const disabled = !v.available || v.status !== 'active' || rt.stops.length > cap;
                              return (
                                <option key={v.id} value={v.id} disabled={disabled}>
                                  {v.vehicleNumber} ({cap} pax{!v.available || v.status !== 'active' ? ` · ${v.status}` : ''})
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        {/* Stops list with Move / Remove */}
                        <div className="space-y-1.5 border-t border-slate-100 pt-2.5 text-xs" onClick={(e) => e.stopPropagation()}>
                          {rt.stops.map((s) => (
                            <div key={s.employeeId} className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="font-medium text-[#0B1F3A]">
                                  <span className="mr-1.5 font-mono font-bold text-[#1D4ED8]">{s.sequence}.</span>
                                  {s.employeeName}
                                  <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                                    {formatEmployeeIdDisplay(s.employeeCode) !== 'Not Assigned' ? formatEmployeeIdDisplay(s.employeeCode) : ''}
                                  </span>
                                </div>
                                <div className="truncate text-[11px] text-slate-500">{s.locality}, {s.city}</div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                                  {formatTime12Hour(s.etaTime)}
                                  {s.etaDate !== generatedRoster.rosterDate && <span className="ml-0.5 font-semibold text-amber-700">+1d</span>}
                                </span>
                                {generatedRoster.routes.length > 1 && (
                                  <select
                                    value=""
                                    title="Move to another route"
                                    onChange={(e) => {
                                      const destId = e.target.value;
                                      if (!destId) return;
                                      setGeneratedRoster((prev) => {
                                        if (!prev) return prev;
                                        const movedStop = s;
                                        const nextRoutes = prev.routes
                                          .map((r) => {
                                            if (r.id === rt.id) {
                                              const rem = r.stops.filter((x) => x.employeeId !== s.employeeId).map((x, idx) => ({ ...x, sequence: idx + 1 }));
                                              return { ...r, stops: rem, utilizationPercent: Math.round((rem.length / Math.max(1, r.capacity)) * 100) };
                                            }
                                            if (r.id === destId) {
                                              const added = [...r.stops, movedStop].map((x, idx) => ({ ...x, sequence: idx + 1 }));
                                              const newRec = recommendCabType(added.length);
                                              return {
                                                ...r,
                                                stops: added,
                                                recommendedCabType: newRec.label,
                                                recommendedCabCapacity: newRec.passengerSeats,
                                                capacity: Math.max(r.capacity, newRec.passengerSeats),
                                                utilizationPercent: Math.round((added.length / Math.max(1, Math.max(r.capacity, newRec.passengerSeats))) * 100),
                                              };
                                            }
                                            return r;
                                          })
                                          .filter((r) => r.stops.length > 0);
                                        return {
                                          ...prev,
                                          routes: nextRoutes,
                                          assignedEmployees: nextRoutes.reduce((acc, r) => acc + r.stops.length, 0),
                                        };
                                      });
                                    }}
                                    className="w-16 rounded border border-slate-200 bg-white px-1 py-0.5 text-[10px] text-slate-600"
                                  >
                                    <option value="">Move</option>
                                    {generatedRoster.routes
                                      .filter((other) => other.id !== rt.id)
                                      .map((other) => (
                                        <option key={other.id} value={other.id}>
                                          {other.routeLabel}
                                        </option>
                                      ))}
                                  </select>
                                )}
                                <button
                                  type="button"
                                  title="Remove from route"
                                  onClick={() => {
                                    setGeneratedRoster((prev) => {
                                      if (!prev) return prev;
                                      const nextRoutes = prev.routes
                                        .map((r) => {
                                          if (r.id !== rt.id) return r;
                                          const rem = r.stops.filter((x) => x.employeeId !== s.employeeId).map((x, idx) => ({ ...x, sequence: idx + 1 }));
                                          return { ...r, stops: rem, utilizationPercent: Math.round((rem.length / Math.max(1, r.capacity)) * 100) };
                                        })
                                        .filter((r) => r.stops.length > 0);
                                      return {
                                        ...prev,
                                        routes: nextRoutes,
                                        assignedEmployees: nextRoutes.reduce((acc, r) => acc + r.stops.length, 0),
                                        unassigned: [
                                          ...prev.unassigned,
                                          {
                                            employeeId: s.employeeId,
                                            employeeCode: s.employeeCode,
                                            employeeName: s.employeeName,
                                            city: s.city,
                                            reasonCode: 'manually_removed',
                                            reasonMessage: 'Removed from route manually.',
                                          },
                                        ],
                                      };
                                    });
                                  }}
                                  className="rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}

                  {generatedRoster.unassigned.length > 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-bold text-amber-950">
                          <AlertTriangle className="h-4 w-4" /> Unassigned Employees ({generatedRoster.unassigned.length}) — Allocation Report
                        </div>
                        <button
                          type="button"
                          onClick={() => setStep(4)}
                          className="rounded border border-amber-400 bg-white px-2 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                        >
                          Review in Step 4
                        </button>
                      </div>
                      <ul className="mt-2 max-h-[240px] overflow-y-auto divide-y divide-amber-200/70 text-amber-900">
                        {generatedRoster.unassigned.map((u) => (
                          <li key={u.employeeId} className="flex items-start justify-between gap-2 py-1.5">
                            <span className="min-w-0">
                              <strong>{u.employeeName}</strong> ({u.city || 'Location pending'}) — {u.reasonMessage}
                            </span>
                            <button
                              type="button"
                              onClick={() => setStep(4)}
                              className="shrink-0 rounded border border-amber-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                            >
                              Fix
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
                <div className="lg:col-span-7">
                  <RouteMap office={selectedOffice} routes={generatedRoster.routes} selectedRouteId={selectedCabId} onSelectRoute={setSelectedCabId} heightClass="h-[560px]" />
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-start">
            <button onClick={() => setStep(4)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Location Check
            </button>
          </div>
        </div>
      )}

      {/* Map Pin Picker Modal with Explicit Confirmation */}
      {pinModalDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#071426]/65 p-4">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-[#0B1F3A]">Pin Location — {pinModalDraft.name}</h3>
                <p className="text-xs text-slate-500">Search an address or click the map, then confirm before saving as Manually Verified.</p>
              </div>
              <button onClick={() => { setPendingDraftPin(null); setPinModalDraftId(null); }} className="rounded p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"><X className="h-5 w-5" /></button>
            </div>
            <div className="flex gap-2">
              <input value={pinSearchQuery} onChange={(e) => setPinSearchQuery(e.target.value)} placeholder="Search address, sector, landmark, PIN..." className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs" />
              <button onClick={async () => { setPinSearching(true); await geocodeSingleDraft(pinModalDraft, pinSearchQuery); setPinSearching(false); }} disabled={pinSearching} className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white cursor-pointer">
                <RefreshCw className={`h-3.5 w-3.5 ${pinSearching ? 'animate-spin' : ''}`} /> Search
              </button>
            </div>
            <RouteMap
              office={selectedOffice}
              pickMode
              heightClass="h-[340px]"
              pickedCoords={
                pendingDraftPin
                  ? { lat: pendingDraftPin.lat, lng: pendingDraftPin.lng }
                  : typeof pinModalDraft.lat === 'number' && typeof pinModalDraft.lng === 'number'
                  ? { lat: pinModalDraft.lat, lng: pinModalDraft.lng }
                  : null
              }
              onPickLocation={(coords) => {
                setPendingDraftPin({ lat: coords.lat, lng: coords.lng });
                apiFetch('/api/geocode/reverse', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(coords),
                })
                  .then((r) => (r.ok ? r.json() : null))
                  .then((data) => {
                    if (data?.match?.displayName) {
                      setPendingDraftPin({ lat: coords.lat, lng: coords.lng, label: data.match.displayName });
                    }
                  })
                  .catch(() => {});
              }}
            />
            {pendingDraftPin ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-[#0B1F3A] font-mono">
                    {pendingDraftPin.lat.toFixed(6)}, {pendingDraftPin.lng.toFixed(6)}
                  </div>
                  {pendingDraftPin.label && <div className="truncate text-[11px] text-slate-600">{pendingDraftPin.label}</div>}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setPendingDraftPin(null)}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancel Pin
                  </button>
                  <button
                    onClick={() => {
                      const coords = pendingDraftPin;
                      updateDraftField(pinModalDraft.tempId, {
                        lat: coords.lat,
                        lng: coords.lng,
                        geocodeStatus: 'verified',
                        verificationStatus: 'manually_verified',
                        verificationReason: coords.label
                          ? `Manually confirmed on map near ${coords.label}`
                          : 'Manually confirmed on map.',
                        verificationConfidence: 'high',
                        geocodePrecision: 'manual_pin',
                        verificationProvider: 'manual_map_pin',
                        geocodeDisplayName: coords.label || pinModalDraft.geocodeDisplayName,
                        geocodeError: undefined,
                      });
                      const dbId = savedDbIdsByTemp[pinModalDraft.tempId];
                      if (dbId) {
                        apiFetch(`/api/companies/${encodeURIComponent(activeCompanyId)}/employees/${encodeURIComponent(dbId)}/verification`, {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json', 'x-company-id': activeCompanyId },
                          body: JSON.stringify({
                            lat: coords.lat,
                            lng: coords.lng,
                            verificationStatus: 'manually_verified',
                            verificationReason: coords.label
                              ? `Manually confirmed on map near ${coords.label}`
                              : 'Manually confirmed on map.',
                            verificationConfidence: 'high',
                            geocodePrecision: 'manual_pin',
                            verificationProvider: 'manual_map_pin',
                            verifiedDisplayName: coords.label || '',
                          }),
                        }).catch(() => {});
                      }
                      setPendingDraftPin(null);
                      setPinModalDraftId(null);
                      showToast('Manual pin confirmed and saved as Manually Verified.');
                    }}
                    className="rounded-md bg-[#1D4ED8] px-4 py-1.5 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    Confirm Manual Pin
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex justify-end">
                <button onClick={() => setPinModalDraftId(null)} className="rounded-lg border border-slate-300 px-5 py-2 text-xs font-semibold text-slate-700 cursor-pointer">Close</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
