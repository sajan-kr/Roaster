import path from 'path';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export type SupportedUploadMime =
  | 'application/pdf'
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp';

export interface DetectedFileType {
  mimeType: SupportedUploadMime;
  ext: '.pdf' | '.png' | '.jpg' | '.webp';
  mode: 'document' | 'image';
}

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);

export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName || 'upload.bin').replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_').trim();
  const safe = base.replace(/\s+/g, '_').slice(0, 120);
  if (!safe || safe === '.' || safe === '..') return 'upload.bin';
  return safe;
}

export function sanitizeTenantId(rawId: string): string {
  const cleaned = String(rawId || 'default-company')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!cleaned || cleaned.length > 80) return 'default-company';
  return cleaned;
}

export function parseConsentFlag(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value === 'string') {
    const norm = value.trim().toLowerCase();
    return norm === 'true' || norm === '1' || norm === 'yes' || norm === 'on';
  }
  return false;
}

export function getExtension(filename: string): string {
  const ext = path.extname(filename || '').toLowerCase();
  return ext;
}

/**
 * Inspects actual binary magic bytes (never trusts filename or Content-Type header alone).
 * Handles PDFs with optional leading whitespace/BOM before %PDF- per ISO 32000-1.
 */
export function detectFileTypeBySignature(buffer: Buffer): DetectedFileType | null {
  if (!buffer || buffer.length < 4) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: '.png', mode: 'image' };
  }

  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: '.jpg', mode: 'image' };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', ext: '.webp', mode: 'image' };
  }

  // PDF: %PDF- within first 1024 bytes
  const headerSlice = buffer.subarray(0, Math.min(1024, buffer.length)).toString('latin1');
  if (headerSlice.includes('%PDF-')) {
    return { mimeType: 'application/pdf', ext: '.pdf', mode: 'document' };
  }

  return null;
}

/**
 * Checks whether a PDF buffer appears structurally usable rather than truncated garbage.
 */
export function isValidPdfStructure(buffer: Buffer): boolean {
  if (buffer.length < 16) return false;
  const headerSlice = buffer.subarray(0, Math.min(1024, buffer.length)).toString('latin1');
  if (!/%PDF-1\.[0-7]|%PDF-2\.0/.test(headerSlice)) return false;

  const tailSlice = buffer.subarray(Math.max(0, buffer.length - 4096)).toString('latin1');
  const fullHint = buffer.length <= 256 * 1024 ? buffer.toString('latin1') : headerSlice + tailSlice;
  const hasEof = tailSlice.includes('%%EOF');
  const hasObject = /\b\d+\s+\d+\s+obj\b/.test(fullHint) || fullHint.includes('/Type') || fullHint.includes('/Root');
  return hasEof && hasObject;
}

export interface BinaryValidationResult {
  valid: boolean;
  status: number;
  error?: string;
  detected?: DetectedFileType;
  safeFileName: string;
}

export function validateUploadedBinary(params: {
  buffer: Buffer;
  originalName: string;
  declaredMimeType?: string;
  consentConfirmed: boolean;
  maxBytes?: number;
}): BinaryValidationResult {
  const maxBytes = params.maxBytes ?? MAX_UPLOAD_BYTES;
  const safeFileName = sanitizeFilename(params.originalName);

  if (!params.consentConfirmed) {
    return {
      valid: false,
      status: 400,
      safeFileName,
      error: 'Privacy authorization is required. Confirm that you have permission to process employee details before uploading.',
    };
  }

  if (!params.buffer || params.buffer.length === 0) {
    return {
      valid: false,
      status: 400,
      safeFileName,
      error: `"${safeFileName}" is empty (0 bytes). Please choose a valid document or image.`,
    };
  }

  if (params.buffer.length > maxBytes) {
    const mb = (params.buffer.length / (1024 * 1024)).toFixed(2);
    return {
      valid: false,
      status: 413,
      safeFileName,
      error: `"${safeFileName}" is ${mb} MB, which exceeds the 10 MB limit per file.`,
    };
  }

  const ext = getExtension(safeFileName);
  if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      status: 400,
      safeFileName,
      error: `"${safeFileName}" has an unsupported file type (${ext}). Upload a PDF, JPG, JPEG, PNG, or WEBP file.`,
    };
  }

  const declared = (params.declaredMimeType || '').toLowerCase().trim();
  const detected = detectFileTypeBySignature(params.buffer);

  if (!detected) {
    const isPdfAttempt = ext === '.pdf' || declared === 'application/pdf';
    return {
      valid: false,
      status: 400,
      safeFileName,
      error: isPdfAttempt
        ? `"${safeFileName}" does not appear to be a valid PDF file (missing PDF header). Re-export or scan the document and try again.`
        : `"${safeFileName}" is corrupted or not a supported PDF, JPG, JPEG, PNG, or WEBP file.`,
    };
  }

  // Prevent spoofed cross-type extensions (e.g. PNG renamed to .pdf)
  if (ext === '.pdf' && detected.mimeType !== 'application/pdf') {
    return {
      valid: false,
      status: 400,
      safeFileName,
      error: `"${safeFileName}" has a .pdf extension, but its contents are ${detected.mimeType}. Upload a real PDF or rename the file properly.`,
    };
  }
  if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext) && detected.mimeType === 'application/pdf') {
    return {
      valid: false,
      status: 400,
      safeFileName,
      error: `"${safeFileName}" has an image extension, but its contents are a PDF document. Rename it to .pdf and retry.`,
    };
  }

  // Validate PDF structure so corrupted/truncated PDFs fail clearly
  if (detected.mimeType === 'application/pdf' && !isValidPdfStructure(params.buffer)) {
    return {
      valid: false,
      status: 400,
      safeFileName,
      error: `"${safeFileName}" appears to be corrupted or incomplete (invalid PDF structure). Re-save or re-download the PDF and retry.`,
    };
  }

  // Note: application/octet-stream or blank declaredMimeType is explicitly allowed when binary signature matches.
  return {
    valid: true,
    status: 200,
    detected,
    safeFileName,
  };
}
