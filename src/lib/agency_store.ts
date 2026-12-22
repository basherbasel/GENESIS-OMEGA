/**
 * Shared collection persistence for the agency layers.
 *
 * Layers 1, 2 and 4 must survive a process restart (an intake request, a signed
 * release pack and a support ticket are records of work, not request-scoped
 * values), so each of them stores a list of records in one JSON document.
 *
 * Contract:
 *   - the document is `{ contract, records: [...] }` and every record is
 *     re-validated by the owning layer's parser on read (fail closed);
 *   - writes are atomic: `<file>.tmp` then `rename`, so a crash mid-write can
 *     never leave a half-written ledger behind, and the record being written
 *     is re-validated first, so nothing unreadable is ever persisted;
 *   - a missing file means "nothing recorded yet", while malformed JSON, a
 *     foreign contract or a broken record all throw `CORRUPT_STORE` instead of
 *     returning partial data;
 *   - `append` refuses duplicate ids and `put`/`remove` refuse unknown ids.
 *
 * Nothing here knows about a specific layer: the record shape and its validator
 * come from the caller.
 */

import fs from 'node:fs';
import path from 'node:path';

export type AgencyStoreErrorCode = 'CORRUPT_STORE' | 'INVALID_INPUT' | 'DUPLICATE_ID' | 'NOT_FOUND';

export class AgencyStoreError extends Error {
  readonly code: AgencyStoreErrorCode;
  constructor(code: AgencyStoreErrorCode, message: string) {
    super(message);
    this.name = 'AgencyStoreError';
    this.code = code;
  }
}

export interface AgencyStoreRecord {
  id: string;
}

export interface AgencyCollectionStore<T extends AgencyStoreRecord> {
  readonly filePath: string;
  /** Every stored record, validated. Empty array when nothing is recorded. */
  load(): T[];
  /** Adds a record; fails closed on a duplicate id. */
  append(record: T): T[];
  /** Replaces the record with the same id; fails closed when it is absent. */
  put(record: T): T[];
  /** Drops the record with the same id; fails closed when it is absent. */
  remove(id: string): T[];
}

export interface AgencyCollectionOptions<T extends AgencyStoreRecord> {
  /** Absolute path of the JSON document. */
  filePath: string;
  /** Contract string written into the document and checked on read. */
  contract: string;
  /** Fail-closed validator for one record. */
  parseRecord: (raw: unknown) => T;
}

function readDocument(filePath: string): { contract: string; records: unknown[] } | null {
  if (!fs.existsSync(filePath)) return null;
  const text = fs.readFileSync(filePath, 'utf8');
  if (!text.trim()) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new AgencyStoreError(
      'CORRUPT_STORE',
      `${path.basename(filePath)} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AgencyStoreError('CORRUPT_STORE', `${path.basename(filePath)} must contain a JSON object`);
  }
  const document = parsed as { contract?: unknown; records?: unknown };
  if (typeof document.contract !== 'string' || !Array.isArray(document.records)) {
    throw new AgencyStoreError('CORRUPT_STORE', `${path.basename(filePath)} is missing contract/records`);
  }
  return { contract: document.contract, records: document.records };
}

function writeDocument(filePath: string, contract: string, records: unknown[]): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ contract, records }, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, filePath);
}

export function createAgencyCollectionStore<T extends AgencyStoreRecord>(
  options: AgencyCollectionOptions<T>,
): AgencyCollectionStore<T> {
  const { filePath, contract, parseRecord } = options;
  if (!filePath || !path.isAbsolute(filePath)) {
    throw new AgencyStoreError('INVALID_INPUT', `store file path must be absolute: ${filePath}`);
  }
  if (!contract.trim()) {
    throw new AgencyStoreError('INVALID_INPUT', 'store contract must be a non-empty string');
  }

  function load(): T[] {
    const document = readDocument(filePath);
    if (!document) return [];
    if (document.contract !== contract) {
      throw new AgencyStoreError(
        'CORRUPT_STORE',
        `${path.basename(filePath)} has contract ${document.contract}, expected ${contract}`,
      );
    }
    return document.records.map((raw, index) => {
      try {
        const record = parseRecord(raw);
        if (!record || typeof record !== 'object' || typeof record.id !== 'string' || !record.id) {
          throw new AgencyStoreError('CORRUPT_STORE', `records[${index}] has no id`);
        }
        return record;
      } catch (error) {
        // A record we wrote ourselves that no longer validates is corruption,
        // not a client mistake: report it as such and never return a partial list.
        if (error instanceof AgencyStoreError) throw error;
        const detail = error instanceof Error ? error.message : String(error);
        throw new AgencyStoreError('CORRUPT_STORE', `records[${index}] failed validation: ${detail}`);
      }
    });
  }

  function saveAll(records: T[]): T[] {
    writeDocument(filePath, contract, records);
    return records;
  }

  function save(record: T, records: T[]): T[] {
    // Validate the record being written, not only the ones already on disk:
    // a caller must never persist something the layer would refuse to read
    // back. Layer-typed errors (IntakeError, ReleasePackError, ...) propagate
    // unchanged so the HTTP surface can map them to the right status.
    parseRecord(record);
    return saveAll(records);
  }

  return {
    filePath,
    load,
    append(record) {
      const records = load();
      if (records.some((item) => item.id === record.id)) {
        throw new AgencyStoreError('DUPLICATE_ID', `record already stored: ${record.id}`);
      }
      return save(record, [...records, record]);
    },
    put(record) {
      const records = load();
      const index = records.findIndex((item) => item.id === record.id);
      if (index < 0) {
        throw new AgencyStoreError('NOT_FOUND', `record not stored: ${record.id}`);
      }
      const next = [...records];
      next[index] = record;
      return save(record, next);
    },
    remove(id) {
      const records = load();
      const index = records.findIndex((item) => item.id === id);
      if (index < 0) {
        throw new AgencyStoreError('NOT_FOUND', `record not stored: ${id}`);
      }
      return saveAll(records.filter((item) => item.id !== id));
    },
  };
}
