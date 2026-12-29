import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { apiFetch } from '../../lib/apiClient.ts';
import { getKolkataTodayDate } from '../../lib/optimizer.ts';
import { verificationToLegacyGeocodeStatus } from '../../lib/locationStatus.ts';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Merge,
  Plus,
  RefreshCw,
  Route as RouteIcon,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { RouteMap } from '../RouteMap.tsx';
import {
  buildRosterExportRows,
  downloadSampleEmployeeTemplate,
  exportRowsToCsv,
  exportRowsToExcel,
  exportTableToPdf,
} from '../../lib/exports.ts';
import {
  MODE_ACCEPTED_EXTENSIONS,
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
import type {
  EmployeeFull,
  ExtractedEmployeeDraft,
  RetentionPolicy,
  Roster,
  RosterAlternative,
  SpreadsheetColumnMapping,
  UploadMode,
} from '../../lib/types.ts';

type WorkflowStep = 1 | 2 | 3 | 4 | 5;
type PreviewFilter = 'all' | 'needs_review' | 'duplicate' | 'selected';

interface QueuedFile {
  id: string;
  file: File;
  mode: UploadMode;
  mimeType: string;
  previewUrl?: string;
  status: 'queued' | 'uploading' | 'processing' | 'completed' | 'failed';
  progress: number;
  error?: string;
  warnings: string[];
  extractedCount: number;
  pagesDetected?: number;
  historyId?: string;
  // Spreadsheet-specific parsed cache
  sheetHeaders?: string[];
  sheetRows?: Record<string, unknown>[];
  sheetMapping?: SpreadsheetColumnMapping;
}

const MAPPING_FIELDS: { key: keyof SpreadsheetColumnMapping; label: string; required?: boolean }[] = [
  { key: 'employeeCode', label: 'Employee ID' },
  { key: 'name', label: 'Employee Name', required: true },
  { key: 'phone', label: 'Mobile Number' },
  { key: 'email', label: 'Email' },
  { key: 'addressLine', label: 'Residential Address', required: true },
  { key: 'city', label: 'City', required: true },
  { key: 'state', label: 'State' },
  { key: 'pinCode', label: 'PIN Code' },
  { key: 'shiftName', label: 'Shift Timing' },
  { key: 'pickupOrDrop', label: 'Pickup / Drop' },
  { key: 'officeName', label: 'Office Location' },
  { key: 'lat', label: 'Latitude (optional)' },
  { key: 'lng', label: 'Longitude (optional)' },
];

const STEPS: { id: WorkflowStep; label: string }[] = [
  { id: 1, label: 'Upload' },
  { id: 2, label: 'Review & Correct' },
  { id: 3, label: 'Verify Locations' },
  { id: 4, label: 'Optimize Roster' },
  { id: 5, label: 'Preview & Approve' },
];

export const SmartUploadView: React.FC = () => {
  const {
    activeCompany,
    activeCompanyId,
    offices,
    shifts,
    employees,
    vehicles,
    drivers,
    vendors,
    integrations,
    documentUploads,
    addDocumentUpload,
    updateDocumentUpload,
    deleteDocumentUpload,
    bulkAddEmployees,
    saveRoster,
    updateRosterStatus,
    showToast,
    setView,
  } = useApp();

  const [activeTab, setActiveTab] = useState<'workflow' | 'history'>('workflow');
  const [uploadMode, setUploadMode] = useState<UploadMode>('image');
  const [step, setStep] = useState<WorkflowStep>(1);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [retentionPolicy, setRetentionPolicy] = useState<RetentionPolicy>('30d');
  const [isDragging, setIsDragging] = useState(false);

  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [drafts, setDrafts] = useState<ExtractedEmployeeDraft[]>([]);
  const [previewFileId, setPreviewFileId] = useState<string | null>(null);
  const [previewFilter, setPreviewFilter] = useState<PreviewFilter>('all');
  const [isProcessingBatch, setIsProcessingBatch] = useState(false);
  const [employeesCommitted, setEmployeesCommitted] = useState(false);
  const [committedCount, setCommittedCount] = useState(0);

  // Geocoding & Pin Picker state
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [geocodeProgress, setGeocodeProgress] = useState({ done: 0, total: 0 });
  const [pinModalDraftId, setPinModalDraftId] = useState<string | null>(null);
  const [pickedCoords, setPickedCoords] = useState<{ lat: number; lng: number } | null>(null);

  // Optimization config state
  const [selectedOfficeId, setSelectedOfficeId] = useState(offices[0]?.id || '');
  const [selectedShiftId, setSelectedShiftId] = useState(shifts[0]?.id || '');
  const [rosterDate, setRosterDate] = useState(() => getKolkataTodayDate());
  const [tripType, setTripType] = useState<'pickup' | 'drop'>('pickup');
  const [maxRideDurationMin, setMaxRideDurationMin] = useState(
    activeCompany?.settings?.maxRideDurationMin ?? 60
  );
  const [maxDetourRatio, setMaxDetourRatio] = useState(
    activeCompany?.settings?.maxDetourRatio ?? 1.8
  );
  const [bufferBeforeReportingMin, setBufferBeforeReportingMin] = useState(15);
  const [serviceTimePerStopMin, setServiceTimePerStopMin] = useState(2);
  const [rosterScope, setRosterScope] = useState<'batch_only' | 'all_shift_employees'>('batch_only');

  const [isOptimizing, setIsOptimizing] = useState(false);
  const [optimizeError, setOptimizeError] = useState<string | null>(null);
  const [generatedRoster, setGeneratedRoster] = useState<Roster | null>(null);
  const [alternatives, setAlternatives] = useState<RosterAlternative[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const blobUrlsRef = useRef<string[]>([]);

  // Ensure default office/shift remain valid
  useEffect(() => {
    if (!selectedOfficeId && offices[0]?.id) setSelectedOfficeId(offices[0].id);
    if (!selectedShiftId && shifts[0]?.id) setSelectedShiftId(shifts[0].id);
  }, [offices, shifts, selectedOfficeId, selectedShiftId]);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      blobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      blobUrlsRef.current = [];
    };
  }, []);

  const selectedOffice = offices.find((o) => o.id === selectedOfficeId) || offices[0];
  const selectedShift = shifts.find((s) => s.id === selectedShiftId) || shifts[0];
  const availableVehicles = vehicles.filter((v) => v.available && v.status === 'active');

  const activePreviewFile = useMemo(
    () => queue.find((q) => q.id === previewFileId) || queue[0] || null,
    [queue, previewFileId]
  );

  // Derived summary metrics
  const stats = useMemo(() => {
    const activeDrafts = drafts.filter((d) => d.validationStatus !== 'rejected');
    const selectedDrafts = activeDrafts.filter((d) => d.selected);
    const needsReview = activeDrafts.filter((d) => d.validationStatus === 'needs_review').length;
    const duplicates = activeDrafts.filter((d) => d.validationStatus === 'duplicate').length;
    const rejected = drafts.filter((d) => d.validationStatus === 'rejected').length;
    const verifiedGeo = selectedDrafts.filter(
      (d) =>
        typeof d.lat === 'number' &&
        typeof d.lng === 'number' &&
        isFinite(d.lat) &&
        isFinite(d.lng) &&
        d.geocodeStatus === 'verified'
    ).length;
    const geoNeedsCorrection = selectedDrafts.length - verifiedGeo;
    return {
      total: drafts.length,
      active: activeDrafts.length,
      selected: selectedDrafts.length,
      needsReview,
      duplicates,
      rejected,
      verifiedGeo,
      geoNeedsCorrection,
    };
  }, [drafts]);

  const filteredDrafts = useMemo(() => {
    return drafts.filter((d) => {
      if (previewFilter === 'needs_review') return d.validationStatus === 'needs_review';
      if (previewFilter === 'duplicate') return d.validationStatus === 'duplicate';
      if (previewFilter === 'selected') return d.selected && d.validationStatus !== 'rejected';
      return true;
    });
  }, [drafts, previewFilter]);

  const verifiedMapEmployees: EmployeeFull[] = useMemo(() => {
    return drafts
      .filter(
        (d) =>
          d.selected &&
          d.validationStatus !== 'rejected' &&
          typeof d.lat === 'number' &&
          typeof d.lng === 'number'
      )
      .map((d) => ({
        id: d.tempId,
        companyId: activeCompanyId,
        employeeCode: d.employeeCode || 'PENDING',
        name: d.name || 'Unnamed',
        officeId: selectedOfficeId,
        shiftId: selectedShiftId,
        serviceType: d.pickupOrDrop,
        status: 'active',
        city: d.city || 'Unknown',
        locality: d.addressLine,
        lat: d.lat,
        lng: d.lng,
        geocodeStatus: d.geocodeStatus || 'pending',
      }));
  }, [drafts, activeCompanyId, selectedOfficeId, selectedShiftId]);

  // --- File Selection & Spreadsheet Parsing ---
  const parseSpreadsheetForQueueItem = async (item: QueuedFile): Promise<QueuedFile> => {
    try {
      const buf = await item.file.arrayBuffer();
      const workbook = XLSX.read(buf, { type: 'array' });
      const firstSheet = workbook.SheetNames[0];
      if (!firstSheet) {
        return { ...item, status: 'failed', error: 'Spreadsheet has no sheets.' };
      }
      const ws = workbook.Sheets[firstSheet];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
      if (!rows.length) {
        return { ...item, status: 'failed', error: 'Spreadsheet contains no data rows.' };
      }
      const headers = Object.keys(rows[0] || {});
      const mapping = autoDetectSpreadsheetMapping(headers);
      return {
        ...item,
        sheetHeaders: headers,
        sheetRows: rows,
        sheetMapping: mapping,
        status: 'queued',
        progress: 100,
        error: undefined,
        warnings: workbook.SheetNames.length > 1 ? [`Using first sheet "${firstSheet}" (${workbook.SheetNames.length} sheets found).`] : [],
      };
    } catch (err) {
      return {
        ...item,
        status: 'failed',
        error: `Could not read spreadsheet: ${err instanceof Error ? err.message : 'corrupt file'}.`,
      };
    }
  };

  const handleFilesAdded = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (!incoming.length) return;

    const added: QueuedFile[] = [];
    for (const file of incoming) {
      const check = validateUploadFile(file, uploadMode);
      if (!check.valid || !check.mode) {
        showToast(check.error || 'Unsupported file.', 'error');
        continue;
      }
      const mimeType = normalizeMimeType(file);
      const id = `file-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
      let previewUrl: string | undefined;
      if (mimeType.startsWith('image/') || mimeType === 'application/pdf') {
        previewUrl = URL.createObjectURL(file);
        blobUrlsRef.current.push(previewUrl);
      }

      let item: QueuedFile = {
        id,
        file,
        mode: check.mode,
        mimeType,
        previewUrl,
        status: 'queued',
        progress: 0,
        warnings: [],
        extractedCount: 0,
      };
      if (check.mode === 'spreadsheet') {
        item = await parseSpreadsheetForQueueItem(item);
      }
      added.push(item);
    }

    if (added.length) {
      setQueue((prev) => [...prev, ...added]);
      if (!previewFileId) setPreviewFileId(added[0].id);
      showToast(`Added ${added.length} file${added.length > 1 ? 's' : ''} to queue.`);
    }
  };

  const removeQueueItem = (id: string) => {
    setQueue((prev) => {
      const target = prev.find((q) => q.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((q) => q.id !== id);
    });
    setDrafts((prev) => prev.filter((d) => d.sourceFileId !== id));
    if (previewFileId === id) setPreviewFileId(null);
  };

  const updateSheetMapping = (fileId: string, key: keyof SpreadsheetColumnMapping, col: string) => {
    setQueue((prev) =>
      prev.map((item) =>
        item.id === fileId && item.sheetMapping
          ? { ...item, sheetMapping: { ...item.sheetMapping, [key]: col } }
          : item
      )
    );
  };

  // --- Extraction (Local Spreadsheet OR Server-Side AI OCR) ---
  const processSingleFile = async (item: QueuedFile): Promise<ExtractedEmployeeDraft[]> => {
    if (item.mode === 'spreadsheet') {
      if (!item.sheetRows || !item.sheetMapping) {
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: 'failed', error: 'No parsed rows found.' } : q))
        );
        return [];
      }
      const extracted = parseSpreadsheetRowsToDrafts(
        item.sheetRows,
        item.sheetMapping,
        item.id,
        item.file.name
      );
      const historyRec = addDocumentUpload({
        fileName: item.file.name,
        fileSizeBytes: item.file.size,
        mimeType: item.mimeType,
        mode: item.mode,
        status: extracted.length ? 'completed' : 'failed',
        extractedCount: extracted.length,
        verifiedCount: extracted.filter((e) => e.geocodeStatus === 'verified').length,
        rejectedCount: 0,
        retentionPolicy,
        pagesDetected: 1,
        errorMessage: extracted.length ? undefined : 'No employee rows matched the selected columns.',
      });
      setQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: extracted.length ? 'completed' : 'failed',
                progress: 100,
                extractedCount: extracted.length,
                historyId: historyRec.id,
                error: extracted.length ? undefined : 'No rows matched your column mapping.',
              }
            : q
        )
      );
      return extracted;
    }

    // Modes A & B: Image / PDF → Server-Side AI OCR (/api/smart-upload/extract)
    setQueue((prev) =>
      prev.map((q) => (q.id === item.id ? { ...q, status: 'uploading', progress: 25, error: undefined } : q))
    );

    const historyRec = addDocumentUpload({
      fileName: item.file.name,
      fileSizeBytes: item.file.size,
      mimeType: item.mimeType,
      mode: item.mode,
      status: 'processing',
      extractedCount: 0,
      verifiedCount: 0,
      rejectedCount: 0,
      retentionPolicy,
    });

    try {
      setQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'processing', progress: 60 } : q))
      );

      const formData = new FormData();
      formData.append('file', item.file, item.file.name);
      formData.append('companyId', activeCompanyId);
      formData.append('consentConfirmed', 'true');
      formData.append('mode', item.mode);
      formData.append('knownShifts', JSON.stringify(shifts.map((s) => s.name)));
      formData.append('knownOffices', JSON.stringify(offices.map((o) => o.name)));

      const res = await apiFetch('/api/smart-upload/extract', {
        method: 'POST',
        headers: { 'x-company-id': activeCompanyId },
        body: formData,
      });

      const data = (await res.json()) as {
        error?: string;
        records?: Omit<ExtractedEmployeeDraft, 'sourceFileId'>[];
        warnings?: string[];
        pagesDetected?: number;
      };

      if (!res.ok) {
        const msg = data.error || `Extraction failed (HTTP ${res.status}).`;
        updateDocumentUpload(historyRec.id, { status: 'failed', errorMessage: msg.slice(0, 480) });
        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id ? { ...q, status: 'failed', progress: 0, error: msg, historyId: historyRec.id } : q
          )
        );
        return [];
      }

      const records: ExtractedEmployeeDraft[] = (data.records || []).map((rec) => ({
        ...rec,
        sourceFileId: item.id,
        geocodeStatus: 'pending',
      }));
      const warnings = data.warnings || [];
      const hasUncertain = records.some((r) => r.validationStatus === 'needs_review' || r.validationStatus === 'duplicate');

      updateDocumentUpload(historyRec.id, {
        status: records.length === 0 ? 'failed' : hasUncertain ? 'partial' : 'completed',
        extractedCount: records.length,
        pagesDetected: data.pagesDetected ?? 1,
        errorMessage: records.length === 0 ? warnings[0] || 'No readable employee records detected.' : undefined,
      });

      setQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: records.length > 0 ? 'completed' : 'failed',
                progress: 100,
                warnings,
                extractedCount: records.length,
                pagesDetected: data.pagesDetected ?? 1,
                historyId: historyRec.id,
                error: records.length === 0 ? warnings[0] || 'No readable employee records detected.' : undefined,
              }
            : q
        )
      );
      return records;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error during extraction.';
      updateDocumentUpload(historyRec.id, { status: 'failed', errorMessage: msg.slice(0, 480) });
      setQueue((prev) =>
        prev.map((q) =>
          q.id === item.id ? { ...q, status: 'failed', progress: 0, error: msg, historyId: historyRec.id } : q
        )
      );
      return [];
    }
  };

  const handleExtractAll = async (retryOnlyId?: string) => {
    const targets = retryOnlyId
      ? queue.filter((q) => q.id === retryOnlyId)
      : queue.filter((q) => q.status === 'queued' || q.status === 'failed');

    if (!targets.length) {
      if (drafts.length) setStep(2);
      return;
    }

    const needsConsent = targets.some((t) => t.mode !== 'spreadsheet');
    if (needsConsent && !consentConfirmed) {
      showToast('Please confirm privacy authorization before sending images or PDFs to OCR extraction.', 'error');
      return;
    }

    setIsProcessingBatch(true);
    let newlyExtracted: ExtractedEmployeeDraft[] = [];

    for (const item of targets) {
      const records = await processSingleFile(item);
      newlyExtracted = [...newlyExtracted, ...records];
    }

    setIsProcessingBatch(false);

    if (newlyExtracted.length > 0) {
      setDrafts((prev) => {
        const cleaned = retryOnlyId ? prev.filter((d) => d.sourceFileId !== retryOnlyId) : prev;
        return recomputeDraftValidation([...cleaned, ...newlyExtracted], employees);
      });
      setEmployeesCommitted(false);
      showToast(`Extracted ${newlyExtracted.length} employee record(s). Review before confirming.`);
      setStep(2);
    } else if (drafts.length === 0) {
      showToast('No records were extracted. Check the file status messages below.', 'error');
    }
  };

  // --- Draft Editing Actions (Step 2) ---
  const updateDraftField = <K extends keyof ExtractedEmployeeDraft>(
    tempId: string,
    key: K,
    value: ExtractedEmployeeDraft[K]
  ) => {
    setDrafts((prev) => {
      const updated = prev.map((d) => {
        if (d.tempId !== tempId) return d;
        const nextUncertain = d.uncertainFields.filter((f) => f !== key);
        const geoReset =
          key === 'addressLine' || key === 'city' || key === 'state' || key === 'pinCode'
            ? { geocodeStatus: 'pending' as const, lat: undefined, lng: undefined, geocodeError: undefined }
            : {};
        return { ...d, [key]: value, uncertainFields: nextUncertain, ...geoReset };
      });
      return recomputeDraftValidation(updated, employees);
    });
    setEmployeesCommitted(false);
  };

  const toggleDraftSelection = (tempId: string) => {
    setDrafts((prev) =>
      prev.map((d) => (d.tempId === tempId ? { ...d, selected: !d.selected } : d))
    );
  };

  const toggleRejectDraft = (tempId: string) => {
    setDrafts((prev) =>
      recomputeDraftValidation(
        prev.map((d) =>
          d.tempId === tempId
            ? {
                ...d,
                validationStatus: d.validationStatus === 'rejected' ? 'needs_review' : 'rejected',
                selected: d.validationStatus === 'rejected',
              }
            : d
        ),
        employees
      )
    );
  };

  const deleteDraftRow = (tempId: string) => {
    setDrafts((prev) => recomputeDraftValidation(prev.filter((d) => d.tempId !== tempId), employees));
  };

  const addBlankDraftRow = () => {
    const newRow: ExtractedEmployeeDraft = {
      tempId: `manual-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      sourceFileId: activePreviewFile?.id || 'manual',
      sourceFileName: 'Manual Entry',
      pageNumber: 1,
      employeeCode: '',
      name: '',
      phone: '',
      email: '',
      addressLine: '',
      city: selectedOffice?.city || '',
      state: '',
      pinCode: '',
      shiftName: selectedShift?.name || '',
      pickupOrDrop: 'both',
      officeName: selectedOffice?.name || '',
      confidence: 'high',
      uncertainFields: ['name', 'addressLine'],
      issues: ['Enter name and address'],
      validationStatus: 'needs_review',
      isDuplicate: false,
      selected: true,
      geocodeStatus: 'pending',
    };
    setDrafts((prev) => recomputeDraftValidation([newRow, ...prev], employees));
    setEmployeesCommitted(false);
  };

  const handleMergeDuplicates = () => {
    const { merged, removedCount } = mergeDuplicateDrafts(drafts);
    setDrafts(recomputeDraftValidation(merged, employees));
    showToast(
      removedCount > 0
        ? `Merged ${removedCount} duplicate record${removedCount > 1 ? 's' : ''}.`
        : 'No duplicate records found to merge.'
    );
  };

  const handleConfirmPreview = () => {
    const selected = drafts.filter((d) => d.selected && d.validationStatus !== 'rejected');
    if (!selected.length) {
      showToast('Select at least one employee record to continue.', 'error');
      return;
    }
    // Normalize addresses cleanly when moving into location verification
    setDrafts((prev) =>
      prev.map((d) => ({
        ...d,
        addressLine: normalizeAddressString(d.addressLine),
      }))
    );
    setStep(3);
  };

  // --- Geocoding & Manual Pinning (Step 3) ---
  const geocodeSingleDraft = async (draftId: string) => {
    const target = drafts.find((d) => d.tempId === draftId);
    if (!target) return;
    const query = buildGeocodeQuery(target);
    if (query.length < 3) {
      setDrafts((prev) =>
        prev.map((d) =>
          d.tempId === draftId
            ? { ...d, geocodeStatus: 'invalid', geocodeError: 'Address is too short to geocode.' }
            : d
        )
      );
      return;
    }
    try {
      const res = await apiFetch('/api/geocode/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          expectedCity: target.city || undefined,
          expectedState: target.state || undefined,
          expectedPinCode: target.pinCode || undefined,
        }),
      });
      const data = await res.json();
      const primary = data?.primary || data;
      if (!res.ok || typeof primary?.lat !== 'number' || typeof primary?.lng !== 'number') {
        setDrafts((prev) =>
          prev.map((d) =>
            d.tempId === draftId
              ? {
                  ...d,
                  geocodeStatus: 'invalid',
                  verificationStatus: 'failed',
                  verificationReason: data?.verificationReason || data?.error || 'Address not found. Pin manually on the map.',
                  geocodeError: data?.error || 'Address not found. Pin manually on the map.',
                }
              : d
          )
        );
        return;
      }
      const strict = primary.strictStatus || 'needs_review';
      setDrafts((prev) =>
        prev.map((d) =>
          d.tempId === draftId
            ? {
                ...d,
                lat: primary.lat,
                lng: primary.lng,
                geocodeDisplayName: primary.displayName,
                geocodeStatus: verificationToLegacyGeocodeStatus(strict),
                verificationStatus: strict,
                verificationReason: primary.verificationReason || '',
                verificationConfidence: primary.confidence || 'low',
                geocodePrecision: primary.precision || 'unknown',
                pinCode: primary.pinCode || d.pinCode,
                pinCodeStatus: primary.pinCodeStatus || d.pinCodeStatus,
                verificationProvider: primary.provider,
                geocodeError: undefined,
              }
            : d
        )
      );
    } catch {
      setDrafts((prev) =>
        prev.map((d) =>
          d.tempId === draftId
            ? {
                ...d,
                geocodeStatus: 'needs_review',
                geocodeError: 'Geocoding request failed. Retry or pin manually.',
              }
            : d
        )
      );
    }
  };

  const handleBatchGeocode = async () => {
    const targets = drafts.filter(
      (d) =>
        d.selected &&
        d.validationStatus !== 'rejected' &&
        (d.geocodeStatus !== 'verified' || typeof d.lat !== 'number' || typeof d.lng !== 'number')
    );
    if (!targets.length) {
      showToast('All selected employee addresses are already verified.', 'info');
      return;
    }
    setIsGeocoding(true);
    setGeocodeProgress({ done: 0, total: targets.length });
    for (let i = 0; i < targets.length; i++) {
      await geocodeSingleDraft(targets[i].tempId);
      setGeocodeProgress({ done: i + 1, total: targets.length });
      if (i < targets.length - 1) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }
    setIsGeocoding(false);
    showToast('Address geocoding finished. Review any flagged rows and pin manually if needed.');
  };

  const openPinModal = (draft: ExtractedEmployeeDraft) => {
    setPinModalDraftId(draft.tempId);
    setPickedCoords(
      typeof draft.lat === 'number' && typeof draft.lng === 'number'
        ? { lat: draft.lat, lng: draft.lng }
        : selectedOffice
        ? { lat: selectedOffice.lat, lng: selectedOffice.lng }
        : { lat: 30.7082, lng: 76.7389 }
    );
  };

  const saveManualPin = () => {
    if (!pinModalDraftId || !pickedCoords) return;
    setDrafts((prev) =>
      prev.map((d) =>
        d.tempId === pinModalDraftId
          ? {
              ...d,
              lat: pickedCoords.lat,
              lng: pickedCoords.lng,
              geocodeStatus: 'verified',
              geocodeDisplayName: 'Manually pinned on map',
              geocodeError: undefined,
            }
          : d
      )
    );
    setPinModalDraftId(null);
    setEmployeesCommitted(false);
    showToast('Updated GPS pin and marked location verified.');
  };

  const commitVerifiedEmployeesToCompany = (): EmployeeFull[] => {
    const selected = drafts.filter((d) => d.selected && d.validationStatus !== 'rejected');
    const converted: EmployeeFull[] = selected.map((d, idx) => {
      const matchedShift =
        shifts.find((s) => s.name.toLowerCase() === d.shiftName.trim().toLowerCase()) ||
        shifts.find((s) => d.shiftName && s.name.toLowerCase().includes(d.shiftName.trim().toLowerCase())) ||
        selectedShift;
      const matchedOffice =
        offices.find((o) => o.name.toLowerCase() === d.officeName.trim().toLowerCase()) ||
        selectedOffice;
      const empId = `emp-su-${Date.now()}-${idx}`;
      const code = d.employeeCode.trim() || `SU-${String(idx + 1).padStart(3, '0')}`;
      return {
        id: empId,
        companyId: activeCompanyId,
        employeeCode: code,
        name: d.name.trim() || `Employee ${idx + 1}`,
        officeId: matchedOffice?.id || selectedOfficeId,
        shiftId: matchedShift?.id || selectedShiftId,
        serviceType: d.pickupOrDrop,
        status: 'active',
        city: d.city.trim() || matchedOffice?.city || 'Unspecified',
        locality: d.addressLine.trim(),
        lat: d.lat,
        lng: d.lng,
        geocodeStatus:
          typeof d.lat === 'number' && typeof d.lng === 'number'
            ? d.geocodeStatus || 'needs_review'
            : 'pending',
        address: {
          employeeId: empId,
          companyId: activeCompanyId,
          mobile: d.phone.trim() || 'Not provided',
          email: d.email?.trim() || '',
          addressLine: d.addressLine.trim(),
          city: d.city.trim() || 'Unspecified',
          state: d.state.trim(),
          pinCode: d.pinCode.trim(),
        },
      };
    });

    if (!employeesCommitted && converted.length > 0) {
      bulkAddEmployees(converted);
      setEmployeesCommitted(true);
      setCommittedCount(converted.length);
      // Sync history counts
      queue.forEach((q) => {
        if (q.historyId) {
          const fromFile = drafts.filter((d) => d.sourceFileId === q.id);
          updateDocumentUpload(q.historyId, {
            verifiedCount: fromFile.filter(
              (d) => d.selected && d.validationStatus !== 'rejected' && d.geocodeStatus === 'verified'
            ).length,
            rejectedCount: fromFile.filter((d) => d.validationStatus === 'rejected').length,
          });
        }
      });
    }
    return converted;
  };

  // --- Optimization (Step 4 -> Step 5) ---
  const handleGenerateOptimizedRoster = async () => {
    if (!selectedOffice || !selectedShift) {
      showToast('Configure at least one office and shift before optimizing.', 'error');
      return;
    }

    setOptimizeError(null);
    const committedBatch = commitVerifiedEmployeesToCompany();

    const pool: EmployeeFull[] =
      rosterScope === 'batch_only'
        ? committedBatch
        : [
            ...committedBatch,
            ...employees.filter(
              (e) =>
                e.shiftId === selectedShift.id &&
                e.officeId === selectedOffice.id &&
                !committedBatch.some(
                  (c) => c.employeeCode.toLowerCase() === e.employeeCode.toLowerCase()
                )
            ),
          ];

    if (pool.length === 0) {
      setOptimizeError('No employee records are available to optimize.');
      return;
    }

    setIsOptimizing(true);
    try {
      const payload = {
        office: selectedOffice,
        employees: pool.map((e) => ({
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
        constraints: {
          maxRideDurationMin,
          maxDetourRatio,
          pickupWindowMinutes: selectedShift.pickupWindowMinutes,
          bufferBeforeReportingMin,
          serviceTimePerStopMin,
        },
        weights: {
          distanceWeight: 40,
          durationWeight: 35,
          detourWeight: 15,
          balanceWeight: 10,
        },
      };

      const res = await apiFetch('/api/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        error?: string;
        routingProvider?: string;
        solverEngine?: string;
        alternatives?: RosterAlternative[];
      };

      if (!res.ok || !data.alternatives?.length) {
        setOptimizeError(data.error || 'Optimization failed. Check coordinates and fleet availability.');
        return;
      }

      const best = data.alternatives[0];
      const now = new Date().toISOString();
      const roster: Roster = {
        id: `rst-su-${Date.now()}`,
        companyId: activeCompanyId,
        officeId: selectedOffice.id,
        officeName: selectedOffice.name,
        shiftId: selectedShift.id,
        shiftName: selectedShift.name,
        shiftCrossesMidnight: selectedShift.crossesMidnight,
        rosterDate,
        tripType,
        status: 'draft',
        routingProvider: data.routingProvider || 'OSRM Road Matrix (OpenStreetMap)',
        solverEngine: data.solverEngine || 'SmartCab Multi-Objective CVRPTW Engine',
        totalEmployees: pool.length,
        assignedEmployees: best.assignedEmployees,
        totalDistanceKm: best.totalDistanceKm,
        totalDurationMin: best.totalDurationMin,
        routes: best.routes,
        unassigned: best.unassigned,
        constraints: payload.constraints,
        weights: payload.weights,
        createdAt: now,
        updatedAt: now,
      };

      saveRoster(roster);
      setGeneratedRoster(roster);
      setAlternatives(data.alternatives);
      setSelectedRouteId(roster.routes[0]?.id || null);

      queue.forEach((q) => {
        if (q.historyId) updateDocumentUpload(q.historyId, { linkedRosterId: roster.id });
      });

      setStep(5);
    } catch (err) {
      setOptimizeError(
        `Network error while generating roster: ${err instanceof Error ? err.message : 'Please retry.'}`
      );
    } finally {
      setIsOptimizing(false);
    }
  };

  const handleApproveRoster = () => {
    if (!generatedRoster) return;
    updateRosterStatus(generatedRoster.id, 'approved');
    setGeneratedRoster({ ...generatedRoster, status: 'approved' });
  };

  const handleExportExcel = () => {
    if (!generatedRoster) return;
    exportRowsToExcel(
      `smartcab_roster_${generatedRoster.rosterDate}.xlsx`,
      'Cab Roster',
      buildRosterExportRows(generatedRoster)
    );
  };

  const handleExportCsv = () => {
    if (!generatedRoster) return;
    exportRowsToCsv(
      `smartcab_roster_${generatedRoster.rosterDate}.csv`,
      buildRosterExportRows(generatedRoster)
    );
  };

  const handleExportPdf = () => {
    if (!generatedRoster) return;
    const rows = buildRosterExportRows(generatedRoster);
    exportTableToPdf(
      `smartcab_roster_${generatedRoster.rosterDate}.pdf`,
      `Smart Upload Roster (${generatedRoster.rosterDate})`,
      `${generatedRoster.shiftName} · ${generatedRoster.tripType.toUpperCase()} · ${generatedRoster.routingProvider}`,
      ['Cab', 'Vehicle', 'Driver', 'Seq', 'Code', 'Employee', 'City', 'ETA', 'Ride(m)'],
      rows.map((r) => [
        r.CabLabel,
        r.Vehicle,
        r.Driver,
        r.StopSeq,
        r.EmployeeCode,
        r.EmployeeName,
        r.City,
        `${r.ETADate} ${r.ETATime}`,
        r.RideMin,
      ])
    );
  };

  const activeRoute = generatedRoster?.routes.find((r) => r.id === selectedRouteId) || null;
  const pinDraft = drafts.find((d) => d.tempId === pinModalDraftId) || null;

  return (
    <div className="space-y-6">
      {/* Top Mode & Tab Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-lg font-bold text-[#17243A]">Smart Upload &amp; Generate Roster</h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Upload employee screenshots, PDFs, or spreadsheets — review extracted records, verify road locations, and generate optimized cab routes.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab('workflow')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'workflow'
                ? 'bg-[#17243A] text-white'
                : 'border border-slate-300 bg-white text-slate-700 hover:border-[#17243A]'
            }`}
          >
            <UploadCloud className="h-3.5 w-3.5" />
            Upload Pipeline
          </button>
          <button
            onClick={() => setActiveTab('history')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              activeTab === 'history'
                ? 'bg-[#17243A] text-white'
                : 'border border-slate-300 bg-white text-slate-700 hover:border-[#17243A]'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Upload History ({documentUploads.length})
          </button>
        </div>
      </div>

      {/* TAB: DOCUMENT HISTORY */}
      {activeTab === 'history' ? (
        <section className="rounded-lg border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-bold text-[#17243A]">Uploaded Document History</h3>
              <p className="text-xs text-slate-500">
                Scoped to {activeCompany?.name || 'active company'}. Only metadata and extraction counts are stored — raw documents stay in memory during processing.
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-600">
              Default Retention:
              <select
                value={retentionPolicy}
                onChange={(e) => setRetentionPolicy(e.target.value as RetentionPolicy)}
                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-[#17243A]"
              >
                <option value="7d">7 days</option>
                <option value="30d">30 days</option>
                <option value="90d">90 days</option>
                <option value="manual">Manual deletion</option>
              </select>
            </label>
          </div>

          {documentUploads.length === 0 ? (
            <div className="py-12 text-center">
              <FileText className="mx-auto h-7 w-7 text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-700">No uploads recorded yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Files processed in the Upload Pipeline will appear here with extraction status and linked rosters.
              </p>
              <button
                onClick={() => setActiveTab('workflow')}
                className="mt-4 rounded-md bg-[#17243A] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Start Smart Upload
              </button>
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3 font-medium">File</th>
                    <th className="py-2 pr-3 font-medium">Mode</th>
                    <th className="py-2 pr-3 font-medium">Uploaded</th>
                    <th className="py-2 pr-3 font-medium">By</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 text-right font-medium">Ext / Ver / Rej</th>
                    <th className="py-2 pr-3 font-medium">Linked Roster</th>
                    <th className="py-2 pr-3 font-medium">Retention</th>
                    <th className="py-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {documentUploads.map((rec) => (
                    <tr key={rec.id}>
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-[#17243A]">{rec.fileName}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {formatFileSize(rec.fileSizeBytes)}
                          {rec.pagesDetected ? ` · ${rec.pagesDetected}p` : ''}
                        </div>
                        {rec.errorMessage && (
                          <div className="mt-0.5 text-[11px] text-red-700 max-w-xs">{rec.errorMessage}</div>
                        )}
                      </td>
                      <td className="py-3 pr-3 capitalize text-slate-700">{rec.mode}</td>
                      <td className="py-3 pr-3 font-mono text-slate-600">
                        {new Date(rec.uploadedAt).toLocaleString()}
                      </td>
                      <td className="py-3 pr-3 text-slate-600">{rec.uploadedBy}</td>
                      <td className="py-3 pr-3 font-medium capitalize text-[#17243A]">
                        <span
                          className={
                            rec.status === 'failed'
                              ? 'text-red-700'
                              : rec.status === 'partial'
                              ? 'text-[#D97706]'
                              : rec.status === 'completed'
                              ? 'text-emerald-700'
                              : 'text-slate-600'
                          }
                        >
                          {rec.status}
                        </span>
                      </td>
                      <td className="py-3 pr-3 text-right font-mono tabular-nums text-slate-700">
                        {rec.extractedCount} / {rec.verifiedCount} / {rec.rejectedCount}
                      </td>
                      <td className="py-3 pr-3 font-mono text-slate-600">
                        {rec.linkedRosterId ? (
                          <button
                            onClick={() => setView('roster')}
                            className="text-[#D97706] hover:underline cursor-pointer"
                          >
                            {rec.linkedRosterId}
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <select
                          value={rec.retentionPolicy}
                          onChange={(e) =>
                            updateDocumentUpload(rec.id, {
                              retentionPolicy: e.target.value as RetentionPolicy,
                            })
                          }
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700"
                        >
                          <option value="7d">7d</option>
                          <option value="30d">30d</option>
                          <option value="90d">90d</option>
                          <option value="manual">Manual</option>
                        </select>
                      </td>
                      <td className="py-3 text-right">
                        <button
                          onClick={() => deleteDocumentUpload(rec.id)}
                          aria-label={`Delete ${rec.fileName}`}
                          className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Progress Stepper */}
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {STEPS.map((s) => {
              const active = step === s.id;
              const completed = step > s.id;
              const clickable =
                s.id === 1 ||
                (s.id === 2 && drafts.length > 0) ||
                (s.id === 3 && drafts.length > 0) ||
                (s.id === 4 && drafts.length > 0) ||
                (s.id === 5 && Boolean(generatedRoster));
              return (
                <li key={s.id}>
                  <button
                    disabled={!clickable}
                    onClick={() => clickable && setStep(s.id)}
                    className={`flex w-full items-center gap-2 rounded-md border px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                      active
                        ? 'border-[#17243A] bg-[#17243A] text-white cursor-pointer'
                        : completed
                        ? 'border-slate-300 bg-white text-[#17243A] hover:border-[#17243A] cursor-pointer'
                        : 'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        active ? 'text-[#F59E0B]' : completed ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      0{s.id}
                    </span>
                    <span className="truncate">{s.label}</span>
                  </button>
                </li>
              );
            })}
          </ol>

          {/* STEP 1: UPLOAD */}
          {step === 1 && (
            <div className="space-y-5">
              {/* 3 Upload Modes */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {[
                  {
                    id: 'image' as UploadMode,
                    title: 'Mode A · Quick Image Upload',
                    desc: 'WhatsApp screenshots, photos of printed sheets, JPG, PNG, or WEBP lists.',
                    icon: ImageIcon,
                  },
                  {
                    id: 'document' as UploadMode,
                    title: 'Mode B · Document Upload',
                    desc: 'Multi-page PDFs, scanned employee rosters, and mixed document batches.',
                    icon: FileText,
                  },
                  {
                    id: 'spreadsheet' as UploadMode,
                    title: 'Mode C · Excel / CSV Upload',
                    desc: 'Structured .xlsx, .xls, or .csv parsed locally with automatic column mapping.',
                    icon: FileSpreadsheet,
                  },
                ].map((m) => {
                  const Icon = m.icon;
                  const active = uploadMode === m.id;
                  return (
                    <button
                      key={m.id}
                      onClick={() => setUploadMode(m.id)}
                      className={`rounded-lg border p-4 text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-[#17243A] bg-[#17243A] text-white'
                          : 'border-slate-200 bg-white text-[#17243A] hover:border-[#17243A]'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-sm font-bold">
                        <Icon className={`h-4 w-4 ${active ? 'text-[#F59E0B]' : 'text-[#17243A]'}`} />
                        {m.title}
                      </div>
                      <p className={`mt-1 text-xs ${active ? 'text-slate-200' : 'text-slate-600'}`}>
                        {m.desc}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* OCR Status Note (when Mode A/B selected & OCR not configured on server) */}
              {uploadMode !== 'spreadsheet' && !integrations.ocrConfigured && (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706] mt-0.5" />
                  <div>
                    <div className="font-semibold">OCR service not configured yet</div>
                    <p className="mt-0.5">
                      Image and PDF extraction uses server-side document OCR. Please verify your API key in Settings &gt; Secrets, or switch to Mode C (Excel / CSV Upload) for immediate local parsing.
                    </p>
                  </div>
                </div>
              )}

              {/* Dropzone */}
              <section className="rounded-lg border border-slate-200 bg-white p-6">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    if (e.dataTransfer.files?.length) handleFilesAdded(e.dataTransfer.files);
                  }}
                  className={`rounded-lg border-2 border-dashed p-10 text-center transition-colors ${
                    isDragging
                      ? 'border-[#F59E0B] bg-amber-50/40'
                      : 'border-slate-300 bg-[#F4F6F9]'
                  }`}
                >
                  <UploadCloud className="mx-auto h-8 w-8 text-[#17243A]" />
                  <p className="mt-3 text-sm font-semibold text-[#17243A]">
                    Drag &amp; drop multiple files here, or browse from your device
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Accepted for this mode: {MODE_ACCEPTED_EXTENSIONS[uploadMode].join(', ')} · Max 10 MB per file
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept={MODE_ACCEPTED_EXTENSIONS[uploadMode].join(',')}
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files?.length) {
                          handleFilesAdded(e.target.files);
                          e.target.value = '';
                        }
                      }}
                    />
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-md bg-[#17243A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] cursor-pointer"
                    >
                      Select Files
                    </button>
                    {uploadMode === 'spreadsheet' && (
                      <button
                        onClick={downloadSampleEmployeeTemplate}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#17243A] hover:border-[#17243A] cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download Sample Excel Template
                      </button>
                    )}
                  </div>
                </div>

                {/* Privacy Consent Gate for External OCR */}
                {uploadMode !== 'spreadsheet' && (
                  <label className="mt-4 flex items-start gap-2.5 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentConfirmed}
                      onChange={(e) => setConsentConfirmed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#17243A]"
                    />
                    <span>
                      <strong className="text-[#17243A]">Privacy &amp; authorization confirmation:</strong> I am authorized to process these employee transportation records for{' '}
                      {activeCompany?.name || 'this company'} using server-side document OCR (zero server retention; raw files are not stored in the database).
                    </span>
                  </label>
                )}
              </section>

              {/* Queued Files List */}
              {queue.length > 0 && (
                <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="text-sm font-bold text-[#17243A]">
                      Upload Queue ({queue.length})
                    </h3>
                    <div className="flex items-center gap-2">
                      <label className="text-xs text-slate-600 flex items-center gap-1.5">
                        Retention:
                        <select
                          value={retentionPolicy}
                          onChange={(e) => setRetentionPolicy(e.target.value as RetentionPolicy)}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-[#17243A]"
                        >
                          <option value="7d">7 days</option>
                          <option value="30d">30 days</option>
                          <option value="90d">90 days</option>
                          <option value="manual">Manual</option>
                        </select>
                      </label>
                      <button
                        disabled={isProcessingBatch}
                        onClick={() => handleExtractAll()}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#F59E0B] px-4 py-2 text-xs font-bold text-[#17243A] hover:bg-[#D97706] hover:text-white disabled:opacity-50 cursor-pointer"
                      >
                        {isProcessingBatch ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ArrowRight className="h-3.5 w-3.5" />
                        )}
                        {isProcessingBatch ? 'Processing Files…' : 'Extract Employee Details'}
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-3 font-medium">File Name</th>
                          <th className="py-2 pr-3 font-medium">Format</th>
                          <th className="py-2 pr-3 text-right font-medium">Size</th>
                          <th className="py-2 pr-3 font-medium w-44">Progress</th>
                          <th className="py-2 pr-3 font-medium">Status</th>
                          <th className="py-2 pr-3 text-right font-medium">Extracted</th>
                          <th className="py-2 text-right font-medium">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {queue.map((item) => (
                          <tr key={item.id}>
                            <td className="py-3 pr-3">
                              <div className="font-semibold text-[#17243A]">{item.file.name}</div>
                              {item.error && (
                                <div className="mt-0.5 text-[11px] text-red-700">{item.error}</div>
                              )}
                              {item.warnings.length > 0 && !item.error && (
                                <div className="mt-0.5 text-[11px] text-[#D97706]">
                                  {item.warnings[0]}
                                </div>
                              )}
                            </td>
                            <td className="py-3 pr-3 font-mono uppercase text-slate-600">
                              {item.file.name.split('.').pop() || item.mimeType}
                            </td>
                            <td className="py-3 pr-3 text-right font-mono tabular-nums text-slate-600">
                              {formatFileSize(item.file.size)}
                            </td>
                            <td className="py-3 pr-3">
                              <div className="h-1.5 w-full rounded bg-slate-100 overflow-hidden">
                                <div
                                  className={`h-full transition-all ${
                                    item.status === 'failed'
                                      ? 'bg-red-500'
                                      : item.status === 'completed'
                                      ? 'bg-emerald-600'
                                      : 'bg-[#F59E0B]'
                                  }`}
                                  style={{ width: `${item.progress}%` }}
                                />
                              </div>
                            </td>
                            <td className="py-3 pr-3 capitalize font-medium">
                              <span
                                className={
                                  item.status === 'failed'
                                    ? 'text-red-700'
                                    : item.status === 'completed'
                                    ? 'text-emerald-700'
                                    : 'text-[#17243A]'
                                }
                              >
                                {item.status}
                              </span>
                            </td>
                            <td className="py-3 pr-3 text-right font-mono tabular-nums text-slate-700">
                              {item.extractedCount}
                            </td>
                            <td className="py-3 text-right whitespace-nowrap">
                              {item.status === 'failed' && (
                                <button
                                  onClick={() => handleExtractAll(item.id)}
                                  className="mr-2 inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-[#17243A] hover:bg-slate-50 cursor-pointer"
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  Retry
                                </button>
                              )}
                              <button
                                onClick={() => removeQueueItem(item.id)}
                                className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                aria-label="Remove file"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Automatic Column Mapping for Spreadsheets */}
                  {queue
                    .filter((q) => q.mode === 'spreadsheet' && q.sheetHeaders?.length && q.sheetMapping)
                    .map((q) => (
                      <div key={`map-${q.id}`} className="rounded-md border border-slate-200 bg-slate-50 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                          <div>
                            <div className="text-xs font-bold text-[#17243A]">
                              Column Mapping — {q.file.name}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {q.sheetRows?.length || 0} row(s) detected · Parsed locally in your browser without external upload.
                            </div>
                          </div>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                          {MAPPING_FIELDS.map((field) => (
                            <label key={field.key} className="text-[11px] text-slate-600">
                              <span className="font-medium text-[#17243A]">
                                {field.label}
                                {field.required && <span className="text-red-600"> *</span>}
                              </span>
                              <select
                                value={q.sheetMapping?.[field.key] || ''}
                                onChange={(e) => updateSheetMapping(q.id, field.key, e.target.value)}
                                className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-[#17243A]"
                              >
                                <option value="">— Ignore —</option>
                                {(q.sheetHeaders || []).map((h) => (
                                  <option key={h} value={h}>
                                    {h}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ))}
                        </div>
                      </div>
                    ))}
                </section>
              )}
            </div>
          )}

          {/* STEP 2: SIDE-BY-SIDE SMART EXTRACTION PREVIEW */}
          {step === 2 && (
            <div className="space-y-4">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                  <div className="text-[11px] text-slate-500">Extracted</div>
                  <div className="font-mono text-xl font-bold text-[#17243A] tabular-nums">{stats.active}</div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                  <div className="text-[11px] text-slate-500">Selected</div>
                  <div className="font-mono text-xl font-bold text-[#17243A] tabular-nums">{stats.selected}</div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                  <div className="text-[11px] text-slate-500">Needs Review</div>
                  <div className="font-mono text-xl font-bold text-[#D97706] tabular-nums">{stats.needsReview}</div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                  <div className="text-[11px] text-slate-500">Duplicates</div>
                  <div className="font-mono text-xl font-bold text-red-700 tabular-nums">{stats.duplicates}</div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                  <div className="text-[11px] text-slate-500">Rejected</div>
                  <div className="font-mono text-xl font-bold text-slate-500 tabular-nums">{stats.rejected}</div>
                </div>
              </div>

              {/* Action Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  {(['all', 'needs_review', 'duplicate', 'selected'] as PreviewFilter[]).map((f) => (
                    <button
                      key={f}
                      onClick={() => setPreviewFilter(f)}
                      className={`rounded px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                        previewFilter === f
                          ? 'bg-[#17243A] text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {f === 'needs_review' ? 'Needs Review' : f.charAt(0).toUpperCase() + f.slice(1)}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={addBlankDraftRow}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#17243A] hover:border-[#17243A] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Row
                  </button>
                  <button
                    onClick={handleMergeDuplicates}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#17243A] hover:border-[#17243A] cursor-pointer"
                  >
                    <Merge className="h-3.5 w-3.5" />
                    Merge Duplicates
                  </button>
                  <button
                    onClick={() => setStep(1)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back
                  </button>
                  <button
                    onClick={handleConfirmPreview}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#F59E0B] px-3.5 py-1.5 text-xs font-bold text-[#17243A] hover:bg-[#D97706] hover:text-white cursor-pointer"
                  >
                    Confirm &amp; Verify Locations
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Side-by-Side Original Document + Editable Table */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                {/* Left: Source Preview */}
                <div className="rounded-lg border border-slate-200 bg-white p-4 xl:col-span-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-[#17243A]">Source Document</h3>
                    {queue.length > 1 && (
                      <select
                        value={activePreviewFile?.id || ''}
                        onChange={(e) => setPreviewFileId(e.target.value)}
                        className="max-w-[180px] truncate rounded border border-slate-300 bg-white px-2 py-1 text-[11px] text-[#17243A]"
                      >
                        {queue.map((q) => (
                          <option key={q.id} value={q.id}>
                            {q.file.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  {!activePreviewFile ? (
                    <div className="py-16 text-center text-xs text-slate-400">
                      No source preview available.
                    </div>
                  ) : activePreviewFile.mimeType.startsWith('image/') && activePreviewFile.previewUrl ? (
                    <div className="overflow-auto rounded border border-slate-200 bg-slate-50 max-h-[520px]">
                      <img
                        src={activePreviewFile.previewUrl}
                        alt={activePreviewFile.file.name}
                        className="w-full object-contain"
                      />
                    </div>
                  ) : activePreviewFile.mimeType === 'application/pdf' && activePreviewFile.previewUrl ? (
                    <object
                      data={activePreviewFile.previewUrl}
                      type="application/pdf"
                      className="h-[520px] w-full rounded border border-slate-200"
                    >
                      <div className="p-6 text-xs text-slate-600">
                        PDF preview is unavailable in this browser view. File: {activePreviewFile.file.name}
                      </div>
                    </object>
                  ) : (
                    <div className="rounded border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 space-y-2">
                      <div className="font-semibold text-[#17243A]">{activePreviewFile.file.name}</div>
                      <div className="text-slate-500">
                        Spreadsheet · {activePreviewFile.sheetRows?.length || 0} rows ·{' '}
                        {activePreviewFile.sheetHeaders?.length || 0} columns
                      </div>
                      <div className="pt-2 border-t border-slate-200 text-[11px] text-slate-600">
                        Detected columns: {(activePreviewFile.sheetHeaders || []).join(', ')}
                      </div>
                    </div>
                  )}
                  <p className="text-[11px] text-slate-500">
                    Employee records are NOT saved to your company directory until you confirm this preview and proceed.
                  </p>
                </div>

                {/* Right: Editable Extraction Table */}
                <div className="rounded-lg border border-slate-200 bg-white p-4 xl:col-span-8">
                  <div className="overflow-x-auto max-h-[560px]">
                    <table className="w-full text-left text-[11px]">
                      <thead className="sticky top-0 bg-white border-b border-slate-200 text-slate-500 z-10">
                        <tr>
                          <th className="py-2 pr-2 font-medium">Use</th>
                          <th className="py-2 pr-2 font-medium min-w-[90px]">Emp ID</th>
                          <th className="py-2 pr-2 font-medium min-w-[130px]">Name</th>
                          <th className="py-2 pr-2 font-medium min-w-[115px]">Phone</th>
                          <th className="py-2 pr-2 font-medium min-w-[180px]">Residential Address</th>
                          <th className="py-2 pr-2 font-medium min-w-[100px]">City</th>
                          <th className="py-2 pr-2 font-medium min-w-[78px]">PIN</th>
                          <th className="py-2 pr-2 font-medium min-w-[96px]">Shift</th>
                          <th className="py-2 pr-2 font-medium">Conf</th>
                          <th className="py-2 pr-2 font-medium">Status</th>
                          <th className="py-2 text-right font-medium">Del</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredDrafts.map((row) => {
                          const isUncertain = (field: string) => row.uncertainFields.includes(field);
                          const inputCls = (field: string) =>
                            `w-full rounded border px-1.5 py-1 text-[11px] focus:outline-none ${
                              isUncertain(field)
                                ? 'border-amber-400 bg-amber-50 text-[#17243A]'
                                : 'border-slate-200 bg-white text-[#17243A] focus:border-[#17243A]'
                            }`;
                          return (
                            <tr
                              key={row.tempId}
                              className={row.validationStatus === 'rejected' ? 'opacity-50 bg-slate-50' : ''}
                            >
                              <td className="py-2 pr-2 align-top">
                                <input
                                  type="checkbox"
                                  checked={row.selected}
                                  disabled={row.validationStatus === 'rejected'}
                                  onChange={() => toggleDraftSelection(row.tempId)}
                                  className="mt-1 h-3.5 w-3.5 accent-[#17243A]"
                                />
                              </td>
                              <td className="py-2 pr-2 align-top">
                                <input
                                  value={row.employeeCode}
                                  onChange={(e) => updateDraftField(row.tempId, 'employeeCode', e.target.value)}
                                  placeholder="Optional"
                                  className={inputCls('employeeCode')}
                                />
                              </td>
                              <td className="py-2 pr-2 align-top">
                                <input
                                  value={row.name}
                                  onChange={(e) => updateDraftField(row.tempId, 'name', e.target.value)}
                                  placeholder="Required"
                                  className={inputCls('name')}
                                />
                              </td>
                              <td className="py-2 pr-2 align-top">
                                <input
                                  value={row.phone}
                                  onChange={(e) => updateDraftField(row.tempId, 'phone', e.target.value)}
                                  placeholder="Phone"
                                  className={inputCls('phone')}
                                />
                              </td>
                              <td className="py-2 pr-2 align-top">
                                <input
                                  value={row.addressLine}
                                  onChange={(e) => updateDraftField(row.tempId, 'addressLine', e.target.value)}
                                  placeholder="Full address"
                                  className={inputCls('addressLine')}
                                />
                                {row.issues.length > 0 && (
                                  <div className="mt-0.5 text-[10px] text-[#D97706]">
                                    {row.issues.join(' · ')}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 pr-2 align-top">
                                <input
                                  value={row.city}
                                  onChange={(e) => updateDraftField(row.tempId, 'city', e.target.value)}
                                  placeholder="City"
                                  className={inputCls('city')}
                                />
                              </td>
                              <td className="py-2 pr-2 align-top">
                                <input
                                  value={row.pinCode}
                                  onChange={(e) => updateDraftField(row.tempId, 'pinCode', e.target.value)}
                                  placeholder="PIN"
                                  className={inputCls('pinCode')}
                                />
                              </td>
                              <td className="py-2 pr-2 align-top">
                                <input
                                  value={row.shiftName}
                                  onChange={(e) => updateDraftField(row.tempId, 'shiftName', e.target.value)}
                                  placeholder="Shift"
                                  className={inputCls('shiftName')}
                                />
                              </td>
                              <td className="py-2 pr-2 align-top capitalize font-mono">
                                <span
                                  className={
                                    row.confidence === 'low'
                                      ? 'text-red-700'
                                      : row.confidence === 'medium'
                                      ? 'text-[#D97706]'
                                      : 'text-emerald-700'
                                  }
                                >
                                  {row.confidence}
                                </span>
                              </td>
                              <td className="py-2 pr-2 align-top whitespace-nowrap">
                                <button
                                  onClick={() => toggleRejectDraft(row.tempId)}
                                  title="Click to toggle reject"
                                  className={`font-medium capitalize cursor-pointer ${
                                    row.validationStatus === 'duplicate'
                                      ? 'text-red-700'
                                      : row.validationStatus === 'needs_review'
                                      ? 'text-[#D97706]'
                                      : row.validationStatus === 'rejected'
                                      ? 'text-slate-400 line-through'
                                      : 'text-emerald-700'
                                  }`}
                                >
                                  {row.validationStatus.replace('_', ' ')}
                                </button>
                              </td>
                              <td className="py-2 align-top text-right">
                                <button
                                  onClick={() => deleteDraftRow(row.tempId)}
                                  aria-label="Delete row"
                                  className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                        {filteredDrafts.length === 0 && (
                          <tr>
                            <td colSpan={11} className="py-10 text-center text-slate-400">
                              No extracted records match this filter.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: ADDRESS VALIDATION & LOCATION MAPPING */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4">
                <div>
                  <h3 className="text-sm font-bold text-[#17243A]">Address Validation &amp; GPS Mapping</h3>
                  <p className="text-xs text-slate-600 tabular-nums">
                    {stats.verifiedGeo} of {stats.selected} selected addresses verified ·{' '}
                    {stats.geoNeedsCorrection} pending or needing manual pin verification. GPS coordinates are never guessed.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setStep(2)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back to Preview
                  </button>
                  <button
                    disabled={isGeocoding}
                    onClick={handleBatchGeocode}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#17243A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#122B4E] disabled:opacity-50 cursor-pointer"
                  >
                    {isGeocoding ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <MapPin className="h-3.5 w-3.5 text-[#F59E0B]" />
                    )}
                    {isGeocoding
                      ? `Geocoding ${geocodeProgress.done}/${geocodeProgress.total}…`
                      : 'Batch Geocode Addresses'}
                  </button>
                  <button
                    onClick={() => {
                      commitVerifiedEmployeesToCompany();
                      setStep(4);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#F59E0B] px-3.5 py-2 text-xs font-bold text-[#17243A] hover:bg-[#D97706] hover:text-white cursor-pointer"
                  >
                    Save &amp; Configure Roster
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                {/* Address Table */}
                <div className="rounded-lg border border-slate-200 bg-white p-4 xl:col-span-6 overflow-x-auto max-h-[500px]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-2 font-medium">Employee</th>
                        <th className="py-2 pr-2 font-medium">Normalized Address</th>
                        <th className="py-2 pr-2 font-medium">Coordinates</th>
                        <th className="py-2 pr-2 font-medium">Status</th>
                        <th className="py-2 text-right font-medium">Fix</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {drafts
                        .filter((d) => d.selected && d.validationStatus !== 'rejected')
                        .map((d) => (
                          <tr key={d.tempId}>
                            <td className="py-2.5 pr-2">
                              <div className="font-semibold text-[#17243A]">{d.name || 'Unnamed'}</div>
                              <div className="font-mono text-[10px] text-slate-500">
                                {d.employeeCode || 'Auto ID'}
                              </div>
                            </td>
                            <td className="py-2.5 pr-2 text-slate-700">
                              <div>{buildGeocodeQuery(d) || 'Missing address'}</div>
                              {d.geocodeError && (
                                <div className="mt-0.5 text-[10px] text-red-700">{d.geocodeError}</div>
                              )}
                            </td>
                            <td className="py-2.5 pr-2 font-mono text-[10px] tabular-nums text-slate-600 whitespace-nowrap">
                              {typeof d.lat === 'number' && typeof d.lng === 'number'
                                ? `${d.lat.toFixed(4)}, ${d.lng.toFixed(4)}`
                                : '—'}
                            </td>
                            <td className="py-2.5 pr-2 capitalize font-medium whitespace-nowrap">
                              <span
                                className={
                                  d.geocodeStatus === 'verified'
                                    ? 'text-emerald-700'
                                    : d.geocodeStatus === 'invalid'
                                    ? 'text-red-700'
                                    : 'text-[#D97706]'
                                }
                              >
                                {(d.geocodeStatus || 'pending').replace('_', ' ')}
                              </span>
                            </td>
                            <td className="py-2.5 text-right whitespace-nowrap">
                              <button
                                onClick={() => geocodeSingleDraft(d.tempId)}
                                className="mr-1.5 rounded border border-slate-200 px-2 py-1 text-[10px] font-medium text-slate-700 hover:border-[#17243A] cursor-pointer"
                              >
                                Geocode
                              </button>
                              <button
                                onClick={() => openPinModal(d)}
                                className="rounded border border-[#17243A] px-2 py-1 text-[10px] font-semibold text-[#17243A] hover:bg-[#17243A] hover:text-white cursor-pointer"
                              >
                                Pin
                              </button>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>

                {/* Live Interactive Map */}
                <div className="rounded-lg border border-slate-200 bg-white p-3 xl:col-span-6">
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="font-bold text-[#17243A]">Verified Employees Map</span>
                    <span className="text-slate-500">
                      {verifiedMapEmployees.length} plotted pin(s)
                    </span>
                  </div>
                  <RouteMap
                    office={selectedOffice}
                    employees={verifiedMapEmployees}
                    heightClass="h-[440px]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: AUTOMATIC ROUTE GENERATION CONFIG */}
          {step === 4 && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <section className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-8 space-y-5">
                <div>
                  <h3 className="text-sm font-bold text-[#17243A]">Roster Optimization Parameters</h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Routes are calculated using real road distances and driving durations (never grouped by sector numbers or PIN codes alone).
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="text-xs text-slate-600">
                    <span className="font-semibold text-[#17243A]">Office Destination</span>
                    <select
                      value={selectedOfficeId}
                      onChange={(e) => setSelectedOfficeId(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#17243A]"
                    >
                      {offices.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} ({o.city})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-xs text-slate-600">
                    <span className="font-semibold text-[#17243A]">Shift Timing</span>
                    <select
                      value={selectedShiftId}
                      onChange={(e) => setSelectedShiftId(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#17243A]"
                    >
                      {shifts.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.startTime}–{s.endTime})
                        </option>
                      ))}
                    </select>
                    {selectedShift?.crossesMidnight && (
                      <div className="mt-1 text-[11px] font-medium text-[#D97706]">
                        Midnight-crossing shift — ETAs automatically roll to the next calendar day.
                      </div>
                    )}
                  </label>

                  <label className="text-xs text-slate-600">
                    <span className="font-semibold text-[#17243A]">Roster Date</span>
                    <input
                      type="date"
                      value={rosterDate}
                      onChange={(e) => setRosterDate(e.target.value)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#17243A]"
                    />
                  </label>

                  <label className="text-xs text-slate-600">
                    <span className="font-semibold text-[#17243A]">Trip Direction</span>
                    <select
                      value={tripType}
                      onChange={(e) => setTripType(e.target.value as 'pickup' | 'drop')}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#17243A]"
                    >
                      <option value="pickup">Pickup (Home → Office)</option>
                      <option value="drop">Drop (Office → Home)</option>
                    </select>
                  </label>

                  <label className="text-xs text-slate-600">
                    <span className="font-semibold text-[#17243A]">Max Ride Duration (min)</span>
                    <input
                      type="number"
                      min={15}
                      max={180}
                      value={maxRideDurationMin}
                      onChange={(e) => setMaxRideDurationMin(Number(e.target.value) || 60)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#17243A]"
                    />
                  </label>

                  <label className="text-xs text-slate-600">
                    <span className="font-semibold text-[#17243A]">Max Detour Ratio</span>
                    <input
                      type="number"
                      step={0.1}
                      min={1.1}
                      max={3.5}
                      value={maxDetourRatio}
                      onChange={(e) => setMaxDetourRatio(Number(e.target.value) || 1.8)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#17243A]"
                    />
                  </label>

                  <label className="text-xs text-slate-600">
                    <span className="font-semibold text-[#17243A]">Buffer Before Reporting (min)</span>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={bufferBeforeReportingMin}
                      onChange={(e) => setBufferBeforeReportingMin(Number(e.target.value) || 0)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#17243A]"
                    />
                  </label>

                  <label className="text-xs text-slate-600">
                    <span className="font-semibold text-[#17243A]">Stop Service Time (min)</span>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      value={serviceTimePerStopMin}
                      onChange={(e) => setServiceTimePerStopMin(Number(e.target.value) || 0)}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#17243A]"
                    />
                  </label>
                </div>

                <label className="block text-xs text-slate-600">
                  <span className="font-semibold text-[#17243A]">Employee Scope</span>
                  <select
                    value={rosterScope}
                    onChange={(e) =>
                      setRosterScope(e.target.value as 'batch_only' | 'all_shift_employees')
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#17243A]"
                  >
                    <option value="batch_only">
                      Uploaded &amp; confirmed batch only ({stats.selected} employees)
                    </option>
                    <option value="all_shift_employees">
                      Combine batch with existing active employees on selected shift
                    </option>
                  </select>
                </label>

                {optimizeError && (
                  <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                    {optimizeError}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    onClick={() => setStep(3)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back to Map
                  </button>
                  <button
                    disabled={isOptimizing}
                    onClick={handleGenerateOptimizedRoster}
                    className="inline-flex items-center gap-2 rounded-md bg-[#F59E0B] px-6 py-3 text-xs font-extrabold tracking-wide text-[#17243A] hover:bg-[#D97706] hover:text-white disabled:opacity-60 cursor-pointer"
                  >
                    {isOptimizing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RouteIcon className="h-4 w-4" />
                    )}
                    {isOptimizing ? 'COMPUTING ROAD ROUTES…' : 'GENERATE OPTIMIZED CAB ROSTER'}
                  </button>
                </div>
              </section>

              {/* Readiness Panel */}
              <aside className="rounded-lg border border-slate-200 bg-white p-6 lg:col-span-4 space-y-4">
                <h3 className="text-sm font-bold text-[#17243A]">Readiness Summary</h3>
                <dl className="space-y-2.5 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Uploaded Documents</dt>
                    <dd className="font-mono font-semibold text-[#17243A] tabular-nums">{queue.length}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Confirmed Employees</dt>
                    <dd className="font-mono font-semibold text-[#17243A] tabular-nums">
                      {employeesCommitted ? committedCount : stats.selected}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Verified GPS Pins</dt>
                    <dd className="font-mono font-semibold text-emerald-700 tabular-nums">{stats.verifiedGeo}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Needs Location Fix</dt>
                    <dd className="font-mono font-semibold text-[#D97706] tabular-nums">{stats.geoNeedsCorrection}</dd>
                  </div>
                  <div className="flex justify-between border-t border-slate-100 pt-2.5">
                    <dt className="text-slate-500">Available Vehicles</dt>
                    <dd className="font-mono font-semibold text-[#17243A] tabular-nums">{availableVehicles.length}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Total Fleet Seats</dt>
                    <dd className="font-mono font-semibold text-[#17243A] tabular-nums">
                      {availableVehicles.reduce((a, v) => a + v.capacity, 0)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Routing Engine</dt>
                    <dd className="text-right font-medium text-[#17243A]">Road Matrix (CVRPTW)</dd>
                  </div>
                </dl>
                {employeesCommitted && (
                  <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{committedCount} confirmed employees saved to workspace.</span>
                  </div>
                )}
              </aside>
            </div>
          )}

          {/* STEP 5: ROUTE PREVIEW BEFORE APPROVAL */}
          {step === 5 && generatedRoster && (
            <div className="space-y-5">
              {/* Complete Summary Strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
                {[
                  { label: 'Uploaded', val: queue.length },
                  { label: 'Extracted', val: stats.active },
                  { label: 'Verified', val: stats.verifiedGeo },
                  { label: 'Needs Fix', val: stats.geoNeedsCorrection },
                  { label: 'Avail Cabs', val: availableVehicles.length },
                  { label: 'Routes', val: generatedRoster.routes.length },
                  { label: 'Unassigned', val: generatedRoster.unassigned.length },
                  { label: 'Road km', val: generatedRoster.totalDistanceKm.toFixed(1) },
                ].map((m) => (
                  <div key={m.label} className="rounded-lg border border-slate-200 bg-white p-3">
                    <div className="text-[11px] text-slate-500">{m.label}</div>
                    <div className="mt-0.5 font-mono text-lg font-bold text-[#17243A] tabular-nums">
                      {m.val}
                    </div>
                  </div>
                ))}
              </div>

              {/* Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4">
                <div className="text-xs text-slate-600">
                  <span className="font-bold text-[#17243A]">{generatedRoster.rosterDate}</span> ·{' '}
                  {generatedRoster.shiftName} · {generatedRoster.tripType.toUpperCase()} · Status:{' '}
                  <span className="font-semibold capitalize text-[#17243A]">
                    {generatedRoster.status}
                  </span>{' '}
                  · {generatedRoster.routingProvider}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setStep(2)}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#17243A] hover:border-[#17243A] cursor-pointer"
                  >
                    Edit Employee List
                  </button>
                  <button
                    onClick={() => setStep(3)}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#17243A] hover:border-[#17243A] cursor-pointer"
                  >
                    Correct Addresses
                  </button>
                  <button
                    onClick={() => setStep(4)}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#17243A] hover:border-[#17243A] cursor-pointer"
                  >
                    Regenerate Routes
                  </button>
                  <button
                    onClick={handleExportExcel}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#17243A] hover:border-[#17243A] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Excel
                  </button>
                  <button
                    onClick={handleExportPdf}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#17243A] hover:border-[#17243A] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    PDF
                  </button>
                  <button
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-[#17243A] hover:border-[#17243A] cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    CSV
                  </button>
                  {generatedRoster.status !== 'approved' ? (
                    <button
                      onClick={handleApproveRoster}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#F59E0B] px-4 py-1.5 text-xs font-bold text-[#17243A] hover:bg-[#D97706] hover:text-white cursor-pointer"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Approve Roster
                    </button>
                  ) : (
                    <button
                      onClick={() => setView('roster')}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approved · Open Roster
                    </button>
                  )}
                </div>
              </div>

              {/* Alternatives note */}
              {alternatives.length > 1 && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {alternatives.map((alt) => (
                    <button
                      key={alt.id}
                      onClick={() => {
                        setGeneratedRoster((prev) =>
                          prev
                            ? {
                                ...prev,
                                routes: alt.routes,
                                unassigned: alt.unassigned,
                                assignedEmployees: alt.assignedEmployees,
                                totalDistanceKm: alt.totalDistanceKm,
                                totalDurationMin: alt.totalDurationMin,
                              }
                            : prev
                        );
                        setSelectedRouteId(alt.routes[0]?.id || null);
                      }}
                      className={`rounded-lg border p-3.5 text-left transition-colors cursor-pointer ${
                        generatedRoster.totalDistanceKm === alt.totalDistanceKm &&
                        generatedRoster.routes.length === alt.totalCabs
                          ? 'border-[#17243A] bg-[#17243A] text-white'
                          : 'border-slate-200 bg-white text-[#17243A] hover:border-[#17243A]'
                      }`}
                    >
                      <div className="text-xs font-bold">{alt.name}</div>
                      <div className="mt-1 font-mono text-[11px] opacity-85 tabular-nums">
                        {alt.totalCabs} cabs · {alt.totalDistanceKm.toFixed(1)} km · max ride {alt.maxEmployeeRideMin}m
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {/* Map & Cab List */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                <div className="rounded-lg border border-slate-200 bg-white p-3 xl:col-span-7">
                  <RouteMap
                    office={selectedOffice}
                    routes={generatedRoster.routes}
                    selectedRouteId={selectedRouteId}
                    onSelectRoute={setSelectedRouteId}
                    heightClass="h-[460px]"
                  />
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-4 xl:col-span-5 space-y-3 max-h-[488px] overflow-y-auto">
                  <h3 className="text-xs font-bold text-[#17243A]">
                    Cab-wise Routes ({generatedRoster.routes.length})
                  </h3>
                  {generatedRoster.routes.map((rt) => (
                    <button
                      key={rt.id}
                      onClick={() => setSelectedRouteId(rt.id)}
                      className={`w-full rounded-md border p-3 text-left transition-colors cursor-pointer ${
                        rt.id === selectedRouteId
                          ? 'border-[#17243A] bg-slate-50'
                          : 'border-slate-200 bg-white hover:border-slate-400'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: rt.color }}
                          />
                          <span className="font-mono text-xs font-bold text-[#17243A]">
                            {rt.routeLabel}
                          </span>
                          <span className="font-mono text-[11px] text-slate-600">
                            {rt.vehicleNumber}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-slate-700">
                          {rt.stops.length}/{rt.capacity}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-600">
                        Driver: {rt.driverName} · {rt.totalDistanceKm} km · {rt.totalDurationMin}m
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Active Cab Stop Sequence */}
              {activeRoute && (
                <section className="rounded-lg border border-slate-200 bg-white p-5">
                  <h3 className="text-sm font-bold text-[#17243A]">
                    {activeRoute.routeLabel} Stop Sequence — {activeRoute.vehicleNumber} ({activeRoute.driverName})
                  </h3>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Seq</th>
                          <th className="py-2 pr-3 font-medium">Code</th>
                          <th className="py-2 pr-3 font-medium">Employee</th>
                          <th className="py-2 pr-3 font-medium">Address / Locality</th>
                          <th className="py-2 pr-3 font-medium">ETA</th>
                          <th className="py-2 pr-3 text-right font-medium">Leg km</th>
                          <th className="py-2 text-right font-medium">Ride Min</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeRoute.stops.map((s) => (
                          <tr key={s.employeeId}>
                            <td className="py-2 pr-3 font-mono text-[#17243A]">{s.sequence}</td>
                            <td className="py-2 pr-3 font-mono text-slate-600">{s.employeeCode}</td>
                            <td className="py-2 pr-3 font-medium text-[#17243A]">{s.employeeName}</td>
                            <td className="py-2 pr-3 text-slate-600">
                              {s.locality}, {s.city}
                            </td>
                            <td className="py-2 pr-3 font-mono tabular-nums text-slate-700">
                              {s.etaDate} {s.etaTime}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-700">
                              {s.legDistanceKm}
                            </td>
                            <td className="py-2 text-right font-mono tabular-nums text-slate-700">
                              {s.cumulativeRideMin}m
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* Unassigned Employees */}
              {generatedRoster.unassigned.length > 0 && (
                <section className="rounded-lg border border-amber-300 bg-amber-50 p-5">
                  <h3 className="text-sm font-bold text-[#17243A]">
                    Unassigned Employees ({generatedRoster.unassigned.length})
                  </h3>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-amber-200 text-amber-900">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Code</th>
                          <th className="py-2 pr-3 font-medium">Name</th>
                          <th className="py-2 pr-3 font-medium">City</th>
                          <th className="py-2 pr-3 font-medium">Reason</th>
                          <th className="py-2 font-medium">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-amber-200/60">
                        {generatedRoster.unassigned.map((u) => (
                          <tr key={u.employeeId}>
                            <td className="py-2 pr-3 font-mono">{u.employeeCode}</td>
                            <td className="py-2 pr-3 font-medium text-[#17243A]">{u.employeeName}</td>
                            <td className="py-2 pr-3">{u.city}</td>
                            <td className="py-2 pr-3 font-mono text-[11px]">{u.reasonCode}</td>
                            <td className="py-2">{u.reasonMessage}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          )}
        </>
      )}

      {/* Manual Map Pin Correction Modal */}
      {pinDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101A2B]/65 p-4">
          <div className="w-full max-w-2xl rounded-lg bg-white p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#17243A]">
                  Pin Location — {pinDraft.name || 'Employee'}
                </h3>
                <p className="text-xs text-slate-600">{buildGeocodeQuery(pinDraft)}</p>
              </div>
              <button
                onClick={() => setPinModalDraftId(null)}
                aria-label="Close pin modal"
                className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <RouteMap
              office={selectedOffice}
              pickMode
              pickedCoords={pickedCoords}
              onPickLocation={setPickedCoords}
              heightClass="h-[360px]"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="font-mono text-xs text-slate-600 tabular-nums">
                {pickedCoords
                  ? `Selected: ${pickedCoords.lat.toFixed(6)}, ${pickedCoords.lng.toFixed(6)}`
                  : 'Click the map to place pin.'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPinModalDraftId(null)}
                  className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={saveManualPin}
                  className="rounded-md bg-[#17243A] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#122B4E] cursor-pointer"
                >
                  Save Verified Pin
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
