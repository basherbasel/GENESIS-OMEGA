/**
 * Support desk — operations layer 4 of 4 (Support / SLA / Telemetry).
 *
 * Post-delivery defect and maintenance tickets. Every ticket is welded to the
 * exact release it came from (`releasedVersion` + `deliveredCommit`) so a field
 * report always points at a commit that was actually handed to the client, and
 * carries an explicit SLA clock per severity.
 *
 * Invariants:
 *   - `src/lib/ai_pipeline.ts` is never modified by this layer.
 *   - Fail-closed: a report without a delivered commit, an unknown severity or
 *     an illegal status jump is rejected rather than silently accepted.
 *   - SLA breach is computed from recorded timestamps, never from a guess.
 */

export const SUPPORT_CONTRACT = 'genesis-omega/support-tickets/v1';

export type SupportErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'INVALID_TRANSITION'
  | 'UNKNOWN_SEVERITY';

export class SupportError extends Error {
  readonly code: SupportErrorCode;
  constructor(code: SupportErrorCode, message: string) {
    super(message);
    this.name = 'SupportError';
    this.code = code;
  }
}

export type SupportSeverity = 'sev1' | 'sev2' | 'sev3' | 'sev4';

export const SUPPORT_SEVERITIES: SupportSeverity[] = ['sev1', 'sev2', 'sev3', 'sev4'];

/** First-response/resolution budget in hours, measured from `openedAt`. */
export const SUPPORT_SLA_HOURS: Record<SupportSeverity, number> = {
  sev1: 4,
  sev2: 24,
  sev3: 72,
  sev4: 168,
};

export type SupportStatus = 'open' | 'investigating' | 'fixed' | 'verified' | 'closed' | 'rejected';

export const SUPPORT_TRANSITIONS: Record<SupportStatus, SupportStatus[]> = {
  open: ['investigating', 'rejected'],
  investigating: ['fixed', 'rejected'],
  fixed: ['verified', 'investigating'],
  verified: ['closed', 'investigating'],
  closed: [],
  rejected: [],
};

/** Statuses that count as the SLA having been met or formally closed. */
const RESOLVED_STATUSES: SupportStatus[] = ['verified', 'closed', 'rejected'];

/** Statuses `transitionSupportTicket` actually stamps with a resolution. */
const RESOLUTION_STATUSES: SupportStatus[] = ['closed', 'rejected'];

export interface SupportEvent {
  at: string;
  from?: SupportStatus;
  to: SupportStatus;
  note: string;
}

export interface SupportTicket {
  id: string;
  projectId: string;
  /** The version string printed on the release pack. */
  releasedVersion: string;
  /** The exact delivered commit (7..40 hex) this report applies to. */
  deliveredCommit: string;
  severity: SupportSeverity;
  status: SupportStatus;
  description: string;
  openedAt: string;
  slaDueAt: string;
  events: SupportEvent[];
  resolution?: string;
  resolvedAt?: string;
}

export interface SupportMetrics {
  total: number;
  open: number;
  investigating: number;
  resolved: number;
  breached: number;
  bySeverity: Record<SupportSeverity, number>;
}

const HEX_COMMIT = /^[0-9a-f]{7,40}$/i;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

function bounded(value: unknown, field: string, min: number, max: number): string {
  const text = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (text.length < min) throw new SupportError('INVALID_INPUT', `${field} must be at least ${min} characters`);
  if (text.length > max) throw new SupportError('INVALID_INPUT', `${field} exceeds ${max} characters`);
  return text;
}

function isoTimestamp(value: unknown, field: string): string {
  const text = String(value == null ? '' : value).trim();
  if (!ISO_TIME.test(text) || Number.isNaN(Date.parse(text))) {
    throw new SupportError('INVALID_INPUT', `${field} must be an ISO timestamp: ${text}`);
  }
  return new Date(text).toISOString();
}

function slaDue(openedAt: string, severity: SupportSeverity): string {
  return new Date(Date.parse(openedAt) + SUPPORT_SLA_HOURS[severity] * 3_600_000).toISOString();
}

/**
 * Opens a post-delivery ticket. Refuses anything that cannot be traced to a
 * release that was actually handed over.
 */
export function openSupportTicket(input: {
  ticketNumber: number;
  projectId: string;
  releasedVersion: string;
  deliveredCommit: string;
  severity: SupportSeverity;
  description: string;
  openedAt?: string;
}): SupportTicket {
  const projectId = bounded(input.projectId, 'projectId', 1, 40);
  const releasedVersion = bounded(input.releasedVersion, 'releasedVersion', 1, 40);
  const deliveredCommit = String(input.deliveredCommit ?? '').trim();
  if (!HEX_COMMIT.test(deliveredCommit)) {
    throw new SupportError(
      'INVALID_INPUT',
      `deliveredCommit must be the 7..40 hex commit handed to the client (got "${deliveredCommit}")`,
    );
  }
  if (!SUPPORT_SEVERITIES.includes(input.severity)) {
    throw new SupportError('UNKNOWN_SEVERITY', `unknown severity: ${String(input.severity)}`);
  }
  if (!Number.isInteger(input.ticketNumber) || input.ticketNumber < 1) {
    throw new SupportError('INVALID_INPUT', 'ticketNumber must be a positive integer');
  }
  const description = bounded(input.description, 'description', 20, 2_000);
  const openedAt = isoTimestamp(input.openedAt ?? new Date().toISOString(), 'openedAt');

  return {
    id: `sup-${String(input.ticketNumber).padStart(4, '0')}`,
    projectId,
    releasedVersion,
    deliveredCommit: deliveredCommit.toLowerCase(),
    severity: input.severity,
    status: 'open',
    description,
    openedAt,
    slaDueAt: slaDue(openedAt, input.severity),
    events: [{ at: openedAt, to: 'open', note: 'Ticket opened against a delivered release.' }],
  };
}

/**
 * Fail-closed validator for a ticket read back from disk (agency_store).
 *
 * Re-derives the SLA deadline from `openedAt + severity` and re-checks the
 * lifecycle invariants, so a hand-edited or truncated file can never shorten a
 * clock, close a ticket without a resolution, or smuggle in an unknown state.
 */
export function parseSupportTicket(raw: unknown): SupportTicket {
  const fail = (detail: string): never => {
    throw new SupportError('INVALID_INPUT', `stored support ticket is invalid: ${detail}`);
  };

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('record must be an object');
  const record = raw as Record<string, unknown>;

  // No per-record contract check: tickets never carried one, and the owning
  // store already validates the document contract (`SUPPORT_CONTRACT`).
  const id = typeof record.id === 'string' ? record.id : '';
  if (!/^sup-\d{4,}$/.test(id)) fail(`id must look like sup-0001, got "${id}"`);

  const projectId = bounded(record.projectId, 'projectId', 1, 40);
  const releasedVersion = bounded(record.releasedVersion, 'releasedVersion', 1, 40);
  const deliveredCommit = String(record.deliveredCommit ?? '').trim().toLowerCase();
  if (!HEX_COMMIT.test(deliveredCommit)) fail(`deliveredCommit must be 7..40 hex, got "${deliveredCommit}"`);

  const rawSeverity = record.severity;
  if (!SUPPORT_SEVERITIES.includes(rawSeverity as SupportSeverity)) {
    fail(`unknown severity: ${String(rawSeverity)}`);
  }
  const severity = rawSeverity as SupportSeverity;

  const rawStatus = record.status;
  if (typeof rawStatus !== 'string' || !Object.prototype.hasOwnProperty.call(SUPPORT_TRANSITIONS, rawStatus)) {
    fail(`unknown status: ${String(rawStatus)}`);
  }
  const status = rawStatus as SupportStatus;

  const description = bounded(record.description, 'description', 20, 2_000);
  const openedAt = isoTimestamp(record.openedAt, 'openedAt');
  const slaDueAt = isoTimestamp(record.slaDueAt, 'slaDueAt');
  if (slaDueAt !== slaDue(openedAt, severity)) {
    fail(`slaDueAt must be openedAt + ${SUPPORT_SLA_HOURS[severity]}h for ${severity}`);
  }

  if (!Array.isArray(record.events) || record.events.length === 0) fail('events must be a non-empty list');
  const storedEvents = record.events as unknown[];
  const events: SupportEvent[] = storedEvents.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) fail(`events[${index}] must be an object`);
    const event = item as Record<string, unknown>;
    const at = isoTimestamp(event.at, `events[${index}].at`);
    const to = String(event.to ?? '');
    if (!Object.prototype.hasOwnProperty.call(SUPPORT_TRANSITIONS, to)) {
      fail(`events[${index}].to must be a known status, got "${to}"`);
    }
    const note = bounded(event.note, `events[${index}].note`, 5, 500);
    if (event.from == null) return { at, to: to as SupportStatus, note };
    const from = String(event.from);
    if (!Object.prototype.hasOwnProperty.call(SUPPORT_TRANSITIONS, from)) {
      fail(`events[${index}].from must be a known status, got "${from}"`);
    }
    return { at, from: from as SupportStatus, to: to as SupportStatus, note };
  });
  if (events[0].to !== 'open') fail('the first event must open the ticket');

  const isResolved = RESOLUTION_STATUSES.includes(status);
  const resolution = record.resolution == null ? undefined : bounded(record.resolution, 'resolution', 10, 2_000);
  const resolvedAt = record.resolvedAt == null ? undefined : isoTimestamp(record.resolvedAt, 'resolvedAt');
  if (isResolved && (!resolution || !resolvedAt)) {
    fail(`status ${status} requires both resolution and resolvedAt`);
  }
  if (!isResolved && (resolution || resolvedAt)) {
    fail(`status ${status} must not carry a resolution`);
  }

  const ticket: SupportTicket = {
    id,
    projectId,
    releasedVersion,
    deliveredCommit,
    severity,
    status,
    description,
    openedAt,
    slaDueAt,
    events,
  };
  if (resolution && resolvedAt) {
    ticket.resolution = resolution;
    ticket.resolvedAt = resolvedAt;
  }
  return ticket;
}

/** Applies a status change with an auditable note; illegal jumps throw. */
export function transitionSupportTicket(
  ticket: SupportTicket,
  next: SupportStatus,
  input: { at?: string; note: string; resolution?: string },
): SupportTicket {
  const allowed = SUPPORT_TRANSITIONS[ticket.status];
  if (!allowed || !allowed.includes(next)) {
    throw new SupportError('INVALID_TRANSITION', `ticket ${ticket.id} cannot move from ${ticket.status} to ${next}`);
  }
  const note = bounded(input.note, 'note', 5, 500);
  const at = isoTimestamp(input.at ?? new Date().toISOString(), 'at');

  const updated: SupportTicket = {
    ...ticket,
    status: next,
    events: [...ticket.events, { at, from: ticket.status, to: next, note }],
  };

  if (next === 'closed' || next === 'rejected') {
    updated.resolution = bounded(input.resolution, 'resolution', 10, 2_000);
    updated.resolvedAt = at;
  }
  return updated;
}

export function slaBreached(ticket: SupportTicket, now: string): boolean {
  if (RESOLVED_STATUSES.includes(ticket.status)) return false;
  return Date.parse(now) > Date.parse(ticket.slaDueAt);
}

export function supportMetrics(tickets: SupportTicket[], now: string): SupportMetrics {
  const bySeverity: Record<SupportSeverity, number> = { sev1: 0, sev2: 0, sev3: 0, sev4: 0 };
  let open = 0;
  let investigating = 0;
  let resolved = 0;
  let breached = 0;

  for (const ticket of tickets) {
    if (!SUPPORT_SEVERITIES.includes(ticket.severity)) {
      throw new SupportError('UNKNOWN_SEVERITY', `ticket ${ticket.id} has an unknown severity`);
    }
    bySeverity[ticket.severity] += 1;
    if (ticket.status === 'open') open += 1;
    else if (ticket.status === 'investigating') investigating += 1;
    else if (RESOLVED_STATUSES.includes(ticket.status)) resolved += 1;
    if (slaBreached(ticket, now)) breached += 1;
  }

  return { total: tickets.length, open, investigating, resolved, breached, bySeverity };
}

/** All tickets raised against one delivered commit — the telemetry link. */
export function ticketsForCommit(tickets: SupportTicket[], commit: string): SupportTicket[] {
  const needle = String(commit ?? '').trim().toLowerCase();
  if (!HEX_COMMIT.test(needle)) {
    throw new SupportError('INVALID_INPUT', `commit must be 7..40 hex characters: ${commit}`);
  }
  return tickets.filter((ticket) => ticket.deliveredCommit === needle || ticket.deliveredCommit.startsWith(needle));
}

export function supportDeskToJson(tickets: SupportTicket[]): string {
  return `${JSON.stringify({ contract: SUPPORT_CONTRACT, tickets }, null, 2)}\n`;
}

export function supportDeskToMarkdown(tickets: SupportTicket[], now: string): string {
  const metrics = supportMetrics(tickets, now);
  const rows = tickets.map(
    (ticket) =>
      `| ${ticket.id} | ${ticket.projectId} | ${ticket.releasedVersion} | \`${ticket.deliveredCommit}\` | ${ticket.severity} | ${ticket.status} | ${slaBreached(ticket, now) ? 'BREACHED' : 'within SLA'} |`,
  );

  return [
    '# GENESIS-OMEGA — Support & Maintenance Desk',
    '',
    `As of ${now}: ${metrics.total} ticket(s) · ${metrics.open} open · ${metrics.investigating} investigating · ${metrics.resolved} resolved · ${metrics.breached} past SLA.`,
    `By severity: sev1 ${metrics.bySeverity.sev1} · sev2 ${metrics.bySeverity.sev2} · sev3 ${metrics.bySeverity.sev3} · sev4 ${metrics.bySeverity.sev4}.`,
    '',
    '## Tickets',
    '| ID | Project | Version | Delivered commit | Severity | Status | SLA |',
    '|---|---|---|---|---|---|---|',
    ...(rows.length > 0 ? rows : ['| — | — | — | — | — | — | — |']),
    '',
    '## SLA targets',
    ...SUPPORT_SEVERITIES.map((severity) => `- **${severity}**: ${SUPPORT_SLA_HOURS[severity]} hours`),
    '',
  ].join('\n');
}
