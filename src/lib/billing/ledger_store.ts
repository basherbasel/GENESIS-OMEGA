/**
 * Billing ledger storage — commercial layer 3 of 4 (Billing / Licensing / IP).
 *
 * Holds the validated, JSON-serialisable business records (clients, projects,
 * change requests, invoices) plus a fail-closed parser and an atomic file-backed
 * store. SQLite remains the studio's primary store; this ledger is deliberately
 * a standalone, portable artefact so accounting exports never depend on the
 * application database.
 *
 * Invariants:
 *   - `src/lib/ai_pipeline.ts` is never touched by this layer.
 *   - Every read goes through `parseLedgerState`: a corrupt or foreign document
 *     fails closed instead of yielding partial data.
 *   - Writes are atomic (`.tmp` + rename) so a crash cannot truncate the ledger.
 */

import fs from 'node:fs';
import path from 'node:path';

export const LEDGER_CONTRACT = 'genesis-omega/billing-ledger/v1';

export type LedgerErrorCode =
  | 'CORRUPT_LEDGER'
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'DUPLICATE_ID'
  | 'INVALID_TRANSITION'
  | 'OUT_OF_CONTRACT'
  | 'IP_VIOLATION';

export class LedgerError extends Error {
  readonly code: LedgerErrorCode;
  constructor(code: LedgerErrorCode, message: string) {
    super(message);
    this.name = 'LedgerError';
    this.code = code;
  }
}

export interface ClientRecord {
  id: string;
  name: string;
  email: string;
  country: string;
  createdAt: string;
}

export type ProjectStatus = 'lead' | 'scoping' | 'contracted' | 'in_delivery' | 'delivered' | 'closed';

export const PROJECT_STATUSES: ProjectStatus[] = [
  'lead',
  'scoping',
  'contracted',
  'in_delivery',
  'delivered',
  'closed',
];

export interface ProjectRecord {
  id: string;
  clientId: string;
  title: string;
  status: ProjectStatus;
  currency: string;
  /** Contracted value in `currency`; invoices must never exceed it unchallenged. */
  contractedAmount: number;
  /** The intake plan this contract was priced from. */
  planId: string;
  /** The exact v6 tickets inside the contract; anything else is out of contract. */
  contractTicketIds: string[];
  scopeRef: string;
  deliveredCommit?: string;
  createdAt: string;
  updatedAt: string;
}

export type ChangeRequestStatus = 'proposed' | 'accepted' | 'rejected' | 'delivered';

export interface ChangeRequestRecord {
  id: string;
  projectId: string;
  title: string;
  description: string;
  status: ChangeRequestStatus;
  estimatedHours: number;
  amount: number;
  currency: string;
  /** v6 tickets this change request maps onto; empty means out of contract. */
  linkedTicketIds: string[];
  decisionReason?: string;
  createdAt: string;
  decidedAt?: string;
}

export type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'disputed';

export const INVOICE_STATUSES: InvoiceStatus[] = ['draft', 'sent', 'paid', 'disputed'];

export interface InvoiceLine {
  description: string;
  quantity: number;
  unitAmount: number;
}

export interface InvoiceRecord {
  id: string;
  number: string;
  projectId: string;
  clientId: string;
  currency: string;
  status: InvoiceStatus;
  issueDate: string;
  dueDate: string;
  lines: InvoiceLine[];
  total: number;
  createdAt: string;
  updatedAt: string;
}

export interface LedgerState {
  contract: typeof LEDGER_CONTRACT;
  clients: ClientRecord[];
  projects: ProjectRecord[];
  changeRequests: ChangeRequestRecord[];
  invoices: InvoiceRecord[];
  counters: { client: number; project: number; changeRequest: number; invoice: number };
}

export function createEmptyLedger(): LedgerState {
  return {
    contract: LEDGER_CONTRACT,
    clients: [],
    projects: [],
    changeRequests: [],
    invoices: [],
    counters: { client: 0, project: 0, changeRequest: 0, invoice: 0 },
  };
}

/* -------------------------------- validation ------------------------------ */

function fail(message: string): never {
  throw new LedgerError('CORRUPT_LEDGER', message);
}

function asString(value: unknown, field: string, max = 200): string {
  if (typeof value !== 'string' || !value.trim()) fail(`${field} must be a non-empty string`);
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (text.length > max) fail(`${field} exceeds ${max} characters`);
  return text;
}

function asOptionalString(value: unknown, field: string, max = 200): string {
  if (value == null || value === '') return '';
  return asString(value, field, max);
}

function asNumber(value: unknown, field: string, min: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min) {
    fail(`${field} must be a number >= ${min}`);
  }
  return value;
}

function asStringArray(value: unknown, field: string, maxItems: number): string[] {
  if (!Array.isArray(value)) fail(`${field} must be an array`);
  if (value.length > maxItems) fail(`${field} exceeds ${maxItems} entries`);
  const seen = new Set<string>();
  return value.map((item) => {
    const text = asString(item, field, 120);
    if (seen.has(text)) fail(`${field} contains a duplicate: ${text}`);
    seen.add(text);
    return text;
  });
}

function asObjectArray<T>(value: unknown, field: string, map: (item: Record<string, unknown>, index: number) => T): T[] {
  if (!Array.isArray(value)) fail(`${field} must be an array`);
  return value.map((item, index) => {
    if (item == null || typeof item !== 'object' || Array.isArray(item)) fail(`${field}[${index}] must be an object`);
    return map(item as Record<string, unknown>, index);
  });
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

function asDate(value: unknown, field: string): string {
  const text = asString(value, field, 40);
  if (!ISO_DATE.test(text) && !ISO_TIME.test(text)) fail(`${field} is not an ISO date: ${text}`);
  return text;
}

/** Parses untrusted ledger JSON; anything malformed throws `CORRUPT_LEDGER`. */
export function parseLedgerState(raw: unknown): LedgerState {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) fail('ledger must be an object');
  const doc = raw as Record<string, unknown>;
  if (doc.contract !== LEDGER_CONTRACT) fail(`unsupported ledger contract: ${String(doc.contract)}`);

  const counters = (doc.counters ?? {}) as Record<string, unknown>;
  const state: LedgerState = {
    contract: LEDGER_CONTRACT,
    clients: asObjectArray(doc.clients, 'clients', (item, index) => ({
      id: asString(item.id, `clients[${index}].id`, 40),
      name: asString(item.name, `clients[${index}].name`, 120),
      email: asOptionalString(item.email, `clients[${index}].email`, 200),
      country: asOptionalString(item.country, `clients[${index}].country`, 80),
      createdAt: asDate(item.createdAt, `clients[${index}].createdAt`),
    })),
    projects: asObjectArray(doc.projects, 'projects', (item, index) => ({
      id: asString(item.id, `projects[${index}].id`, 40),
      clientId: asString(item.clientId, `projects[${index}].clientId`, 40),
      title: asString(item.title, `projects[${index}].title`, 160),
      status: parseEnum(item.status, PROJECT_STATUSES, `projects[${index}].status`),
      currency: asString(item.currency, `projects[${index}].currency`, 8),
      contractedAmount: asNumber(item.contractedAmount, `projects[${index}].contractedAmount`, 0),
      planId: asString(item.planId, `projects[${index}].planId`, 80),
      contractTicketIds: asStringArray(item.contractTicketIds, `projects[${index}].contractTicketIds`, 64),
      scopeRef: asString(item.scopeRef, `projects[${index}].scopeRef`, 80),
      ...(item.deliveredCommit ? { deliveredCommit: asString(item.deliveredCommit, `projects[${index}].deliveredCommit`, 40) } : {}),
      createdAt: asDate(item.createdAt, `projects[${index}].createdAt`),
      updatedAt: asDate(item.updatedAt, `projects[${index}].updatedAt`),
    })),
    changeRequests: asObjectArray(doc.changeRequests, 'changeRequests', (item, index) => ({
      id: asString(item.id, `changeRequests[${index}].id`, 40),
      projectId: asString(item.projectId, `changeRequests[${index}].projectId`, 40),
      title: asString(item.title, `changeRequests[${index}].title`, 160),
      description: asString(item.description, `changeRequests[${index}].description`, 2_000),
      status: parseEnum(item.status, ['proposed', 'accepted', 'rejected', 'delivered'], `changeRequests[${index}].status`),
      estimatedHours: asNumber(item.estimatedHours, `changeRequests[${index}].estimatedHours`, 0),
      amount: asNumber(item.amount, `changeRequests[${index}].amount`, 0),
      currency: asString(item.currency, `changeRequests[${index}].currency`, 8),
      linkedTicketIds: asStringArray(item.linkedTicketIds, `changeRequests[${index}].linkedTicketIds`, 64),
      ...(item.decisionReason ? { decisionReason: asString(item.decisionReason, `changeRequests[${index}].decisionReason`, 500) } : {}),
      createdAt: asDate(item.createdAt, `changeRequests[${index}].createdAt`),
      ...(item.decidedAt ? { decidedAt: asDate(item.decidedAt, `changeRequests[${index}].decidedAt`) } : {}),
    })),
    invoices: asObjectArray(doc.invoices, 'invoices', (item, index) => ({
      id: asString(item.id, `invoices[${index}].id`, 40),
      number: asString(item.number, `invoices[${index}].number`, 40),
      projectId: asString(item.projectId, `invoices[${index}].projectId`, 40),
      clientId: asString(item.clientId, `invoices[${index}].clientId`, 40),
      currency: asString(item.currency, `invoices[${index}].currency`, 8),
      status: parseEnum(item.status, INVOICE_STATUSES, `invoices[${index}].status`),
      issueDate: asDate(item.issueDate, `invoices[${index}].issueDate`),
      dueDate: asDate(item.dueDate, `invoices[${index}].dueDate`),
      lines: asObjectArray(item.lines, `invoices[${index}].lines`, (line, lineIndex) => ({
        description: asString(line.description, `invoices[${index}].lines[${lineIndex}].description`, 300),
        quantity: asNumber(line.quantity, `invoices[${index}].lines[${lineIndex}].quantity`, 0.01),
        unitAmount: asNumber(line.unitAmount, `invoices[${index}].lines[${lineIndex}].unitAmount`, 0),
      })),
      total: asNumber(item.total, `invoices[${index}].total`, 0),
      createdAt: asDate(item.createdAt, `invoices[${index}].createdAt`),
      updatedAt: asDate(item.updatedAt, `invoices[${index}].updatedAt`),
    })),
    counters: {
      client: asCounter(counters.client, 'counters.client'),
      project: asCounter(counters.project, 'counters.project'),
      changeRequest: asCounter(counters.changeRequest, 'counters.changeRequest'),
      invoice: asCounter(counters.invoice, 'counters.invoice'),
    },
  };

  assertUniqueIds(state);
  return state;
}

function parseEnum<T extends string>(value: unknown, allowed: T[], field: string): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    fail(`${field} must be one of ${allowed.join(', ')} (got ${String(value)})`);
  }
  return value as T;
}

function asCounter(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) fail(`${field} must be a non-negative integer`);
  return value;
}

function assertUniqueIds(state: LedgerState): void {
  const buckets: Array<[string, string[]]> = [
    ['client', state.clients.map((item) => item.id)],
    ['project', state.projects.map((item) => item.id)],
    ['changeRequest', state.changeRequests.map((item) => item.id)],
    ['invoice', state.invoices.map((item) => item.id)],
  ];
  for (const [label, ids] of buckets) {
    if (new Set(ids).size !== ids.length) fail(`duplicate ${label} id in ledger`);
  }
  const clients = new Set(state.clients.map((item) => item.id));
  for (const project of state.projects) {
    if (!clients.has(project.clientId)) fail(`project ${project.id} references unknown client ${project.clientId}`);
  }
  const projects = new Set(state.projects.map((item) => item.id));
  for (const invoice of state.invoices) {
    if (!projects.has(invoice.projectId)) fail(`invoice ${invoice.id} references unknown project ${invoice.projectId}`);
  }
  for (const change of state.changeRequests) {
    if (!projects.has(change.projectId)) fail(`change request ${change.id} references unknown project ${change.projectId}`);
  }
}

/* ---------------------------------- store --------------------------------- */

export interface LedgerStore {
  load(): LedgerState;
  save(state: LedgerState): void;
}

/** In-memory store for tests and dry runs. */
export function createMemoryLedgerStore(seed?: LedgerState): LedgerStore {
  let current: LedgerState = seed ? parseLedgerState(JSON.parse(JSON.stringify(seed))) : createEmptyLedger();
  return {
    load: () => JSON.parse(JSON.stringify(current)) as LedgerState,
    save: (state) => {
      current = parseLedgerState(JSON.parse(JSON.stringify(state)));
    },
  };
}

/** JSON file store with an atomic write; missing files start as an empty ledger. */
export function createFileLedgerStore(filePath: string): LedgerStore {
  if (!filePath || !path.isAbsolute(filePath)) {
    throw new LedgerError('INVALID_INPUT', `ledger file path must be absolute: ${filePath}`);
  }
  return {
    load(): LedgerState {
      if (!fs.existsSync(filePath)) return createEmptyLedger();
      const text = fs.readFileSync(filePath, 'utf8');
      if (!text.trim()) return createEmptyLedger();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch (error) {
        throw new LedgerError('CORRUPT_LEDGER', `ledger file is not valid JSON: ${String(error)}`);
      }
      return parseLedgerState(parsed);
    },
    save(state: LedgerState): void {
      const validated = parseLedgerState(state);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tmp = `${filePath}.tmp`;
      fs.writeFileSync(tmp, `${JSON.stringify(validated, null, 2)}\n`, 'utf8');
      fs.renameSync(tmp, filePath);
    },
  };
}
