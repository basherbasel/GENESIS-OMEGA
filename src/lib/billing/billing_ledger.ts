/**
 * Change Requests & Billing Ledger — commercial layer 3 of 4.
 *
 * Runs the commercial operations on top of `ledger_store`: client/project
 * registration, contract-bound change requests (linked to v6 tickets or
 * rejected as out-of-contract), invoice state transitions, accounting exports
 * and the client/system-template intellectual-property separation.
 *
 * Invariants:
 *   - `src/lib/ai_pipeline.ts` is never modified by this layer.
 *   - Fail-closed: unknown records, illegal state jumps, unpriced changes and
 *     any system template leaking into client files all throw `LedgerError`.
 *   - A change request can only be accepted when it maps onto at least one
 *     ticket that is already inside the signed contract.
 */

import { isSafeRelativePath } from '../security';
import {
  INVOICE_STATUSES,
  LedgerError,
  PROJECT_STATUSES,
  type ChangeRequestRecord,
  type ClientRecord,
  type InvoiceLine,
  type InvoiceRecord,
  type InvoiceStatus,
  type LedgerState,
  type LedgerStore,
  type ProjectRecord,
  type ProjectStatus,
} from './ledger_store';

export { LedgerError };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Allowed project stage jumps; anything else is an illegal transition. */
export const PROJECT_TRANSITIONS: Record<ProjectStatus, ProjectStatus[]> = {
  lead: ['scoping'],
  scoping: ['contracted', 'lead'],
  contracted: ['in_delivery'],
  in_delivery: ['delivered', 'contracted'],
  delivered: ['closed'],
  closed: [],
};

/** Allowed invoice jumps: nothing skips `sent`, and `paid` is terminal. */
export const INVOICE_TRANSITIONS: Record<InvoiceStatus, InvoiceStatus[]> = {
  draft: ['sent'],
  sent: ['paid', 'disputed'],
  disputed: ['paid', 'sent'],
  paid: [],
};

function bounded(value: unknown, field: string, max: number): string {
  const text = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (!text) throw new LedgerError('INVALID_INPUT', `${field} is required`);
  if (text.length > max) throw new LedgerError('INVALID_INPUT', `${field} exceeds ${max} characters`);
  return text;
}

function isoDate(value: unknown, field: string): string {
  const text = bounded(value, field, 10);
  if (!ISO_DATE.test(text) || Number.isNaN(Date.parse(`${text}T00:00:00Z`))) {
    throw new LedgerError('INVALID_INPUT', `${field} must be an ISO date (YYYY-MM-DD): ${text}`);
  }
  return text;
}

function positiveAmount(value: unknown, field: string, allowZero = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (!allowZero && value <= 0)) {
    throw new LedgerError('INVALID_INPUT', `${field} must be a finite number > 0`);
  }
  return Math.round(value * 100) / 100;
}

function atOrDefault(at?: string): string {
  return at ?? new Date().toISOString();
}

function requireProject(state: LedgerState, projectId: string): ProjectRecord {
  const project = state.projects.find((item) => item.id === projectId);
  if (!project) throw new LedgerError('NOT_FOUND', `unknown project: ${projectId}`);
  return project;
}

function requireChangeRequest(state: LedgerState, changeRequestId: string): ChangeRequestRecord {
  const record = state.changeRequests.find((item) => item.id === changeRequestId);
  if (!record) throw new LedgerError('NOT_FOUND', `unknown change request: ${changeRequestId}`);
  return record;
}

function requireInvoice(state: LedgerState, invoiceId: string): InvoiceRecord {
  const record = state.invoices.find((item) => item.id === invoiceId);
  if (!record) throw new LedgerError('NOT_FOUND', `unknown invoice: ${invoiceId}`);
  return record;
}

/* ------------------------------ CRM registration --------------------------- */

export function registerClient(
  store: LedgerStore,
  input: { name: string; email?: string; country?: string; at?: string },
): ClientRecord {
  const state = store.load();
  const name = bounded(input.name, 'client.name', 120);
  const email = input.email ? bounded(input.email, 'client.email', 200) : '';
  if (email && !EMAIL_PATTERN.test(email)) {
    throw new LedgerError('INVALID_INPUT', `client.email is not a valid address: ${email}`);
  }
  if (state.clients.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
    throw new LedgerError('DUPLICATE_ID', `client already registered: ${name}`);
  }

  state.counters.client += 1;
  const record: ClientRecord = {
    id: `cli-${String(state.counters.client).padStart(4, '0')}`,
    name,
    email,
    country: input.country ? bounded(input.country, 'client.country', 80) : '',
    createdAt: atOrDefault(input.at),
  };
  state.clients.push(record);
  store.save(state);
  return record;
}

export function registerProject(
  store: LedgerStore,
  input: {
    clientId: string;
    title: string;
    currency: string;
    contractedAmount: number;
    planId: string;
    scopeRef: string;
    contractTicketIds: string[];
    status?: ProjectStatus;
    at?: string;
  },
): ProjectRecord {
  const state = store.load();
  if (!state.clients.some((item) => item.id === input.clientId)) {
    throw new LedgerError('NOT_FOUND', `unknown client: ${input.clientId}`);
  }
  const title = bounded(input.title, 'project.title', 160);
  const currency = bounded(input.currency, 'project.currency', 8).toUpperCase();
  if (currency.length !== 3) throw new LedgerError('INVALID_INPUT', `project.currency must be 3 letters: ${currency}`);
  const contractedAmount = positiveAmount(input.contractedAmount, 'project.contractedAmount');
  const planId = bounded(input.planId, 'project.planId', 80);
  const scopeRef = bounded(input.scopeRef, 'project.scopeRef', 80);

  if (!Array.isArray(input.contractTicketIds) || input.contractTicketIds.length === 0) {
    throw new LedgerError('INVALID_INPUT', 'project.contractTicketIds must contain the contracted v6 tickets');
  }
  const ticketIds = input.contractTicketIds.map((item) => bounded(item, 'project.contractTicketIds', 64));
  if (new Set(ticketIds).size !== ticketIds.length) {
    throw new LedgerError('INVALID_INPUT', 'project.contractTicketIds contains duplicates');
  }
  if (ticketIds.length > 64) throw new LedgerError('INVALID_INPUT', 'project.contractTicketIds exceeds 64 entries');

  const status: ProjectStatus = input.status ?? 'contracted';
  if (!PROJECT_STATUSES.includes(status)) {
    throw new LedgerError('INVALID_INPUT', `unknown project status: ${String(status)}`);
  }

  const now = atOrDefault(input.at);
  state.counters.project += 1;
  const record: ProjectRecord = {
    id: `prj-${String(state.counters.project).padStart(4, '0')}`,
    clientId: input.clientId,
    title,
    status,
    currency,
    contractedAmount,
    planId,
    contractTicketIds: ticketIds,
    scopeRef,
    createdAt: now,
    updatedAt: now,
  };
  state.projects.push(record);
  store.save(state);
  return record;
}

export function advanceProject(
  store: LedgerStore,
  projectId: string,
  next: ProjectStatus,
  input: { deliveredCommit?: string; at?: string } = {},
): ProjectRecord {
  const state = store.load();
  const project = requireProject(state, projectId);
  if (!PROJECT_STATUSES.includes(next)) {
    throw new LedgerError('INVALID_INPUT', `unknown project status: ${String(next)}`);
  }
  const allowed = PROJECT_TRANSITIONS[project.status];
  if (!allowed.includes(next)) {
    throw new LedgerError(
      'INVALID_TRANSITION',
      `project ${projectId} cannot move from ${project.status} to ${next}`,
    );
  }
  if (next === 'delivered' && !input.deliveredCommit && !project.deliveredCommit) {
    throw new LedgerError('INVALID_INPUT', 'marking a project delivered requires the delivered commit');
  }

  project.status = next;
  project.updatedAt = atOrDefault(input.at);
  if (input.deliveredCommit) project.deliveredCommit = bounded(input.deliveredCommit, 'deliveredCommit', 40);
  store.save(state);
  return project;
}

/* ----------------------------- change requests ---------------------------- */

export function raiseChangeRequest(
  store: LedgerStore,
  input: {
    projectId: string;
    title: string;
    description: string;
    estimatedHours: number;
    amount: number;
    at?: string;
  },
): ChangeRequestRecord {
  const state = store.load();
  const project = requireProject(state, input.projectId);
  const title = bounded(input.title, 'changeRequest.title', 160);
  const description = bounded(input.description, 'changeRequest.description', 2_000);
  if (description.length < 10) {
    throw new LedgerError('INVALID_INPUT', 'changeRequest.description must be at least 10 characters');
  }
  const estimatedHours = positiveAmount(input.estimatedHours, 'changeRequest.estimatedHours', true);
  const amount = positiveAmount(input.amount, 'changeRequest.amount', true);

  state.counters.changeRequest += 1;
  const record: ChangeRequestRecord = {
    id: `cr-${String(state.counters.changeRequest).padStart(4, '0')}`,
    projectId: project.id,
    title,
    description,
    status: 'proposed',
    estimatedHours,
    amount,
    currency: project.currency,
    linkedTicketIds: [],
    createdAt: atOrDefault(input.at),
  };
  state.changeRequests.push(record);
  store.save(state);
  return record;
}

/**
 * Binds a proposed change request to v6 tickets. Any ticket outside the signed
 * contract throws `OUT_OF_CONTRACT` so it can be rejected instead of absorbed.
 */
export function linkChangeRequestTickets(
  store: LedgerStore,
  changeRequestId: string,
  ticketIds: string[],
): ChangeRequestRecord {
  const state = store.load();
  const record = requireChangeRequest(state, changeRequestId);
  if (record.status !== 'proposed') {
    throw new LedgerError('INVALID_TRANSITION', `change request ${changeRequestId} is ${record.status}, not proposed`);
  }
  // Linking is one-shot: tickets cannot be swapped after the first binding.
  if (record.linkedTicketIds.length > 0) {
    throw new LedgerError('INVALID_TRANSITION', `change request ${changeRequestId} already has linked tickets`);
  }
  const project = requireProject(state, record.projectId);

  if (!Array.isArray(ticketIds) || ticketIds.length === 0) {
    throw new LedgerError('INVALID_INPUT', 'at least one v6 ticket is required to link a change request');
  }
  const normalized = ticketIds.map((item) => bounded(item, 'ticketIds', 64));
  if (new Set(normalized).size !== normalized.length) {
    throw new LedgerError('INVALID_INPUT', 'ticketIds contains duplicates');
  }

  const contract = new Set(project.contractTicketIds);
  const outside = normalized.filter((ticket) => !contract.has(ticket));
  if (outside.length > 0) {
    throw new LedgerError(
      'OUT_OF_CONTRACT',
      `ticket(s) not in contract ${project.planId}: ${outside.join(', ')}`,
    );
  }

  record.linkedTicketIds = normalized;
  store.save(state);
  return record;
}

export function decideChangeRequest(
  store: LedgerStore,
  changeRequestId: string,
  decision: 'accepted' | 'rejected',
  reason: string,
  input: { at?: string } = {},
): ChangeRequestRecord {
  const state = store.load();
  const record = requireChangeRequest(state, changeRequestId);
  if (record.status !== 'proposed') {
    throw new LedgerError('INVALID_TRANSITION', `change request ${changeRequestId} is already ${record.status}`);
  }
  if (decision !== 'accepted' && decision !== 'rejected') {
    throw new LedgerError('INVALID_INPUT', `unknown decision: ${String(decision)}`);
  }

  if (decision === 'accepted') {
    if (record.linkedTicketIds.length === 0) {
      throw new LedgerError(
        'OUT_OF_CONTRACT',
        `change request ${changeRequestId} cannot be accepted without an in-contract v6 ticket`,
      );
    }
  } else {
    bounded(reason, 'decision reason', 500);
  }

  record.status = decision;
  record.decisionReason = bounded(reason, 'decision reason', 500);
  record.decidedAt = atOrDefault(input.at);
  store.save(state);
  return record;
}

export function markChangeRequestDelivered(
  store: LedgerStore,
  changeRequestId: string,
  input: { at?: string } = {},
): ChangeRequestRecord {
  const state = store.load();
  const record = requireChangeRequest(state, changeRequestId);
  if (record.status !== 'accepted') {
    throw new LedgerError('INVALID_TRANSITION', `change request ${changeRequestId} is ${record.status}, not accepted`);
  }
  record.status = 'delivered';
  record.decidedAt = atOrDefault(input.at);
  store.save(state);
  return record;
}

/* --------------------------------- invoices ------------------------------- */

/** Rounding to whole currency units keeps exports reconcilable. */
export function invoiceTotal(lines: InvoiceLine[]): number {
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new LedgerError('INVALID_INPUT', 'invoice must contain at least one line');
  }
  const total = lines.reduce((sum, line) => sum + Math.round(line.quantity * line.unitAmount * 100) / 100, 0);
  return Math.round(total * 100) / 100;
}

export function createInvoice(
  store: LedgerStore,
  input: {
    projectId: string;
    lines: InvoiceLine[];
    issueDate: string;
    dueDate: string;
    at?: string;
  },
): InvoiceRecord {
  const state = store.load();
  const project = requireProject(state, input.projectId);
  const client = state.clients.find((item) => item.id === project.clientId);
  if (!client) throw new LedgerError('NOT_FOUND', `project ${project.id} has no client`);

  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new LedgerError('INVALID_INPUT', 'invoice must contain at least one line');
  }
  const lines: InvoiceLine[] = input.lines.map((line, index) => ({
    description: bounded(line.description, `invoice.lines[${index}].description`, 300),
    quantity: positiveAmount(line.quantity, `invoice.lines[${index}].quantity`),
    unitAmount: positiveAmount(line.unitAmount, `invoice.lines[${index}].unitAmount`),
  }));

  const issueDate = isoDate(input.issueDate, 'invoice.issueDate');
  const dueDate = isoDate(input.dueDate, 'invoice.dueDate');
  if (Date.parse(dueDate) < Date.parse(issueDate)) {
    throw new LedgerError('INVALID_INPUT', `invoice dueDate ${dueDate} precedes issueDate ${issueDate}`);
  }

  const total = invoiceTotal(lines);
  if (total <= 0) throw new LedgerError('INVALID_INPUT', 'invoice total must be greater than zero');

  const now = atOrDefault(input.at);
  state.counters.invoice += 1;
  const sequence = state.counters.invoice;
  const record: InvoiceRecord = {
    id: `inv-${String(sequence).padStart(4, '0')}`,
    number: `INV-${String(sequence).padStart(4, '0')}`,
    projectId: project.id,
    clientId: client.id,
    currency: project.currency,
    status: 'draft',
    issueDate,
    dueDate,
    lines,
    total,
    createdAt: now,
    updatedAt: now,
  };
  state.invoices.push(record);
  store.save(state);
  return record;
}

export function setInvoiceStatus(
  store: LedgerStore,
  invoiceId: string,
  next: InvoiceStatus,
  input: { at?: string } = {},
): InvoiceRecord {
  const state = store.load();
  const invoice = requireInvoice(state, invoiceId);
  if (!INVOICE_STATUSES.includes(next)) {
    throw new LedgerError('INVALID_INPUT', `unknown invoice status: ${String(next)}`);
  }
  const allowed = INVOICE_TRANSITIONS[invoice.status];
  if (!allowed.includes(next)) {
    throw new LedgerError('INVALID_TRANSITION', `invoice ${invoiceId} cannot move from ${invoice.status} to ${next}`);
  }
  invoice.status = next;
  invoice.updatedAt = atOrDefault(input.at);
  store.save(state);
  return invoice;
}

/* -------------------------------- exports --------------------------------- */

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/** CSV ledger for accounting import; every field is quoted and escaped. */
export function exportInvoicesCsv(state: LedgerState): string {
  const header = 'invoice_number,client_id,project_id,status,currency,issue_date,due_date,total,line_items';
  const rows = state.invoices.map((invoice) =>
    [
      csvCell(invoice.number),
      csvCell(invoice.clientId),
      csvCell(invoice.projectId),
      csvCell(invoice.status),
      csvCell(invoice.currency),
      csvCell(invoice.issueDate),
      csvCell(invoice.dueDate),
      String(invoice.total),
      csvCell(invoice.lines.map((line) => `${line.description} x${line.quantity} @${line.unitAmount}`).join('; ')),
    ].join(','),
  );
  return [header, ...rows].join('\n');
}

export function exportLedgerMarkdown(state: LedgerState): string {
  const byStatus = new Map<string, { count: number; total: number; currency: string }>();
  for (const invoice of state.invoices) {
    const bucket = byStatus.get(invoice.status) ?? { count: 0, total: 0, currency: invoice.currency };
    bucket.count += 1;
    bucket.total = Math.round((bucket.total + invoice.total) * 100) / 100;
    byStatus.set(invoice.status, bucket);
  }

  const clientRows = state.clients.map((client) => `| ${client.id} | ${client.name} | ${client.email || '—'} | ${client.country || '—'} |`);
  const projectRows = state.projects.map(
    (project) =>
      `| ${project.id} | ${project.title} | ${project.status} | ${project.contractedAmount} ${project.currency} | ${project.contractTicketIds.length} | ${project.deliveredCommit ?? '—'} |`,
  );
  const changeRows = state.changeRequests.map(
    (record) =>
      `| ${record.id} | ${record.projectId} | ${record.title} | ${record.status} | ${record.linkedTicketIds.join(', ') || '—'} | ${record.amount} ${record.currency} |`,
  );
  const invoiceRows = state.invoices.map(
    (invoice) =>
      `| ${invoice.number} | ${invoice.clientId} | ${invoice.status} | ${invoice.issueDate} | ${invoice.dueDate} | ${invoice.total} ${invoice.currency} |`,
  );
  const statusSummary = [...byStatus.entries()].map(
    ([status, bucket]) => `- **${status}**: ${bucket.count} invoice(s), ${bucket.total} ${bucket.currency}`,
  );

  return [
    '# GENESIS-OMEGA — Billing Ledger',
    '',
    `Contract: \`${state.contract}\` · Clients: ${state.clients.length} · Projects: ${state.projects.length} · Change requests: ${state.changeRequests.length} · Invoices: ${state.invoices.length}`,
    '',
    '## Clients',
    '| ID | Name | Email | Country |',
    '|---|---|---|---|',
    ...(clientRows.length > 0 ? clientRows : ['| — | — | — | — |']),
    '',
    '## Projects',
    '| ID | Title | Status | Contracted | Tickets | Delivered commit |',
    '|---|---|---|---:|---:|---|',
    ...(projectRows.length > 0 ? projectRows : ['| — | — | — | — | — | — |']),
    '',
    '## Change Requests',
    '| ID | Project | Title | Status | Linked v6 tickets | Amount |',
    '|---|---|---|---|---|---:|',
    ...(changeRows.length > 0 ? changeRows : ['| — | — | — | — | — | — |']),
    '',
    '## Invoices',
    '| Number | Client | Status | Issued | Due | Total |',
    '|---|---|---|---|---|---:|',
    ...(invoiceRows.length > 0 ? invoiceRows : ['| — | — | — | — | — | — |']),
    '',
    '### Summary by status',
    ...(statusSummary.length > 0 ? statusSummary : ['- no invoices recorded']),
    '',
  ].join('\n');
}

/* ------------------------- licensing & IP boundary ------------------------ */

export type IpLicense = 'assignment' | 'licence_only';

/**
 * Enforces the commercial separation: client deliverables must never contain a
 * system template/blueprint path, which is what keeps GENESIS-OMEGA's own
 * intellectual property out of a client handover.
 */
export function assertClientFilesSeparation(input: {
  clientFiles: string[];
  systemTemplateFiles: string[];
}): { clientFiles: string[]; reservedSystemFiles: string[] } {
  const normalize = (list: string[], field: string): string[] => {
    if (!Array.isArray(list)) throw new LedgerError('INVALID_INPUT', `${field} must be an array`);
    return list.map((item) => {
      const safe = isSafeRelativePath(String(item ?? ''));
      if (safe == null) throw new LedgerError('INVALID_INPUT', `${field} contains an unsafe path: ${String(item)}`);
      return safe;
    });
  };

  const clientFiles = normalize(input.clientFiles, 'clientFiles');
  const systemTemplateFiles = normalize(input.systemTemplateFiles, 'systemTemplateFiles');
  const reserved = new Set(systemTemplateFiles);
  const leaked = clientFiles.filter((file) => reserved.has(file));
  if (leaked.length > 0) {
    throw new LedgerError(
      'IP_VIOLATION',
      `system template file(s) present in the client delivery: ${leaked.join(', ')}`,
    );
  }
  if (new Set(clientFiles).size !== clientFiles.length) {
    throw new LedgerError('INVALID_INPUT', 'clientFiles contains duplicates');
  }
  return { clientFiles, reservedSystemFiles: [...reserved].sort() };
}

export function buildIpClauseMarkdown(input: {
  clientName: string;
  projectName: string;
  license: IpLicense;
  systemTemplateCount: number;
}): string {
  const ownership =
    input.license === 'assignment'
      ? 'Full ownership of the delivered project source transfers to the client on final payment.'
      : 'The client receives a perpetual, non-exclusive licence to use and modify the delivered project source; ownership is not transferred.';

  return [
    '## Intellectual Property & Licensing',
    '',
    `- **Client:** ${input.clientName}`,
    `- **Project:** ${input.projectName}`,
    `- **Grant:** ${ownership}`,
    `- **Reserved by GENESIS-OMEGA:** ${input.systemTemplateCount} system template/blueprint file(s) that underpin the platform. These are never included in a client delivery; any change request touching them is quoted separately.`,
    '- **Client files:** delivered as a standalone tree, verified against the system template list before handover (`assertClientFilesSeparation`).',
    '- **Third-party components:** only standard-library and openly licensed dependencies, each listed in the delivered changelog.',
    '',
  ].join('\n');
}
