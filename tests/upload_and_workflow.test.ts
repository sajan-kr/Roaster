/**
 * SmartCab Automated Upload, Private Storage, OCR & Workflow Integration Tests
 * Run with: npx tsx tests/upload_and_workflow.test.ts
 */
import assert from 'node:assert/strict';
import {
  MAX_UPLOAD_BYTES,
  detectFileTypeBySignature,
  isValidPdfStructure,
  sanitizeFilename,
  sanitizeTenantId,
  validateUploadedBinary,
} from '../src/lib/uploadValidation.ts';
import {
  mergeDuplicateDrafts,
  normalizeAddressString,
  recomputeDraftValidation,
} from '../src/lib/smartUploadUtils.ts';
import { buildDemoSeedState } from '../src/lib/demoData.ts';
import { detectCrossesMidnight } from '../src/lib/optimizer.ts';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3000';

// Minimal genuine PDF containing real embedded text with Canary Yellow Logistics employee rows
function buildMinimalPdfBuffer(textLines: string[] = ['Ananya Sharma, +91 9876543210, Sector 70 Mohali 160071']): Buffer {
  const escaped = textLines.map((l) => l.replace(/[()\\]/g, '\\$&'));
  const streamLines = ['BT', '/F1 12 Tf', '40 740 Td', '16 TL'];
  escaped.forEach((line, idx) => {
    if (idx > 0) streamLines.push('T*');
    streamLines.push(`(${line}) Tj`);
  });
  streamLines.push('ET');
  const streamBody = streamLines.join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'ascii')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'ascii'));
    body += obj;
  }
  const xrefPos = Buffer.byteLength(body, 'ascii');
  body += `xref\n0 ${objects.length + 1}\n`;
  body += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(body, 'ascii');
}

// Genuine 1x1 PNG
const VALID_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

// Minimal valid JPEG header + EOI
const VALID_JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
]);

// Minimal valid WEBP RIFF container header
const VALID_WEBP = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x14, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
  0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
]);

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name} ->`, err instanceof Error ? err.message : String(err));
  }
}

async function run() {
  const validPdf = buildMinimalPdfBuffer([
    'Employee Transportation Roster - Canary Yellow Logistics',
    '1. EMP-901 | Priya Verma | +91 9876543210 | House 214 Sector 70, Mohali, Punjab 160071 | Shift 1',
    '2. EMP-902 | Rohan Gill | +91 9815012345 | House 45 Sector 45, Chandigarh 160047 | Shift 2',
  ]);

  // --- 1. Unit Tests: Binary Validation & Sanitization ---
  await test('Unit: sanitizeFilename strips path traversal', () => {
    const out = sanitizeFilename('../../etc/passwd');
    assert.equal(out.includes('..'), false);
    assert.equal(out.includes('/'), false);
    assert.equal(sanitizeTenantId('../bad/tenant!'), '___bad_tenant_');
  });

  await test('Unit: accepts valid PDF with normal MIME', () => {
    const r = validateUploadedBinary({
      buffer: validPdf,
      originalName: '1000283079.pdf',
      declaredMimeType: 'application/pdf',
      consentConfirmed: true,
    });
    assert.equal(r.valid, true);
    assert.equal(r.detected?.mimeType, 'application/pdf');
    assert.equal(r.detected?.mode, 'document');
  });

  await test('Unit: accepts valid PDF reported as application/octet-stream (1000283079.pdf case)', () => {
    const r = validateUploadedBinary({
      buffer: validPdf,
      originalName: '1000283079.pdf',
      declaredMimeType: 'application/octet-stream',
      consentConfirmed: true,
    });
    assert.equal(r.valid, true);
    assert.equal(r.detected?.mimeType, 'application/pdf');
  });

  await test('Unit: accepts valid PDF with leading whitespace before %PDF-', () => {
    const padded = Buffer.concat([Buffer.from('  \n\r'), validPdf]);
    const sig = detectFileTypeBySignature(padded);
    assert.equal(sig?.mimeType, 'application/pdf');
    assert.equal(isValidPdfStructure(padded), true);
  });

  await test('Unit: accepts valid PNG, JPEG, WEBP', () => {
    assert.equal(validateUploadedBinary({ buffer: VALID_PNG, originalName: 'list.png', declaredMimeType: 'image/png', consentConfirmed: true }).valid, true);
    assert.equal(validateUploadedBinary({ buffer: VALID_JPEG, originalName: 'photo.jpg', declaredMimeType: 'image/jpeg', consentConfirmed: true }).valid, true);
    assert.equal(validateUploadedBinary({ buffer: VALID_JPEG, originalName: 'photo.jpeg', declaredMimeType: 'image/jpeg', consentConfirmed: true }).valid, true);
    assert.equal(validateUploadedBinary({ buffer: VALID_WEBP, originalName: 'wa.webp', declaredMimeType: 'image/webp', consentConfirmed: true }).valid, true);
  });

  await test('Unit: rejects empty file, oversized file (>10 MB), wrong ext, spoofed PDF, corrupted PDF, missing consent', () => {
    assert.equal(validateUploadedBinary({ buffer: Buffer.alloc(0), originalName: 'empty.pdf', consentConfirmed: true }).valid, false);
    assert.equal(validateUploadedBinary({ buffer: Buffer.alloc(MAX_UPLOAD_BYTES + 1, 0x41), originalName: 'huge.pdf', consentConfirmed: true }).status, 413);
    assert.equal(validateUploadedBinary({ buffer: VALID_PNG, originalName: 'evil.exe', consentConfirmed: true }).valid, false);
    assert.equal(validateUploadedBinary({ buffer: Buffer.from('not a pdf'), originalName: 'fake.pdf', declaredMimeType: 'application/pdf', consentConfirmed: true }).valid, false);
    assert.equal(validateUploadedBinary({ buffer: Buffer.from('%PDF-1.4\nGARBAGE'), originalName: 'corrupt.pdf', consentConfirmed: true }).valid, false);
    assert.equal(validateUploadedBinary({ buffer: VALID_PNG, originalName: 'spoof.pdf', declaredMimeType: 'application/pdf', consentConfirmed: true }).valid, false);
    assert.equal(validateUploadedBinary({ buffer: validPdf, originalName: '1000283079.pdf', consentConfirmed: false }).valid, false);
  });

  // --- 2. Unit Tests: Address Normalization & Duplicate Detection/Merge ---
  await test('Unit: normalizeAddressString and duplicate merge', () => {
    assert.equal(normalizeAddressString('  House 12 , , Sector 70 , Mohali , '), 'House 12, Sector 70, Mohali');
    const drafts = recomputeDraftValidation([
      {
        tempId: 'd1',
        sourceFileId: 'f1',
        sourceFileName: 'a.pdf',
        employeeCode: 'CYL-500',
        name: 'Amit Kumar',
        phone: '+91 9876543210',
        addressLine: 'Sector 70',
        city: 'Mohali',
        state: 'Punjab',
        pinCode: '160071',
        shiftName: 'Shift 1',
        pickupOrDrop: 'both',
        officeName: 'HQ',
        confidence: 'medium',
        uncertainFields: [],
        issues: [],
        validationStatus: 'valid',
        isDuplicate: false,
        selected: true,
      },
      {
        tempId: 'd2',
        sourceFileId: 'f1',
        sourceFileName: 'a.pdf',
        employeeCode: 'CYL-500',
        name: 'Amit Kumar',
        phone: '+91 9876543210',
        addressLine: 'House 21, Sector 70',
        city: 'Mohali',
        state: 'Punjab',
        pinCode: '160071',
        shiftName: 'Shift 1',
        pickupOrDrop: 'both',
        officeName: 'HQ',
        confidence: 'high',
        uncertainFields: [],
        issues: [],
        validationStatus: 'valid',
        isDuplicate: false,
        selected: true,
      },
    ]);
    assert.equal(drafts[1].isDuplicate, true);
    const merged = mergeDuplicateDrafts(drafts);
    assert.equal(merged.removedCount, 1);
    assert.equal(merged.merged.length, 1);
    assert.equal(merged.merged[0].addressLine, 'House 21, Sector 70');
  });

  // --- 3. Canary Yellow Logistics Office & Overnight Shift Tests ---
  await test('Seed: Canary Yellow Logistics office & overnight shifts', () => {
    const seed = buildDemoSeedState();
    assert.equal(seed.companies[0].name, 'Canary Yellow Logistics');
    assert.equal(seed.companies[0].settings?.timezone, 'Asia/Kolkata');
    assert.match(seed.offices[0].address, /Bestech Business Tower-A, Sector 66, Mohali, Punjab 160062/);
    assert.equal(seed.shifts[0].startTime, '17:30');
    assert.equal(seed.shifts[0].endTime, '02:30');
    assert.equal(detectCrossesMidnight(seed.shifts[0].startTime, seed.shifts[0].endTime), true);
    assert.equal(seed.shifts[1].startTime, '18:30');
    assert.equal(seed.shifts[1].endTime, '03:30');
    assert.equal(detectCrossesMidnight(seed.shifts[1].startTime, seed.shifts[1].endTime), true);
  });

  // --- 4. Live HTTP Integration Tests against running server ---
  let storedUploadId = '';
  const tenantA = 'canary-yellow-logistics';
  const tenantB = 'other-company-tenant';

  await test('HTTP: /api/health reports ocrConfigured', async () => {
    const res = await fetch(`${BASE_URL}/api/health`);
    assert.equal(res.status, 200);
    const json = (await res.json()) as { status: string; ocrConfigured: boolean };
    assert.equal(json.status, 'ok');
    console.log('   info: ocrConfigured =', json.ocrConfigured);
  });

  await test('HTTP: Multipart valid PDF with application/octet-stream (1000283079.pdf) succeeds', async () => {
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(validPdf)], { type: 'application/octet-stream' }), '1000283079.pdf');
    fd.append('companyId', tenantA);
    fd.append('uploadSessionId', 'test-sess-1');
    fd.append('consentConfirmed', 'true');
    fd.append('validateOnly', 'true');

    const res = await fetch(`${BASE_URL}/api/smart-upload/extract`, { method: 'POST', body: fd });
    const data = (await res.json()) as { uploadId: string; detectedMimeType: string; storageSaved: boolean };
    assert.equal(res.status, 200, JSON.stringify(data));
    assert.equal(data.detectedMimeType, 'application/pdf');
    assert.equal(data.storageSaved, true);
    storedUploadId = data.uploadId;
  });

  await test('HTTP: Tenant isolation blocks Tenant B from accessing Tenant A file', async () => {
    assert.ok(storedUploadId);
    const resBad = await fetch(`${BASE_URL}/api/uploads/${tenantA}/${storedUploadId}/file?companyId=${tenantB}`, {
      headers: { 'x-company-id': tenantB },
    });
    assert.equal(resBad.status, 403);

    const resOk = await fetch(`${BASE_URL}/api/uploads/${tenantA}/${storedUploadId}/file?companyId=${tenantA}`, {
      headers: { 'x-company-id': tenantA },
    });
    assert.equal(resOk.status, 200);
    assert.equal(resOk.headers.get('content-type'), 'application/pdf');
    assert.equal(resOk.headers.get('x-content-type-options'), 'nosniff');
  });

  await test('HTTP: Missing privacy consent rejected with HTTP 400', async () => {
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(validPdf)], { type: 'application/pdf' }), '1000283079.pdf');
    fd.append('companyId', tenantA);
    fd.append('consentConfirmed', 'false');
    const res = await fetch(`${BASE_URL}/api/smart-upload/extract`, { method: 'POST', body: fd });
    assert.equal(res.status, 400);
  });

  await test('HTTP: Corrupted PDF and spoofed .pdf rejected with HTTP 400', async () => {
    const fd1 = new FormData();
    fd1.append('file', new Blob([Buffer.from('%PDF-1.4\nBROKEN')], { type: 'application/pdf' }), 'broken.pdf');
    fd1.append('consentConfirmed', 'true');
    const r1 = await fetch(`${BASE_URL}/api/smart-upload/extract`, { method: 'POST', body: fd1 });
    assert.equal(r1.status, 400);

    const fd2 = new FormData();
    fd2.append('file', new Blob([Buffer.from('plain text impersonating pdf')], { type: 'application/pdf' }), 'fake.pdf');
    fd2.append('consentConfirmed', 'true');
    const r2 = await fetch(`${BASE_URL}/api/smart-upload/extract`, { method: 'POST', body: fd2 });
    assert.equal(r2.status, 400);
  });

  await test('HTTP: Multi-file batch upload mixes PDF, PNG, JPG, WEBP without mixing contents', async () => {
    const fd = new FormData();
    fd.append('companyId', tenantA);
    fd.append('uploadSessionId', 'batch-sess-1');
    fd.append('consentConfirmed', 'true');
    fd.append('files', new Blob([new Uint8Array(validPdf)], { type: 'application/octet-stream' }), 'doc.pdf');
    fd.append('files', new Blob([new Uint8Array(VALID_PNG)], { type: 'image/png' }), 'img.png');
    fd.append('files', new Blob([new Uint8Array(VALID_JPEG)], { type: 'image/jpeg' }), 'img.jpg');
    fd.append('files', new Blob([new Uint8Array(VALID_WEBP)], { type: 'image/webp' }), 'img.webp');
    fd.append('files', new Blob([new Uint8Array(Buffer.from('bad'))], { type: 'application/pdf' }), 'bad.pdf');

    const res = await fetch(`${BASE_URL}/api/uploads/batch`, { method: 'POST', body: fd });
    assert.equal(res.status, 200);
    const data = (await res.json()) as { files: Array<{ fileName: string; ok: boolean; uploadId?: string }> };
    assert.equal(data.files.length, 5);
    assert.equal(data.files[0].ok, true);
    assert.equal(data.files[1].ok, true);
    assert.equal(data.files[2].ok, true);
    assert.equal(data.files[3].ok, true);
    assert.equal(data.files[4].ok, false);

    // Clean up test files
    for (const f of data.files) {
      if (f.ok && f.uploadId) {
        await fetch(`${BASE_URL}/api/uploads/${tenantA}/${f.uploadId}?companyId=${tenantA}`, {
          method: 'DELETE',
          headers: { 'x-company-id': tenantA },
        });
      }
    }
  });

  await test('HTTP: Legacy JSON payload using dataBase64 still works cleanly', async () => {
    const res = await fetch(`${BASE_URL}/api/smart-upload/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: 'legacy.pdf',
        mimeType: 'application/pdf',
        dataBase64: validPdf.toString('base64'),
        consentConfirmed: true,
        companyId: tenantA,
        validateOnly: true,
      }),
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as { uploadId: string; storageSaved: boolean };
    assert.equal(data.storageSaved, true);
    await fetch(`${BASE_URL}/api/uploads/${tenantA}/${data.uploadId}?companyId=${tenantA}`, {
      method: 'DELETE',
      headers: { 'x-company-id': tenantA },
    });
  });

  await test('HTTP: Secure deletion removes uploaded file', async () => {
    assert.ok(storedUploadId);
    const del = await fetch(`${BASE_URL}/api/uploads/${tenantA}/${storedUploadId}?companyId=${tenantA}`, {
      method: 'DELETE',
      headers: { 'x-company-id': tenantA },
    });
    assert.equal(del.status, 200);
    const after = await fetch(`${BASE_URL}/api/uploads/${tenantA}/${storedUploadId}/file?companyId=${tenantA}`, {
      headers: { 'x-company-id': tenantA },
    });
    assert.equal(after.status, 404);
  });

  await test('HTTP: Live OCR extraction on genuine PDF containing 2 employees', async () => {
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(validPdf)], { type: 'application/octet-stream' }), '1000283079.pdf');
    fd.append('companyId', tenantA);
    fd.append('uploadSessionId', 'ocr-live-1');
    fd.append('consentConfirmed', 'true');
    const res = await fetch(`${BASE_URL}/api/smart-upload/extract`, { method: 'POST', body: fd });
    const data = (await res.json()) as {
      uploadId?: string;
      records?: Array<{ name: string; city?: string; pageNumber?: number }>;
      provider?: string;
      error?: string;
    };
    assert.equal(res.status, 200, JSON.stringify(data));
    assert.ok(Array.isArray(data.records) && data.records.length >= 2, `Expected >=2 records, got ${JSON.stringify(data.records)}`);
    console.log('   info: live OCR extracted', data.records?.length, 'records:', data.records?.map((r) => r.name));
    if (data.uploadId) {
      await fetch(`${BASE_URL}/api/uploads/${tenantA}/${data.uploadId}?companyId=${tenantA}`, {
        method: 'DELETE',
        headers: { 'x-company-id': tenantA },
      });
    }
  });

  await test('HTTP: Live /api/optimize enforces vehicle capacity & overnight next-day drop dates', async () => {
    const seed = buildDemoSeedState();
    const res = await fetch(`${BASE_URL}/api/optimize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        office: seed.offices[0],
        shift: seed.shifts[0],
        rosterDate: '2026-12-18',
        tripType: 'drop',
        employees: seed.employees.slice(0, 10).map(({ address: _a, ...rest }) => rest),
        vehicles: seed.vehicles.filter((v) => v.available && v.status === 'active'),
        drivers: seed.drivers,
        vendors: seed.vendors,
        constraints: { maxRideDurationMin: 60, maxDetourRatio: 1.8, pickupWindowMinutes: 60, bufferBeforeReportingMin: 15, serviceTimePerStopMin: 2 },
        weights: { distanceWeight: 70, durationWeight: 80, detourWeight: 60, balanceWeight: 50 },
      }),
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      routingProvider: string;
      alternatives: Array<{
        assignedEmployees: number;
        routes: Array<{ capacity: number; stops: Array<{ etaDate: string; etaTime: string }> }>;
      }>;
    };
    const primary = data.alternatives[0];
    assert.equal(primary.assignedEmployees, 10);
    for (const rt of primary.routes) {
      assert.ok(rt.stops.length <= rt.capacity, 'Vehicle capacity exceeded');
      assert.equal(rt.stops[0].etaDate, '2026-12-19', 'Overnight Shift 1 drop must roll to next calendar day');
    }
    console.log('   info: routing provider =', data.routingProvider);
  });

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
