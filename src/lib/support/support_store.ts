/**
 * File-backed persistence for Layer 4 (support desk).
 *
 * A support ticket carries an SLA clock, so losing it on a restart would lose
 * a real commitment to the client. The store is a thin binding: the generic
 * collection store owns atomic writes and duplicate/corruption handling,
 * `parseSupportTicket` owns validation and re-derives the SLA deadline.
 */

import { createAgencyCollectionStore, type AgencyCollectionStore } from '../agency_store';
import { parseSupportTicket, SUPPORT_CONTRACT, type SupportTicket } from './support_desk';

/** Document file name inside the agency data directory. */
export const SUPPORT_STORE_FILE = 'agency-support.json';

export function createSupportStore(filePath: string): AgencyCollectionStore<SupportTicket> {
  return createAgencyCollectionStore({
    filePath,
    contract: SUPPORT_CONTRACT,
    parseRecord: parseSupportTicket,
  });
}
