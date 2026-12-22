/**
 * File-backed persistence for Layer 1 (intake/scoping).
 *
 * An intake result is the commercial record of what a client asked for and
 * what the studio committed to deliver, so it must survive a restart. The
 * store is a thin binding: the generic collection store owns atomic writes and
 * duplicate/corruption handling, `parseIntakeResult` owns validation and
 * re-derives every field from the recorded inputs.
 */

import { createAgencyCollectionStore, type AgencyCollectionStore } from '../agency_store';
import { INTAKE_CONTRACT, parseIntakeResult, type IntakeResult } from './intake_engine';

/** Document file name inside the agency data directory. */
export const INTAKE_STORE_FILE = 'agency-intake.json';

export function createIntakeStore(filePath: string): AgencyCollectionStore<IntakeResult> {
  return createAgencyCollectionStore({
    filePath,
    contract: INTAKE_CONTRACT,
    parseRecord: parseIntakeResult,
  });
}
