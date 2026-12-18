/**
 * v6 End-to-End Autonomous Execution Loop (Part 3).
 *
 * Links the deterministic commercial micro-ticket decomposer, the bilingual
 * specialist router and the grounded fleet dispatcher into one fail-closed
 * pipeline:
 *
 *   ticket selection -> deterministic routing -> isolated temp sandbox clone
 *   -> local_synthesis implement dispatch (gates) -> real OS verification
 *   -> atomic temp-file/rename commit with snapshot backups -> accept/rollback
 *
 * The real workspace is validated before any model invocation, model output
 * never touches it directly, and any gate, verification or commit failure
 * rolls back atomically leaving the workspace byte-identical. No cloud model
 * is ever called here.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  FLEET_CONTRACT_VERSION,
  getFleetAgent,
  type FleetAgent,
  type FleetAgentId,
} from '../fleet/agent_roster';
import {
  FLEET_LANGUAGES,
  getFleetLanguage,
  languagesForFile,
  resolveFleetLanguage,
  type FleetLanguageId,
} from '../fleet/capability_matrix';
import {
  routeFleetMission,
  type FleetConfidence,
  type FleetMissionPlan,
  type FleetReportLanguage,
  type FleetRouteInput,
  type FleetStageRole,
} from '../fleet/router';
import {
  dispatchFleetMission,
  type FleetDispatchDeps,
  type FleetDispatchReport,
  type FleetEvent,
  type FleetModelSelection,
  type FleetPhaseEvent,
  type FleetSynthesisInput,
  type FleetSynthesisOutput,
} from '../fleet/dispatcher';
import {
  CommercialSecurityError as BlueprintSecurityError,
  assertSafeCommercialTarget,
  defaultCommercialWorkspaceRoots,
  getCommercialBlueprint,
  type CommercialBlueprint,
} from '../commercial/blueprint_factory';
import {
  COMMERCIAL_PHASES,
  decomposeCommercialMission,
  type CommercialMissionPlan,
  type MicroTicket,
} from '../commercial/decomposer';
import { isSafeRelativePath } from '../security';
import { healProject, type HealingOutcome } from '../healer';
import { MemoryBudgetError, MemoryBudgetGuard } from '../runtime/memory_guard';
import { HealCycleBreaker } from '../runtime/resilience_guard';
import type { ExecutionVerifySummary } from '../types';
import {
  runDeterministicVerification,
  type DeterministicVerificationReport,
} from './verification';

export const V6_PIPELINE_CONTRACT = 'genesis-omega/v6-execution/v1';

/**
 * Bounded closed-loop healing policy. Mirrors the dispatcher's implement
 * limits so deterministic self-healing can never grow beyond the same
 * file/byte/stage budget as a model-driven implement stage.
 */
const HEAL_MAX_ITERATIONS = 2;
const HEAL_MAX_CHANGED_FILES = 8;
const HEAL_MAX_CHANGED_BYTES = 500_000;
const HEAL_MAX_VERIFICATION_STAGES = 6;
const HEAL_ERROR_DIGEST_CHARS = 8_000;

export type V6PipelineErrorCode =
  | 'WORKSPACE_REQUIRED'
  | 'WORKSPACE_NOT_FOUND'
  | 'UNKNOWN_BLUEPRINT'
  | 'INVALID_PLAN'
  | 'INVALID_TICKET'
  | 'MISSING_TARGET_FILE'
  | 'ROUTING_FAILED';

export class V6PipelineError extends Error {
  readonly code: V6PipelineErrorCode;

  constructor(code: V6PipelineErrorCode, message: string) {
    super(message);
    this.name = 'V6PipelineError';
    this.code = code;
  }
}

/* ---------------------------------- events --------------------------------- */

export type V6ProgressPhase =
  | 'routing'
  | 'local_generation'
  | 'security_syntax_gates'
  | 'deterministic_verification'
  | 'accept'
  | 'rollback';

export type V6ProgressStatus = 'running' | 'completed' | 'failed';

export interface V6TicketProgressEvent {
  type: 'v6.ticket_progress';
  planId: string;
  blueprintId: string;
  ticketId: string;
  ticketIndex: number;
  ticketCount: number;
  phase: V6ProgressPhase;
  status: V6ProgressStatus;
  percent: number;
  agentId: FleetAgentId | null;
  at: string;
}

export interface V6TicketCompleteEvent {
  type: 'v6.ticket_complete';
  planId: string;
  blueprintId: string;
  ticketId: string;
  ticketIndex: number;
  ticketCount: number;
  passed: boolean;
  accepted: boolean;
  rolledBack: boolean;
  verificationRan: boolean;
  filesWritten: string[];
  errorCode?: string;
  at: string;
}

export interface V6BatchCompleteEvent {
  type: 'v6.batch_complete';
  planId: string;
  blueprintId: string;
  totalTickets: number;
  executedTickets: number;
  acceptedTickets: number;
  rolledBackTickets: number;
  passed: boolean;
  verificationRan: boolean;
  errorCode?: string;
  at: string;
}

export type V6Event = V6TicketProgressEvent | V6TicketCompleteEvent | V6BatchCompleteEvent;

/** Events published on work_order by the orchestrator and nested dispatcher. */
export type V6PipelineEvent = V6Event | FleetEvent;

/* ---------------------------------- reports -------------------------------- */

export interface V6RouteSummary {
  fleetPlanId: string;
  agentId: FleetAgentId;
  labelAr: string;
  labelEn: string;
  role: FleetStageRole;
  title: string;
  detectedLanguages: FleetLanguageId[];
  confidence: FleetConfidence;
  matchedKeywords: string[];
  forcedFallback: boolean;
  gates: string[];
  squad: Array<{ agentId: FleetAgentId; role: FleetStageRole; score: number }>;
}

export interface V6CommitReport {
  attempted: boolean;
  committed: boolean;
  files: string[];
  method: 'atomic-temp-rename';
  durationMs: number;
  errorCode?: string;
  errorDetail?: string;
}

export interface V6RollbackReport {
  performed: boolean;
  restoredFiles: string[];
  discardedSandbox: boolean;
  realWorkspaceUnchanged: boolean;
  durationMs: number;
  errorCode?: string;
  reason?: string;
  errorDetail?: string;
}

export interface V6TicketExecutionReport {
  contract: string;
  kind: 'ticket';
  planId: string;
  blueprintId: string;
  ticketId: string;
  ticketIndex: number;
  ticketCount: number;
  ticket: MicroTicket;
  workspaceDir: string;
  agentId: FleetAgentId;
  phase: 'accept' | 'rollback';
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  passed: boolean;
  accepted: boolean;
  rolledBack: boolean;
  verificationRan: boolean;
  filesWritten: string[];
  routing: V6RouteSummary;
  dispatch: FleetDispatchReport;
  verification: DeterministicVerificationReport;
  commit: V6CommitReport;
  rollback: V6RollbackReport;
  errorCode?: string;
  errorDetail?: string;
}

export interface V6BatchExecutionReport {
  contract: string;
  kind: 'batch';
  planId: string;
  blueprintId: string;
  workspaceDir: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  totalTickets: number;
  executedTickets: number;
  acceptedTickets: number;
  rolledBackTickets: number;
  passed: boolean;
  verificationRan: boolean;
  filesWritten: string[];
  tickets: V6TicketExecutionReport[];
  errorCode?: string;
  errorDetail?: string;
}

/* ----------------------------------- deps ---------------------------------- */

export interface V6PipelineDeps {
  synthesize?: (input: FleetSynthesisInput) => Promise<FleetSynthesisOutput>;
  resolveModel?: (agent: FleetAgent) => FleetModelSelection;
  audit?: (input: { action: string; target: string; outcome: unknown; detail?: string }) => void;
  onEvent?: (event: V6PipelineEvent) => void;
  /** Test-only environment overrides for deterministic verification children. */
  verificationEnv?: NodeJS.ProcessEnv;
}

export interface ExecuteV6TicketParams {
  blueprintId?: string;
  brief?: string;
  targetLang?: string;
  workspaceDir?: string;
  ticketId?: string;
  plan?: unknown;
  ticket?: unknown;
  allowedRoots?: string[];
  signal?: AbortSignal;
  dispatchTimeoutMs?: number;
  verificationTimeoutMs?: number;
  deps?: V6PipelineDeps;
}

export interface ExecuteV6BatchParams {
  blueprintId?: string;
  brief?: string;
  targetLang?: string;
  workspaceDir?: string;
  plan?: unknown;
  allowedRoots?: string[];
  signal?: AbortSignal;
  dispatchTimeoutMs?: number;
  verificationTimeoutMs?: number;
  deps?: V6PipelineDeps;
}

export interface ResolveTicketRoutingParams {
  blueprint: CommercialBlueprint;
  ticket: MicroTicket;
  brief?: string;
  targetLang?: string;
  reportLanguage?: FleetReportLanguage;
}

export interface TicketRoutingResolution {
  fleetPlan: FleetMissionPlan;
  summary: V6RouteSummary;
  forcedFallback: boolean;
}

/* --------------------------------- helpers --------------------------------- */

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function progressPercent(phase: V6ProgressPhase, status: V6ProgressStatus): number {
  switch (phase) {
    case 'routing':
      return status === 'completed' ? 20 : 10;
    case 'local_generation':
      return status === 'completed' ? 50 : 35;
    case 'security_syntax_gates':
      return status === 'completed' ? 70 : 60;
    case 'deterministic_verification':
      return status === 'completed' ? 90 : 78;
    case 'accept':
      return 100;
    case 'rollback':
      return 100;
    default:
      return 0;
  }
}

function requireNonEmptyString(value: unknown, field: string, code: V6PipelineErrorCode): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new V6PipelineError(code, `${field} must be a non-empty string`);
  }
  return value.trim();
}

function optionalStringArray(value: unknown, field: string, code: V6PipelineErrorCode): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new V6PipelineError(code, `${field} must be an array of strings`);
  }
  return value.map((item) => String(item));
}

function parseTicketObject(raw: unknown, code: V6PipelineErrorCode, label: string): MicroTicket {
  if (!isPlainObject(raw)) throw new V6PipelineError(code, `${label} must be an object`);
  const id = requireNonEmptyString(raw.id, `${label}.id`, code).slice(0, 64);
  const phase = raw.phase;
  if (typeof phase !== 'string' || !COMMERCIAL_PHASES.includes(phase as MicroTicket['phase'])) {
    throw new V6PipelineError(code, `${label}.phase must be one of ${COMMERCIAL_PHASES.join(', ')}`);
  }
  if (!Array.isArray(raw.files) || raw.files.length < 1 || raw.files.length > 3) {
    throw new V6PipelineError(code, `${label}.files must contain 1..3 relative paths`);
  }
  const files: string[] = [];
  for (const item of raw.files) {
    if (typeof item !== 'string') throw new V6PipelineError(code, `${label}.files contains a non-string path`);
    const safe = isSafeRelativePath(item.trim());
    if (!safe) throw new V6PipelineError(code, `${label}.files contains an unsafe path: ${item.slice(0, 120)}`);
    if (!files.includes(safe)) files.push(safe);
  }
  if (files.length === 0) throw new V6PipelineError(code, `${label}.files must contain at least one valid path`);

  const titleEn = requireNonEmptyString(raw.titleEn, `${label}.titleEn`, code).slice(0, 300);
  const titleAr = typeof raw.titleAr === 'string' && raw.titleAr.trim() ? raw.titleAr.trim().slice(0, 300) : titleEn;
  const objective = typeof raw.objective === 'string' && raw.objective.trim() ? raw.objective.trim().slice(0, 2_000) : titleEn;
  const prompt = requireNonEmptyString(raw.prompt, `${label}.prompt`, code).slice(0, 6_000);
  const testGate = typeof raw.testGate === 'string' ? raw.testGate.trim().slice(0, 500) : '';
  const contextRaw = Number(raw.contextChars);
  const contextChars = Number.isFinite(contextRaw) && contextRaw >= 0 ? Math.floor(contextRaw) : 0;
  return {
    id,
    phase: phase as MicroTicket['phase'],
    titleAr,
    titleEn,
    objective,
    files,
    dependsOn: optionalStringArray(raw.dependsOn, `${label}.dependsOn`, code),
    acceptance: optionalStringArray(raw.acceptance, `${label}.acceptance`, code),
    prompt,
    contextChars,
    testGate,
  };
}

function parsePlanCount(rawValue: unknown, field: string, fallback: number): number {
  if (rawValue === undefined) return fallback;
  if (typeof rawValue !== 'number' || !Number.isFinite(rawValue) || rawValue < 0) {
    throw new V6PipelineError('INVALID_PLAN', `${field} must be a non-negative finite number`);
  }
  return Math.floor(rawValue);
}

/**
 * Validates a supplied plan's ticket DAG and phase hierarchy fail-closed.
 * Dependencies must reference earlier tickets only, every ticket must be
 * assigned to the phase matching its own phase, and phase metadata must be
 * internally consistent. Time O(tickets + phase assignments); space O(plan).
 */
function parsePlanObject(raw: unknown): CommercialMissionPlan {
  if (!isPlainObject(raw)) throw new V6PipelineError('INVALID_PLAN', 'plan must be an object');
  const id = requireNonEmptyString(raw.id, 'plan.id', 'INVALID_PLAN');
  const blueprintId = requireNonEmptyString(raw.blueprintId, 'plan.blueprintId', 'INVALID_PLAN');
  if (typeof raw.brief !== 'string') throw new V6PipelineError('INVALID_PLAN', 'plan.brief must be a string');
  const targetLang = requireNonEmptyString(raw.targetLang, 'plan.targetLang', 'INVALID_PLAN');
  if (!Array.isArray(raw.phases)) throw new V6PipelineError('INVALID_PLAN', 'plan.phases must be an array');
  if (raw.phases.length > COMMERCIAL_PHASES.length) {
    throw new V6PipelineError('INVALID_PLAN', `plan.phases exceeds ${COMMERCIAL_PHASES.length} phases`);
  }
  if (!Array.isArray(raw.tickets) || raw.tickets.length === 0) {
    throw new V6PipelineError('INVALID_PLAN', 'plan.tickets must be a non-empty array');
  }
  if (raw.tickets.length > 64) throw new V6PipelineError('INVALID_PLAN', 'plan.tickets exceeds 64 tickets');

  const tickets: MicroTicket[] = [];
  const ticketsById = new Map<string, MicroTicket>();
  const earlierIds = new Set<string>();
  for (let index = 0; index < raw.tickets.length; index += 1) {
    const parsed = parseTicketObject(raw.tickets[index], 'INVALID_PLAN', `plan.tickets[${index}]`);
    if (ticketsById.has(parsed.id)) {
      throw new V6PipelineError('INVALID_PLAN', `duplicate ticket id in plan: ${parsed.id}`);
    }
    const seenDeps = new Set<string>();
    const normalizedDeps: string[] = [];
    for (const rawDep of parsed.dependsOn) {
      const dep = rawDep.trim();
      if (!dep) {
        throw new V6PipelineError('INVALID_PLAN', `plan.tickets[${index}].dependsOn contains an empty ticket id`);
      }
      if (seenDeps.has(dep)) {
        throw new V6PipelineError('INVALID_PLAN', `plan.tickets[${index}].dependsOn has duplicate dependency: ${dep}`);
      }
      seenDeps.add(dep);
      if (dep === parsed.id) {
        throw new V6PipelineError('INVALID_PLAN', `ticket ${parsed.id} cannot depend on itself`);
      }
      if (!earlierIds.has(dep)) {
        throw new V6PipelineError(
          'INVALID_PLAN',
          `ticket ${parsed.id} dependsOn ${dep}, which is not an earlier ticket in plan`,
        );
      }
      normalizedDeps.push(dep);
    }
    const ticket: MicroTicket = { ...parsed, dependsOn: normalizedDeps };
    tickets.push(ticket);
    ticketsById.set(ticket.id, ticket);
    earlierIds.add(ticket.id);
  }

  const phases: CommercialMissionPlan['phases'] = [];
  const phaseIds = new Set<string>();
  const assignedTickets = new Set<string>();
  for (let phaseIndex = 0; phaseIndex < raw.phases.length; phaseIndex += 1) {
    const rawPhase = raw.phases[phaseIndex];
    const label = `plan.phases[${phaseIndex}]`;
    if (!isPlainObject(rawPhase)) throw new V6PipelineError('INVALID_PLAN', `${label} must be an object`);
    const phaseId = rawPhase.id;
    if (typeof phaseId !== 'string' || !COMMERCIAL_PHASES.includes(phaseId as MicroTicket['phase'])) {
      throw new V6PipelineError('INVALID_PLAN', `${label}.id must be one of ${COMMERCIAL_PHASES.join(', ')}`);
    }
    if (phaseIds.has(phaseId)) {
      throw new V6PipelineError('INVALID_PLAN', `duplicate phase id in plan: ${phaseId}`);
    }
    phaseIds.add(phaseId);
    const titleEn = requireNonEmptyString(rawPhase.titleEn, `${label}.titleEn`, 'INVALID_PLAN').slice(0, 300);
    const titleAr = requireNonEmptyString(rawPhase.titleAr, `${label}.titleAr`, 'INVALID_PLAN').slice(0, 300);
    if (typeof rawPhase.fileCount !== 'number' || !Number.isFinite(rawPhase.fileCount) || rawPhase.fileCount < 0) {
      throw new V6PipelineError('INVALID_PLAN', `${label}.fileCount must be a non-negative finite number`);
    }
    const fileCount = Math.floor(rawPhase.fileCount);
    if (!Array.isArray(rawPhase.ticketIds) || rawPhase.ticketIds.some((item) => typeof item !== 'string')) {
      throw new V6PipelineError('INVALID_PLAN', `${label}.ticketIds must be an array of strings`);
    }
    const ticketIds: string[] = [];
    const phaseFiles = new Set<string>();
    for (let ticketIndex = 0; ticketIndex < rawPhase.ticketIds.length; ticketIndex += 1) {
      const ticketId = String(rawPhase.ticketIds[ticketIndex]).trim();
      if (!ticketId) throw new V6PipelineError('INVALID_PLAN', `${label}.ticketIds[${ticketIndex}] is empty`);
      const ticket = ticketsById.get(ticketId);
      if (!ticket) {
        throw new V6PipelineError('INVALID_PLAN', `${label}.ticketIds[${ticketIndex}] references unknown ticket: ${ticketId}`);
      }
      if (assignedTickets.has(ticketId)) {
        throw new V6PipelineError('INVALID_PLAN', `ticket ${ticketId} is assigned to more than one phase`);
      }
      if (ticket.phase !== phaseId) {
        throw new V6PipelineError(
          'INVALID_PLAN',
          `${label}.ticketIds[${ticketIndex}] ticket ${ticketId} belongs to phase ${ticket.phase}, not ${phaseId}`,
        );
      }
      assignedTickets.add(ticketId);
      ticketIds.push(ticketId);
      for (const file of ticket.files) phaseFiles.add(file);
    }
    if (fileCount !== phaseFiles.size) {
      throw new V6PipelineError(
        'INVALID_PLAN',
        `${label}.fileCount (${fileCount}) does not match unique ticket files (${phaseFiles.size})`,
      );
    }
    phases.push({
      id: phaseId as MicroTicket['phase'],
      titleAr,
      titleEn,
      ticketIds,
      fileCount,
    });
  }
  const missingTickets = tickets.filter((ticket) => !assignedTickets.has(ticket.id)).map((ticket) => ticket.id);
  if (missingTickets.length > 0) {
    throw new V6PipelineError('INVALID_PLAN', `plan.phases does not cover tickets: ${missingTickets.join(', ')}`);
  }

  const uniqueFiles = new Set(tickets.flatMap((ticket) => ticket.files)).size;
  const computedMaxPrompt = tickets.reduce((max, ticket) => Math.max(max, ticket.prompt.length), 0);
  const totalFiles = parsePlanCount(raw.totalFiles, 'plan.totalFiles', uniqueFiles);
  const maxPromptChars = parsePlanCount(raw.maxPromptChars, 'plan.maxPromptChars', computedMaxPrompt);
  if (raw.createdAt !== undefined && typeof raw.createdAt !== 'string') {
    throw new V6PipelineError('INVALID_PLAN', 'plan.createdAt must be a string when provided');
  }
  return {
    id,
    blueprintId,
    brief: raw.brief,
    targetLang,
    phases,
    tickets,
    totalFiles,
    maxPromptChars,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
  };
}

function requireBlueprint(blueprintId: string): CommercialBlueprint {
  const trimmed = String(blueprintId || '').trim();
  if (!trimmed) throw new V6PipelineError('UNKNOWN_BLUEPRINT', 'blueprintId is required');
  try {
    return getCommercialBlueprint(trimmed);
  } catch (err) {
    if (err instanceof BlueprintSecurityError) {
      throw new V6PipelineError('UNKNOWN_BLUEPRINT', err.message);
    }
    throw err;
  }
}

function workspaceRoots(allowedRoots: string[] | undefined): string[] {
  return allowedRoots && allowedRoots.length > 0 ? [...allowedRoots] : defaultCommercialWorkspaceRoots();
}

function isCanonicalWithin(rootReal: string, candidateReal: string): boolean {
  const rel = path.relative(rootReal, candidateReal);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Validates the real workspace before blueprint, plan, ticket or model work. */
function resolveRealWorkspace(workspaceDir: unknown, allowedRoots: string[] | undefined): string {
  const raw = workspaceDir == null ? '' : String(workspaceDir).trim();
  if (!raw) throw new V6PipelineError('WORKSPACE_REQUIRED', 'workspaceDir is required for v6 execution');
  const roots = workspaceRoots(allowedRoots);
  const canonical = assertSafeCommercialTarget(raw, { allowedRoots: roots });
  if (!fs.existsSync(canonical) || !fs.statSync(canonical).isDirectory()) {
    throw new V6PipelineError('WORKSPACE_NOT_FOUND', `workspace directory does not exist: ${canonical}`);
  }
  const realCanonical = fs.realpathSync(canonical);
  const rootMatch = roots.some((root) => {
    try {
      const realRoot = fs.realpathSync(path.resolve(root));
      return isCanonicalWithin(realRoot, realCanonical);
    } catch {
      return false;
    }
  });
  if (!rootMatch) {
    throw new BlueprintSecurityError('PATH_ESCAPE', 'workspace canonical realpath escapes all allowed roots');
  }
  return realCanonical;
}

function resolveExistingTarget(workspaceDir: string, relativePath: string): string {
  const safe = isSafeRelativePath(String(relativePath || '').trim());
  if (!safe) throw new V6PipelineError('MISSING_TARGET_FILE', `unsafe target path: ${String(relativePath).slice(0, 160)}`);
  const realRoot = fs.realpathSync(workspaceDir);
  const segments = safe.split('/');
  let current = realRoot;
  for (const segment of segments) {
    current = path.join(current, segment);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(current);
    } catch {
      throw new V6PipelineError('MISSING_TARGET_FILE', `target file does not exist: ${safe}`);
    }
    if (stat.isSymbolicLink()) {
      throw new BlueprintSecurityError('PATH_ESCAPE', `symlink is forbidden in target path: ${safe}`);
    }
  }
  const absolute = path.resolve(realRoot, ...segments);
  const realTarget = fs.realpathSync(absolute);
  if (!isCanonicalWithin(realRoot, realTarget)) {
    throw new BlueprintSecurityError('PATH_ESCAPE', `target canonical path escapes workspace: ${safe}`);
  }
  if (!fs.existsSync(realTarget) || !fs.statSync(realTarget).isFile()) {
    throw new V6PipelineError('MISSING_TARGET_FILE', `target file does not exist: ${safe}`);
  }
  return realTarget;
}

function assertTicketTargetsExist(realWorkspace: string, ticket: MicroTicket): void {
  for (const file of ticket.files) resolveExistingTarget(realWorkspace, file);
}

function uniqueWorkspaceRoots(roots: string[], osTempRoot: string): string[] {
  const result: string[] = [];
  for (const root of [...roots, osTempRoot]) {
    const resolved = path.resolve(String(root || ''));
    if (!result.includes(resolved)) result.push(resolved);
  }
  return result;
}

/**
 * Recursively copies regular files into the sandbox. Symlinks are rejected
 * fail-closed and canonical realpaths are verified before and after each copy.
 */
function cloneWorkspace(srcDir: string, destDir: string): void {
  const realSrcRoot = fs.realpathSync(srcDir);
  const realDestRoot = fs.realpathSync(destDir);
  const copyDir = (src: string, dest: string): void => {
    fs.mkdirSync(dest, { recursive: true });
    const realDestDir = fs.realpathSync(dest);
    if (!isCanonicalWithin(realDestRoot, realDestDir)) {
      throw new BlueprintSecurityError('PATH_ESCAPE', 'sandbox destination directory escaped sandbox root');
    }
    const entries = fs.readdirSync(src, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name === '.git') continue;
      const source = path.join(src, entry.name);
      const target = path.join(realDestDir, entry.name);
      const stat = fs.lstatSync(source);
      if (stat.isSymbolicLink()) {
        const rel = path.relative(realSrcRoot, source).replace(/\\/g, '/');
        throw new BlueprintSecurityError('PATH_ESCAPE', `symlink is forbidden in workspace: ${rel}`);
      }
      const realSource = fs.realpathSync(source);
      if (!isCanonicalWithin(realSrcRoot, realSource)) {
        throw new BlueprintSecurityError('PATH_ESCAPE', 'workspace entry canonical path escaped source root');
      }
      if (stat.isDirectory()) {
        copyDir(realSource, target);
      } else if (stat.isFile()) {
        fs.copyFileSync(realSource, target);
        if (fs.lstatSync(target).isSymbolicLink() || !isCanonicalWithin(realDestRoot, fs.realpathSync(target))) {
          throw new BlueprintSecurityError('PATH_ESCAPE', 'copied sandbox target escaped sandbox root');
        }
      }
    }
  };
  copyDir(realSrcRoot, realDestRoot);
}

function atomicWriteFile(targetAbs: string, content: Buffer, mode?: number): void {
  const dir = path.dirname(targetAbs);
  const tmp = path.join(
    dir,
    `.${path.basename(targetAbs)}.v6-tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`,
  );
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(tmp, content, mode !== undefined ? { mode } : undefined);
    fs.renameSync(tmp, targetAbs);
  } catch (err) {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // Best-effort temp cleanup; the original error is reported below.
    }
    throw err;
  }
}

function restoreBackup(targetAbs: string, backup: { content: Buffer; mode: number }): void {
  try {
    atomicWriteFile(targetAbs, backup.content, backup.mode);
    return;
  } catch (atomicErr) {
    try {
      fs.writeFileSync(targetAbs, backup.content, { mode: backup.mode });
      return;
    } catch {
      throw atomicErr;
    }
  }
}

interface CommitOutcome {
  committed: boolean;
  files: string[];
  restoredFiles: string[];
  workspaceUnchanged: boolean;
  rollbackErrorDetail?: string;
  durationMs: number;
  errorCode?: string;
  errorDetail?: string;
}

/**
 * Atomically replaces accepted files in the real workspace using same-directory
 * temp files + rename, with byte snapshots of every target read before the first
 * write. A mid-commit failure restores every touched target byte-for-byte.
 */
function commitAcceptedFiles(
  realWorkspace: string,
  sandboxWorkspace: string,
  allowedTargetFiles: string[],
  dispatchFilesWritten: string[],
): CommitOutcome {
  const started = performance.now();
  const targets = [...new Set((Array.isArray(dispatchFilesWritten) ? dispatchFilesWritten : []).map((item) => String(item || '')))].sort();
  const allowed = new Set<string>();
  for (const item of allowedTargetFiles) {
    const safe = isSafeRelativePath(String(item || '').trim());
    if (safe) allowed.add(safe);
  }
  const pending: Array<{
    file: string;
    realAbs: string;
    sandboxContent: Buffer;
    backup: { content: Buffer; mode: number };
  }> = [];

  try {
    for (const file of targets) {
      const safe = isSafeRelativePath(file);
      if (!safe) throw new Error(`unsafe file path in dispatcher report: ${file.slice(0, 160)}`);
      if (!allowed.has(safe)) throw new Error(`dispatcher wrote outside ticket target files: ${safe}`);
      const realAbs = resolveExistingTarget(realWorkspace, safe);
      const realStat = fs.lstatSync(realAbs);
      if (!realStat.isFile() || realStat.isSymbolicLink()) {
        throw new Error(`real workspace target is not a regular file: ${safe}`);
      }
      const backup = { content: fs.readFileSync(realAbs), mode: realStat.mode & 0o777 };
      const sandboxAbs = resolveExistingTarget(sandboxWorkspace, safe);
      const sandboxStat = fs.lstatSync(sandboxAbs);
      if (!sandboxStat.isFile() || sandboxStat.isSymbolicLink()) {
        throw new Error(`sandbox target is not a regular file: ${safe}`);
      }
      pending.push({ file: safe, realAbs, sandboxContent: fs.readFileSync(sandboxAbs), backup });
    }
  } catch (err) {
    return {
      committed: false,
      files: targets,
      restoredFiles: [],
      workspaceUnchanged: true,
      durationMs: round2(performance.now() - started),
      errorCode: 'COMMIT_FAILED',
      errorDetail: `pre-commit validation failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (pending.length === 0) {
    return {
      committed: true,
      files: [],
      restoredFiles: [],
      workspaceUnchanged: true,
      durationMs: round2(performance.now() - started),
    };
  }

  const realRoot = fs.realpathSync(realWorkspace);
  const committedItems: typeof pending = [];
  try {
    for (const item of pending) {
      atomicWriteFile(item.realAbs, item.sandboxContent, item.backup.mode);
      if (fs.lstatSync(item.realAbs).isSymbolicLink() || !isCanonicalWithin(realRoot, fs.realpathSync(item.realAbs))) {
        throw new Error(`post-write canonical verification failed: ${item.file}`);
      }
      committedItems.push(item);
    }
    return {
      committed: true,
      files: pending.map((item) => item.file),
      restoredFiles: [],
      workspaceUnchanged: true,
      durationMs: round2(performance.now() - started),
    };
  } catch (err) {
    const writeError = err instanceof Error ? err.message : String(err);
    const restoredFiles: string[] = [];
    const restoreErrors: string[] = [];
    for (const item of [...committedItems].reverse()) {
      try {
        restoreBackup(item.realAbs, item.backup);
        if (fs.lstatSync(item.realAbs).isSymbolicLink() || !isCanonicalWithin(realRoot, fs.realpathSync(item.realAbs))) {
          throw new Error(`post-rollback canonical verification failed: ${item.file}`);
        }
        restoredFiles.push(item.file);
      } catch (restoreErr) {
        restoreErrors.push(`${item.file}: ${restoreErr instanceof Error ? restoreErr.message : String(restoreErr)}`);
      }
    }
    const failedItem = pending[committedItems.length];
    if (failedItem && !restoredFiles.includes(failedItem.file)) {
      try {
        restoreBackup(failedItem.realAbs, failedItem.backup);
      } catch (restoreErr) {
        restoreErrors.push(`${failedItem.file}: ${restoreErr instanceof Error ? restoreErr.message : String(restoreErr)}`);
      }
    }
    return {
      committed: false,
      files: pending.map((item) => item.file),
      restoredFiles,
      workspaceUnchanged: restoreErrors.length === 0,
      ...(restoreErrors.length > 0 ? { rollbackErrorDetail: restoreErrors.join(' | ') } : {}),
      durationMs: round2(performance.now() - started),
      errorCode: 'COMMIT_FAILED',
      errorDetail: `atomic commit failed: ${writeError}`,
    };
  }
}

/**
 * Reads every regular file in a confined workspace into a relative-path map.
 *
 * Enforces MemoryBudgetGuard limits incrementally: each file's declared size is
 * checked before reading and the actual bytes are re-checked afterwards, and
 * the cumulative payload is bounded by the context ceiling. Violations throw
 * MemoryBudgetError (`PAYLOAD_LIMIT_EXCEEDED`, `CONTEXT_LIMIT_EXCEEDED` or
 * `MEMORY_BUDGET_EXCEEDED`) so healing fails closed instead of materializing
 * an unbounded workspace.
 *
 * Time O(files + bytes read up to the context ceiling); space O(map size)
 * bounded by guard.maxContextBytes.
 */
export function readWorkspaceFileMap(
  rootDir: string,
  options: { guard?: MemoryBudgetGuard } = {},
): Record<string, string> {
  const guard = options.guard ?? new MemoryBudgetGuard();
  const realRoot = fs.realpathSync(rootDir);
  const files: Record<string, string> = {};
  let totalBytes = 0;
  let fileCount = 0;

  const payloadLimitError = (label: string, bytes: number): MemoryBudgetError => {
    const snapshot = guard.assertWithinBudget(label);
    return new MemoryBudgetError(
      'PAYLOAD_LIMIT_EXCEEDED',
      `Workspace file "${label}" (${bytes} bytes) exceeds payload limit (${guard.maxPayloadBytes} bytes).`,
      snapshot,
    );
  };

  const readRegularFile = (realAbs: string, relative: string, declaredSize: number): string => {
    const label = `workspace:${relative}`;
    if (declaredSize > guard.maxPayloadBytes) {
      throw payloadLimitError(label, declaredSize);
    }
    const buffer = fs.readFileSync(realAbs);
    // Re-check after reading in case the file grew between stat and read.
    guard.assertPayloadSize(buffer, label);
    totalBytes += buffer.byteLength;
    if (totalBytes > guard.maxContextBytes) {
      const snapshot = guard.assertWithinBudget('workspace-file-map');
      throw new MemoryBudgetError(
        'CONTEXT_LIMIT_EXCEEDED',
        `Workspace context after "${relative}" (${totalBytes} bytes across ${fileCount + 1} files) exceeds limit (${guard.maxContextBytes} bytes).`,
        snapshot,
      );
    }
    fileCount += 1;
    return buffer.toString('utf8');
  };

  const walk = (dir: string, prefix: string): void => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name === '.git') continue;
      const abs = path.join(dir, entry.name);
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const stat = fs.lstatSync(abs);
      if (stat.isSymbolicLink()) {
        throw new BlueprintSecurityError('PATH_ESCAPE', `symlink is forbidden in workspace: ${relative}`);
      }
      const realAbs = fs.realpathSync(abs);
      if (!isCanonicalWithin(realRoot, realAbs)) {
        throw new BlueprintSecurityError('PATH_ESCAPE', `workspace entry canonical path escaped root: ${relative}`);
      }
      // Generated cache directories/files are not project sources and may
      // contain binary artifacts that fail safe-path validation. Checked
      // after symlink/canonical validation so named symlinks still fail closed.
      if (
        stat.isDirectory() &&
        (entry.name === '__pycache__' || entry.name === '.pytest_cache' || entry.name === 'node_modules')
      ) {
        continue;
      }
      if (stat.isFile() && /\.(pyc|pyo)$/i.test(entry.name)) continue;
      if (stat.isDirectory()) walk(realAbs, relative);
      else if (stat.isFile()) files[relative] = readRegularFile(realAbs, relative, stat.size);
    }
  };
  walk(realRoot, '');
  return files;
}

/** Materializes a healed candidate file map into a fresh confined directory. */
function materializeHealingCandidate(
  sandboxRoot: string,
  candidateDir: string,
  files: Record<string, string>,
): void {
  const realSandboxRoot = fs.realpathSync(sandboxRoot);
  const resolvedCandidate = path.resolve(candidateDir);
  if (!isCanonicalWithin(realSandboxRoot, resolvedCandidate)) {
    throw new BlueprintSecurityError('PATH_ESCAPE', 'healing candidate directory escaped sandbox root');
  }
  fs.mkdirSync(resolvedCandidate, { recursive: true });
  const realCandidate = fs.realpathSync(resolvedCandidate);
  if (!isCanonicalWithin(realSandboxRoot, realCandidate)) {
    throw new BlueprintSecurityError('PATH_ESCAPE', 'healing candidate canonical path escaped sandbox root');
  }
  for (const [relativePath, content] of Object.entries(files)) {
    const safe = isSafeRelativePath(relativePath);
    if (!safe) {
      throw new BlueprintSecurityError('UNSAFE_PATH', `healing candidate contains unsafe path: ${relativePath.slice(0, 160)}`);
    }
    const target = path.resolve(realCandidate, ...safe.split('/'));
    if (!isCanonicalWithin(realCandidate, target)) {
      throw new BlueprintSecurityError('PATH_ESCAPE', `healing candidate path escaped workspace: ${safe}`);
    }
    const parent = path.dirname(target);
    fs.mkdirSync(parent, { recursive: true });
    if (!isCanonicalWithin(realCandidate, fs.realpathSync(parent))) {
      throw new BlueprintSecurityError('PATH_ESCAPE', `healing candidate parent escaped workspace: ${safe}`);
    }
    fs.writeFileSync(target, String(content), 'utf8');
  }
}

function changedFilePaths(before: Record<string, string>, after: Record<string, string>): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter((key) => before[key] !== after[key]).sort();
}

/** Bounded failure digest fed to deterministic diagnosis (never unbounded output). */
function buildHealingDigest(verification: DeterministicVerificationReport): string {
  const failed = verification.steps.filter((step) => !step.passed);
  const passed = verification.steps.filter((step) => step.passed);
  const blocks: string[] = [];
  for (const step of [...failed, ...passed]) {
    const block = [
      `[${step.id}] ${step.title}`,
      step.errorDetail || '',
      step.stderr || '',
      step.stdout || '',
    ]
      .filter(Boolean)
      .join('\n');
    if (block.trim()) blocks.push(block);
  }
  if (verification.errorDetail) blocks.push(`error: ${verification.errorDetail}`);
  const digest = blocks.join('\n');
  return digest.length > HEAL_ERROR_DIGEST_CHARS ? digest.slice(0, HEAL_ERROR_DIGEST_CHARS) : digest;
}

function verificationRuntimeForBlueprint(
  blueprint: CommercialBlueprint,
): ExecutionVerifySummary['runtime'] {
  if (blueprint.ecosystem === 'python') return 'python3';
  if (blueprint.ecosystem === 'nodejs' || blueprint.ecosystem === 'typescript') return 'node';
  return 'toolchain-command';
}

/** Maps the deterministic verification report onto the healer's summary shape. */
function toExecutionVerifySummary(
  report: DeterministicVerificationReport,
  blueprint: CommercialBlueprint,
  digestOverride?: string,
): ExecutionVerifySummary {
  const failedStep = report.steps.find((step) => !step.passed);
  const testSteps = report.steps.filter((step) => step.kind === 'test').length;
  return {
    ranRealTests: report.ran && testSteps > 0,
    runtime: verificationRuntimeForBlueprint(blueprint),
    testsExecuted: testSteps,
    testsPassed: report.passed ? testSteps : 0,
    redTeamPassed: report.passed,
    exitCode: report.passed ? 0 : (failedStep?.exitCode ?? 1),
    outputSnippet: digestOverride ?? buildHealingDigest(report),
  };
}

/* ---------------------------------- routing -------------------------------- */

function buildRouteSummary(fleetPlan: FleetMissionPlan, forcedFallback: boolean): V6RouteSummary {
  const lead = fleetPlan.squad[0];
  if (!lead) throw new V6PipelineError('ROUTING_FAILED', 'fleet routing produced no lead specialist');
  return {
    fleetPlanId: fleetPlan.id,
    agentId: lead.agentId,
    labelAr: lead.labelAr,
    labelEn: lead.labelEn,
    role: lead.role,
    title: fleetPlan.title,
    detectedLanguages: [...fleetPlan.detectedLanguages],
    confidence: {
      level: fleetPlan.confidence.level,
      score: fleetPlan.confidence.score,
      rationale: [...fleetPlan.confidence.rationale],
    },
    matchedKeywords: [...lead.matchedKeywords],
    forcedFallback,
    gates: [...fleetPlan.gates],
    squad: fleetPlan.squad.map((member) => ({
      agentId: member.agentId,
      role: member.role,
      score: member.score,
    })),
  };
}

/**
 * Deterministically routes one micro-ticket to an implementable lead specialist.
 * If the primary router selects an advisory-only role (or fails), it falls back
 * to the language's primary implementable agents in roster order. Time O(languages
 * × primary agents); space O(plan).
 */
export function resolveTicketRouting(params: ResolveTicketRoutingParams): TicketRoutingResolution {
  const { blueprint, ticket } = params;
  const brief = String(params.brief ?? '').trim() || blueprint.descriptionEn;
  const targetLang = String(params.targetLang ?? 'ar').trim() || 'ar';
  const mission = [
    `Micro-ticket ${ticket.id}: ${ticket.titleEn}`,
    `Objective: ${ticket.objective || ticket.titleEn}`,
    `Mission brief: ${brief.slice(0, 1_200)}`,
    `Owned files: ${ticket.files.join(', ')}`,
  ].join('\n').slice(0, 12_000);
  const title = `${blueprint.titleEn} — ${ticket.id}`;
  const evidence = [
    ...ticket.acceptance.slice(0, 3),
    `Verification gate: ${blueprint.testCommand}`,
  ].slice(0, 6);
  const reportLanguage: FleetReportLanguage =
    params.reportLanguage ?? (targetLang.toLowerCase().startsWith('en') ? 'en' : 'ar');
  const baseInput: FleetRouteInput = {
    mission,
    title,
    targetLanguage: blueprint.language,
    fileHints: ticket.files,
    maxAgents: 1,
    reportLanguage,
    evidence,
  };

  let initialPlan: FleetMissionPlan | null = null;
  const errors: string[] = [];
  try {
    initialPlan = routeFleetMission(baseInput);
    const lead = initialPlan.squad[0];
    if (lead && getFleetAgent(lead.agentId)?.canImplement) {
      return { fleetPlan: initialPlan, forcedFallback: false, summary: buildRouteSummary(initialPlan, false) };
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  const candidateLanguageIds: string[] = [];
  if (initialPlan) {
    for (const languageId of initialPlan.detectedLanguages) candidateLanguageIds.push(languageId);
  }
  for (const file of ticket.files) {
    for (const languageId of languagesForFile(file)) candidateLanguageIds.push(languageId);
  }
  const resolvedBlueprintLanguage = resolveFleetLanguage(blueprint.language);
  if (resolvedBlueprintLanguage) candidateLanguageIds.push(resolvedBlueprintLanguage.id);
  if (blueprint.ecosystem) candidateLanguageIds.push(String(blueprint.ecosystem).toLowerCase());
  for (const language of FLEET_LANGUAGES) {
    if (language.ecosystem === blueprint.ecosystem) candidateLanguageIds.push(language.id);
  }

  const seenLanguageIds = new Set<string>();
  for (const rawLanguageId of candidateLanguageIds) {
    const languageId = String(rawLanguageId || '').trim().toLowerCase();
    if (!languageId || seenLanguageIds.has(languageId)) continue;
    seenLanguageIds.add(languageId);
    const language = getFleetLanguage(languageId);
    if (!language) continue;
    for (const agentId of language.primaryAgents) {
      const agent = getFleetAgent(agentId);
      if (!agent || !agent.canImplement) continue;
      try {
        const fallbackPlan = routeFleetMission({ ...baseInput, agentId: agent.id });
        const lead = fallbackPlan.squad[0];
        if (lead && lead.agentId === agent.id && getFleetAgent(lead.agentId)?.canImplement) {
          return { fleetPlan: fallbackPlan, forcedFallback: true, summary: buildRouteSummary(fallbackPlan, true) };
        }
      } catch (err) {
        errors.push(`${agent.id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  throw new V6PipelineError(
    'ROUTING_FAILED',
    `unable to route ticket ${ticket.id} to an implementable specialist${errors.length > 0 ? ` (${errors.slice(0, 3).join(' | ')})` : ''}`,
  );
}

/* ------------------------------ plan preparation ---------------------------- */

interface PreparedTicket {
  blueprint: CommercialBlueprint;
  plan: CommercialMissionPlan;
  ticket: MicroTicket;
  ticketIndex: number;
  realWorkspace: string;
  baseRoots: string[];
}

function preparePlan(
  params: { blueprintId?: string; brief?: string; targetLang?: string; plan?: unknown },
  allowSuppliedPlan: boolean,
): { blueprint: CommercialBlueprint; plan: CommercialMissionPlan } {
  let suppliedPlan: CommercialMissionPlan | null = null;
  let blueprintId = params.blueprintId == null ? '' : String(params.blueprintId).trim();
  if (allowSuppliedPlan && params.plan !== undefined) {
    suppliedPlan = parsePlanObject(params.plan);
    if (blueprintId && blueprintId !== suppliedPlan.blueprintId) {
      throw new V6PipelineError(
        'INVALID_PLAN',
        `plan blueprintId "${suppliedPlan.blueprintId}" does not match requested blueprint "${blueprintId}"`,
      );
    }
    blueprintId = suppliedPlan.blueprintId;
  }
  if (!blueprintId) throw new V6PipelineError('UNKNOWN_BLUEPRINT', 'blueprintId is required');
  const blueprint = requireBlueprint(blueprintId);
  if (suppliedPlan) {
    if (suppliedPlan.blueprintId !== blueprint.id) {
      throw new V6PipelineError('INVALID_PLAN', `plan does not belong to blueprint ${blueprint.id}`);
    }
    return { blueprint, plan: suppliedPlan };
  }
  const rawBrief = params.brief == null ? '' : String(params.brief).trim();
  const targetLang = params.targetLang == null ? 'ar' : String(params.targetLang).trim() || 'ar';
  const plan = decomposeCommercialMission({
    brief: rawBrief || blueprint.descriptionEn,
    blueprintId: blueprint.id,
    targetLang,
  });
  return { blueprint, plan };
}

function prepareTicketContext(
  realWorkspace: string,
  baseRoots: string[],
  params: ExecuteV6TicketParams,
): PreparedTicket {
  const { blueprint, plan } = preparePlan(params, true);
  let ticket: MicroTicket;
  let ticketIndex: number;
  if (params.ticket !== undefined) {
    ticket = parseTicketObject(params.ticket, 'INVALID_TICKET', 'ticket');
    const requestedId = params.ticketId == null ? '' : String(params.ticketId).trim();
    if (requestedId && requestedId !== ticket.id) {
      throw new V6PipelineError('INVALID_TICKET', `ticket object id "${ticket.id}" does not match ticketId "${requestedId}"`);
    }
    ticketIndex = plan.tickets.findIndex((item) => item.id === ticket.id);
    if (ticketIndex < 0) {
      throw new V6PipelineError('INVALID_TICKET', `ticket "${ticket.id}" is not part of plan ${plan.id}`);
    }
  } else {
    const ticketId = params.ticketId == null ? '' : String(params.ticketId).trim();
    if (!ticketId) throw new V6PipelineError('INVALID_TICKET', 'ticketId is required when no ticket object is supplied');
    ticketIndex = plan.tickets.findIndex((item) => item.id === ticketId);
    if (ticketIndex < 0) {
      throw new V6PipelineError('INVALID_TICKET', `ticket "${ticketId}" was not found in plan ${plan.id}`);
    }
    ticket = plan.tickets[ticketIndex];
  }
  assertTicketTargetsExist(realWorkspace, ticket);
  return { blueprint, plan, ticket, ticketIndex, realWorkspace, baseRoots };
}

/* ------------------------------ ticket execution ---------------------------- */

interface RunTicketOptions {
  dispatchTimeoutMs?: number;
  verificationTimeoutMs?: number;
  verificationEnv?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  deps?: V6PipelineDeps;
}

function makeTicketBase(prep: PreparedTicket, agentId: FleetAgentId, routing: V6RouteSummary) {
  const { blueprint, plan, ticket, ticketIndex, realWorkspace } = prep;
  return {
    contract: V6_PIPELINE_CONTRACT,
    kind: 'ticket' as const,
    planId: plan.id,
    blueprintId: blueprint.id,
    ticketId: ticket.id,
    ticketIndex,
    ticketCount: plan.tickets.length,
    ticket: {
      ...ticket,
      files: [...ticket.files],
      dependsOn: [...ticket.dependsOn],
      acceptance: [...ticket.acceptance],
    },
    workspaceDir: realWorkspace,
    agentId,
    routing,
  };
}

/** Compact forensic evidence for audit entries; never includes unbounded output. */
function verificationEvidence(verification: DeterministicVerificationReport) {
  return verification.steps.map((step) => ({
    id: step.id,
    kind: step.kind,
    passed: step.passed,
    exitCode: step.exitCode,
    signal: step.signal,
    durationMs: step.durationMs,
    stdoutTruncated: step.stdoutTruncated,
    stderrTruncated: step.stderrTruncated,
    errorCode: step.errorCode ?? null,
  }));
}

async function runPreparedTicket(prep: PreparedTicket, options: RunTicketOptions): Promise<V6TicketExecutionReport> {
  const { blueprint, plan, ticket, ticketIndex, realWorkspace, baseRoots } = prep;
  const deps = options.deps || {};
  const ticketCount = plan.tickets.length;
  const startedAt = new Date().toISOString();
  const startedClock = performance.now();
  const auditTarget = `${plan.id}/${ticket.id}`;

  const emitEvent = (event: V6PipelineEvent): void => {
    try {
      deps.onEvent?.(event);
    } catch {
      // Telemetry observers are isolated: a broken SSE/UI listener must never
      // abort verification or leave a committed ticket without a report.
    }
  };
  const audit = (action: string, outcome: unknown, detail?: string): void => {
    try {
      deps.audit?.({
        action,
        target: auditTarget,
        outcome,
        ...(detail ? { detail: detail.slice(0, 800) } : {}),
      });
    } catch {
      // Audit sink failures are swallowed for the same isolation guarantee.
    }
  };
  const progress = (
    phase: V6ProgressPhase,
    status: V6ProgressStatus,
    agentId: FleetAgentId | null,
  ): void => {
    emitEvent({
      type: 'v6.ticket_progress',
      planId: plan.id,
      blueprintId: blueprint.id,
      ticketId: ticket.id,
      ticketIndex,
      ticketCount,
      phase,
      status,
      percent: progressPercent(phase, status),
      agentId,
      at: new Date().toISOString(),
    });
  };

  progress('routing', 'running', null);
  let routing: TicketRoutingResolution;
  try {
    routing = resolveTicketRouting({
      blueprint,
      ticket,
      brief: plan.brief,
      targetLang: plan.targetLang,
    });
  } catch (err) {
    const code = err instanceof V6PipelineError ? err.code : 'ROUTING_FAILED';
    const detail = err instanceof Error ? err.message : String(err);
    progress('routing', 'failed', null);
    audit('v6.route', { status: 'failed', errorCode: code }, detail);
    if (err instanceof V6PipelineError) throw err;
    throw new V6PipelineError('ROUTING_FAILED', detail);
  }
  const leadAgentId = routing.summary.agentId;
  progress('routing', 'completed', leadAgentId);
  audit(
    'v6.route',
    {
      status: 'completed',
      agentId: leadAgentId,
      fleetPlanId: routing.summary.fleetPlanId,
      forcedFallback: routing.forcedFallback,
      detectedLanguages: routing.summary.detectedLanguages,
      confidence: routing.summary.confidence.level,
      stageIndex: 1,
    },
    ticket.titleEn,
  );

  const base = makeTicketBase(prep, leadAgentId, routing.summary);
  let sandboxDir: string | null = null;
  const removeSandbox = (): { discarded: boolean; durationMs: number } => {
    const cleanupStarted = performance.now();
    if (!sandboxDir) return { discarded: true, durationMs: 0 };
    const target = sandboxDir;
    try {
      fs.rmSync(target, { recursive: true, force: true, maxRetries: 6, retryDelay: 60 });
    } catch {
      // Second pass below; the report records whether the directory survived.
    }
    if (fs.existsSync(target)) {
      try {
        fs.rmSync(target, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 });
      } catch {
        // Best-effort cleanup; os temp directory may be swept later.
      }
    }
    const discarded = !fs.existsSync(target);
    if (discarded) sandboxDir = null;
    return { discarded, durationMs: round2(performance.now() - cleanupStarted) };
  };

  interface FailureFinalizeInput {
    errorCode: string;
    errorDetail: string;
    dispatch: FleetDispatchReport;
    verification: DeterministicVerificationReport;
    commit: V6CommitReport;
    restoredFiles: string[];
    workspaceUnchanged: boolean;
    rollbackErrorDetail?: string;
  }

  const finishRollback = (input: FailureFinalizeInput): V6TicketExecutionReport => {
    const cleanup = removeSandbox();
    const rollbackReport: V6RollbackReport = {
      performed: true,
      restoredFiles: [...input.restoredFiles],
      discardedSandbox: cleanup.discarded,
      realWorkspaceUnchanged: input.workspaceUnchanged,
      durationMs: cleanup.durationMs,
      errorCode: input.errorCode,
      reason: input.errorDetail.slice(0, 800),
      ...(input.rollbackErrorDetail ? { errorDetail: input.rollbackErrorDetail.slice(0, 800) } : {}),
    };
    const finishedAt = new Date().toISOString();
    const durationMs = round2(performance.now() - startedClock);
    const report: V6TicketExecutionReport = {
      ...base,
      phase: 'rollback',
      startedAt,
      finishedAt,
      durationMs,
      passed: false,
      accepted: false,
      rolledBack: true,
      verificationRan: false,
      filesWritten: [],
      dispatch: input.dispatch,
      verification: input.verification,
      commit: input.commit,
      rollback: rollbackReport,
      errorCode: input.errorCode,
      errorDetail: input.errorDetail.slice(0, 2_000),
    };
    progress('rollback', 'failed', leadAgentId);
    audit(
      'v6.rollback',
      {
        status: 'failed',
        reason: input.errorCode,
        restoredFiles: rollbackReport.restoredFiles,
        discardedSandbox: rollbackReport.discardedSandbox,
        realWorkspaceUnchanged: rollbackReport.realWorkspaceUnchanged,
        errorCode: input.errorCode,
      },
      input.errorDetail,
    );
    emitEvent({
      type: 'v6.ticket_complete',
      planId: plan.id,
      blueprintId: blueprint.id,
      ticketId: ticket.id,
      ticketIndex,
      ticketCount,
      passed: false,
      accepted: false,
      rolledBack: true,
      verificationRan: false,
      filesWritten: [],
      errorCode: input.errorCode,
      at: new Date().toISOString(),
    });
    audit(
      'v6.ticket_complete',
      {
        passed: false,
        accepted: false,
        rolledBack: true,
        verificationRan: false,
        filesWritten: 0,
        errorCode: input.errorCode,
        durationMs,
      },
      input.errorDetail,
    );
    return report;
  };

  const finishAccept = (input: {
    dispatch: FleetDispatchReport;
    verification: DeterministicVerificationReport;
    commit: V6CommitReport;
    filesWritten: string[];
  }): V6TicketExecutionReport => {
    const cleanup = removeSandbox();
    const rollbackReport: V6RollbackReport = {
      performed: false,
      restoredFiles: [],
      discardedSandbox: cleanup.discarded,
      realWorkspaceUnchanged: false,
      durationMs: cleanup.durationMs,
    };
    const finishedAt = new Date().toISOString();
    const durationMs = round2(performance.now() - startedClock);
    const report: V6TicketExecutionReport = {
      ...base,
      phase: 'accept',
      startedAt,
      finishedAt,
      durationMs,
      passed: true,
      accepted: true,
      rolledBack: false,
      verificationRan: true,
      filesWritten: [...input.filesWritten],
      dispatch: input.dispatch,
      verification: input.verification,
      commit: input.commit,
      rollback: rollbackReport,
    };
    progress('accept', 'completed', leadAgentId);
    audit(
      'v6.accept',
      {
        status: 'completed',
        files: report.filesWritten,
        verificationRan: true,
        steps: input.verification.steps.length,
        evidence: verificationEvidence(input.verification),
        method: input.commit.method,
      },
      ticket.titleEn,
    );
    emitEvent({
      type: 'v6.ticket_complete',
      planId: plan.id,
      blueprintId: blueprint.id,
      ticketId: ticket.id,
      ticketIndex,
      ticketCount,
      passed: true,
      accepted: true,
      rolledBack: false,
      verificationRan: true,
      filesWritten: report.filesWritten,
      at: new Date().toISOString(),
    });
    audit(
      'v6.ticket_complete',
      {
        passed: true,
        accepted: true,
        rolledBack: false,
        verificationRan: true,
        filesWritten: report.filesWritten.length,
        durationMs,
      },
      ticket.titleEn,
    );
    return report;
  };

  const noCommit: V6CommitReport = {
    attempted: false,
    committed: false,
    files: [],
    method: 'atomic-temp-rename',
    durationMs: 0,
  };

  const makeAbortedDispatch = (errorDetail: string, workspaceDir?: string): FleetDispatchReport => {
    const now = new Date().toISOString();
    return {
      contract: FLEET_CONTRACT_VERSION,
      planId: routing.fleetPlan.id,
      mode: 'implement',
      ...(workspaceDir ? { workspaceDir } : {}),
      startedAt: now,
      finishedAt: now,
      stages: [],
      filesWritten: [],
      passed: false,
      verificationRan: false,
      errorCode: 'ABORTED',
      errorDetail: errorDetail.slice(0, 800),
    };
  };

  const makeSkippedVerification = (summary: string, errorDetail: string): DeterministicVerificationReport => ({
    ran: false,
    passed: false,
    command: blueprint.testCommand,
    steps: [],
    durationMs: 0,
    summary,
    errorDetail: errorDetail.slice(0, 2_000),
  });

  const finishAbortBeforeVerification = (
    dispatch: FleetDispatchReport,
    errorDetail: string,
  ): V6TicketExecutionReport => {
    const verification = makeSkippedVerification(
      'Skipped: execution aborted (ABORTED) before deterministic verification.',
      errorDetail,
    );
    audit(
      'v6.verification',
      {
        ran: false,
        passed: false,
        skipped: true,
        steps: 0,
        evidence: [],
        errorCode: 'ABORTED',
        durationMs: 0,
      },
      errorDetail,
    );
    return finishRollback({
      errorCode: 'ABORTED',
      errorDetail,
      dispatch,
      verification,
      commit: noCommit,
      restoredFiles: [],
      workspaceUnchanged: true,
    });
  };

  if (options.signal?.aborted) {
    const errorDetail = 'v6 execution aborted before sandbox dispatch';
    return finishAbortBeforeVerification(makeAbortedDispatch(errorDetail), errorDetail);
  }

  const verificationTimeoutMs = Math.max(50, Math.min(300_000, Number(options.verificationTimeoutMs) || 120_000));

  interface HealingAttemptOutcome {
    accepted: boolean;
    aborted: boolean;
    verification?: DeterministicVerificationReport;
    commitFiles?: string[];
  }

  /**
   * Closed-loop deterministic healing for genuine verification failures.
   *
   * Time O(iterations × candidates × one verification run), bounded by
   * HEAL_MAX_ITERATIONS=2, 6 candidates per iteration and one mandatory fresh
   * re-verification. Space O(project file map) held only inside the sandbox.
   * Any scope/limit/abort/re-verification failure rejects the healed state so
   * the caller rolls back atomically with the original error code.
   */
  const attemptClosedLoopHealing = async (
    sandboxWorkspace: string,
    originalVerification: DeterministicVerificationReport,
    originalErrorCode: string,
    initialFilesWritten: string[],
  ): Promise<HealingAttemptOutcome> => {
    const sandboxRoot = sandboxDir;
    if (!sandboxRoot) return { accepted: false, aborted: false };
    const targetSet = new Set(ticket.files.map((file) => isSafeRelativePath(file.trim()) || file.trim()));
    let healOutcome: HealingOutcome | null = null;
    let reVerification: DeterministicVerificationReport | null = null;
    let healChanged: string[] = [];
    let failureReason = '';
    let aborted = false;
    let accepted = false;
    let commitFiles: string[] = [];
    let digestChars = 0;

    try {
      const baselineFiles = readWorkspaceFileMap(sandboxWorkspace);
      const baselineVerification = toExecutionVerifySummary(originalVerification, blueprint);
      digestChars = baselineVerification.outputSnippet.length;
      const outcome = await healProject({
        projectId: Math.max(1, ticketIndex + 1),
        files: baselineFiles,
        ecosystemKey: blueprint.ecosystem,
        baselineVerification,
        workspaceRoot: sandboxRoot,
        maxIterations: HEAL_MAX_ITERATIONS,
        breaker: new HealCycleBreaker(),
        verify: async (candidateFiles, candidateWorkspaceDir) => {
          if (options.signal?.aborted) throw new Error('HEAL_ABORTED');
          materializeHealingCandidate(sandboxRoot, candidateWorkspaceDir, candidateFiles);
          const candidateReport = await runDeterministicVerification({
            workspaceDir: candidateWorkspaceDir,
            blueprint,
            targetFiles: ticket.files,
            signal: options.signal,
            timeoutMs: verificationTimeoutMs,
            overallTimeoutMs: verificationTimeoutMs,
            ...(options.verificationEnv ? { env: options.verificationEnv } : {}),
          });
          if (options.signal?.aborted) throw new Error('HEAL_ABORTED');
          return toExecutionVerifySummary(candidateReport, blueprint);
        },
      });
      healOutcome = outcome;
      healChanged = changedFilePaths(baselineFiles, outcome.files);

      if (outcome.report.status !== 'improved' || outcome.report.attempts.length === 0) {
        failureReason = `healer ${outcome.report.status} with ${outcome.report.attempts.length} accepted attempt(s)`;
      } else if (healChanged.length === 0) {
        failureReason = 'healer reported no changed files';
      } else if (healChanged.some((file) => !targetSet.has(file))) {
        failureReason = `healer changed files outside ticket targets: ${healChanged
          .filter((file) => !targetSet.has(file))
          .slice(0, 5)
          .join(', ')}`;
      } else if (healChanged.length > HEAL_MAX_CHANGED_FILES) {
        failureReason = `healer changed ${healChanged.length} files (limit ${HEAL_MAX_CHANGED_FILES})`;
      } else if (
        healChanged.reduce(
          (sum, file) => sum + Buffer.byteLength(String(outcome.files[file] ?? ''), 'utf8'),
          0,
        ) > HEAL_MAX_CHANGED_BYTES
      ) {
        failureReason = `healer changes exceed ${HEAL_MAX_CHANGED_BYTES} bytes`;
      } else {
        for (const relativePath of healChanged) {
          const content = outcome.files[relativePath];
          if (typeof content !== 'string') {
            throw new Error(`healer removed target file content: ${relativePath}`);
          }
          const realAbs = resolveExistingTarget(sandboxWorkspace, relativePath);
          const mode = fs.lstatSync(realAbs).mode & 0o777;
          atomicWriteFile(realAbs, Buffer.from(content, 'utf8'), mode);
        }
        if (options.signal?.aborted) {
          aborted = true;
          failureReason = 'healing aborted by caller signal before re-verification';
        } else {
          reVerification = await runDeterministicVerification({
            workspaceDir: sandboxWorkspace,
            blueprint,
            targetFiles: ticket.files,
            signal: options.signal,
            timeoutMs: verificationTimeoutMs,
            overallTimeoutMs: verificationTimeoutMs,
            ...(options.verificationEnv ? { env: options.verificationEnv } : {}),
          });
          if (options.signal?.aborted) {
            aborted = true;
            failureReason = 'healing aborted by caller signal during re-verification';
          } else if (reVerification.steps.length > HEAL_MAX_VERIFICATION_STAGES) {
            failureReason = `re-verification produced ${reVerification.steps.length} stages (limit ${HEAL_MAX_VERIFICATION_STAGES})`;
          } else if (!reVerification.passed) {
            failureReason = `mandatory re-verification failed: ${reVerification.errorCode || 'VERIFICATION_FAILED'}`;
          } else {
            accepted = true;
            commitFiles = [...new Set([...initialFilesWritten, ...healChanged])].sort();
          }
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (options.signal?.aborted || message === 'HEAL_ABORTED') {
        aborted = true;
        failureReason = 'healing aborted by caller signal';
      } else {
        failureReason = `healing error: ${message}`;
      }
    }

    const attemptEvidence = healOutcome
      ? healOutcome.report.attempts.slice(0, HEAL_MAX_ITERATIONS).map((attempt) => ({
          iteration: attempt.iteration,
          patchId: attempt.patchId.slice(0, 120),
          changedFiles: attempt.changedFiles.slice(0, HEAL_MAX_CHANGED_FILES),
          accepted: attempt.accepted,
          scoreBefore: attempt.scoreBefore,
          scoreAfter: attempt.scoreAfter,
          testsBefore: attempt.testsBefore,
          testsAfter: attempt.testsAfter,
          reason: attempt.reason.slice(0, 240),
          issues: attempt.issues.slice(0, 6).map((issue) => ({
            kind: issue.kind,
            file: issue.file ? issue.file.slice(0, 160) : null,
            line: issue.line ?? null,
            message: issue.message.slice(0, 200),
            evidence: issue.evidence.slice(0, 200),
          })),
        }))
      : [];

    audit(
      'v6.healing',
      {
        status: accepted ? 'accepted' : aborted ? 'aborted' : 'rejected',
        originalErrorCode,
        attempts: healOutcome?.report.attempts.length ?? 0,
        healStatus: healOutcome?.report.status ?? null,
        initialScore: healOutcome?.report.initialScore ?? null,
        finalScore: healOutcome?.report.finalScore ?? null,
        changedFiles: healChanged.slice(0, HEAL_MAX_CHANGED_FILES),
        digestChars,
        reVerificationRan: reVerification !== null,
        reVerificationPassed: reVerification?.passed ?? false,
        ...(reVerification?.errorCode ? { reVerificationErrorCode: reVerification.errorCode } : {}),
        failureReason: failureReason.slice(0, 300),
        attemptEvidence,
        ...(reVerification ? { reVerificationEvidence: verificationEvidence(reVerification) } : {}),
      },
      failureReason || healOutcome?.report.summary,
    );

    return {
      accepted,
      aborted,
      ...(reVerification ? { verification: reVerification } : {}),
      ...(commitFiles.length > 0 ? { commitFiles } : {}),
    };
  };

  try {
    const createdAt = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-v6-sandbox-'));
    sandboxDir = assertSafeCommercialTarget(createdAt, {
      allowedRoots: uniqueWorkspaceRoots(baseRoots, path.resolve(os.tmpdir())),
    });
    cloneWorkspace(realWorkspace, sandboxDir);
    const sandboxRoots = uniqueWorkspaceRoots(baseRoots, path.resolve(os.tmpdir()));
    const sandboxWorkspace = sandboxDir;

    if (options.signal?.aborted) {
      const errorDetail = 'v6 execution aborted after sandbox clone before dispatch';
      return finishAbortBeforeVerification(makeAbortedDispatch(errorDetail), errorDetail);
    }

    const dispatchDeps: FleetDispatchDeps = {
      ...(deps.synthesize ? { synthesize: deps.synthesize } : {}),
      ...(deps.resolveModel ? { resolveModel: deps.resolveModel } : {}),
      audit: (entry) => {
        try {
          deps.audit?.(entry);
        } catch {
          // Keep dispatcher audit isolated from the orchestrator observer contract.
        }
      },
      onEvent: (event) => {
        emitEvent(event);
      },
      onPhase: (phaseEvent: FleetPhaseEvent) => {
        const phase: V6ProgressPhase =
          phaseEvent.phase === 'local_generation' ? 'local_generation' : 'security_syntax_gates';
        emitEvent({
          type: 'v6.ticket_progress',
          planId: plan.id,
          blueprintId: blueprint.id,
          ticketId: ticket.id,
          ticketIndex,
          ticketCount,
          phase,
          status: phaseEvent.status,
          percent: progressPercent(phase, phaseEvent.status),
          agentId: phaseEvent.agentId,
          at: new Date().toISOString(),
        });
        if (phaseEvent.status !== 'running') {
          audit(
            phase === 'local_generation' ? 'v6.local_generation' : 'v6.security_syntax_gates',
            {
              status: phaseEvent.status,
              phase,
              agentId: phaseEvent.agentId,
              stageIndex: phaseEvent.stageIndex,
            },
          );
        }
      },
    };

    let dispatch: FleetDispatchReport;
    try {
      dispatch = await dispatchFleetMission({
        plan: routing.fleetPlan,
        mode: 'implement',
        workspaceDir: sandboxWorkspace,
        targetFiles: ticket.files,
        maxStages: 1,
        allowedRoots: sandboxRoots,
        ...(options.dispatchTimeoutMs !== undefined ? { timeoutMs: options.dispatchTimeoutMs } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
        deps: dispatchDeps,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      const now = new Date().toISOString();
      dispatch = {
        contract: FLEET_CONTRACT_VERSION,
        planId: routing.fleetPlan.id,
        mode: 'implement',
        workspaceDir: sandboxWorkspace,
        startedAt: now,
        finishedAt: now,
        stages: [],
        filesWritten: [],
        passed: false,
        verificationRan: false,
        errorCode: 'DISPATCH_FAILED',
        errorDetail: detail.slice(0, 800),
      };
    }

    if (!dispatch.passed) {
      const errorCode = dispatch.errorCode || 'DISPATCH_FAILED';
      const errorDetail = dispatch.errorDetail || 'fleet dispatch failed before deterministic verification';
      const skippedVerification = makeSkippedVerification(
        `Skipped: fleet dispatch failed (${errorCode}) before deterministic verification.`,
        errorDetail,
      );
      audit(
        'v6.verification',
        {
          ran: false,
          passed: false,
          skipped: true,
          steps: 0,
          evidence: [],
          errorCode,
          durationMs: 0,
        },
        errorDetail,
      );
      return finishRollback({
        errorCode,
        errorDetail,
        dispatch,
        verification: skippedVerification,
        commit: noCommit,
        restoredFiles: [],
        workspaceUnchanged: true,
      });
    }

    if (options.signal?.aborted) {
      const errorDetail = 'v6 execution aborted before deterministic verification';
      return finishAbortBeforeVerification(dispatch, errorDetail);
    }

    progress('deterministic_verification', 'running', leadAgentId);
    const verificationStarted = performance.now();

    let verification: DeterministicVerificationReport;
    try {
      verification = await runDeterministicVerification({
        workspaceDir: sandboxWorkspace,
        blueprint,
        targetFiles: ticket.files,
        signal: options.signal,
        timeoutMs: verificationTimeoutMs,
        overallTimeoutMs: verificationTimeoutMs,
        ...(options.verificationEnv ? { env: options.verificationEnv } : {}),
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      verification = {
        ran: true,
        passed: false,
        command: blueprint.testCommand,
        steps: [],
        durationMs: round2(performance.now() - verificationStarted),
        summary: detail,
        errorCode: 'VERIFICATION_FAILED',
        errorDetail: detail,
      };
    }

    let commitFiles: string[] = [...dispatch.filesWritten];

    if (!verification.passed) {
      const errorCode = verification.errorCode || 'VERIFICATION_FAILED';
      const errorDetail = verification.errorDetail || verification.summary;
      audit(
        'v6.verification',
        {
          ran: verification.ran,
          passed: false,
          skipped: false,
          steps: verification.steps.length,
          failedStep: verification.steps.find((step) => !step.passed)?.id ?? null,
          evidence: verificationEvidence(verification),
          errorCode,
          durationMs: verification.durationMs,
        },
        errorDetail,
      );
      // Closed-loop deterministic healing applies only to genuine
      // verification failures — caller aborts and deadline exhaustion must
      // roll back immediately without spawning repair work.
      if (errorCode === 'ABORTED' || errorCode === 'VERIFICATION_TIMEOUT') {
        progress('deterministic_verification', 'failed', leadAgentId);
        return finishRollback({
          errorCode,
          errorDetail,
          dispatch,
          verification,
          commit: noCommit,
          restoredFiles: [],
          workspaceUnchanged: true,
        });
      }
      const healOutcome = await attemptClosedLoopHealing(
        sandboxWorkspace,
        verification,
        errorCode,
        dispatch.filesWritten,
      );
      if (healOutcome.accepted && healOutcome.verification) {
        verification = healOutcome.verification;
        commitFiles = healOutcome.commitFiles ?? [...dispatch.filesWritten];
      } else if (healOutcome.aborted) {
        progress('deterministic_verification', 'failed', leadAgentId);
        return finishRollback({
          errorCode: 'ABORTED',
          errorDetail: 'v6 execution aborted during closed-loop healing',
          dispatch,
          verification,
          commit: noCommit,
          restoredFiles: [],
          workspaceUnchanged: true,
        });
      } else {
        progress('deterministic_verification', 'failed', leadAgentId);
        return finishRollback({
          errorCode,
          errorDetail,
          dispatch,
          verification,
          commit: noCommit,
          restoredFiles: [],
          workspaceUnchanged: true,
        });
      }
    }

    progress('deterministic_verification', 'completed', leadAgentId);
    audit(
      'v6.verification',
      {
        ran: true,
        passed: true,
        skipped: false,
        steps: verification.steps.length,
        failedStep: null,
        evidence: verificationEvidence(verification),
        errorCode: null,
        durationMs: verification.durationMs,
      },
      verification.summary,
    );

    if (options.signal?.aborted) {
      const errorDetail = 'v6 execution aborted before atomic commit';
      return finishRollback({
        errorCode: 'ABORTED',
        errorDetail,
        dispatch,
        verification,
        commit: noCommit,
        restoredFiles: [],
        workspaceUnchanged: true,
      });
    }

    const commitOutcome = commitAcceptedFiles(
      realWorkspace,
      sandboxWorkspace,
      ticket.files,
      commitFiles,
    );
    const commitReport: V6CommitReport = {
      attempted: true,
      committed: commitOutcome.committed,
      files: commitOutcome.committed ? commitOutcome.files : [],
      method: 'atomic-temp-rename',
      durationMs: commitOutcome.durationMs,
      ...(commitOutcome.errorCode ? { errorCode: commitOutcome.errorCode } : {}),
      ...(commitOutcome.errorDetail ? { errorDetail: commitOutcome.errorDetail.slice(0, 2_000) } : {}),
    };
    if (!commitOutcome.committed) {
      const errorCode = commitOutcome.errorCode || 'COMMIT_FAILED';
      const errorDetail = commitOutcome.errorDetail || 'atomic commit failed';
      return finishRollback({
        errorCode,
        errorDetail,
        dispatch,
        verification,
        commit: commitReport,
        restoredFiles: commitOutcome.restoredFiles,
        workspaceUnchanged: commitOutcome.workspaceUnchanged,
        ...(commitOutcome.rollbackErrorDetail ? { rollbackErrorDetail: commitOutcome.rollbackErrorDetail } : {}),
      });
    }

    return finishAccept({
      dispatch,
      verification,
      commit: commitReport,
      filesWritten: commitOutcome.files,
    });
  } finally {
    removeSandbox();
  }
}

/* ------------------------------- public API -------------------------------- */

/**
 * Executes one decomposed micro-ticket end-to-end. Time O(workspace clone +
 * model latency + verification steps); space O(workspace size + report).
 */
export async function executeV6Ticket(params: ExecuteV6TicketParams): Promise<V6TicketExecutionReport> {
  const baseRoots = workspaceRoots(params.allowedRoots);
  const realWorkspace = resolveRealWorkspace(params.workspaceDir, baseRoots);
  const prep = prepareTicketContext(realWorkspace, baseRoots, params);
  return runPreparedTicket(prep, {
    dispatchTimeoutMs: params.dispatchTimeoutMs,
    verificationTimeoutMs: params.verificationTimeoutMs,
    verificationEnv: params.deps?.verificationEnv,
    signal: params.signal,
    deps: params.deps,
  });
}

/**
 * Executes the decomposed plan sequentially. Every ticket's target files are
 * verified to exist in the real workspace before any model invocation. The
 * batch stops on the first failed ticket while preserving prior accepted commits.
 */
export async function executeV6Batch(params: ExecuteV6BatchParams): Promise<V6BatchExecutionReport> {
  const baseRoots = workspaceRoots(params.allowedRoots);
  const realWorkspace = resolveRealWorkspace(params.workspaceDir, baseRoots);
  const { blueprint, plan } = preparePlan(params, true);

  // Validate all tickets' target files before any model invocation.
  for (const ticket of plan.tickets) {
    assertTicketTargetsExist(realWorkspace, ticket);
  }
  // Deterministic routing preflight: fail closed before starting if any ticket
  // cannot be routed to an implementable specialist.
  for (const ticket of plan.tickets) {
    try {
      resolveTicketRouting({ blueprint, ticket, brief: plan.brief, targetLang: plan.targetLang });
    } catch (err) {
      if (err instanceof V6PipelineError) throw err;
      throw new V6PipelineError('ROUTING_FAILED', err instanceof Error ? err.message : String(err));
    }
  }

  const startedAt = new Date().toISOString();
  const startedClock = performance.now();
  const reports: V6TicketExecutionReport[] = [];
  const ticketOptions: RunTicketOptions = {
    dispatchTimeoutMs: params.dispatchTimeoutMs,
    verificationTimeoutMs: params.verificationTimeoutMs,
    verificationEnv: params.deps?.verificationEnv,
    signal: params.signal,
    deps: params.deps,
  };

  for (let index = 0; index < plan.tickets.length; index += 1) {
    if (params.signal?.aborted) break;
    const prep: PreparedTicket = {
      blueprint,
      plan,
      ticket: plan.tickets[index],
      ticketIndex: index,
      realWorkspace,
      baseRoots,
    };
    const report = await runPreparedTicket(prep, ticketOptions);
    reports.push(report);
    if (!report.passed) break;
  }

  const totalTickets = plan.tickets.length;
  const executedTickets = reports.length;
  const acceptedTickets = reports.filter((report) => report.accepted).length;
  const rolledBackTickets = reports.filter((report) => report.rolledBack).length;
  const passed = executedTickets === totalTickets && acceptedTickets === totalTickets && reports.every((report) => report.passed);
  const filesWritten = [...new Set(reports.filter((report) => report.accepted).flatMap((report) => report.filesWritten))].sort();
  const failed = reports.find((report) => !report.passed);
  const abortedBeforeNextTicket = Boolean(params.signal?.aborted) && !failed && !passed;
  const errorCode = passed
    ? undefined
    : failed?.errorCode || (abortedBeforeNextTicket ? 'ABORTED' : 'V6_BATCH_INCOMPLETE');
  const errorDetail = passed
    ? undefined
    : failed?.errorDetail ||
      (abortedBeforeNextTicket
        ? `batch aborted by caller signal after ${executedTickets} of ${totalTickets} tickets`
        : `batch stopped after ${executedTickets} of ${totalTickets} tickets`);
  const finishedAt = new Date().toISOString();
  const batchReport: V6BatchExecutionReport = {
    contract: V6_PIPELINE_CONTRACT,
    kind: 'batch',
    planId: plan.id,
    blueprintId: blueprint.id,
    workspaceDir: realWorkspace,
    startedAt,
    finishedAt,
    durationMs: round2(performance.now() - startedClock),
    totalTickets,
    executedTickets,
    acceptedTickets,
    rolledBackTickets,
    passed,
    verificationRan: passed,
    filesWritten,
    tickets: reports,
    ...(errorCode ? { errorCode } : {}),
    ...(errorDetail ? { errorDetail: errorDetail.slice(0, 2_000) } : {}),
  };

  try {
    params.deps?.onEvent?.({
      type: 'v6.batch_complete',
      planId: plan.id,
      blueprintId: blueprint.id,
      totalTickets,
      executedTickets,
      acceptedTickets,
      rolledBackTickets,
      passed,
      verificationRan: passed,
      ...(errorCode ? { errorCode } : {}),
      at: finishedAt,
    });
  } catch {
    // Batch telemetry observers cannot alter the authoritative batch report.
  }
  try {
    params.deps?.audit?.({
      action: 'v6.batch_complete',
      target: plan.id,
      outcome: {
        passed,
        totalTickets,
        executedTickets,
        acceptedTickets,
        rolledBackTickets,
        verificationRan: passed,
        filesWritten: filesWritten.length,
        errorCode: errorCode ?? null,
      },
      ...(errorDetail ? { detail: errorDetail.slice(0, 800) } : {}),
    });
  } catch {
    // Batch audit sink failures are isolated from the return value.
  }
  return batchReport;
}
