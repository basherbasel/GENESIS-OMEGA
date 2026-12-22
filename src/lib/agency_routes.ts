/**
 * Agency HTTP surface — mounts the four business layers on an express app.
 *
 * The layer modules themselves are pure, fail-closed libraries; this file is the
 * only place that turns them into an operator-facing API:
 *
 *   1. Intake/scoping      GET|POST /api/agency/intake[/:id]
 *   2. Release + sign-off  GET|POST /api/agency/release/pack[s][/:id] | /release/signoff
 *   3. Ledger/billing      GET  /api/agency/ledger[.md] | clients/projects/change-requests/invoices
 *   4. Support + CI        GET|POST /api/agency/support/tickets* | /api/agency/ci-closure
 *
 * Contract rules honoured here:
 *   - Typed layer errors are mapped to a status code and returned as
 *     `{ code, error }` — semantic failures (contradictions, out-of-contract
 *     work, blocked sign-off, illegal transitions) are 422, malformed input is
 *     400, unknown records are 404, a repeated content-derived id is 409,
 *     corrupted ledger/store data is 500 (fail closed).
 *   - Intake results, release packs and support tickets are persisted in the
 *     agency data directory, so a restart keeps every record; each read is
 *     re-validated by its layer parser before it is served.
 *   - Unknown exceptions never leak a stack trace: they collapse to a generic
 *     500 with a stable code.
 *   - Every mutation is written to the audit sink passed by the caller.
 *
 * Nothing here imports `ai_pipeline.ts`.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Express, Request, Response } from 'express';

import { AgencyStoreError } from './agency_store';

import { IntakeError, intakeToMarkdown, runIntake, type IntakeRequest } from './intake/intake_engine';
import { createIntakeStore, INTAKE_STORE_FILE } from './intake/intake_store';
import {
  buildReleasePack,
  parseReleasePack,
  recordSignOff,
  ReleasePackError,
  type ReleasePack,
  type ReleasePackInput,
} from './release/release_packager';
import { createReleaseStore, RELEASE_STORE_FILE } from './release/release_store';
import {
  advanceProject,
  assertClientFilesSeparation,
  buildIpClauseMarkdown,
  createInvoice,
  decideChangeRequest,
  exportInvoicesCsv,
  exportLedgerMarkdown,
  linkChangeRequestTickets,
  raiseChangeRequest,
  registerClient,
  registerProject,
  setInvoiceStatus,
} from './billing/billing_ledger';
import { createFileLedgerStore, LedgerError, type LedgerStore } from './billing/ledger_store';
import { createSupportStore, SUPPORT_STORE_FILE } from './support/support_store';
import {
  openSupportTicket,
  SupportError,
  supportDeskToMarkdown,
  ticketsForCommit,
  transitionSupportTicket,
  type SupportSeverity,
  type SupportStatus,
} from './support/support_desk';
import {
  ciClosureToMarkdown,
  evaluateCiClosure,
  REQUIRED_CI_JOBS,
  type CiClosureReport,
  type CiRunRecord,
} from './support/ci_closure';

/** Matches `recordAudit(action, target, outcome, detail?)` in server.ts. */
export type AgencyAudit = (action: string, target: string, outcome: unknown, detail?: string) => void;

export interface AgencyRouteOptions {
  /** Absolute path of the Layer-3 ledger JSON file. */
  ledgerPath: string;
  /** Audit sink; when omitted, mutations are silent (library-style use). */
  audit?: AgencyAudit;
  /** Repo root holding `docs/sandbox-threat-model.md` and the git history. */
  projectRoot?: string;
  /**
   * Directory holding the intake/release/support JSON documents. Defaults to
   * the directory of `ledgerPath`, so every agency record lives together.
   */
  dataDir?: string;
}

export class AgencyRouteError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'AgencyRouteError';
    this.status = status;
    this.code = code;
  }
}

/** Codes that mean "the request is well formed but cannot ever be fulfilled". */
const UNPROCESSABLE_CODES = new Set([
  'CONTRADICTORY_REQUEST',
  'PLAN_OUT_OF_BOUNDS',
  'SIGNOFF_BLOCKED',
  'ALREADY_SIGNED',
  'OUT_OF_CONTRACT',
  'IP_VIOLATION',
  'INVALID_TRANSITION',
  'UNKNOWN_BLUEPRINT',
  'UNKNOWN_SEVERITY',
]);

function typedCode(error: unknown): string | null {
  if (
    error instanceof IntakeError ||
    error instanceof ReleasePackError ||
    error instanceof LedgerError ||
    error instanceof SupportError ||
    error instanceof AgencyStoreError
  ) {
    return error.code;
  }
  return null;
}

/** HTTP status for a layer error; 500 for anything we do not recognise. */
export function statusForAgencyError(error: unknown): number {
  const code = typedCode(error);
  if (!code) return 500;
  // Collection-store semantics are stricter than the ledger's: a repeated
  // content-derived id is a conflict, never a silently accepted duplicate.
  if (error instanceof AgencyStoreError) {
    if (code === 'DUPLICATE_ID') return 409;
    if (code === 'CORRUPT_STORE') return 500;
    if (code === 'NOT_FOUND') return 404;
    return 400;
  }
  if (code === 'NOT_FOUND') return 404;
  if (code === 'CORRUPT_LEDGER') return 500;
  if (UNPROCESSABLE_CODES.has(code)) return 422;
  return 400;
}

function fail(res: Response, error: unknown, fallbackCode: string, fallbackMessage: string): void {
  if (error instanceof AgencyRouteError) {
    res.status(error.status).json({ code: error.code, error: error.message });
    return;
  }
  const code = typedCode(error);
  if (code) {
    res.status(statusForAgencyError(error)).json({ code, error: error instanceof Error ? error.message : fallbackMessage });
    return;
  }
  // Unknown failure: keep the message generic so internals never reach a client.
  res.status(500).json({ code: fallbackCode, error: fallbackMessage });
}

/**
 * Canonical content of a pack with the wall-clock build stamps blanked.
 *
 * Two builds of the same release are the same record even though each carries
 * its own `createdAt` / sign-off time, so replay detection compares content,
 * not build time. Everything else — evidence, gate report, summary, sign-off
 * decision — must match exactly.
 */
function packFingerprint(pack: ReleasePack): string {
  const canonical = parseReleasePack(pack);
  const normalized: ReleasePack = {
    ...canonical,
    createdAt: '',
    signOff: canonical.signOff ? { ...canonical.signOff, at: '' } : null,
  };
  return JSON.stringify(normalized);
}

// ---------------------------------------------------------------- body shaping

type Body = Record<string, unknown>;

function bodyOf(req: Request): Body {
  const body = req.body as unknown;
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Body) : {};
}

function stringField(body: Body, key: string, fallback = ''): string {
  const value = body[key];
  return value == null ? fallback : String(value);
}

function numberField(body: Body, key: string, fallback: number): number {
  const value = body[key];
  if (value == null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new AgencyRouteError(400, 'INVALID_INPUT', `${key} must be a finite number`);
  }
  return parsed;
}

function stringArrayField(body: Body, key: string, fallback: string[] = []): string[] {
  const value = body[key];
  if (value == null) return fallback;
  if (!Array.isArray(value)) {
    throw new AgencyRouteError(400, 'INVALID_INPUT', `${key} must be an array of strings`);
  }
  return value.map((item) => String(item ?? ''));
}

function arrayField<T>(body: Body, key: string, fallback: T[]): T[] {
  const value = body[key];
  if (value == null) return fallback;
  if (!Array.isArray(value)) {
    throw new AgencyRouteError(400, 'INVALID_INPUT', `${key} must be an array`);
  }
  return value as T[];
}

function oneOf<T extends string>(value: string, allowed: readonly T[], field: string): T {
  if (!(allowed as readonly string[]).includes(value)) {
    throw new AgencyRouteError(400, 'INVALID_INPUT', `${field} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

// ------------------------------------------------------------- repo artefacts

function findProjectRoot(): string {
  let current = path.dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 8; depth += 1) {
    if (fs.existsSync(path.join(current, 'package.json'))) return current;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  throw new AgencyRouteError(500, 'PROJECT_ROOT_UNAVAILABLE', 'could not locate the project root');
}

function readCommitHistory(root: string): string[] {
  const result = spawnSync('git', ['rev-list', '--reverse', '--max-count=500', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (result.error) {
    throw new AgencyRouteError(500, 'GIT_UNAVAILABLE', `git is unavailable: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new AgencyRouteError(500, 'GIT_UNAVAILABLE', `git rev-list failed: ${(result.stderr || '').trim()}`);
  }
  const history = (result.stdout || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((commit) => commit.slice(0, 7));
  if (history.length === 0) {
    throw new AgencyRouteError(500, 'GIT_UNAVAILABLE', 'git rev-list returned no commits');
  }
  return history;
}

function readThreatModel(root: string): string {
  const target = path.join(root, 'docs', 'sandbox-threat-model.md');
  if (!fs.existsSync(target)) {
    throw new AgencyRouteError(500, 'THREAT_MODEL_UNAVAILABLE', `missing ${target}`);
  }
  return fs.readFileSync(target, 'utf8');
}

function parseRuns(raw: unknown): CiRunRecord[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    throw new AgencyRouteError(400, 'INVALID_INPUT', 'runs must be an array of CI run records');
  }
  return raw.map((item, index) => {
    const record = (item ?? {}) as Body;
    const job = stringField(record, 'job');
    if (!(REQUIRED_CI_JOBS as readonly string[]).includes(job)) {
      throw new AgencyRouteError(
        400,
        'INVALID_INPUT',
        `runs[${index}].job must be one of: ${REQUIRED_CI_JOBS.join(', ')}`,
      );
    }
    const conclusion = oneOf(
      stringField(record, 'conclusion'),
      ['success', 'failure', 'cancelled', 'skipped'] as const,
      `runs[${index}].conclusion`,
    );
    return {
      job: job as CiRunRecord['job'],
      commit: stringField(record, 'commit'),
      conclusion,
      ...(record.runId ? { runId: String(record.runId) } : {}),
      ...(record.url ? { url: String(record.url) } : {}),
    };
  });
}

// --------------------------------------------------------------------- router

export function registerAgencyRoutes(app: Express, options: AgencyRouteOptions): void {
  const ledger: LedgerStore = createFileLedgerStore(options.ledgerPath);
  const root = options.projectRoot ?? findProjectRoot();
  const dataDir = options.dataDir ?? path.dirname(options.ledgerPath);
  const intakeStore = createIntakeStore(path.join(dataDir, INTAKE_STORE_FILE));
  const releaseStore = createReleaseStore(path.join(dataDir, RELEASE_STORE_FILE));
  const supportStore = createSupportStore(path.join(dataDir, SUPPORT_STORE_FILE));
  const record: AgencyAudit = options.audit ?? (() => undefined);

  /** Next free `sup-NNNN`, derived from the ids actually stored. */
  function nextTicketNumber(): number {
    let highest = 0;
    for (const ticket of supportStore.load()) {
      const match = /^sup-(\d+)$/.exec(ticket.id);
      if (match) highest = Math.max(highest, Number(match[1]));
    }
    return highest + 1;
  }

  // ------------------------------------------------------------ 1. intake

  app.post('/api/agency/intake', (req, res) => {
    try {
      const body = bodyOf(req);
      const request: IntakeRequest = {
        clientName: stringField(body, 'clientName'),
        projectTitle: stringField(body, 'projectTitle'),
        rawBrief: stringField(body, 'rawBrief'),
        blueprintId: stringField(body, 'blueprintId'),
        currency: stringField(body, 'currency', 'EGP') as IntakeRequest['currency'],
        urgency: stringField(body, 'urgency', 'standard') as IntakeRequest['urgency'],
        ...(body.startDate ? { startDate: stringField(body, 'startDate') } : {}),
        ...(body.deliveryDeadline ? { deliveryDeadline: stringField(body, 'deliveryDeadline') } : {}),
        ...(body.budgetCap != null ? { budgetCap: numberField(body, 'budgetCap', 0) } : {}),
        ...(body.inScope ? { inScope: stringArrayField(body, 'inScope') } : {}),
        ...(body.outOfScope ? { outOfScope: stringArrayField(body, 'outOfScope') } : {}),
      };
      const result = runIntake(request);
      intakeStore.append(result);
      record('agency.intake', result.id, {
        blueprintId: request.blueprintId,
        tickets: result.plan.plan.tickets.length,
        milestones: result.schedule.milestones.length,
      }, request.projectTitle);
      res.status(201).json({ intake: result, markdown: intakeToMarkdown(result) });
    } catch (error) {
      fail(res, error, 'INTAKE_FAILED', 'تعذر تحويل الطلب إلى نطاق عمل.');
    }
  });

  app.get('/api/agency/intake', (_req, res) => {
    try {
      res.json({ intakes: intakeStore.load() });
    } catch (error) {
      fail(res, error, 'INTAKE_READ_FAILED', 'تعذر قراءة سجل النطاقات المحفوظة.');
    }
  });

  app.get('/api/agency/intake/:id', (req, res) => {
    try {
      const intake = intakeStore.load().find((item) => item.id === req.params.id);
      if (!intake) {
        throw new AgencyRouteError(404, 'NOT_FOUND', `intake ${req.params.id} not found`);
      }
      res.json({ intake, markdown: intakeToMarkdown(intake) });
    } catch (error) {
      fail(res, error, 'INTAKE_READ_FAILED', 'تعذر قراءة نطاق العمل المطلوب.');
    }
  });

  // ----------------------------------------------------------- 2. release

  app.post('/api/agency/release/pack', (req, res) => {
    try {
      const body = bodyOf(req);
      const input: ReleasePackInput = {
        projectTitle: stringField(body, 'projectTitle'),
        clientName: stringField(body, 'clientName'),
        version: stringField(body, 'version'),
        commit: stringField(body, 'commit'),
        gates: arrayField(body, 'gates', []),
        testReport: (body.testReport ?? {}) as ReleasePackInput['testReport'],
        changelog: stringArrayField(body, 'changelog'),
        runSteps: (body.runSteps ?? {}) as ReleasePackInput['runSteps'],
        rollback: (body.rollback ?? {}) as ReleasePackInput['rollback'],
        risks: arrayField(body, 'risks', []),
        limitations: stringArrayField(body, 'limitations'),
      };
      const pack = buildReleasePack(input);
      // One pack per release identity (title/version/commit). Replaying the
      // exact same build is idempotent; different evidence for an identity
      // that is already stored is a conflict, never a silent overwrite.
      // Both sides are canonicalised by the same parser before comparing, so
      // the check is on content, not on key order.
      const existing = releaseStore.load().find((item) => item.id === pack.id);
      if (existing) {
        if (packFingerprint(pack) !== packFingerprint(existing)) {
          throw new AgencyRouteError(
            409,
            'DUPLICATE_ID',
            `a different release pack is already stored for ${pack.projectTitle} ${pack.version} (${pack.commit})`,
          );
        }
        res.json({ pack: existing });
        return;
      }
      releaseStore.append(pack);
      record('agency.release_pack', pack.id, {
        version: pack.version,
        commit: pack.commit,
        readyForDelivery: pack.gateReport.readyForDelivery,
      }, pack.projectTitle);
      res.status(201).json({ pack });
    } catch (error) {
      fail(res, error, 'RELEASE_PACK_FAILED', 'تعذر بناء حزمة الإصدار.');
    }
  });

  app.get('/api/agency/release/packs', (_req, res) => {
    try {
      res.json({ packs: releaseStore.load() });
    } catch (error) {
      fail(res, error, 'RELEASE_READ_FAILED', 'تعذر قراءة حزم الإصدار المحفوظة.');
    }
  });

  app.get('/api/agency/release/packs/:id', (req, res) => {
    try {
      const pack = releaseStore.load().find((item) => item.id === req.params.id);
      if (!pack) {
        throw new AgencyRouteError(404, 'NOT_FOUND', `release pack ${req.params.id} not found`);
      }
      res.json({ pack });
    } catch (error) {
      fail(res, error, 'RELEASE_READ_FAILED', 'تعذر قراءة حزمة الإصدار المطلوبة.');
    }
  });

  app.post('/api/agency/release/signoff', (req, res) => {
    try {
      const body = bodyOf(req);
      const packId = stringField(body, 'packId');
      let pack: ReleasePack;
      if (packId) {
        const stored = releaseStore.load().find((item) => item.id === packId);
        if (!stored) {
          throw new AgencyRouteError(404, 'NOT_FOUND', `release pack ${packId} not found`);
        }
        pack = stored;
      } else {
        const rawPack = body.pack;
        if (!rawPack || typeof rawPack !== 'object') {
          throw new AgencyRouteError(400, 'INVALID_INPUT', 'packId (or the pack from /release/pack) is required');
        }
        pack = rawPack as ReleasePack;
      }
      const signed = recordSignOff(pack, {
        decision: oneOf(stringField(body, 'decision'), ['approved', 'rejected'] as const, 'decision'),
        approvedBy: stringField(body, 'approvedBy'),
        ...(body.role ? { role: stringField(body, 'role') } : {}),
        ...(body.comment ? { comment: stringField(body, 'comment') } : {}),
        ...(body.at ? { at: stringField(body, 'at') } : {}),
      });
      // The sign-off is part of the record: write it back where it belongs.
      if (releaseStore.load().some((item) => item.id === signed.id)) {
        releaseStore.put(signed);
      } else {
        releaseStore.append(signed);
      }
      record('agency.release_signoff', signed.id, {
        decision: signed.signOff?.decision ?? 'rejected',
        readyForDelivery: signed.gateReport.readyForDelivery,
      }, signed.signOff?.approvedBy ?? '');
      res.json({ pack: signed });
    } catch (error) {
      fail(res, error, 'SIGNOFF_FAILED', 'تعذر تسجيل الاعتماد على الحزمة.');
    }
  });

  // ------------------------------------------------------------- 3. ledger

  app.get('/api/agency/ledger', (_req, res) => {
    try {
      const state = ledger.load();
      res.json({ state, markdown: exportLedgerMarkdown(state) });
    } catch (error) {
      fail(res, error, 'LEDGER_READ_FAILED', 'تعذر قراءة سجل الفواتير.');
    }
  });

  app.get('/api/agency/ledger.md', (_req, res) => {
    try {
      res.type('text/markdown; charset=utf-8').send(exportLedgerMarkdown(ledger.load()));
    } catch (error) {
      fail(res, error, 'LEDGER_READ_FAILED', 'تعذر قراءة سجل الفواتير.');
    }
  });

  app.post('/api/agency/clients', (req, res) => {
    try {
      const body = bodyOf(req);
      const client = registerClient(ledger, {
        name: stringField(body, 'name'),
        ...(body.email ? { email: stringField(body, 'email') } : {}),
        ...(body.country ? { country: stringField(body, 'country') } : {}),
        ...(body.at ? { at: stringField(body, 'at') } : {}),
      });
      record('agency.client_register', client.id, { name: client.name }, client.email);
      res.status(201).json({ client });
    } catch (error) {
      fail(res, error, 'CLIENT_FAILED', 'تعذر تسجيل العميل.');
    }
  });

  app.post('/api/agency/projects', (req, res) => {
    try {
      const body = bodyOf(req);
      const project = registerProject(ledger, {
        clientId: stringField(body, 'clientId'),
        title: stringField(body, 'title'),
        currency: stringField(body, 'currency', 'EGP'),
        contractedAmount: numberField(body, 'contractedAmount', 0),
        planId: stringField(body, 'planId'),
        scopeRef: stringField(body, 'scopeRef'),
        contractTicketIds: stringArrayField(body, 'contractTicketIds'),
        ...(body.status ? { status: oneOf(stringField(body, 'status'), ['lead', 'scoping', 'contracted', 'in_delivery', 'delivered', 'closed'] as const, 'status') } : {}),
        ...(body.at ? { at: stringField(body, 'at') } : {}),
      });
      record('agency.project_register', project.id, {
        clientId: project.clientId,
        contractedAmount: project.contractedAmount,
      }, project.title);
      res.status(201).json({ project });
    } catch (error) {
      fail(res, error, 'PROJECT_FAILED', 'تعذر تسجيل المشروع.');
    }
  });

  app.post('/api/agency/projects/:id/advance', (req, res) => {
    try {
      const body = bodyOf(req);
      const status = oneOf(
        stringField(body, 'status'),
        ['lead', 'scoping', 'contracted', 'in_delivery', 'delivered', 'closed'] as const,
        'status',
      );
      const project = advanceProject(ledger, req.params.id, status, {
        ...(body.deliveredCommit ? { deliveredCommit: stringField(body, 'deliveredCommit') } : {}),
        ...(body.at ? { at: stringField(body, 'at') } : {}),
      });
      record('agency.project_advance', project.id, { status: project.status }, project.title);
      res.json({ project });
    } catch (error) {
      fail(res, error, 'PROJECT_FAILED', 'تعذر تحديث حالة المشروع.');
    }
  });

  app.post('/api/agency/change-requests', (req, res) => {
    try {
      const body = bodyOf(req);
      const changeRequest = raiseChangeRequest(ledger, {
        projectId: stringField(body, 'projectId'),
        title: stringField(body, 'title'),
        description: stringField(body, 'description'),
        estimatedHours: numberField(body, 'estimatedHours', 0),
        amount: numberField(body, 'amount', 0),
        ...(body.at ? { at: stringField(body, 'at') } : {}),
      });
      record('agency.change_request', changeRequest.id, {
        projectId: changeRequest.projectId,
        amount: changeRequest.amount,
      }, changeRequest.title);
      res.status(201).json({ changeRequest });
    } catch (error) {
      fail(res, error, 'CHANGE_REQUEST_FAILED', 'تعذر رفع طلب التغيير.');
    }
  });

  app.post('/api/agency/change-requests/:id/link', (req, res) => {
    try {
      const body = bodyOf(req);
      const changeRequest = linkChangeRequestTickets(
        ledger,
        req.params.id,
        stringArrayField(body, 'ticketIds'),
      );
      record('agency.change_request_link', changeRequest.id, {
        ticketIds: changeRequest.linkedTicketIds,
      }, changeRequest.title);
      res.json({ changeRequest });
    } catch (error) {
      fail(res, error, 'CHANGE_REQUEST_FAILED', 'تعذر ربط طلب التغيير بتذاكر v6.');
    }
  });

  app.post('/api/agency/change-requests/:id/decide', (req, res) => {
    try {
      const body = bodyOf(req);
      const changeRequest = decideChangeRequest(
        ledger,
        req.params.id,
        oneOf(stringField(body, 'decision'), ['accepted', 'rejected'] as const, 'decision'),
        stringField(body, 'reason'),
        body.at ? { at: stringField(body, 'at') } : {},
      );
      record('agency.change_request_decide', changeRequest.id, {
        decision: changeRequest.status,
      }, changeRequest.title);
      res.json({ changeRequest });
    } catch (error) {
      fail(res, error, 'CHANGE_REQUEST_FAILED', 'تعذر اتخاذ قرار طلب التغيير.');
    }
  });

  app.post('/api/agency/invoices', (req, res) => {
    try {
      const body = bodyOf(req);
      const invoice = createInvoice(ledger, {
        projectId: stringField(body, 'projectId'),
        lines: arrayField(body, 'lines', []),
        issueDate: stringField(body, 'issueDate'),
        dueDate: stringField(body, 'dueDate'),
        ...(body.at ? { at: stringField(body, 'at') } : {}),
      });
      record('agency.invoice_create', invoice.id, {
        number: invoice.number,
        total: invoice.total,
        currency: invoice.currency,
      }, invoice.projectId);
      res.status(201).json({ invoice });
    } catch (error) {
      fail(res, error, 'INVOICE_FAILED', 'تعذر إنشاء الفاتورة.');
    }
  });

  app.post('/api/agency/invoices/:id/status', (req, res) => {
    try {
      const body = bodyOf(req);
      const invoice = setInvoiceStatus(
        ledger,
        req.params.id,
        oneOf(
          stringField(body, 'status'),
          ['draft', 'sent', 'paid', 'disputed'] as const,
          'status',
        ),
        body.at ? { at: stringField(body, 'at') } : {},
      );
      record('agency.invoice_status', invoice.id, { status: invoice.status }, invoice.number);
      res.json({ invoice });
    } catch (error) {
      fail(res, error, 'INVOICE_FAILED', 'تعذر تحديث حالة الفاتورة.');
    }
  });

  app.get('/api/agency/invoices/export.csv', (_req, res) => {
    try {
      const csv = exportInvoicesCsv(ledger.load());
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="genesis-omega-invoices.csv"');
      res.send(csv);
    } catch (error) {
      fail(res, error, 'INVOICE_EXPORT_FAILED', 'تعذر تصدير الفواتير.');
    }
  });

  app.post('/api/agency/ip-check', (req, res) => {
    try {
      const body = bodyOf(req);
      const separation = assertClientFilesSeparation({
        clientFiles: stringArrayField(body, 'clientFiles'),
        systemTemplateFiles: stringArrayField(body, 'systemTemplateFiles'),
      });
      const license = body.license ? oneOf(stringField(body, 'license'), ['assignment', 'licence_only'] as const, 'license') : null;
      const clause = license
        ? buildIpClauseMarkdown({
            clientName: stringField(body, 'clientName'),
            projectName: stringField(body, 'projectName'),
            license,
            systemTemplateCount: separation.reservedSystemFiles.length,
          })
        : '';
      record('agency.ip_check', stringField(body, 'projectName', 'untitled'), {
        clientFiles: separation.clientFiles.length,
        reservedSystemFiles: separation.reservedSystemFiles.length,
        license: license ?? 'none',
      }, stringField(body, 'clientName'));
      res.json({ ...separation, ...(clause ? { clauseMarkdown: clause } : {}) });
    } catch (error) {
      fail(res, error, 'IP_CHECK_FAILED', 'تعذر فحص حقوق الملكية.');
    }
  });

  // ------------------------------------------------------ 4. support + CI

  app.post('/api/agency/support/tickets', (req, res) => {
    try {
      const body = bodyOf(req);
      const ticket = openSupportTicket({
        ticketNumber: nextTicketNumber(),
        projectId: stringField(body, 'projectId'),
        releasedVersion: stringField(body, 'releasedVersion'),
        deliveredCommit: stringField(body, 'deliveredCommit'),
        severity: oneOf(stringField(body, 'severity'), ['sev1', 'sev2', 'sev3', 'sev4'] as const, 'severity') as SupportSeverity,
        description: stringField(body, 'description'),
        ...(body.openedAt ? { openedAt: stringField(body, 'openedAt') } : {}),
      });
      supportStore.append(ticket);
      record('agency.support_open', ticket.id, {
        severity: ticket.severity,
        projectId: ticket.projectId,
        deliveredCommit: ticket.deliveredCommit,
      }, ticket.description.slice(0, 120));
      res.status(201).json({ ticket });
    } catch (error) {
      fail(res, error, 'SUPPORT_FAILED', 'تعذر فتح تذكرة الدعم.');
    }
  });

  app.get('/api/agency/support/tickets', (req, res) => {
    try {
      const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : '';
      const commit = typeof req.query.commit === 'string' ? req.query.commit : '';
      const now = typeof req.query.now === 'string' ? req.query.now : new Date().toISOString();
      let list = supportStore.load();
      if (projectId) list = list.filter((ticket) => ticket.projectId === projectId);
      if (commit) list = ticketsForCommit(list, commit);
      res.json({ tickets: list, markdown: supportDeskToMarkdown(list, now) });
    } catch (error) {
      fail(res, error, 'SUPPORT_FAILED', 'تعذر قراءة تذاكر الدعم.');
    }
  });

  app.post('/api/agency/support/tickets/:id/transition', (req, res) => {
    try {
      const body = bodyOf(req);
      const existing = supportStore.load().find((ticket) => ticket.id === req.params.id);
      if (!existing) {
        throw new AgencyRouteError(404, 'NOT_FOUND', `support ticket ${req.params.id} not found`);
      }
      const updated = transitionSupportTicket(
        existing,
        oneOf(
          stringField(body, 'status'),
          ['open', 'investigating', 'fixed', 'verified', 'closed', 'rejected'] as const,
          'status',
        ) as SupportStatus,
        {
          note: stringField(body, 'note'),
          ...(body.resolution ? { resolution: stringField(body, 'resolution') } : {}),
          ...(body.at ? { at: stringField(body, 'at') } : {}),
        },
      );
      supportStore.put(updated);
      record('agency.support_transition', updated.id, {
        from: existing.status,
        to: updated.status,
      }, stringField(body, 'note').slice(0, 120));
      res.json({ ticket: updated });
    } catch (error) {
      fail(res, error, 'SUPPORT_FAILED', 'تعذر تحديث حالة تذكرة الدعم.');
    }
  });

  app.post('/api/agency/ci-closure', (req, res) => {
    try {
      const body = bodyOf(req);
      const suppliedHistory = stringArrayField(body, 'commitHistory');
      const commitHistory = suppliedHistory.length > 0 ? suppliedHistory : readCommitHistory(root);
      const runs = parseRuns(body.runs);
      const threatModelDoc =
        typeof body.threatModelDoc === 'string' && body.threatModelDoc.length > 0
          ? body.threatModelDoc
          : readThreatModel(root);
      const report: CiClosureReport = evaluateCiClosure({
        commitHistory,
        runs,
        threatModelDoc,
        ...(body.baselineCommit ? { baselineCommit: stringField(body, 'baselineCommit') } : {}),
      });
      record('agency.ci_closure', report.baselineCommit, {
        closed: report.closed,
        blockers: report.blockers.length,
        runs: runs.length,
      }, `history=${commitHistory.length}`);
      res.json({ report, markdown: ciClosureToMarkdown(report) });
    } catch (error) {
      fail(res, error, 'CI_CLOSURE_FAILED', 'تعذر تقييم إغلاق خط CI.');
    }
  });
}
