/**
 * Pure size/count guards for uploaded project files.
 *
 * ZIP archives are inspected twice: declared (central-directory) sizes are
 * checked before decompression, then the actual decoded UTF-8 bytes are
 * checked again. This keeps a compressed zip bomb from allocating unbounded
 * memory while still validating the real payload.
 *
 * Time: O(n) over files. Space: O(1) beyond the caller's existing map.
 */

export const MAX_UPLOAD_FILES = 200;
export const MAX_UPLOAD_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_UPLOAD_TOTAL_BYTES = 12 * 1024 * 1024;
export const MAX_ZIP_BYTES = 20 * 1024 * 1024;
export const MAX_PROJECT_FILE_BYTES = 512 * 1024;

export type UploadViolationCode =
  | 'UPLOAD_TOO_MANY_FILES'
  | 'UPLOAD_FILE_TOO_LARGE'
  | 'UPLOAD_TOTAL_TOO_LARGE'
  | 'UPLOAD_SIZE_UNKNOWN';

export interface UploadViolation {
  code: UploadViolationCode;
  /** File name for per-file violations, otherwise omitted. */
  file?: string;
  /** Measured or declared byte count. */
  bytes?: number;
}

export interface UploadInspection {
  ok: boolean;
  fileCount: number;
  totalBytes: number;
  violations: UploadViolation[];
}

export interface UploadLimits {
  maxFiles: number;
  maxFileBytes: number;
  maxTotalBytes: number;
}

export const DEFAULT_UPLOAD_LIMITS: UploadLimits = {
  maxFiles: MAX_UPLOAD_FILES,
  maxFileBytes: MAX_UPLOAD_FILE_BYTES,
  maxTotalBytes: MAX_UPLOAD_TOTAL_BYTES,
};

/** Actual UTF-8 payload measurement, used after sanitization and decoding. */
export function inspectUpload(
  files: Readonly<Record<string, string>>,
  limits: UploadLimits = DEFAULT_UPLOAD_LIMITS,
): UploadInspection {
  const entries = Object.entries(files).filter(([, value]) => typeof value === 'string');
  const violations: UploadViolation[] = [];
  let totalBytes = 0;

  if (entries.length > limits.maxFiles) {
    violations.push({ code: 'UPLOAD_TOO_MANY_FILES', bytes: entries.length });
  }

  for (const [name, content] of entries) {
    const bytes = Buffer.byteLength(content, 'utf8');
    totalBytes += bytes;
    if (bytes > limits.maxFileBytes) {
      violations.push({ code: 'UPLOAD_FILE_TOO_LARGE', file: name, bytes });
    }
  }

  if (totalBytes > limits.maxTotalBytes) {
    violations.push({ code: 'UPLOAD_TOTAL_TOO_LARGE', bytes: totalBytes });
  }

  return { ok: violations.length === 0, fileCount: entries.length, totalBytes, violations };
}

/**
 * JSZip stores the central-directory uncompressed size on the private
 * `_data` object. It is populated by `loadAsync` for every real ZIP entry.
 * A missing/invalid size fails closed instead of decompressing blindly.
 */
export function declaredZipEntryBytes(entry: {
  _data?: { uncompressedSize?: unknown };
}): number | null {
  const size = entry._data?.uncompressedSize;
  return typeof size === 'number' && Number.isFinite(size) && size >= 0 ? size : null;
}

/** Check central-directory sizes before any entry is decompressed. */
export function inspectDeclaredZipSizes(
  entries: ReadonlyArray<{ name?: string; _data?: { uncompressedSize?: unknown } }>,
  limits: UploadLimits = DEFAULT_UPLOAD_LIMITS,
): UploadInspection {
  const violations: UploadViolation[] = [];
  let totalBytes = 0;

  if (entries.length > limits.maxFiles) {
    violations.push({ code: 'UPLOAD_TOO_MANY_FILES', bytes: entries.length });
  }

  for (const entry of entries) {
    const declared = declaredZipEntryBytes(entry);
    if (declared === null) {
      violations.push({ code: 'UPLOAD_SIZE_UNKNOWN', file: entry.name });
      continue;
    }
    totalBytes += declared;
    if (declared > limits.maxFileBytes) {
      violations.push({ code: 'UPLOAD_FILE_TOO_LARGE', file: entry.name, bytes: declared });
    }
  }

  if (totalBytes > limits.maxTotalBytes) {
    violations.push({ code: 'UPLOAD_TOTAL_TOO_LARGE', bytes: totalBytes });
  }

  return { ok: violations.length === 0, fileCount: entries.length, totalBytes, violations };
}
