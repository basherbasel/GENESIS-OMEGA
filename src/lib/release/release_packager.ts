/**
 * Client Release Packager — quality layer 2 of 4 (Release Gate / QA Sign-off).
 *
 * Assembles the single artefact handed to a client after the verification
 * gates pass: a non-technical executive summary, the test/build/secret/sandbox
 * report, a changelog, local run steps, a rollback plan and the remaining
 * constraints — then gates the human sign-off.
 *
 * Invariants:
 *   - `src/lib/ai_pipeline.ts`, `memory_guard`, `core_laws` and `os_sandbox`
 *     are read-only for this layer: it only consumes evidence produced elsewhere.
 *   - Fail-closed: a missing, failed, skipped or warning required gate, a failed
 *     test, an unverified rollback plan or a critical risk always yields
 *     `readyForDelivery: false`, and an approval over such a pack throws.
 *   - No fabricated counts: the recorded test totals must be internally
 *     consistent or the pack is rejected outright.
 */

import crypto from 'node:crypto';

export const RELEASE_PACK_CONTRACT = 'genesis-omega/release-pack/v1';

export type ReleasePackErrorCode =
  | 'INVALID_INPUT'
  | 'SIGNOFF_BLOCKED'
  | 'ALREADY_SIGNED'
  | 'UNKNOWN_RISK';

export class ReleasePackError extends Error {
  readonly code: ReleasePackErrorCode;
  constructor(code: ReleasePackErrorCode, message: string) {
    super(message);
    this.name = 'ReleasePackError';
    this.code = code;
  }
}

export type GateStatus = 'passed' | 'failed' | 'warning' | 'skipped';

export interface GateResult {
  /** Stable machine id, e.g. `unit_tests`. */
  id: string;
  labelAr: string;
  labelEn: string;
  status: GateStatus;
  /** Required gates must be green before any delivery is possible. */
  required: boolean;
  detail: string;
  at: string;
}

/** The evidence every release pack must carry. */
export const REQUIRED_GATE_IDS = ['unit_tests', 'build', 'secret_scan', 'sandbox_isolation'] as const;
export type RequiredGateId = (typeof REQUIRED_GATE_IDS)[number];

export interface TestReport {
  /** Total executed tests; `0` blocks delivery (nothing may be invented). */
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  /** Where the numbers came from, e.g. `npm test (node:test)`. */
  source: string;
}

export type RiskSeverity = 'critical' | 'high' | 'medium' | 'low';

export interface RiskItem {
  id: string;
  severity: RiskSeverity;
  titleAr: string;
  titleEn: string;
  mitigationAr: string;
  mitigationEn: string;
}

export interface RollbackPlan {
  strategyAr: string;
  strategyEn: string;
  stepsAr: string[];
  stepsEn: string[];
  /** The commit/manifest to restore if the release is pulled back. */
  snapshotRef?: string;
  /** Must be exercised once before delivery; an unverified plan blocks. */
  verified: boolean;
}

export interface SignOffRecord {
  decision: 'approved' | 'rejected';
  approvedBy: string;
  role: string;
  comment: string;
  at: string;
}

export interface ReleasePackInput {
  projectTitle: string;
  clientName: string;
  version: string;
  /** 7..40 hex characters of the delivered commit. */
  commit: string;
  gates: GateResult[];
  testReport: TestReport;
  changelog: string[];
  runSteps: { ar: string[]; en: string[] };
  rollback: RollbackPlan;
  risks: RiskItem[];
  limitations: string[];
}

export interface ReleaseGateReport {
  readyForDelivery: boolean;
  /** Every reason delivery is blocked. Empty means the pack is deliverable. */
  blockers: string[];
  /** Non-blocking observations that still belong in front of the client. */
  warnings: string[];
  passedGateIds: string[];
}

export interface ReleasePack {
  contract: typeof RELEASE_PACK_CONTRACT;
  id: string;
  createdAt: string;
  projectTitle: string;
  clientName: string;
  version: string;
  commit: string;
  executiveSummaryAr: string;
  executiveSummaryEn: string;
  gates: GateResult[];
  testReport: TestReport;
  changelog: string[];
  runSteps: { ar: string[]; en: string[] };
  rollback: RollbackPlan;
  risks: RiskItem[];
  limitations: string[];
  gateReport: ReleaseGateReport;
  signOff: SignOffRecord | null;
}

/* --------------------------------- helpers -------------------------------- */

function bounded(value: unknown, max: number, field: string): string {
  const text = String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (!text) throw new ReleasePackError('INVALID_INPUT', `${field} is required`);
  if (text.length > max) throw new ReleasePackError('INVALID_INPUT', `${field} exceeds ${max} characters`);
  return text;
}

function requireNonEmptyList(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new ReleasePackError('INVALID_INPUT', `${field} must contain at least one entry`);
  }
  return value.map((item) => bounded(item, 2_000, field));
}

function sha16(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex').slice(0, 16);
}

function validateTestReport(report: TestReport): void {
  const values = [report.total, report.passed, report.failed, report.skipped];
  for (const value of values) {
    if (!Number.isInteger(value) || value < 0) {
      throw new ReleasePackError('INVALID_INPUT', 'test report counts must be non-negative integers');
    }
  }
  if (report.passed + report.failed + report.skipped !== report.total) {
    throw new ReleasePackError(
      'INVALID_INPUT',
      `test report is inconsistent: ${report.passed}+${report.failed}+${report.skipped} != ${report.total}`,
    );
  }
  if (!String(report.source || '').trim()) {
    throw new ReleasePackError('INVALID_INPUT', 'test report source is required');
  }
}

function validateGates(gates: GateResult[]): GateResult[] {
  if (!Array.isArray(gates) || gates.length === 0) {
    throw new ReleasePackError('INVALID_INPUT', 'at least one gate result is required');
  }
  const seen = new Set<string>();
  for (const gate of gates) {
    const id = bounded(gate.id, 80, 'gate.id');
    if (seen.has(id)) throw new ReleasePackError('INVALID_INPUT', `duplicate gate id: ${id}`);
    seen.add(id);
    if (gate.status !== 'passed' && gate.status !== 'failed' && gate.status !== 'warning' && gate.status !== 'skipped') {
      throw new ReleasePackError('INVALID_INPUT', `gate ${id} has an unknown status: ${String(gate.status)}`);
    }
    bounded(gate.labelAr, 200, 'gate.labelAr');
    bounded(gate.labelEn, 200, 'gate.labelEn');
    bounded(gate.detail, 2_000, 'gate.detail');
  }
  return gates;
}

/* ------------------------------ gate evaluation ---------------------------- */

/**
 * Fail-closed evaluation: `readyForDelivery` is true only when every required
 * gate is green, the recorded tests are consistent and green, the rollback plan
 * has been exercised and no critical risk is open.
 */
export function evaluateReleaseGate(
  pack: Pick<ReleasePack, 'gates' | 'testReport' | 'rollback' | 'risks' | 'limitations'>,
): ReleaseGateReport {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const passedGateIds: string[] = [];
  const byId = new Map(pack.gates.map((gate) => [gate.id, gate]));

  for (const requiredId of REQUIRED_GATE_IDS) {
    const gate = byId.get(requiredId);
    if (!gate) {
      blockers.push(`MISSING_REQUIRED_GATE:${requiredId}`);
      continue;
    }
    if (gate.status === 'passed') {
      passedGateIds.push(gate.id);
      continue;
    }
    if (gate.status === 'failed') blockers.push(`GATE_FAILED:${gate.id}`);
    else if (gate.status === 'skipped') blockers.push(`GATE_SKIPPED:${gate.id}`);
    else blockers.push(`CRITICAL_GATE_WARNING:${gate.id}`);
  }

  for (const gate of pack.gates) {
    if ((REQUIRED_GATE_IDS as readonly string[]).includes(gate.id)) continue;
    if (gate.status === 'warning') warnings.push(`GATE_WARNING:${gate.id}: ${gate.detail}`);
    else if (gate.status === 'skipped') warnings.push(`GATE_SKIPPED:${gate.id}: ${gate.detail}`);
    else if (gate.status === 'failed') warnings.push(`GATE_FAILED:${gate.id}: ${gate.detail}`);
    else passedGateIds.push(gate.id);
  }

  const { testReport } = pack;
  if (testReport.total === 0) blockers.push('NO_TESTS_RECORDED');
  if (testReport.failed > 0) blockers.push(`TESTS_FAILED:${testReport.failed}`);
  if (testReport.passed === 0 && testReport.total > 0) blockers.push('NO_PASSING_TESTS');

  if (!pack.rollback.verified) blockers.push('ROLLBACK_UNVERIFIED');
  if (pack.rollback.stepsEn.length === 0) blockers.push('ROLLBACK_STEPS_MISSING');

  for (const risk of pack.risks) {
    if (risk.severity === 'critical') blockers.push(`CRITICAL_RISK:${risk.id}`);
    else warnings.push(`RISK_${risk.severity.toUpperCase()}:${risk.id}: ${risk.titleEn}`);
  }

  for (const limitation of pack.limitations) {
    warnings.push(`LIMITATION:${limitation}`);
  }

  return {
    readyForDelivery: blockers.length === 0,
    blockers,
    warnings,
    passedGateIds,
  };
}

function buildExecutiveSummary(input: ReleasePackInput, report: ReleaseGateReport): { ar: string; en: string } {
  const { testReport } = input;
  const green = report.passedGateIds.length;
  const totalGates = input.gates.length;
  const statusAr = report.readyForDelivery ? 'جاهزة للتسليم' : 'غير جاهزة للتسليم — أسباب مذكورة أدناه';
  const statusEn = report.readyForDelivery ? 'ready for delivery' : 'NOT ready for delivery — see the blockers below';

  const ar = [
    `سلّمنا «${input.projectTitle}» للعميل «${input.clientName}» بالإصدار ${input.version} (الالتزام ${input.commit}).`,
    `حالة الحزمة: ${statusAr}.`,
    `الفحوص: ${green} من ${totalGates} نجحت؛ اختبارات: ${testReport.passed} ناجحة من ${testReport.total} (${testReport.source}).`,
    `قائمة التغييرات: ${input.changelog.length} بند؛ خطة التراجع ${input.rollback.verified ? 'مُجرَّبة' : 'غير مُجرَّبة'}.`,
    `ما تبقى: ${input.limitations.length} قيد معلن للعميل — كلها موثقة في القسم «القيود المتبقية».`,
    'كل هذه الأرقام مأخوذة من فحوص فعلية على نظام التشغيل دون أي تقدير أو عدد مُختلق.',
  ].join(' ');

  const en = [
    `We delivered "${input.projectTitle}" to ${input.clientName} as version ${input.version} (commit ${input.commit}).`,
    `Pack status: ${statusEn}.`,
    `Checks: ${green} of ${totalGates} green; tests: ${testReport.passed} of ${testReport.total} passing (${testReport.source}).`,
    `Changelog: ${input.changelog.length} entries; rollback plan ${input.rollback.verified ? 'exercised' : 'NOT yet exercised'}.`,
    `Remaining: ${input.limitations.length} declared constraint(s) for the client — all listed under "Remaining constraints".`,
    'Every number above comes from real operating-system checks; none is estimated or invented.',
  ].join(' ');

  return { ar, en };
}

/* -------------------------------- packaging ------------------------------- */

/**
 * Builds the release pack. Structural problems throw; *evidence* problems are
 * reported through `gateReport` so the client always sees why delivery is held.
 */
export function buildReleasePack(input: ReleasePackInput): ReleasePack {
  const projectTitle = bounded(input.projectTitle, 160, 'projectTitle');
  const clientName = bounded(input.clientName, 120, 'clientName');
  const version = bounded(input.version, 40, 'version');
  const commit = bounded(input.commit, 40, 'commit');
  if (!/^[0-9a-f]{7,40}$/i.test(commit)) {
    throw new ReleasePackError('INVALID_INPUT', `commit must be 7..40 hex characters: ${commit}`);
  }

  const gates = validateGates(input.gates);
  validateTestReport(input.testReport);

  const changelog = requireNonEmptyList(input.changelog, 'changelog');
  const stepsAr = requireNonEmptyList(input.runSteps?.ar, 'runSteps.ar');
  const stepsEn = requireNonEmptyList(input.runSteps?.en, 'runSteps.en');
  if (stepsAr.length !== stepsEn.length) {
    throw new ReleasePackError('INVALID_INPUT', 'runSteps.ar and runSteps.en must have the same length');
  }
  const rollbackStepsAr = requireNonEmptyList(input.rollback?.stepsAr, 'rollback.stepsAr');
  const rollbackStepsEn = requireNonEmptyList(input.rollback?.stepsEn, 'rollback.stepsEn');
  if (rollbackStepsAr.length !== rollbackStepsEn.length) {
    throw new ReleasePackError('INVALID_INPUT', 'rollback steps must be bilingual and aligned');
  }
  if (typeof input.rollback?.verified !== 'boolean') {
    throw new ReleasePackError('INVALID_INPUT', 'rollback.verified must be a boolean');
  }
  bounded(input.rollback.strategyAr, 1_000, 'rollback.strategyAr');
  bounded(input.rollback.strategyEn, 1_000, 'rollback.strategyEn');

  const riskIds = new Set<string>();
  for (const risk of input.risks ?? []) {
    const id = bounded(risk.id, 80, 'risk.id');
    if (riskIds.has(id)) throw new ReleasePackError('INVALID_INPUT', `duplicate risk id: ${id}`);
    riskIds.add(id);
    if (!['critical', 'high', 'medium', 'low'].includes(risk.severity)) {
      throw new ReleasePackError('UNKNOWN_RISK', `risk ${id} has an unknown severity: ${String(risk.severity)}`);
    }
    bounded(risk.titleAr, 300, 'risk.titleAr');
    bounded(risk.titleEn, 300, 'risk.titleEn');
    bounded(risk.mitigationAr, 1_000, 'risk.mitigationAr');
    bounded(risk.mitigationEn, 1_000, 'risk.mitigationEn');
  }

  const limitations = (input.limitations ?? []).map((item) => bounded(item, 500, 'limitations'));
  const base: Omit<ReleasePack, 'gateReport' | 'executiveSummaryAr' | 'executiveSummaryEn'> = {
    contract: RELEASE_PACK_CONTRACT,
    id: `rel-${sha16(`${projectTitle}\u0000${version}\u0000${commit}`)}`,
    createdAt: new Date().toISOString(),
    projectTitle,
    clientName,
    version,
    commit,
    gates,
    testReport: input.testReport,
    changelog,
    runSteps: { ar: stepsAr, en: stepsEn },
    rollback: { ...input.rollback, stepsAr: rollbackStepsAr, stepsEn: rollbackStepsEn },
    risks: input.risks ?? [],
    limitations,
    signOff: null,
  };

  const gateReport = evaluateReleaseGate(base);
  const summary = buildExecutiveSummary({ ...input, projectTitle, clientName, version, commit, gates, changelog }, gateReport);

  return { ...base, executiveSummaryAr: summary.ar, executiveSummaryEn: summary.en, gateReport };
}

/**
 * Records the human acceptance decision. Approving a pack whose gate report is
 * not deliverable throws `SIGNOFF_BLOCKED` — the project can never be labelled
 * "ready for delivery" over a failure or a critical warning.
 */
export function recordSignOff(
  pack: ReleasePack,
  input: { decision: 'approved' | 'rejected'; approvedBy: string; role?: string; comment?: string; at?: string },
): ReleasePack {
  if (pack.signOff) {
    throw new ReleasePackError('ALREADY_SIGNED', `pack ${pack.id} already carries a sign-off`);
  }
  if (input.decision !== 'approved' && input.decision !== 'rejected') {
    throw new ReleasePackError('INVALID_INPUT', `unknown sign-off decision: ${String(input.decision)}`);
  }
  const approvedBy = bounded(input.approvedBy, 120, 'approvedBy');
  const role = String(input.role == null ? '' : input.role).trim().slice(0, 80) || 'delivery owner';
  const comment = String(input.comment == null ? '' : input.comment).trim().slice(0, 1_000);

  if (input.decision === 'approved' && !pack.gateReport.readyForDelivery) {
    throw new ReleasePackError(
      'SIGNOFF_BLOCKED',
      `cannot approve ${pack.id}: ${pack.gateReport.blockers.join(', ')}`,
    );
  }

  return {
    ...pack,
    signOff: {
      decision: input.decision,
      approvedBy,
      role,
      comment,
      at: input.at ?? new Date().toISOString(),
    },
  };
}

/** True only when the gate is green *and* a human explicitly approved. */
export function isDeliverable(pack: ReleasePack): boolean {
  return pack.gateReport.readyForDelivery && pack.signOff?.decision === 'approved';
}

/* --------------------------- stored-record parse --------------------------- */

/**
 * Fail-closed validator for a pack read back from disk (agency_store).
 *
 * A stored pack must be exactly what `buildReleasePack` + `recordSignOff`
 * would produce from its own evidence, so the parser re-derives the three
 * things that are functions of that evidence:
 *
 *   - the pack id, from `projectTitle/version/commit`;
 *   - the gate report, from the gates/tests/rollback/risks/limitations;
 *   - the bilingual executive summary, from the pack itself.
 *
 * A hand-edited file can therefore never carry a stale "ready for delivery"
 * badge, a shortened blocker list, an invented summary — or an approval over
 * a red gate, which is rejected with `SIGNOFF_BLOCKED`.
 *
 * Fields the summary or the gate report is derived from (gate details, test
 * report source, risk titles, rollback strategy) are validated but preserved
 * byte-for-byte, so re-derivation always reproduces the recorded artefact.
 */

/** Mirrors `bounded()` but keeps the stored bytes untouched after validating. */
function checkText(value: unknown, max: number, field: string): string {
  if (typeof value !== 'string') {
    throw new ReleasePackError('INVALID_INPUT', `${field} must be a string`);
  }
  let text = '';
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    text += code < 0x20 || code === 0x7f ? ' ' : ch;
  }
  text = text.trim();
  if (!text) throw new ReleasePackError('INVALID_INPUT', `${field} is required`);
  if (text.length > max) throw new ReleasePackError('INVALID_INPUT', `${field} exceeds ${max} characters`);
  return value;
}

function requireIso(value: unknown, field: string): string {
  const text = String(value == null ? '' : value).trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(text) || Number.isNaN(Date.parse(text))) {
    throw new ReleasePackError('INVALID_INPUT', `${field} must be an ISO-8601 UTC timestamp`);
  }
  return text;
}

function sameList(stored: unknown, recomputed: string[], field: string): void {
  if (!Array.isArray(stored) || stored.length !== recomputed.length || !stored.every((item, index) => item === recomputed[index])) {
    throw new ReleasePackError('INVALID_INPUT', `${field} does not match the recomputed gate evaluation`);
  }
}

function parseTestReport(value: unknown): TestReport {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ReleasePackError('INVALID_INPUT', 'testReport must be an object');
  }
  validateTestReport(value as TestReport);
  return value as TestReport;
}

function parseRollback(value: unknown): RollbackPlan {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ReleasePackError('INVALID_INPUT', 'rollback must be an object');
  }
  const raw = value as Record<string, unknown>;
  checkText(raw.strategyAr, 1_000, 'rollback.strategyAr');
  checkText(raw.strategyEn, 1_000, 'rollback.strategyEn');
  const stepsAr = requireNonEmptyList(raw.stepsAr, 'rollback.stepsAr');
  const stepsEn = requireNonEmptyList(raw.stepsEn, 'rollback.stepsEn');
  if (stepsAr.length !== stepsEn.length) {
    throw new ReleasePackError('INVALID_INPUT', 'rollback steps must be bilingual and aligned');
  }
  if (typeof raw.verified !== 'boolean') {
    throw new ReleasePackError('INVALID_INPUT', 'rollback.verified must be a boolean');
  }
  if (raw.snapshotRef != null && typeof raw.snapshotRef !== 'string') {
    throw new ReleasePackError('INVALID_INPUT', 'rollback.snapshotRef must be a string when present');
  }
  const rollback: RollbackPlan = {
    strategyAr: raw.strategyAr as string,
    strategyEn: raw.strategyEn as string,
    stepsAr,
    stepsEn,
    verified: raw.verified,
  };
  if (typeof raw.snapshotRef === 'string') rollback.snapshotRef = raw.snapshotRef;
  return rollback;
}

function parseRisks(value: unknown): RiskItem[] {
  if (!Array.isArray(value)) {
    throw new ReleasePackError('INVALID_INPUT', 'risks must be a list');
  }
  const seen = new Set<string>();
  return value.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new ReleasePackError('INVALID_INPUT', `risks[${index}] must be an object`);
    }
    const risk = item as Record<string, unknown>;
    const id = checkText(risk.id, 80, 'risk.id');
    if (seen.has(id)) throw new ReleasePackError('INVALID_INPUT', `duplicate risk id: ${id}`);
    seen.add(id);
    if (!['critical', 'high', 'medium', 'low'].includes(String(risk.severity))) {
      throw new ReleasePackError('UNKNOWN_RISK', `risk ${id} has an unknown severity: ${String(risk.severity)}`);
    }
    checkText(risk.titleAr, 300, 'risk.titleAr');
    checkText(risk.titleEn, 300, 'risk.titleEn');
    checkText(risk.mitigationAr, 1_000, 'risk.mitigationAr');
    checkText(risk.mitigationEn, 1_000, 'risk.mitigationEn');
    return item as RiskItem;
  });
}

function parseSignOff(value: unknown, packId: string, deliverable: boolean): SignOffRecord | null {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ReleasePackError('INVALID_INPUT', 'signOff must be null or an object');
  }
  const raw = value as Record<string, unknown>;
  const decision = String(raw.decision ?? '');
  if (decision !== 'approved' && decision !== 'rejected') {
    throw new ReleasePackError('INVALID_INPUT', `unknown sign-off decision: ${decision}`);
  }
  if (decision === 'approved' && !deliverable) {
    throw new ReleasePackError('SIGNOFF_BLOCKED', `stored pack ${packId} carries an approval over a blocked gate report`);
  }
  return {
    decision,
    approvedBy: bounded(raw.approvedBy, 120, 'signOff.approvedBy'),
    role: bounded(raw.role, 80, 'signOff.role'),
    comment: String(raw.comment == null ? '' : raw.comment).trim().slice(0, 1_000),
    at: requireIso(raw.at, 'signOff.at'),
  };
}

export function parseReleasePack(raw: unknown): ReleasePack {
  const fail = (detail: string): never => {
    throw new ReleasePackError('INVALID_INPUT', `stored release pack is invalid: ${detail}`);
  };

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('record must be an object');
  const record = raw as Record<string, unknown>;

  if (record.contract !== RELEASE_PACK_CONTRACT) fail(`contract must be ${RELEASE_PACK_CONTRACT}`);
  const projectTitle = bounded(record.projectTitle, 160, 'projectTitle');
  const clientName = bounded(record.clientName, 120, 'clientName');
  const version = bounded(record.version, 40, 'version');
  const commit = bounded(record.commit, 40, 'commit');
  if (!/^[0-9a-f]{7,40}$/i.test(commit)) fail(`commit must be 7..40 hex characters: ${commit}`);

  // Same separator byte the builder hashes, so the id is re-derived, not trusted.
  const nul = String.fromCharCode(0);
  const expectedId = `rel-${sha16(`${projectTitle}${nul}${version}${nul}${commit}`)}`;
  if (record.id !== expectedId) fail(`id must be ${expectedId} for this project/version/commit`);
  const createdAt = requireIso(record.createdAt, 'createdAt');

  if (!Array.isArray(record.gates)) fail('gates must be a list');
  const gates = validateGates(record.gates as GateResult[]);
  const testReport = parseTestReport(record.testReport);
  const changelog = requireNonEmptyList(record.changelog, 'changelog');
  if (!record.runSteps || typeof record.runSteps !== 'object' || Array.isArray(record.runSteps)) {
    fail('runSteps must be an object');
  }
  const stepsRaw = record.runSteps as Record<string, unknown>;
  const stepsAr = requireNonEmptyList(stepsRaw.ar, 'runSteps.ar');
  const stepsEn = requireNonEmptyList(stepsRaw.en, 'runSteps.en');
  if (stepsAr.length !== stepsEn.length) fail('runSteps.ar and runSteps.en must have the same length');
  const rollback = parseRollback(record.rollback);
  const risks = parseRisks(record.risks);
  if (!Array.isArray(record.limitations)) fail('limitations must be a list');
  const storedLimitations = record.limitations as unknown[];
  const limitations = storedLimitations.map((item, index) => bounded(item, 500, `limitations[${index}]`));

  const executiveSummaryAr = bounded(record.executiveSummaryAr, 4_000, 'executiveSummaryAr');
  const executiveSummaryEn = bounded(record.executiveSummaryEn, 4_000, 'executiveSummaryEn');

  const evidence = { gates, testReport, rollback, risks, limitations };
  const recomputed = evaluateReleaseGate(evidence);

  const storedReport = record.gateReport;
  if (!storedReport || typeof storedReport !== 'object' || Array.isArray(storedReport)) fail('gateReport must be an object');
  const report = storedReport as Record<string, unknown>;
  if (typeof report.readyForDelivery !== 'boolean') fail('gateReport.readyForDelivery must be a boolean');
  if (report.readyForDelivery !== recomputed.readyForDelivery) {
    fail('gateReport.readyForDelivery does not match the recomputed gate evaluation');
  }
  sameList(report.blockers, recomputed.blockers, 'gateReport.blockers');
  sameList(report.warnings, recomputed.warnings, 'gateReport.warnings');
  sameList(report.passedGateIds, recomputed.passedGateIds, 'gateReport.passedGateIds');

  const summary = buildExecutiveSummary(
    {
      projectTitle,
      clientName,
      version,
      commit,
      gates,
      testReport,
      changelog,
      runSteps: { ar: stepsAr, en: stepsEn },
      rollback,
      risks,
      limitations,
    },
    recomputed,
  );
  if (summary.ar !== executiveSummaryAr || summary.en !== executiveSummaryEn) {
    fail('executive summary does not match the one derived from the recorded evidence');
  }

  if (!('signOff' in record)) fail('signOff is missing');
  const signOff = parseSignOff(record.signOff, expectedId, recomputed.readyForDelivery);

  return {
    contract: RELEASE_PACK_CONTRACT,
    id: expectedId,
    createdAt,
    projectTitle,
    clientName,
    version,
    commit,
    executiveSummaryAr,
    executiveSummaryEn,
    gates,
    testReport,
    changelog,
    runSteps: { ar: stepsAr, en: stepsEn },
    rollback,
    risks,
    limitations,
    gateReport: recomputed,
    signOff,
  };
}

/* -------------------------------- exporters -------------------------------- */

export function releasePackToJson(pack: ReleasePack): string {
  return `${JSON.stringify(pack, null, 2)}\n`;
}

/** Client-facing bilingual handover document. */
export function releasePackToMarkdown(pack: ReleasePack): string {
  const report = pack.gateReport;
  const gateRows = pack.gates.map(
    (gate) => `| \`${gate.id}\` | ${gate.labelEn} | ${gate.status} | ${gate.required ? 'required' : 'optional'} | ${gate.detail} |`,
  );
  const riskRows = pack.risks.map(
    (risk) => `| \`${risk.id}\` | ${risk.severity} | ${risk.titleEn} | ${risk.mitigationEn} |`,
  );
  const signOff = pack.signOff
    ? `${pack.signOff.decision} by ${pack.signOff.approvedBy} (${pack.signOff.role}) at ${pack.signOff.at}${pack.signOff.comment ? ` — ${pack.signOff.comment}` : ''}`
    : 'PENDING — no human acceptance recorded yet';

  return [
    `# Release Pack — ${pack.projectTitle} ${pack.version}`,
    '',
    `**Client:** ${pack.clientName} · **Pack ID:** \`${pack.id}\` · **Commit:** \`${pack.commit}\` · **Created:** ${pack.createdAt}`,
    `**Delivery status:** ${report.readyForDelivery ? 'READY FOR DELIVERY' : 'BLOCKED'} · **Sign-off:** ${signOff}`,
    '',
    '## 1. Executive Summary (non-technical)',
    pack.executiveSummaryEn,
    '',
    pack.executiveSummaryAr,
    '',
    '## 2. Verification Report',
    `Tests: ${pack.testReport.passed}/${pack.testReport.total} passing, ${pack.testReport.failed} failing, ${pack.testReport.skipped} skipped (source: ${pack.testReport.source}).`,
    '',
    '| Gate | Check | Status | Kind | Detail |',
    '|---|---|---|---|---|',
    ...gateRows,
    '',
    '### Blockers',
    ...(report.blockers.length > 0 ? report.blockers.map((item) => `- ❌ ${item}`) : ['- ✅ none']),
    '',
    '### Warnings & remaining constraints',
    ...pack.limitations.map((item) => `- ⚠️ ${item}`),
    ...(report.warnings.length > 0 ? report.warnings.map((item) => `- ⚠️ ${item}`) : []),
    '',
    '## 3. Changelog',
    ...pack.changelog.map((item) => `- ${item}`),
    '',
    '## 4. Local Run Steps',
    ...pack.runSteps.en.map((step, index) => `${index + 1}. ${step}`),
    '',
    '## 5. Rollback Plan',
    `Strategy: ${pack.rollback.strategyEn} · Snapshot: \`${pack.rollback.snapshotRef ?? 'n/a'}\` · Exercised: ${pack.rollback.verified ? 'yes' : 'NO'}`,
    ...pack.rollback.stepsEn.map((step, index) => `${index + 1}. ${step}`),
    '',
    '## 6. Risk Register',
    '| Risk | Severity | Title | Mitigation |',
    '|---|---|---|---|',
    ...(riskRows.length > 0 ? riskRows : ['| — | — | none declared | — |']),
    '',
    '## 7. Human Acceptance (Sign-off)',
    signOff,
    '',
  ].join('\n');
}
