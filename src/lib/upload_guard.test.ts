import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_UPLOAD_LIMITS,
  MAX_PROJECT_FILE_BYTES,
  declaredZipEntryBytes,
  inspectDeclaredZipSizes,
  inspectUpload,
} from './upload_guard';

test('upload inspection accepts small safe maps and measures real UTF-8 bytes', () => {
  const result = inspectUpload({ 'a.txt': 'hello', 'b/c.py': 'مرحبا' });
  assert.equal(result.ok, true);
  assert.equal(result.fileCount, 2);
  assert.equal(result.totalBytes, Buffer.byteLength('helloمرحبا', 'utf8'));
  assert.deepEqual(result.violations, []);
});

test('upload inspection rejects per-file, total and count overflows', () => {
  const perFile = inspectUpload({ 'big.txt': 'x'.repeat(11) }, {
    maxFiles: 10,
    maxFileBytes: 10,
    maxTotalBytes: 100,
  });
  assert.equal(perFile.ok, false);
  assert.ok(perFile.violations.some((v) => v.code === 'UPLOAD_FILE_TOO_LARGE' && v.file === 'big.txt'));

  const total = inspectUpload({ 'a.txt': '12345', 'b.txt': '67890' }, {
    maxFiles: 10,
    maxFileBytes: 10,
    maxTotalBytes: 9,
  });
  assert.ok(total.violations.some((v) => v.code === 'UPLOAD_TOTAL_TOO_LARGE'));

  const count = inspectUpload({ 'a.txt': '1', 'b.txt': '2' }, {
    maxFiles: 1,
    maxFileBytes: 10,
    maxTotalBytes: 10,
  });
  assert.ok(count.violations.some((v) => v.code === 'UPLOAD_TOO_MANY_FILES'));
});

test('declared ZIP sizes are read from central-directory metadata and fail closed when absent', () => {
  assert.equal(declaredZipEntryBytes({ _data: { uncompressedSize: 123 } }), 123);
  assert.equal(declaredZipEntryBytes({ _data: { uncompressedSize: -1 } }), null);
  assert.equal(declaredZipEntryBytes({ _data: { uncompressedSize: Number.NaN } }), null);
  assert.equal(declaredZipEntryBytes({}), null);

  const declared = inspectDeclaredZipSizes(
    [
      { name: 'a.txt', _data: { uncompressedSize: 4 } },
      { name: 'b.txt', _data: { uncompressedSize: 5 } },
    ],
    { maxFiles: 10, maxFileBytes: 10, maxTotalBytes: 8 },
  );
  assert.equal(declared.ok, false);
  assert.ok(declared.violations.some((v) => v.code === 'UPLOAD_TOTAL_TOO_LARGE'));

  const unknown = inspectDeclaredZipSizes([{ name: 'mystery.bin' }]);
  assert.ok(unknown.violations.some((v) => v.code === 'UPLOAD_SIZE_UNKNOWN'));
});

test('default limits match the documented 512 KiB project-file ceiling', () => {
  assert.equal(MAX_PROJECT_FILE_BYTES, 512 * 1024);
  assert.equal(DEFAULT_UPLOAD_LIMITS.maxTotalBytes, 12 * 1024 * 1024);
});
