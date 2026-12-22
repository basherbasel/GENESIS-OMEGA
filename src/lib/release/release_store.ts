/**
 * File-backed persistence for Layer 2 (release packager + QA sign-off).
 *
 * A signed pack is the evidence handed to a client, so it must survive a
 * restart. The store is a thin binding: the generic collection store owns
 * atomic writes and duplicate/corruption handling, `parseReleasePack` owns
 * validation and re-derives the id, gate report and executive summary.
 */

import { createAgencyCollectionStore, type AgencyCollectionStore } from '../agency_store';
import { parseReleasePack, RELEASE_PACK_CONTRACT, type ReleasePack } from './release_packager';

/** Document file name inside the agency data directory. */
export const RELEASE_STORE_FILE = 'agency-release.json';

export function createReleaseStore(filePath: string): AgencyCollectionStore<ReleasePack> {
  return createAgencyCollectionStore({
    filePath,
    contract: RELEASE_PACK_CONTRACT,
    parseRecord: parseReleasePack,
  });
}
