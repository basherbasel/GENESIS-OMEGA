/**
 * Intake & Proposal Engine — commercial layer 1 of 4 (CRM / Intake / Scoping).
 *
 * Turns a raw client brief into four bounded, exportable artefacts:
 *   1. a Scope document (in-scope vs out-of-scope vs assumptions),
 *   2. a v6-ready micro-ticket plan with explicit file/size ceilings,
 *   3. a bilingual technical & commercial proposal draft (pricing + payment terms),
 *   4. a phased delivery schedule (milestones with weeks and amounts).
 *
 * Invariants:
 *   - `src/lib/ai_pipeline.ts` is never imported or modified: this layer only
 *     orchestrates the existing deterministic commercial engines.
 *   - Fail-closed: empty, undersized or behaviourally contradictory requests are
 *     rejected with a typed `IntakeError` before anything is produced.
 *   - Deterministic: identical inputs yield identical scope, plan, pricing and
 *     schedule (only `createdAt` carries wall-clock time).
 */

import crypto from 'node:crypto';

import { CommercialSecurityError } from '../commercial/blueprint_factory';
import { decomposeCommercialMission } from '../commercial/decomposer';
import type { CommercialMissionPlan } from '../commercial/decomposer';
import {
  COMMERCIAL_CURRENCIES,
  COMMERCIAL_URGENCIES,
  CommercialProposalError,
  generateCommercialProposal,
} from '../commercial/proposal_engine';
import type { CommercialCurrency, CommercialProposal, CommercialUrgency } from '../commercial/proposal_engine';
import { isSafeRelativePath } from '../security';

export const INTAKE_CONTRACT = 'genesis-omega/intake/v1';

export type IntakeErrorCode =
  | 'EMPTY_REQUEST'
  | 'CONTRADICTORY_REQUEST'
  | 'INVALID_INPUT'
  | 'UNKNOWN_BLUEPRINT'
  | 'PLAN_OUT_OF_BOUNDS';

export class IntakeError extends Error {
  readonly code: IntakeErrorCode;
  constructor(code: IntakeErrorCode, message: string) {
    super(message);
    this.name = 'IntakeError';
    this.code = code;
  }
}

/** Minimum usable brief: shorter text cannot be scoped without guessing. */
export const MIN_BRIEF_CHARS = 40;
/** Hard ceiling mirrored from `commercial/decomposer.ts` (v6 prompt budget). */
export const MAX_BRIEF_CHARS = 12_000;

/** Explicit ceilings a v6 ticket must respect to stay inside the memory guard. */
export interface V6TicketBounds {
  maxFilesPerTicket: number;
  maxPromptChars: number;
  maxTickets: number;
  maxTicketFileBytes: number;
}

export const V6_TICKET_BOUNDS: V6TicketBounds = {
  maxFilesPerTicket: 3,
  maxPromptChars: 6_000,
  maxTickets: 64,
  maxTicketFileBytes: 120_000,
};

export interface IntakeRequest {
  clientName: string;
  projectTitle: string;
  rawBrief: string;
  blueprintId: string;
  currency: CommercialCurrency;
  urgency: CommercialUrgency;
  /** ISO `YYYY-MM-DD`; defaults to today (UTC). */
  startDate?: string;
  /** ISO `YYYY-MM-DD`; optional commercial deadline. */
  deliveryDeadline?: string;
  /** Optional commercial ceiling in `currency`; must cover the estimate. */
  budgetCap?: number;
  /** Client-declared additions; must never collide with `outOfScope`. */
  inScope?: string[];
  /** Client-declared exclusions; must never collide with `inScope`. */
  outOfScope?: string[];
}

export interface ScopeItem {
  id: string;
  labelAr: string;
  labelEn: string;
  source: 'requirement' | 'deliverable' | 'exclusion' | 'assumption';
}

export interface ScopeDocument {
  schema: 'genesis-omega/intake-scope/v1';
  id: string;
  clientName: string;
  projectTitle: string;
  blueprintId: string;
  inScope: ScopeItem[];
  outOfScope: ScopeItem[];
  assumptionsAr: string[];
  assumptionsEn: string[];
  acceptanceCriteriaAr: string[];
  acceptanceCriteriaEn: string[];
  riskFactors: string[];
}

export interface ScheduledMilestone {
  id: string;
  nameAr: string;
  nameEn: string;
  pct: number;
  amount: number;
  currency: CommercialCurrency;
  startWeek: number;
  endWeek: number;
}

export interface DeliverySchedule {
  startDate: string;
  endDate: string;
  totalWeeks: number;
  weeklyThroughputHours: number;
  milestones: ScheduledMilestone[];
}

export interface V6ReadyPlan {
  plan: CommercialMissionPlan;
  bounds: V6TicketBounds;
  totalPromptChars: number;
  /** Sum of every prompt payload in bytes (UTF-8), the real memory pressure. */
  totalPromptBytes: number;
}

export interface IntakeResult {
  contract: typeof INTAKE_CONTRACT;
  id: string;
  createdAt: string;
  clientName: string;
  projectTitle: string;
  blueprintId: string;
  currency: CommercialCurrency;
  urgency: CommercialUrgency;
  scope: ScopeDocument;
  plan: V6ReadyPlan;
  proposal: CommercialProposal;
  schedule: DeliverySchedule;
}

/* --------------------------------- helpers -------------------------------- */

function bounded(value: unknown, max: number): string {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);
}

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

function toUtcDay(value: string): number {
  return Math.floor(Date.parse(`${value}T00:00:00Z`) / 86_400_000);
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function sha16(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex').slice(0, 16);
}

/* --------------------------- contradiction rules --------------------------- */

interface ContradictionRule {
  id: string;
  labelAr: string;
  labelEn: string;
  left: RegExp;
  right: RegExp;
}

/**
 * Both sides must be present before a request is declared contradictory, so an
 * ordinary brief that merely mentions one side never triggers a false reject.
 */
const CONTRADICTION_RULES: ContradictionRule[] = [
  {
    id: 'OFFLINE_VS_CLOUD_ONLY',
    labelAr: 'يطلب العمل دون اتصال ويطلب في نفس الوقت اتصالاً سحابياً دائماً',
    labelEn: 'Requires offline operation while also requiring a constant cloud connection',
    left: /\boffline\b|دون\s+اتصال|بدون\s+اتصال|بلا\s+انترنت/i,
    right: /cloud[- ]only|online only|internet[- ]only|requires?\s+(a\s+)?(constant|permanent|always[- ]on)\s+internet|سحابي\s+فقط|سحابية\s+فقط|يطلب\s+انترنت\s+دائماً/i,
  },
  {
    id: 'ON_PREM_VS_SAAS_ONLY',
    labelAr: 'يطلب تشغيلاً محلياً كاملاً ويطلب في نفس الوقت منتجاً مستضافاً حصرياً',
    labelEn: 'Requires fully on-premise running while also requiring a hosted-only product',
    left: /on[- ]prem(ises)?|خادم\s+محلي|تشغيل\s+محلي|استضافة\s+محلية/i,
    right: /\bsaas[- ]only|hosted\s+only|cloud[- ]only|سحابية\s+فقط|مضافة\s+فقط/i,
  },
  {
    id: 'OPEN_SOURCE_ONLY_VS_PROPRIETARY',
    labelAr: 'يطلب رخصة مفتوحة المصدر حصرياً ويطلب في نفس الوقت ملكية مغلقة',
    labelEn: 'Requests an open-source-only licence while also requesting closed proprietary ownership',
    left: /open[- ]source\s+only|مفتوح\s+المصدر\s+فقط/i,
    right: /proprietary|closed[- ]source|مغلق\s+المصدر|ملكية\s+خاصة/i,
  },
];

/* ------------------------------ scope rules ------------------------------- */

interface ExclusionRule {
  id: string;
  labelAr: string;
  labelEn: string;
  /** Excluded unless the brief signals this capability. */
  unlessSignal: RegExp;
}

const DEFAULT_EXCLUSIONS: ExclusionRule[] = [
  {
    id: 'HARDWARE_FIRMWARE',
    labelAr: 'تصميم العتاد وبرامج MCU/FPGA الفعلية واختبارها على أجهزة حقيقية',
    labelEn: 'Hardware design and real MCU/FPGA firmware bring-up on physical devices',
    unlessSignal: /\bfirmware\b|\bmcu\b|\bhal\b|\bembedded\b|برنامج\s+ثابت|عتاد/i,
  },
  {
    id: 'NATIVE_MOBILE_APPS',
    labelAr: 'تطبيقات جوال أصلية (iOS/Android) ونشرها على المتاجر',
    labelEn: 'Native iOS/Android apps and their store publication',
    unlessSignal: /\bios\b|\bandroid\b|تطبيق\s+جوال|متجر\s+التطبيقات/i,
  },
  {
    id: 'THIRD_PARTY_SAAS',
    labelAr: 'اشتراكات وحسابات خدمات سحابية طرف ثالث وتكاليفها',
    labelEn: 'Third-party SaaS accounts, subscriptions and their costs',
    unlessSignal: /\bstripe\b|\btwilio\b|\bsendgrid\b|\baws\b|\bgcp\b|\bazure\b/i,
  },
  {
    id: 'LIVE_DATA_MIGRATION',
    labelAr: 'ترحيل بيانات الإنتاج الحية من أنظمة العميل القائمة',
    labelEn: 'Live production data migration from the client’s existing systems',
    unlessSignal: /\bmigrat(e|ion)\s+(live\s+)?data|ترحيل\s+بيانات\s+الإنتاج/i,
  },
  {
    id: 'POST_DELIVERY_SUPPORT_BEYOND_SLA',
    labelAr: 'دعم وصيانة بعد التسليم خارج نافذة SLA المتفق عليها في عقد الفوترة',
    labelEn: 'Support and maintenance beyond the SLA window agreed in the billing contract',
    unlessSignal: /\b24\/7\b|\bsla\b|دعم\s+مستمر/i,
  },
];

const ASSUMPTIONS_AR = [
  'التنفيذ على بنية GENESIS-OMEGA المحلية: استنتاج محلي أولاً وفشل مغلق بلا بدائل سحابية.',
  'كل مرحلة تمرّ باختبارات نظام تشغيل فعلية قبل الانتقال للمرحلة التالية.',
  'ملفات العميل تُسلَّم منفصلة عن قوالب النظام، والملكية تُثبَّت في عقد الفوترة.',
  'أي تعديل خارج النطاق يُدار كطلب تغيير منفصل قبل التنفيذ.',
];
const ASSUMPTIONS_EN = [
  'Built on the local GENESIS-OMEGA foundation: local-first inference with fail-closed policy and no cloud fallback.',
  'Every phase passes real operating-system tests before the next phase starts.',
  'Client files are delivered separately from system templates; ownership is fixed in the billing contract.',
  'Any out-of-scope change is handled as a separate change request before execution.',
];

/* ----------------------------- intake pipeline ---------------------------- */

function validateRequestShape(raw: IntakeRequest): IntakeRequest {
  if (raw == null || typeof raw !== 'object') {
    throw new IntakeError('EMPTY_REQUEST', 'intake request must be an object');
  }
  const clientName = bounded(raw.clientName, 120);
  const projectTitle = bounded(raw.projectTitle, 160);
  const rawBrief = bounded(raw.rawBrief, MAX_BRIEF_CHARS);

  if (!clientName) throw new IntakeError('EMPTY_REQUEST', 'clientName is required');
  if (!projectTitle) throw new IntakeError('EMPTY_REQUEST', 'projectTitle is required');
  if (!rawBrief || rawBrief.length < MIN_BRIEF_CHARS) {
    throw new IntakeError(
      'EMPTY_REQUEST',
      `rawBrief must contain at least ${MIN_BRIEF_CHARS} characters (got ${rawBrief.length})`,
    );
  }
  if (rawBrief.length > MAX_BRIEF_CHARS) {
    throw new IntakeError('INVALID_INPUT', `rawBrief exceeds ${MAX_BRIEF_CHARS} characters`);
  }

  const inScope = (raw.inScope ?? []).map((item) => bounded(item, 200)).filter(Boolean);
  const outOfScope = (raw.outOfScope ?? []).map((item) => bounded(item, 200)).filter(Boolean);
  if (inScope.length > 50 || outOfScope.length > 50) {
    throw new IntakeError('INVALID_INPUT', 'inScope/outOfScope are limited to 50 items each');
  }

  const startDate = raw.startDate ? bounded(raw.startDate, 10) : todayIsoDate();
  const deliveryDeadline = raw.deliveryDeadline ? bounded(raw.deliveryDeadline, 10) : '';
  if (!isIsoDate(startDate)) throw new IntakeError('INVALID_INPUT', `invalid startDate: ${startDate}`);
  if (deliveryDeadline && !isIsoDate(deliveryDeadline)) {
    throw new IntakeError('INVALID_INPUT', `invalid deliveryDeadline: ${deliveryDeadline}`);
  }
  if (deliveryDeadline && toUtcDay(deliveryDeadline) < toUtcDay(startDate)) {
    throw new IntakeError(
      'CONTRADICTORY_REQUEST',
      `deliveryDeadline ${deliveryDeadline} precedes startDate ${startDate}`,
    );
  }

  if (raw.budgetCap != null) {
    if (typeof raw.budgetCap !== 'number' || !Number.isFinite(raw.budgetCap) || raw.budgetCap <= 0) {
      throw new IntakeError('INVALID_INPUT', 'budgetCap must be a positive finite number');
    }
  }

  const seenIn = new Set(inScope.map(normalizeKey));
  const seenOut = new Set(outOfScope.map(normalizeKey));
  for (const key of seenIn) {
    if (key && seenOut.has(key)) {
      throw new IntakeError('CONTRADICTORY_REQUEST', `scope item is both included and excluded: ${key}`);
    }
  }

  return {
    ...raw,
    clientName,
    projectTitle,
    rawBrief,
    startDate,
    deliveryDeadline,
    inScope,
    outOfScope,
  };
}

function detectContradictions(request: IntakeRequest): void {
  const haystack = `${request.projectTitle}\n${request.rawBrief}`;
  for (const rule of CONTRADICTION_RULES) {
    if (rule.left.test(haystack) && rule.right.test(haystack)) {
      throw new IntakeError('CONTRADICTORY_REQUEST', `${rule.id}: ${rule.labelEn}`);
    }
  }
}

function buildScope(request: IntakeRequest, proposal: CommercialProposal): ScopeDocument {
  const scopeId = `scope-${sha16(`${request.clientName}\u0000${request.projectTitle}\u0000${request.rawBrief}`)}`;

  const inScope: ScopeItem[] = [];
  proposal.analysis.signals.forEach((signal, index) => {
    inScope.push({
      id: `IN-REQ-${index + 1}`,
      labelAr: `${signal.labelAr} — ${signal.evidence.join('، ')}`,
      labelEn: `${signal.labelEn} — evidence: ${signal.evidence.join(', ')}`,
      source: 'requirement',
    });
  });
  proposal.analysis.deliverablesEn.forEach((deliverable, index) => {
    inScope.push({
      id: `IN-DEL-${index + 1}`,
      labelAr: proposal.analysis.deliverablesAr[index] ?? deliverable,
      labelEn: deliverable,
      source: 'deliverable',
    });
  });
  request.inScope!.forEach((item, index) => {
    inScope.push({
      id: `IN-CLI-${index + 1}`,
      labelAr: item,
      labelEn: item,
      source: 'assumption',
    });
  });

  const outOfScope: ScopeItem[] = [];
  let exclusionIndex = 0;
  for (const rule of DEFAULT_EXCLUSIONS) {
    if (rule.unlessSignal.test(request.rawBrief)) continue;
    exclusionIndex += 1;
    outOfScope.push({
      id: `OUT-${exclusionIndex}`,
      labelAr: rule.labelAr,
      labelEn: rule.labelEn,
      source: 'exclusion',
    });
  }
  request.outOfScope!.forEach((item) => {
    exclusionIndex += 1;
    outOfScope.push({
      id: `OUT-${exclusionIndex}`,
      labelAr: item,
      labelEn: item,
      source: 'exclusion',
    });
  });

  const acceptanceCriteriaAr = [
    'كل تذكرة تُسلَّم ضمن الملفات المحددة لها فقط وبلا TODO أو بديلات.',
    'اختبارات النظام الفعلي تنجح قبل قبول أي مرحلة.',
    'فحص الأسرار يعطي صفر نتائج قبل التسليم.',
    'حزمة التسليم تحمل تقرير اختبارات وخطة تراجع معتمدة يدوياً.',
  ];
  const acceptanceCriteriaEn = [
    'Every ticket ships only its assigned files with no TODOs or placeholders.',
    'Real operating-system tests pass before any phase is accepted.',
    'The secret scan reports zero findings before delivery.',
    'The release pack carries a test report and a rollback plan approved by a human.',
  ];

  return {
    schema: 'genesis-omega/intake-scope/v1',
    id: scopeId,
    clientName: request.clientName,
    projectTitle: request.projectTitle,
    blueprintId: proposal.blueprintId,
    inScope,
    outOfScope,
    assumptionsAr: ASSUMPTIONS_AR,
    assumptionsEn: ASSUMPTIONS_EN,
    acceptanceCriteriaAr,
    acceptanceCriteriaEn,
    riskFactors: proposal.analysis.riskFactors,
  };
}

/**
 * Re-validates the decomposed plan against the v6 pipeline ceilings. The
 * decomposer is trusted to be deterministic but never trusted to stay bounded.
 */
function assertV6ReadyPlan(plan: CommercialMissionPlan): V6ReadyPlan {
  const bounds = V6_TICKET_BOUNDS;
  if (plan.tickets.length === 0) {
    throw new IntakeError('PLAN_OUT_OF_BOUNDS', 'plan contains no tickets');
  }
  if (plan.tickets.length > bounds.maxTickets) {
    throw new IntakeError(
      'PLAN_OUT_OF_BOUNDS',
      `plan has ${plan.tickets.length} tickets (max ${bounds.maxTickets})`,
    );
  }

  const seenIds = new Set<string>();
  let totalPromptChars = 0;
  let totalPromptBytes = 0;

  for (const ticket of plan.tickets) {
    if (seenIds.has(ticket.id)) {
      throw new IntakeError('PLAN_OUT_OF_BOUNDS', `duplicate ticket id: ${ticket.id}`);
    }
    seenIds.add(ticket.id);

    if (ticket.files.length < 1 || ticket.files.length > bounds.maxFilesPerTicket) {
      throw new IntakeError(
        'PLAN_OUT_OF_BOUNDS',
        `ticket ${ticket.id} owns ${ticket.files.length} files (1..${bounds.maxFilesPerTicket})`,
      );
    }
    for (const file of ticket.files) {
      if (isSafeRelativePath(file) == null) {
        throw new IntakeError('PLAN_OUT_OF_BOUNDS', `ticket ${ticket.id} owns an unsafe path: ${file}`);
      }
    }
    if (ticket.prompt.length > bounds.maxPromptChars) {
      throw new IntakeError(
        'PLAN_OUT_OF_BOUNDS',
        `ticket ${ticket.id} prompt is ${ticket.prompt.length} chars (max ${bounds.maxPromptChars})`,
      );
    }
    totalPromptChars += ticket.prompt.length;
    totalPromptBytes += Buffer.byteLength(ticket.prompt, 'utf8');
  }

  // Dependency edges must only point backwards: no self-deps, no forward edges.
  const order = new Map(plan.tickets.map((ticket, index) => [ticket.id, index]));
  for (const ticket of plan.tickets) {
    for (const dependency of ticket.dependsOn) {
      const at = order.get(dependency);
      if (at == null || at >= order.get(ticket.id)!) {
        throw new IntakeError('PLAN_OUT_OF_BOUNDS', `ticket ${ticket.id} depends on ${dependency} out of order`);
      }
    }
  }

  return { plan, bounds, totalPromptChars, totalPromptBytes };
}

function buildSchedule(request: IntakeRequest, proposal: CommercialProposal): DeliverySchedule {
  const weeklyThroughputHours = 30;
  const baseWeeks = Math.max(4, Math.ceil(proposal.analysis.engineeringHours / weeklyThroughputHours));
  const urgencyFactor = proposal.pricing.urgencyMultiplier;
  const totalWeeks = Math.max(2, Math.ceil(baseWeeks / urgencyFactor));

  const milestones: ScheduledMilestone[] = [];
  let weekCursor = 0;
  let allocatedAmount = 0;
  proposal.milestones.forEach((milestone, index) => {
    const isLast = index === proposal.milestones.length - 1;
    const startWeek = weekCursor + 1;
    const span = isLast
      ? Math.max(1, totalWeeks - weekCursor)
      : Math.max(1, Math.round((totalWeeks * milestone.pct) / 100));
    const endWeek = isLast ? totalWeeks : Math.min(totalWeeks, startWeek + span - 1);
    weekCursor = endWeek;
    const amount = isLast ? proposal.pricing.total - allocatedAmount : Math.round((proposal.pricing.total * milestone.pct) / 100);
    allocatedAmount += amount;
    milestones.push({
      id: milestone.id,
      nameAr: milestone.nameAr,
      nameEn: milestone.nameEn,
      pct: milestone.pct,
      amount,
      currency: request.currency,
      startWeek,
      endWeek,
    });
  });

  const endDate = new Date(Date.parse(`${request.startDate}T00:00:00Z`) + totalWeeks * 7 * 86_400_000)
    .toISOString()
    .slice(0, 10);

  return { startDate: request.startDate!, endDate, totalWeeks, weeklyThroughputHours, milestones };
}

function assertFeasible(request: IntakeRequest, schedule: DeliverySchedule, proposal: CommercialProposal): void {
  if (request.deliveryDeadline) {
    const availableWeeks = Math.max(0, (toUtcDay(request.deliveryDeadline) - toUtcDay(request.startDate!)) / 7);
    if (availableWeeks < schedule.totalWeeks) {
      throw new IntakeError(
        'CONTRADICTORY_REQUEST',
        `deadline ${request.deliveryDeadline} allows ${Math.floor(availableWeeks)} weeks but the estimate needs ${schedule.totalWeeks}`,
      );
    }
  }
  if (request.budgetCap != null && request.budgetCap < proposal.pricing.total) {
    throw new IntakeError(
      'CONTRADICTORY_REQUEST',
      `budgetCap ${request.budgetCap} is below the estimated total ${proposal.pricing.total} ${proposal.currency}`,
    );
  }
}

/**
 * Runs the full intake pipeline. Any rejection throws `IntakeError`; nothing
 * partial is ever returned.
 */
export function runIntake(request: IntakeRequest): IntakeResult {
  const shaped = validateRequestShape(request);
  detectContradictions(shaped);

  let proposal: CommercialProposal;
  try {
    proposal = generateCommercialProposal({
      clientName: shaped.clientName,
      projectTitle: shaped.projectTitle,
      rawBrief: shaped.rawBrief,
      blueprintId: shaped.blueprintId,
      currency: shaped.currency,
      urgency: shaped.urgency,
    });
  } catch (error) {
    if (error instanceof CommercialSecurityError && error.code === 'UNKNOWN_BLUEPRINT') {
      throw new IntakeError('UNKNOWN_BLUEPRINT', error.message);
    }
    if (error instanceof CommercialProposalError) {
      throw new IntakeError('INVALID_INPUT', error.message);
    }
    throw error;
  }

  const schedule = buildSchedule(shaped, proposal);
  assertFeasible(shaped, schedule, proposal);

  const plan = decomposeCommercialMission({
    brief: shaped.rawBrief,
    blueprintId: proposal.blueprintId,
    targetLang: 'ar',
  });
  const v6Plan = assertV6ReadyPlan(plan);
  const scope = buildScope(shaped, proposal);

  return {
    contract: INTAKE_CONTRACT,
    id: `intake-${sha16(`${proposal.id}\u0000${plan.id}`)}`,
    createdAt: new Date().toISOString(),
    clientName: shaped.clientName,
    projectTitle: shaped.projectTitle,
    blueprintId: proposal.blueprintId,
    currency: shaped.currency,
    urgency: shaped.urgency,
    scope,
    plan: v6Plan,
    proposal,
    schedule,
  };
}

/* --------------------------- stored-record parse --------------------------- */

/**
 * Fail-closed validator for an intake record read back from disk
 * (`agency_store`).
 *
 * An `IntakeResult` is almost entirely *derived*: the scope document, the
 * commercial proposal, the delivery schedule and the v6 ticket plan are all
 * functions of the recorded inputs — client, title, blueprint, currency,
 * urgency, the brief itself and the start date. (`budgetCap` and
 * `deliveryDeadline` only ever *reject* a request in `assertFeasible`; they can
 * never change a produced value, so they are deliberately not re-supplied.)
 *
 * Instead of re-checking dozens of derived numbers one by one, the parser
 * rebuilds the original `IntakeRequest`, runs the real pipeline again and
 * requires the fresh result to be identical to the stored one — ignoring only
 * the three wall-clock stamps (`createdAt`, `proposal.generatedAt`,
 * `plan.plan.createdAt`) which cannot be re-derived, and re-stamping those
 * same values inside the proposal markdown where `generatedAt` is embedded in
 * the date line.
 *
 * Consequences, all deliberate:
 *   - a tampered price, milestone, week count, scope line or ticket no longer
 *     reproduces from the recorded inputs and is rejected;
 *   - nothing is defaulted or inferred: if the pipeline cannot reproduce the
 *     record, the store reports `INVALID_INPUT` rather than return data the
 *     engine would not produce;
 *   - client-declared scope lines are recovered as inputs (in-scope lines are
 *     the ones `buildScope` id-prefixed `IN-CLI-*`; out-of-scope lines are the
 *     only ones whose Arabic and English labels are identical, since the
 *     generated defaults are bilingual), so they survive re-derivation;
 *   - the record is tied to the current engine: changing proposal wording,
 *     exclusion rules or the fixed assumptions in code invalidates previously
 *     stored records instead of silently serving stale derivations.
 */

const NON_DETERMINISTIC_KEYS = new Set(['createdAt', 'generatedAt']);
const ISO_UTC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

function storedObject(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new IntakeError('INVALID_INPUT', `stored intake result is invalid: ${field} must be an object`);
  }
  return value as Record<string, unknown>;
}

function storedList(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new IntakeError('INVALID_INPUT', `stored intake result is invalid: ${field} must be a list`);
  }
  return value;
}

function storedString(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new IntakeError('INVALID_INPUT', `stored intake result is invalid: ${field} must be a non-empty string`);
  }
  if (value.length > max) {
    throw new IntakeError('INVALID_INPUT', `stored intake result is invalid: ${field} exceeds ${max} characters`);
  }
  return value;
}

function storedOneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new IntakeError(
      'INVALID_INPUT',
      `stored intake result is invalid: ${field} must be one of ${allowed.join(', ')} (got ${String(value)})`,
    );
  }
  return value as T;
}

function storedStamp(value: unknown, field: string): string {
  const text = storedString(value, field, 40);
  if (!ISO_UTC_TIMESTAMP.test(text) || Number.isNaN(Date.parse(text))) {
    throw new IntakeError('INVALID_INPUT', `stored intake result is invalid: ${field} must be an ISO-8601 UTC timestamp`);
  }
  return text;
}

/** Fields compared between the stored record and a fresh derivation. */
function comparableKeys(value: Record<string, unknown>): string[] {
  return Object.keys(value).filter((key) => !NON_DETERMINISTIC_KEYS.has(key) && value[key] !== undefined);
}

function describeStored(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (value === undefined) return 'undefined';
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/** Path of the first field where the stored record and the derivation differ. */
function firstDifference(stored: unknown, derived: unknown, path: string): string | null {
  if (stored === derived) return null;
  if (stored === null || derived === null || typeof stored !== 'object' || typeof derived !== 'object') {
    return `${path}: stored ${describeStored(stored)} but the pipeline produced ${describeStored(derived)}`;
  }
  if (Array.isArray(stored) !== Array.isArray(derived)) {
    return `${path}: stored shape differs from the pipeline output`;
  }
  if (Array.isArray(stored) && Array.isArray(derived)) {
    if (stored.length !== derived.length) {
      return `${path}: stored ${stored.length} item(s) but the pipeline produced ${derived.length}`;
    }
    for (let index = 0; index < stored.length; index += 1) {
      const diff = firstDifference(stored[index], derived[index], `${path}[${index}]`);
      if (diff) return diff;
    }
    return null;
  }
  const storedRecord = stored as Record<string, unknown>;
  const derivedRecord = derived as Record<string, unknown>;
  const storedKeys = comparableKeys(storedRecord);
  const derivedKeys = comparableKeys(derivedRecord);
  for (const key of storedKeys) {
    if (!derivedKeys.includes(key)) return `${path}.${key}: stored field is not produced by the pipeline`;
  }
  for (const key of derivedKeys) {
    if (!storedKeys.includes(key)) return `${path}.${key}: stored record does not carry this field`;
  }
  for (const key of storedKeys) {
    const diff = firstDifference(storedRecord[key], derivedRecord[key], `${path}.${key}`);
    if (diff) return diff;
  }
  return null;
}

export function parseIntakeResult(raw: unknown): IntakeResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new IntakeError('INVALID_INPUT', 'stored intake result is invalid: record must be an object');
  }
  const record = raw as Record<string, unknown>;
  if (record.contract !== INTAKE_CONTRACT) {
    throw new IntakeError('INVALID_INPUT', `stored intake result is invalid: contract must be ${INTAKE_CONTRACT}`);
  }

  // Wall-clock stamps: validated, carried over, never re-derived.
  const createdAt = storedStamp(record.createdAt, 'createdAt');
  const storedProposal = storedObject(record.proposal, 'proposal');
  const generatedAt = storedStamp(storedProposal.generatedAt, 'proposal.generatedAt');
  const storedPlan = storedObject(record.plan, 'plan');
  const mission = storedObject(storedPlan.plan, 'plan.plan');
  const planCreatedAt = storedStamp(mission.createdAt, 'plan.plan.createdAt');

  // The recorded inputs of the pipeline.
  const clientName = storedString(record.clientName, 'clientName', 120);
  const projectTitle = storedString(record.projectTitle, 'projectTitle', 160);
  const blueprintId = storedString(record.blueprintId, 'blueprintId', 80);
  const currency = storedOneOf(record.currency, COMMERCIAL_CURRENCIES, 'currency');
  const urgency = storedOneOf(record.urgency, COMMERCIAL_URGENCIES, 'urgency');
  const rawBrief = storedString(mission.brief, 'plan.plan.brief', MAX_BRIEF_CHARS);

  const storedScope = storedObject(record.scope, 'scope');
  const storedSchedule = storedObject(record.schedule, 'schedule');
  const startDate = storedString(storedSchedule.startDate, 'schedule.startDate', 10);

  const inScope: string[] = [];
  for (const item of storedList(storedScope.inScope, 'scope.inScope')) {
    const entry = storedObject(item, 'scope.inScope entry');
    if (typeof entry.id === 'string' && entry.id.startsWith('IN-CLI-')) {
      inScope.push(storedString(entry.labelAr, 'scope.inScope label', 200));
    }
  }
  const outOfScope: string[] = [];
  for (const item of storedList(storedScope.outOfScope, 'scope.outOfScope')) {
    const entry = storedObject(item, 'scope.outOfScope entry');
    const labelAr = storedString(entry.labelAr, 'scope.outOfScope labelAr', 200);
    const labelEn = storedString(entry.labelEn, 'scope.outOfScope labelEn', 200);
    if (labelAr === labelEn) outOfScope.push(labelAr);
  }

  let derived: IntakeResult;
  try {
    derived = runIntake({
      clientName,
      projectTitle,
      rawBrief,
      blueprintId,
      currency,
      urgency,
      startDate,
      inScope,
      outOfScope,
    });
  } catch (error) {
    throw new IntakeError(
      'INVALID_INPUT',
      `stored intake result is invalid: its recorded inputs no longer reproduce it (${
        error instanceof Error ? error.message : String(error)
      })`,
    );
  }

  // Carry the recorded wall-clock stamps onto the fresh derivation: a read
  // must never rewrite when the intake actually happened. The proposal
  // markdown embeds `generatedAt` in its date line, so that text is re-stamped
  // too — every other character of those strings still has to match, which is
  // what makes an edited price or date line fail closed below.
  const stamp = (text: string): string => text.split(derived.proposal.generatedAt).join(generatedAt);
  const expected: IntakeResult = {
    ...derived,
    createdAt,
    proposal: {
      ...derived.proposal,
      generatedAt,
      markdownAr: stamp(derived.proposal.markdownAr),
      markdownEn: stamp(derived.proposal.markdownEn),
      markdown: stamp(derived.proposal.markdown),
    },
    plan: { ...derived.plan, plan: { ...derived.plan.plan, createdAt: planCreatedAt } },
  };

  const drift = firstDifference(record, expected, 'record');
  if (drift) {
    throw new IntakeError('INVALID_INPUT', `stored intake result is invalid: ${drift}`);
  }
  return expected;
}

/* ------------------------------- exporters -------------------------------- */

/** Structured JSON artefact, ready to persist or hand to the client. */
export function intakeToJson(result: IntakeResult): string {
  return `${JSON.stringify(result, null, 2)}\n`;
}

/** Human-readable bilingual brief covering scope, tickets, schedule and price. */
export function intakeToMarkdown(result: IntakeResult): string {
  const { scope, plan, proposal, schedule } = result;
  const ticketRows = plan.plan.tickets.map((ticket) => {
    const safeFiles = ticket.files.join(', ');
    return `| ${ticket.id} | ${ticket.phase} | ${ticket.files.length} | ${ticket.prompt.length} | ${safeFiles} |`;
  });
  const scheduleRows = schedule.milestones.map(
    (milestone) =>
      `| ${milestone.id} | ${milestone.nameEn} | ${milestone.pct}% | W${milestone.startWeek}-W${milestone.endWeek} | ${milestone.amount} ${milestone.currency} |`,
  );

  return [
    `# Intake & Scope — ${result.projectTitle}`,
    '',
    `**Client:** ${result.clientName} · **ID:** ${result.id} · **Created:** ${result.createdAt}`,
    `**Blueprint:** ${proposal.blueprintTitleEn} (\`${result.blueprintId}\`) · **Urgency:** ${result.urgency}`,
    `**Scope document:** \`${scope.id}\` · **Plan:** \`${plan.plan.id}\` · **Proposal:** \`${proposal.id}\``,
    '',
    '## 1. In Scope',
    ...scope.inScope.map((item) => `- **${item.id}** ${item.labelEn}`),
    '',
    '## 2. Out of Scope (excluded from the contract)',
    ...scope.outOfScope.map((item) => `- **${item.id}** ${item.labelEn}`),
    '',
    '## 3. Assumptions',
    ...scope.assumptionsEn.map((item) => `- ${item}`),
    '',
    '## 4. Acceptance Criteria',
    ...scope.acceptanceCriteriaEn.map((item) => `- ${item}`),
    '',
    '## 5. v6 Ticket Breakdown (bounded)',
    `Ceilings: ≤${plan.bounds.maxFilesPerTicket} files/ticket · ≤${plan.bounds.maxPromptChars} prompt chars · ≤${plan.bounds.maxTickets} tickets · ${plan.totalPromptChars} prompt chars total (${plan.totalPromptBytes} bytes).`,
    '',
    '| Ticket | Phase | Files | Prompt chars | Owned files |',
    '|---|---|---:|---:|---|',
    ...ticketRows,
    '',
    '## 6. Delivery Schedule',
    `Start ${schedule.startDate} → end ${schedule.endDate} (${schedule.totalWeeks} weeks at ${schedule.weeklyThroughputHours} h/week).`,
    '',
    '| Milestone | Name | Share | Window | Amount |',
    '|---|---|---:|---|---:|',
    ...scheduleRows,
    '',
    '## 7. Commercial Draft',
    `Estimated engineering effort: **${proposal.analysis.engineeringHours} hours** · Total: **${proposal.pricing.formattedTotal}** (risk buffer ${proposal.pricing.riskBufferPct * 100}%).`,
    '',
    ...proposal.paymentTermsEn.map((term, index) => `${index + 1}. ${term}`),
    '',
    `> Arabic version: see \`proposal.markdownAr\` on \`${proposal.id}\`.`,
    '',
  ].join('\n');
}
