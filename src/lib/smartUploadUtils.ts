import type {
  EmployeeFull,
  ExtractedEmployeeDraft,
  ExtractionValidationStatus,
  SpreadsheetColumnMapping,
  UploadMode,
} from './types.ts';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export const MODE_ACCEPTED_EXTENSIONS: Record<UploadMode, string[]> = {
  image: ['.jpg', '.jpeg', '.png', '.webp'],
  document: ['.pdf', '.jpg', '.jpeg', '.png', '.webp'],
  spreadsheet: ['.xlsx', '.xls', '.csv'],
};

export const ALL_ACCEPTED_EXTENSIONS = ['.xlsx', '.xls', '.csv', '.pdf', '.jpg', '.jpeg', '.png', '.webp'];

export function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

export function inferUploadMode(file: { name: string; type: string }): UploadMode | null {
  const ext = getFileExtension(file.name);
  const type = (file.type || '').toLowerCase();
  if (['.xlsx', '.xls', '.csv'].includes(ext) || type.includes('spreadsheet') || type === 'text/csv') {
    return 'spreadsheet';
  }
  if (ext === '.pdf' || type === 'application/pdf') {
    return 'document';
  }
  if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext) || (type.startsWith('image/') && !type.includes('svg'))) {
    return 'image';
  }
  // Browsers/mobile pickers sometimes report application/octet-stream for genuine files; allow only matching extension above.
  return null;
}

export function validateUploadFile(file: File, activeMode?: UploadMode): { valid: boolean; mode?: UploadMode; error?: string } {
  if (file.size === 0) {
    return { valid: false, error: `"${file.name}" is empty (0 bytes).` };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      valid: false,
      error: `"${file.name}" is ${formatFileSize(file.size)}, which exceeds the 10 MB limit.`,
    };
  }
  const detected = inferUploadMode(file);
  if (!detected) {
    return {
      valid: false,
      error: `"${file.name}" is an unsupported file format. Upload .xlsx, .csv, .pdf, .jpg, .jpeg, .png, or .webp.`,
    };
  }
  if (activeMode) {
    const ext = getFileExtension(file.name);
    if (!MODE_ACCEPTED_EXTENSIONS[activeMode].includes(ext)) {
      return {
        valid: false,
        error: `"${file.name}" is not accepted in this upload mode (${MODE_ACCEPTED_EXTENSIONS[activeMode].join(', ')}).`,
      };
    }
  }
  return { valid: true, mode: detected };
}

export function normalizeMimeType(file: File): string {
  const ext = getFileExtension(file.name);
  const type = (file.type || '').toLowerCase();
  if (ext === '.pdf' || type === 'application/pdf') return 'application/pdf';
  if (type === 'image/png' || ext === '.png') return 'image/png';
  if (type === 'image/jpeg' || ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (type === 'image/webp' || ext === '.webp') return 'image/webp';
  if (ext === '.csv') return 'text/csv';
  if (ext === '.xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (ext === '.xls') return 'application/vnd.ms-excel';
  return type || 'application/octet-stream';
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        reject(new Error(`Unable to read "${file.name}".`));
        return;
      }
      resolve(result);
    };
    reader.onerror = () => reject(new Error(`Failed to read "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

export function autoDetectSpreadsheetMapping(headers: string[]): SpreadsheetColumnMapping {
  const find = (patterns: RegExp[]): string => {
    for (const pattern of patterns) {
      const hit = headers.find((h) => pattern.test(h.trim().toLowerCase()));
      if (hit) return hit;
    }
    return '';
  };

  return {
    employeeCode: find([/^emp(?:loyee)?[_\s-]*(?:id|code|no|number)$/, /^code$/, /^id$/]),
    name: find([/^emp(?:loyee)?[_\s-]*name$/, /^full[_\s-]*name$/, /^name$/, /^staff[_\s-]*name$/]),
    phone: find([/mobile/, /phone/, /contact/, /whatsapp/, /^tel/]),
    email: find([/e-?mail/]),
    addressLine: find([/residential/, /street/, /address/, /locality/, /location/]),
    city: find([/^city$/, /town/, /district/]),
    state: find([/^state$/, /province/, /region/]),
    pinCode: find([/pin/, /postal/, /zip/]),
    shiftName: find([/shift/, /timing/, /slot/]),
    pickupOrDrop: find([/pickup.*drop/, /service[_\s-]*type/, /trip[_\s-]*type/, /mode/]),
    officeName: find([/office/, /branch/, /depot/, /campus/, /site/]),
    lat: find([/^lat/, /latitude/]),
    lng: find([/^lng$/, /^lon/, /longitude/]),
  };
}

export function normalizeAddressString(addr: string): string {
  return addr
    .replace(/\s+/g, ' ')
    .replace(/(?:\s*,\s*)+/g, ', ')
    .replace(/^[\s,]+|[\s,]+$/g, '')
    .trim();
}

export function buildGeocodeQuery(draft: Pick<ExtractedEmployeeDraft, 'addressLine' | 'city' | 'state' | 'pinCode'>): string {
  const rawTokens = [
    normalizeAddressString(draft.addressLine),
    draft.city.trim(),
    draft.state.trim(),
    draft.pinCode.trim(),
  ]
    .filter(Boolean)
    .flatMap((part) => part.split(',').map((t) => t.trim()))
    .filter(Boolean);

  const unique: string[] = [];
  for (const token of rawTokens) {
    if (!unique.some((u) => u.toLowerCase() === token.toLowerCase())) {
      unique.push(token);
    }
  }
  return unique.join(', ');
}

function phoneDigits(val: string): string {
  return val.replace(/[^\d]/g, '');
}

export function recomputeDraftValidation(
  drafts: ExtractedEmployeeDraft[],
  existingEmployees: EmployeeFull[] = []
): ExtractedEmployeeDraft[] {
  const existingCodes = new Set(existingEmployees.map((e) => e.employeeCode.trim().toLowerCase()).filter(Boolean));
  const seenCodes = new Set<string>();
  const seenPhones = new Set<string>();
  const seenNameAddr = new Set<string>();

  return drafts.map((d) => {
    if (d.validationStatus === 'rejected') {
      return { ...d, selected: false };
    }
    const issues: string[] = [];
    const uncertain = new Set(d.uncertainFields);
    const code = d.employeeCode.trim();
    const name = d.name.trim();
    const phone = d.phone.trim();
    const addr = normalizeAddressString(d.addressLine);
    const city = d.city.trim();
    const pin = d.pinCode.trim();

    if (!name) {
      issues.push('Missing employee name');
      uncertain.add('name');
    } else {
      uncertain.delete('name');
    }
    if (!addr) {
      issues.push('Missing residential address');
      uncertain.add('addressLine');
    } else if (addr.length < 5) {
      issues.push('Address looks incomplete');
      uncertain.add('addressLine');
    }
    if (!city) {
      issues.push('Missing city');
      uncertain.add('city');
    }
    const digits = phoneDigits(phone);
    if (!phone) {
      issues.push('Missing mobile number');
    } else if (digits.length < 7 || digits.length > 15) {
      issues.push('Invalid mobile number format');
      uncertain.add('phone');
    }
    if (pin && !/^[A-Za-z0-9\s-]{4,10}$/.test(pin)) {
      issues.push('Invalid PIN / postal code');
      uncertain.add('pinCode');
    }

    let isDuplicate = false;
    const codeKey = code.toLowerCase();
    const nameAddrKey = `${name.toLowerCase()}|${addr.toLowerCase()}`;
    if (codeKey && seenCodes.has(codeKey)) {
      isDuplicate = true;
      issues.push(`Duplicate Employee ID (${code}) in batch`);
    } else if (codeKey && existingCodes.has(codeKey)) {
      issues.push(`Matches existing Employee ID (${code})`);
    }
    if (digits.length >= 7 && seenPhones.has(digits)) {
      isDuplicate = true;
      issues.push('Duplicate mobile number in batch');
    }
    if (name && addr && seenNameAddr.has(nameAddrKey)) {
      isDuplicate = true;
      issues.push('Duplicate name & address in batch');
    }

    if (codeKey) seenCodes.add(codeKey);
    if (digits.length >= 7) seenPhones.add(digits);
    if (name && addr) seenNameAddr.add(nameAddrKey);

    const hasCriticalGap = !name || !addr || !city || (digits.length > 0 && (digits.length < 7 || digits.length > 15));
    const validationStatus: ExtractionValidationStatus = isDuplicate
      ? 'duplicate'
      : hasCriticalGap || d.confidence === 'low' || uncertain.size > 0
      ? 'needs_review'
      : 'valid';

    return {
      ...d,
      addressLine: addr,
      issues,
      isDuplicate,
      uncertainFields: Array.from(uncertain),
      validationStatus,
    };
  });
}

export function mergeDuplicateDrafts(drafts: ExtractedEmployeeDraft[]): {
  merged: ExtractedEmployeeDraft[];
  removedCount: number;
} {
  const byKey = new Map<string, ExtractedEmployeeDraft>();
  let removedCount = 0;

  for (const d of drafts) {
    if (d.validationStatus === 'rejected') continue;
    const digits = phoneDigits(d.phone);
    const codeKey = d.employeeCode.trim().toLowerCase();
    const nameAddrKey = `${d.name.trim().toLowerCase()}|${normalizeAddressString(d.addressLine).toLowerCase()}`;
    const key = codeKey ? `c:${codeKey}` : digits.length >= 7 ? `p:${digits}` : `n:${nameAddrKey}`;

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...d });
      continue;
    }

    removedCount += 1;
    // Keep whichever value is populated, preferring higher confidence
    const preferNew =
      (d.confidence === 'high' && existing.confidence !== 'high') ||
      (d.confidence === 'medium' && existing.confidence === 'low');

    const pick = (a: string, b: string) => {
      if (!a.trim()) return b;
      if (!b.trim()) return a;
      return preferNew ? b : a;
    };

    const mergedLat = typeof existing.lat === 'number' ? existing.lat : d.lat;
    const mergedLng = typeof existing.lng === 'number' ? existing.lng : d.lng;

    byKey.set(key, {
      ...existing,
      employeeCode: pick(existing.employeeCode, d.employeeCode),
      name: pick(existing.name, d.name),
      phone: pick(existing.phone, d.phone),
      email: pick(existing.email || '', d.email || ''),
      addressLine: pick(existing.addressLine, d.addressLine),
      city: pick(existing.city, d.city),
      state: pick(existing.state, d.state),
      pinCode: pick(existing.pinCode, d.pinCode),
      shiftName: pick(existing.shiftName, d.shiftName),
      officeName: pick(existing.officeName, d.officeName),
      confidence:
        existing.confidence === 'high' || d.confidence === 'high'
          ? 'high'
          : existing.confidence === 'medium' || d.confidence === 'medium'
          ? 'medium'
          : 'low',
      uncertainFields: Array.from(new Set([...existing.uncertainFields, ...d.uncertainFields])).filter((f) => {
        const val = String((preferNew ? d : existing)[f as keyof ExtractedEmployeeDraft] || '').trim();
        return !val;
      }),
      lat: mergedLat,
      lng: mergedLng,
      geocodeStatus: existing.geocodeStatus === 'verified' ? 'verified' : d.geocodeStatus,
      isDuplicate: false,
      selected: existing.selected || d.selected,
    });
  }

  return { merged: Array.from(byKey.values()), removedCount };
}

export function parseSpreadsheetRowsToDrafts(
  rows: Record<string, unknown>[],
  mapping: SpreadsheetColumnMapping,
  sourceFileId: string,
  sourceFileName: string
): ExtractedEmployeeDraft[] {
  const get = (row: Record<string, unknown>, col: string) =>
    col ? String(row[col] ?? '').trim() : '';

  return rows
    .map((row, idx) => {
      const name = get(row, mapping.name);
      const addressLine = normalizeAddressString(get(row, mapping.addressLine));
      const city = get(row, mapping.city);
      const rawLat = get(row, mapping.lat);
      const rawLng = get(row, mapping.lng);
      const lat = rawLat !== '' && isFinite(Number(rawLat)) ? Number(rawLat) : undefined;
      const lng = rawLng !== '' && isFinite(Number(rawLng)) ? Number(rawLng) : undefined;
      const hasValidCoords =
        typeof lat === 'number' &&
        typeof lng === 'number' &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180;
      const rawPd = get(row, mapping.pickupOrDrop).toLowerCase();
      const pickupOrDrop: 'pickup' | 'drop' | 'both' =
        rawPd === 'pickup' ? 'pickup' : rawPd === 'drop' ? 'drop' : 'both';

      const uncertainFields: string[] = [];
      if (!name) uncertainFields.push('name');
      if (!addressLine) uncertainFields.push('addressLine');
      if (!city) uncertainFields.push('city');

      const draft: ExtractedEmployeeDraft = {
        tempId: `xls-${sourceFileId}-${idx}-${Math.floor(Math.random() * 1000)}`,
        sourceFileId,
        sourceFileName,
        pageNumber: 1,
        employeeCode: get(row, mapping.employeeCode),
        name,
        phone: get(row, mapping.phone),
        email: get(row, mapping.email),
        addressLine,
        city,
        state: get(row, mapping.state),
        pinCode: get(row, mapping.pinCode),
        shiftName: get(row, mapping.shiftName),
        pickupOrDrop,
        officeName: get(row, mapping.officeName),
        confidence: uncertainFields.length === 0 ? 'high' : 'medium',
        uncertainFields,
        issues: [],
        validationStatus: uncertainFields.length === 0 ? 'valid' : 'needs_review',
        isDuplicate: false,
        selected: true,
        lat: hasValidCoords ? lat : undefined,
        lng: hasValidCoords ? lng : undefined,
        geocodeStatus: hasValidCoords ? 'verified' : 'pending',
      };
      return draft;
    })
    .filter((d) => d.name || d.addressLine || d.phone || d.employeeCode);
}
