/**
 * Grounded dispatcher for the GENESIS-OMEGA programmer fleet (v6 Part 2).
 *
 * Advisory mode returns evidence-grounded analysis and never writes files or
 * executes commands. Implement mode requires an existing confined workspace
 * and explicit target files, parses strict JSON, rejects placeholders,
 * secrets/static issues, syntax failures and hallucinated imports/symbols,
 * and writes only after every gate passes. All inference stays behind
 * local_synthesis -> llama-bridge with bounded time and AbortSignal support;
 * there is no cloud fallback anywhere.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  assertSafeCommercialTarget,
  defaultCommercialWorkspaceRoots,
} from '../commercial/blueprint_factory';
import { brainInferenceOptions, resolveBrainModel } from '../brains/brain_registry';
import {
  parseStrictModelOutput,
  verifyImportsAndSymbols,
  type GroundingResult,
} from '../brains/anti_hallucination';
import { indexRepository } from '../brains/repo_indexer';
import { synthesizeTextWithBridge } from '../local_synthesis';
import { runFastFailSyntaxGate, type SyntaxGateResult } from '../runtime/fast_cache';
import { isSafeRelativePath, scanSecretsAndSecurity } from '../security';
import {
  FLEET_CONTRACT_VERSION,
  buildAgentSystemPrompt,
  getFleetAgent,
  type FleetAgent,
  type FleetAgentId,
} from './agent_roster';
import {
  buildFleetStagePrompt,
  type FleetMissionPlan,
  type FleetStageRole,
} from './router';

export type FleetDispatchMode = 'advisory' | 'implement';

export type FleetDispatchErrorCode =
  | 'INVALID_MODE'
  | 'WORKSPACE_REQUIRED'
  | 'WORKSPACE_NOT_FOUND'
  | 'INVALID_TARGET_FILES'
  | 'UNSAFE_TARGET_PATH'
  | 'MISSING_TARGET_FILE'
  | 'AGENT_NOT_IMPLEMENTABLE';

export class FleetDispatchError extends Error {
  readonly code: FleetDispatchErrorCode;

  constructor(code: FleetDispatchErrorCode, message: string) {
    super(message);
    this.name = 'FleetDispatchError';
    this.code = code;
  }
}

export interface FleetAdvisoryFinding {
  claim: string;
  file?: string;
  line?: number;
  severity?: 'info' | 'low' | 'medium' | 'high';
}

export interface FleetAdvisoryOutput {
  summary: string;
  findings: FleetAdvisoryFinding[];
  plan: string[];
  assumptions: string[];
  unresolved: string[];
  verificationCommands: string[];
}

export interface FleetImplementOutput {
  architectureSummary: string;
  files: Array<{ path: string; content: string }>;
  unresolved: string[];
}

export interface FleetSynthesisInput {
  agent: FleetAgent;
  stageIndex: number;
  mode: FleetDispatchMode;
  prompt: string;
  system: string;
  model: string;
  numCtx: number;
  numPredict: number;
  signal: AbortSignal;
}

export interface FleetSynthesisOutput {
  text: string;
  error?: string;
  errorCode?: string;
}

export interface FleetModelSelection {
  model: string;
  numCtx?: number;
  numPredict?: number;
}

export type FleetEvent =
  | {
      type: 'fleet.stage';
      planId: string;
      mode: FleetDispatchMode;
      stageIndex: number;
      agentId: FleetAgentId;
      role: FleetStageRole;
      status: 'completed' | 'failed';
      at: string;
      errorCode?: string;
    }
  | {
      type: 'fleet.complete';
      planId: string;
      mode: FleetDispatchMode;
      passed: boolean;
      at: string;
      errorCode?: string;
    };

export type FleetPhaseName = 'local_generation' | 'security_syntax_gates';
export type FleetPhaseStatus = 'running' | 'completed' | 'failed';

export interface FleetPhaseEvent {
  phase: FleetPhaseName;
  status: FleetPhaseStatus;
  agentId: FleetAgentId;
  stageIndex: number;
}

export interface FleetDispatchDeps {
  synthesize?: (input: FleetSynthesisInput) => Promise<FleetSynthesisOutput>;
  resolveModel?: (agent: FleetAgent) => FleetModelSelection;
  audit?: (input: { action: string; target: string; outcome: unknown; detail?: string }) => void;
  onEvent?: (event: FleetEvent) => void;
  /** Optional fine-grained phase observer for orchestrators; never alters the report. */
  onPhase?: (event: FleetPhaseEvent) => void;
}

export interface DispatchFleetMissionParams {
  plan: FleetMissionPlan;
  mode: FleetDispatchMode;
  workspaceDir?: string;
  targetFiles?: string[];
  maxStages?: number;
  model?: string;
  numCtx?: number;
  numPredict?: number;
  signal?: AbortSignal;
  allowedRoots?: string[];
  timeoutMs?: number;
  deps?: FleetDispatchDeps;
}

export interface FleetStageResult {
  index: number;
  agentId: FleetAgentId;
  role: FleetStageRole;
  status: 'completed' | 'failed';
  mode: FleetDispatchMode;
  durationMs: number;
  modelUsed: string;
  promptChars: number;
  advisory?: FleetAdvisoryOutput;
  implementation?: { architectureSummary: string; files: string[]; unresolved: string[] };
  verificationCommands?: string[];
  citationsChecked?: number;
  syntaxGate?: SyntaxGateResult;
  grounding?: GroundingResult;
  securityFindings?: number;
  errorCode?: string;
  errorDetail?: string;
}

export interface FleetDispatchReport {
  contract: string;
  planId: string;
  mode: FleetDispatchMode;
  workspaceDir?: string;
  startedAt: string;
  finishedAt: string;
  stages: FleetStageResult[];
  filesWritten: string[];
  passed: boolean;
  verificationRan: false;
  errorCode?: string;
  errorDetail?: string;
}

const MODEL_TIMEOUT_MS = 60_000;
const MAX_TARGET_FILES = 8;
const MAX_TARGET_BYTES = 500_000;
const MAX_MODEL_FILE_CHARS = 120_000;
const MAX_STAGES = 6;

const ADVISORY_KEYS = new Set(['summary', 'findings', 'plan', 'assumptions', 'unresolved', 'verificationCommands']);
const FINDING_KEYS = new Set(['claim', 'file', 'line', 'severity']);
const IMPLEMENT_KEYS = new Set(['architectureSummary', 'files', 'unresolved']);
const FILE_ENTRY_KEYS = new Set(['path', 'content']);
const SEVERITIES = new Set(['info', 'low', 'medium', 'high']);
const PLACEHOLDER_PATTERNS: RegExp[] = [
  /\b(?:TODO|FIXME|XXX|PLACEHOLDER)\b/,
  /\bnot\s+implemented\b/i,
  /\bcoming\s+soon\b/i,
];
const DANGEROUS_IMPLEMENT_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'eval() invocation', regex: /\beval\s*\(/ },
  { label: 'new Function() dynamic code', regex: /\bnew\s+Function\s*\(/ },
  { label: 'child_process / shell execution', regex: /\bchild_process\b|\b(?:execSync|execFileSync|spawnSync|execFile)\s*\(/ },
  { label: 'destructive rm -rf command', regex: /\brm\s+(?:-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r)\b/i },
  { label: 'destructive disk format / mkfs command', regex: /\bformat(?:\.com)?\s+[a-zA-Z]:|\bmkfs(?:\.[a-z0-9]+)?\b/i },
  { label: 'registry deletion (reg delete)', regex: /\breg(?:\.exe)?\s+delete\b/i },
  { label: 'direct environment access (process.env / os.environ)', regex: /\bprocess\.env\b|\bos\.environ\b/ },
  { label: 'SSH key or credential reference', regex: /~\/\.ssh\b|\/\.ssh\/|\bid_(?:rsa|ed25519|ecdsa|dsa)\b|\bauthorized_keys\b|-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/ },
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rejectUnknownKeys(record: Record<string, unknown>, allowed: Set<string>, label: string): void {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) throw new Error(`${label} has unexpected field "${key}"`);
  }
}

function boundedString(value: unknown, field: string, maxChars: number): string {
  if (typeof value !== 'string') throw new Error(`${field} must be a string`);
  const text = value.trim();
  if (!text) throw new Error(`${field} must be non-empty`);
  if (text.length > maxChars) throw new Error(`${field} exceeds ${maxChars} characters`);
  return text;
}

function stringArray(value: unknown, field: string, maxItems: number, maxChars: number): string[] {
  if (!Array.isArray(value)) throw new Error(`${field} must be an array`);
  if (value.length > maxItems) throw new Error(`${field} exceeds ${maxItems} items`);
  return value.map((item, index) => boundedString(item, `${field}[${index}]`, maxChars));
}

/** Strict schema validation for advisory JSON output. */
function validateAdvisoryOutput(value: unknown): FleetAdvisoryOutput {
  if (!isPlainObject(value)) throw new Error('advisory output must be an object');
  rejectUnknownKeys(value, ADVISORY_KEYS, 'advisory output');
  const summary = boundedString(value.summary, 'summary', 4_000);
  if (!Array.isArray(value.findings)) throw new Error('findings must be an array');
  if (value.findings.length > 20) throw new Error('findings exceeds 20 items');
  const findings: FleetAdvisoryFinding[] = value.findings.map((item, index) => {
    if (!isPlainObject(item)) throw new Error(`findings[${index}] must be an object`);
    rejectUnknownKeys(item, FINDING_KEYS, `findings[${index}]`);
    const finding: FleetAdvisoryFinding = {
      claim: boundedString(item.claim, `findings[${index}].claim`, 1_000),
    };
    if (item.file !== undefined) finding.file = boundedString(item.file, `findings[${index}].file`, 300);
    if (item.line !== undefined) {
      if (typeof item.line !== 'number' || !Number.isInteger(item.line) || item.line < 1) {
        throw new Error(`findings[${index}].line must be a positive integer`);
      }
      finding.line = item.line;
    }
    if (item.severity !== undefined) {
      if (typeof item.severity !== 'string' || !SEVERITIES.has(item.severity)) {
        throw new Error(`findings[${index}].severity must be info|low|medium|high`);
      }
      finding.severity = item.severity as FleetAdvisoryFinding['severity'];
    }
    return finding;
  });
  return {
    summary,
    findings,
    plan: stringArray(value.plan, 'plan', 20, 500),
    assumptions: stringArray(value.assumptions, 'assumptions', 20, 500),
    unresolved: stringArray(value.unresolved, 'unresolved', 20, 500),
    verificationCommands: stringArray(value.verificationCommands, 'verificationCommands', 8, 200),
  };
}

/** Strict schema validation for implement JSON output. */
function validateImplementOutput(value: unknown): FleetImplementOutput {
  if (!isPlainObject(value)) throw new Error('implement output must be an object');
  rejectUnknownKeys(value, IMPLEMENT_KEYS, 'implement output');
  const architectureSummary = boundedString(value.architectureSummary, 'architectureSummary', 4_000);
  if (!Array.isArray(value.files)) throw new Error('files must be an array');
  if (value.files.length < 1 || value.files.length > MAX_TARGET_FILES) {
    throw new Error(`files must contain 1..${MAX_TARGET_FILES} entries`);
  }
  const seen = new Set<string>();
  const files = value.files.map((item, index) => {
    if (!isPlainObject(item)) throw new Error(`files[${index}] must be an object`);
    rejectUnknownKeys(item, FILE_ENTRY_KEYS, `files[${index}]`);
    const filePath = boundedString(item.path, `files[${index}].path`, 300);
    if (seen.has(filePath)) throw new Error(`files contains duplicate path ${filePath}`);
    seen.add(filePath);
    if (typeof item.content !== 'string') throw new Error(`files[${index}].content must be a string`);
    const content = item.content.trimEnd();
    if (!content.trim()) throw new Error(`files[${index}].content must be non-empty`);
    if (content.length > MAX_MODEL_FILE_CHARS) {
      throw new Error(`files[${index}].content exceeds ${MAX_MODEL_FILE_CHARS} characters`);
    }
    return { path: filePath, content: content + '\n' };
  });
  return {
    architectureSummary,
    files,
    unresolved: stringArray(value.unresolved, 'unresolved', 20, 500),
  };
}

function findPlaceholder(content: string): string | null {
  for (const pattern of PLACEHOLDER_PATTERNS) {
    const match = pattern.exec(content);
    if (match) return match[0];
  }
  return null;
}

export function findDangerousImplementPattern(content: string): { line: number; label: string } | null {
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    for (const rule of DANGEROUS_IMPLEMENT_PATTERNS) {
      if (rule.regex.test(lines[i])) {
        return { line: i + 1, label: rule.label };
      }
    }
  }
  return null;
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

function defaultResolveModel(agent: FleetAgent): FleetModelSelection {
  const options = brainInferenceOptions(agent.brainRole);
  return {
    model: resolveBrainModel(agent.brainRole, new Set<string>()),
    numCtx: options.numCtx,
    numPredict: options.numPredict,
  };
}

async function defaultSynthesize(input: FleetSynthesisInput): Promise<FleetSynthesisOutput> {
  const output = await synthesizeTextWithBridge({
    prompt: input.prompt,
    model: input.model,
    system: input.system,
    numCtx: input.numCtx,
    numPredict: input.numPredict,
    signal: input.signal,
  });
  if (output.error) {
    return { text: '', error: output.error, errorCode: output.errorCode || 'LOCAL_SYNTHESIS_FAILED' };
  }
  return { text: output.text };
}

function withTimeout(
  signal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; done: () => void; timedOut: () => boolean } {
  const controller = new AbortController();
  let timeoutFired = false;
  const timer = setTimeout(() => {
    timeoutFired = true;
    controller.abort(new Error('FLEET_STAGE_TIMEOUT'));
  }, timeoutMs);
  // Keep the deadline timer ref'd while a stage is in flight so parent tests
  // cannot drain the event loop before the timeout is observed and classified.
  const onAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    },
    timedOut: () => timeoutFired,
  };
}

function isWithinRoot(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function canonicalRealRoot(workspaceDir: string): string {
  try {
    return fs.realpathSync(workspaceDir);
  } catch {
    throw new FleetDispatchError('WORKSPACE_NOT_FOUND', 'workspace directory cannot be canonicalized');
  }
}

/**
 * Resolves a safe relative path inside `workspaceDir` using canonical
 * `fs.realpathSync` containment to prevent symlink escapes and traversal.
 */
function resolveConfinedPath(workspaceDir: string, relativePath: string, mustExist = false): {
  abs: string;
  realRoot: string;
  realTarget: string;
} {
  const safe = isSafeRelativePath(relativePath);
  if (!safe) throw new FleetDispatchError('UNSAFE_TARGET_PATH', `unsafe relative path: ${relativePath}`);
  const realRoot = canonicalRealRoot(workspaceDir);
  const segments = safe.split('/');
  let current = realRoot;
  let lastExistingReal = realRoot;
  for (const segment of segments) {
    current = path.join(current, segment);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(current);
    } catch {
      if (mustExist) {
        throw new FleetDispatchError('MISSING_TARGET_FILE', `target file does not exist: ${safe}`);
      }
      break;
    }
    if (stat.isSymbolicLink()) {
      throw new FleetDispatchError('UNSAFE_TARGET_PATH', `symlink is forbidden in path: ${safe}`);
    }
    lastExistingReal = fs.realpathSync(current);
    if (!isWithinRoot(realRoot, lastExistingReal)) {
      throw new FleetDispatchError('UNSAFE_TARGET_PATH', `canonical path escapes workspace: ${safe}`);
    }
  }
  const target = path.resolve(realRoot, ...segments);
  if (!isWithinRoot(realRoot, target)) {
    throw new FleetDispatchError('UNSAFE_TARGET_PATH', `path escapes workspace: ${relativePath}`);
  }
  if (mustExist) {
    let realTarget: string;
    try {
      realTarget = fs.realpathSync(target);
    } catch {
      throw new FleetDispatchError('MISSING_TARGET_FILE', `target file does not exist: ${safe}`);
    }
    if (!isWithinRoot(realRoot, realTarget)) {
      throw new FleetDispatchError('UNSAFE_TARGET_PATH', `canonical path escapes workspace: ${safe}`);
    }
    return { abs: target, realRoot, realTarget };
  }
  return { abs: target, realRoot, realTarget: lastExistingReal };
}

function normalizeTargetFiles(input: string[] | undefined): string[] {
  if (!Array.isArray(input)) throw new FleetDispatchError('INVALID_TARGET_FILES', 'targetFiles must be an array');
  const normalized: string[] = [];
  for (const item of input) {
    const raw = String(item || '').trim();
    if (!raw) throw new FleetDispatchError('INVALID_TARGET_FILES', 'targetFiles contains an empty path');
    const safe = isSafeRelativePath(raw);
    if (!safe) throw new FleetDispatchError('UNSAFE_TARGET_PATH', `unsafe target path: ${raw.slice(0, 120)}`);
    if (!normalized.includes(safe)) normalized.push(safe);
  }
  if (normalized.length < 1 || normalized.length > MAX_TARGET_FILES) {
    throw new FleetDispatchError('INVALID_TARGET_FILES', `targetFiles must contain 1..${MAX_TARGET_FILES} paths`);
  }
  return normalized;
}

function readTargetFiles(workspaceDir: string, targetFiles: string[]): Record<string, string> {
  const files: Record<string, string> = {};
  for (const relativePath of targetFiles) {
    const { abs, realRoot, realTarget } = resolveConfinedPath(workspaceDir, relativePath, true);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(abs);
    } catch {
      throw new FleetDispatchError('MISSING_TARGET_FILE', `target file does not exist: ${relativePath}`);
    }
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new FleetDispatchError('INVALID_TARGET_FILES', `target is not a regular file: ${relativePath}`);
    }
    if (stat.size > MAX_TARGET_BYTES) {
      throw new FleetDispatchError('INVALID_TARGET_FILES', `target file exceeds ${MAX_TARGET_BYTES} bytes: ${relativePath}`);
    }
    const content = fs.readFileSync(realTarget, 'utf8');
    // Post-read canonical realpath check defends against TOCTOU symlink swaps.
    const realAfter = fs.realpathSync(abs);
    if (realAfter !== realTarget || !isWithinRoot(realRoot, realAfter) || fs.lstatSync(abs).isSymbolicLink()) {
      throw new FleetDispatchError('UNSAFE_TARGET_PATH', `target path changed or escaped workspace during read: ${relativePath}`);
    }
    files[relativePath] = content;
  }
  return files;
}

function confinedWrite(workspaceDir: string, relativePath: string, content: string): void {
  const { abs, realRoot } = resolveConfinedPath(workspaceDir, relativePath, false);
  const parentDir = path.dirname(abs);
  fs.mkdirSync(parentDir, { recursive: true });
  const realParent = fs.realpathSync(parentDir);
  if (!isWithinRoot(realRoot, realParent)) {
    throw new FleetDispatchError('UNSAFE_TARGET_PATH', `parent directory escapes workspace: ${relativePath}`);
  }
  if (fs.existsSync(abs)) {
    const preStat = fs.lstatSync(abs);
    if (preStat.isSymbolicLink() || !isWithinRoot(realRoot, fs.realpathSync(abs))) {
      throw new FleetDispatchError('UNSAFE_TARGET_PATH', `target escapes workspace before write: ${relativePath}`);
    }
  }
  const tmp = path.join(realParent, `.${path.basename(abs)}.fleet-tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
  const finalTarget = path.join(realParent, path.basename(abs));
  try {
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, finalTarget);
  } catch (err) {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // Best-effort temp cleanup.
    }
    throw err;
  }
  // Post-write canonical realpath verification.
  const postStat = fs.lstatSync(finalTarget);
  const realAfter = fs.realpathSync(finalTarget);
  if (postStat.isSymbolicLink() || !isWithinRoot(realRoot, realAfter)) {
    try {
      fs.unlinkSync(finalTarget);
    } catch {
      // Best-effort removal if an escape somehow occurred.
    }
    throw new FleetDispatchError('UNSAFE_TARGET_PATH', `target escaped workspace after write: ${relativePath}`);
  }
}

function checkAdvisoryCitations(
  advisory: FleetAdvisoryOutput,
  workspaceDir: string | undefined,
): { ok: true; citationsChecked: number } | { ok: false; errorCode: string; errorDetail: string; citationsChecked: number } {
  let citationsChecked = 0;
  for (const finding of advisory.findings) {
    if (finding.line !== undefined && finding.file === undefined) {
      return {
        ok: false,
        errorCode: 'HALLUCINATED_EVIDENCE',
        errorDetail: 'finding cites a line number without a file path',
        citationsChecked,
      };
    }
    if (finding.file === undefined) continue;
    citationsChecked += 1;
    if (!workspaceDir) {
      return {
        ok: false,
        errorCode: 'HALLUCINATED_EVIDENCE',
        errorDetail: `file citation requires an explicit workspaceDir: ${finding.file}`,
        citationsChecked,
      };
    }
    const safe = isSafeRelativePath(finding.file);
    if (!safe) {
      return {
        ok: false,
        errorCode: 'HALLUCINATED_EVIDENCE',
        errorDetail: `unsafe citation path: ${finding.file.slice(0, 160)}`,
        citationsChecked,
      };
    }
    const segments = safe.split('/');
    let current = workspaceDir;
    let missing = false;
    let symlink = false;
    for (const segment of segments) {
      current = path.join(current, segment);
      try {
        if (fs.lstatSync(current).isSymbolicLink()) {
          symlink = true;
          break;
        }
      } catch {
        missing = true;
        break;
      }
    }
    const abs = path.resolve(workspaceDir, ...segments);
    if (!isWithinRoot(workspaceDir, abs) || symlink) {
      return {
        ok: false,
        errorCode: 'HALLUCINATED_EVIDENCE',
        errorDetail: `citation path escapes workspace via symlink or traversal: ${safe}`,
        citationsChecked,
      };
    }
    if (missing || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      return {
        ok: false,
        errorCode: 'HALLUCINATED_EVIDENCE',
        errorDetail: `cited file does not exist in workspace: ${safe}`,
        citationsChecked,
      };
    }
    const realRoot = canonicalRealRoot(workspaceDir);
    const realCited = fs.realpathSync(abs);
    if (!isWithinRoot(realRoot, realCited) || fs.lstatSync(abs).isSymbolicLink()) {
      return {
        ok: false,
        errorCode: 'HALLUCINATED_EVIDENCE',
        errorDetail: `citation canonical path escapes workspace: ${safe}`,
        citationsChecked,
      };
    }
    if (finding.line !== undefined) {
      const content = fs.readFileSync(realCited, 'utf8');
      const realAfter = fs.realpathSync(abs);
      if (realAfter !== realCited || !isWithinRoot(realRoot, realAfter)) {
        return {
          ok: false,
          errorCode: 'HALLUCINATED_EVIDENCE',
          errorDetail: `citation canonical path changed during read: ${safe}`,
          citationsChecked,
        };
      }
      const lineCount = content.split(/\r?\n/).length;
      if (finding.line > lineCount) {
        return {
          ok: false,
          errorCode: 'EVIDENCE_OUT_OF_RANGE',
          errorDetail: `${safe}:${finding.line} is outside file range 1..${lineCount}`,
          citationsChecked,
        };
      }
    }
  }
  return { ok: true, citationsChecked };
}

/**
 * Executes up to `maxStages` specialist stages (default 1). Advisory stages
 * never write or execute commands. Implement stages gate every candidate in
 * memory and write only after all executed stages pass every gate.
 * Time O(stages × (files + model latency)); space O(target files + stages).
 */
export async function dispatchFleetMission(params: DispatchFleetMissionParams): Promise<FleetDispatchReport> {
  if (params.mode !== 'advisory' && params.mode !== 'implement') {
    throw new FleetDispatchError('INVALID_MODE', `unsupported dispatch mode: ${String(params.mode)}`);
  }
  const mode = params.mode;
  const plan = params.plan;
  const maxStages = Math.max(1, Math.min(MAX_STAGES, Math.floor(Number(params.maxStages) || 1)));
  const timeoutMs = Math.max(50, Math.min(MODEL_TIMEOUT_MS, Number(params.timeoutMs) || MODEL_TIMEOUT_MS));
  const startedAt = new Date().toISOString();
  const startedClock = performance.now();
  const synthesize = params.deps?.synthesize || defaultSynthesize;
  const resolveModel = params.deps?.resolveModel || defaultResolveModel;
  const allowedRoots = params.allowedRoots && params.allowedRoots.length > 0
    ? params.allowedRoots
    : defaultCommercialWorkspaceRoots();

  let workspaceDir: string | undefined;
  let targetFiles: string[] = [];
  let currentFiles: Record<string, string> = {};
  if (mode === 'implement') {
    const rawWorkspace = String(params.workspaceDir || '').trim();
    if (!rawWorkspace) throw new FleetDispatchError('WORKSPACE_REQUIRED', 'implement mode requires workspaceDir');
    workspaceDir = assertSafeCommercialTarget(rawWorkspace, { allowedRoots });
    if (!fs.existsSync(workspaceDir) || !fs.statSync(workspaceDir).isDirectory()) {
      throw new FleetDispatchError('WORKSPACE_NOT_FOUND', `workspace directory does not exist: ${workspaceDir}`);
    }
    targetFiles = normalizeTargetFiles(params.targetFiles);
    currentFiles = readTargetFiles(workspaceDir, targetFiles);
  } else if (String(params.workspaceDir || '').trim()) {
    workspaceDir = assertSafeCommercialTarget(String(params.workspaceDir).trim(), { allowedRoots });
  }

  const plannedStages = plan.stages.slice(0, maxStages);
  const results: FleetStageResult[] = [];
  const changedPaths = new Set<string>();
  let filesWritten: string[] = [];
  let failureCode: string | undefined;
  let failureDetail: string | undefined;

  const emitPhase = (phase: FleetPhaseName, status: FleetPhaseStatus, agentId: FleetAgentId, stageIndex: number): void => {
    try {
      params.deps?.onPhase?.({ phase, status, agentId, stageIndex });
    } catch {
      // Phase observers are telemetry only; a broken listener never breaks dispatch.
    }
  };
  const emitEvent = (event: FleetEvent): void => {
    try {
      params.deps?.onEvent?.(event);
    } catch {
      // Event observers are telemetry only; never alter dispatch or writes.
    }
  };
  const recordAudit = (entry: { action: string; target: string; outcome: unknown; detail?: string }): void => {
    try {
      params.deps?.audit?.(entry);
    } catch {
      // Audit sink failures are isolated from the authoritative dispatch report.
    }
  };

  const emitFinal = (passed: boolean): FleetDispatchReport => {
    const finishedAt = new Date().toISOString();
    const report: FleetDispatchReport = {
      contract: FLEET_CONTRACT_VERSION,
      planId: plan.id,
      mode,
      ...(workspaceDir ? { workspaceDir } : {}),
      startedAt,
      finishedAt,
      stages: results,
      filesWritten,
      passed,
      verificationRan: false,
      ...(failureCode ? { errorCode: failureCode } : {}),
      ...(failureDetail ? { errorDetail: failureDetail.slice(0, 800) } : {}),
    };
    emitEvent({
      type: 'fleet.complete',
      planId: plan.id,
      mode,
      passed: report.passed,
      at: finishedAt,
      ...(report.errorCode ? { errorCode: report.errorCode } : {}),
    });
    recordAudit({
      action: 'fleet.dispatch_complete',
      target: plan.id,
      outcome: {
        passed: report.passed,
        mode,
        stages: results.length,
        filesWritten: filesWritten.length,
        verificationRan: false,
        durationMs: Math.round(performance.now() - startedClock),
      },
      detail: report.errorDetail,
    });
    return report;
  };

  if (params.signal?.aborted) {
    failureCode = 'ABORTED';
    failureDetail = 'dispatch aborted before the first stage';
    return emitFinal(false);
  }
  if (mode === 'implement' && plannedStages.length > 0) {
    const lead = plannedStages[0];
    const leadAgent = getFleetAgent(lead.agentId);
    if (leadAgent && !leadAgent.canImplement) {
      throw new FleetDispatchError(
        'AGENT_NOT_IMPLEMENTABLE',
        `lead agent ${lead.agentId} is advisory-only and cannot implement files`,
      );
    }
  }

  for (const stage of plannedStages) {
    const stageStart = performance.now();
    const agent = getFleetAgent(stage.agentId);
    const stageResult: FleetStageResult = {
      index: stage.index,
      agentId: stage.agentId,
      role: stage.role,
      status: 'failed',
      mode,
      durationMs: 0,
      modelUsed: '',
      promptChars: 0,
    };
    results.push(stageResult);

    const failStage = (code: string, detail: string): void => {
      stageResult.status = 'failed';
      stageResult.errorCode = code;
      stageResult.errorDetail = detail.slice(0, 800);
      stageResult.durationMs = Math.round((performance.now() - stageStart) * 100) / 100;
      failureCode = code;
      failureDetail = detail;
      emitEvent({
        type: 'fleet.stage',
        planId: plan.id,
        mode,
        stageIndex: stage.index,
        agentId: stage.agentId,
        role: stage.role,
        status: 'failed',
        at: new Date().toISOString(),
        errorCode: code,
      });
      recordAudit({
        action: 'fleet.stage',
        target: `${plan.id}/${stage.index}:${stage.agentId}`,
        outcome: {
          status: 'failed',
          mode,
          role: stage.role,
          errorCode: code,
          verificationCommandsExecuted: false,
        },
        detail: stageResult.errorDetail,
      });
    };

    if (!agent) {
      failStage('UNKNOWN_FLEET_AGENT', `unknown fleet agent: ${String(stage.agentId)}`);
      break;
    }
    if (mode === 'implement' && !agent.canImplement) {
      failStage('AGENT_NOT_IMPLEMENTABLE', `agent ${agent.id} is advisory-only and cannot implement files`);
      break;
    }

    let workspaceContext = '';
    if (mode === 'implement') {
      workspaceContext = targetFiles
        .map((file) => `--- ${file} ---\n${currentFiles[file] ?? ''}`)
        .join('\n\n');
    }
    const prompt = buildFleetStagePrompt({
      agent,
      role: stage.role,
      index: stage.index,
      mission: plan.mission,
      title: plan.title,
      detectedLanguages: plan.detectedLanguages,
      reportLanguage: plan.reportLanguage,
      needsMoreContext: plan.needsMoreContext,
      evidence: plan.evidence,
      mode,
      targetFiles: mode === 'implement' ? targetFiles : undefined,
      workspaceContext: mode === 'implement' ? workspaceContext : undefined,
    });
    const system = buildAgentSystemPrompt(agent);
    const selection = resolveModel(agent);
    const model = String(params.model || selection.model || '').trim() || resolveBrainModel(agent.brainRole, new Set<string>());
    const numCtx = clampInt(params.numCtx ?? selection.numCtx, 4_096, 512, 8_192);
    const numPredict = clampInt(params.numPredict ?? selection.numPredict, 2_048, 128, 4_096);
    stageResult.modelUsed = model;
    stageResult.promptChars = prompt.length;

    emitPhase('local_generation', 'running', stage.agentId, stage.index);
    const timed = withTimeout(params.signal, timeoutMs);
    let synthOutput: FleetSynthesisOutput | undefined;
    let synthThrew: unknown;
    let abortRaceReject: (() => void) | undefined;
    const onRaceAbort = () => abortRaceReject?.();
    const abortRace = new Promise<never>((_resolve, reject) => {
      abortRaceReject = () => reject(new Error(timed.timedOut() ? 'FLEET_STAGE_TIMEOUT' : 'FLEET_STAGE_ABORTED'));
      if (timed.signal.aborted) {
        abortRaceReject();
      } else {
        timed.signal.addEventListener('abort', onRaceAbort, { once: true });
      }
    });
    try {
      synthOutput = await Promise.race([
        synthesize({
          agent,
          stageIndex: stage.index,
          mode,
          prompt,
          system,
          model,
          numCtx,
          numPredict,
          signal: timed.signal,
        }),
        abortRace,
      ]);
    } catch (err) {
      synthThrew = err;
    } finally {
      timed.signal.removeEventListener('abort', onRaceAbort);
      timed.done();
    }

    if (timed.timedOut()) {
      emitPhase('local_generation', 'failed', stage.agentId, stage.index);
      failStage('TIMEOUT', synthOutput?.error || 'stage exceeded the 60s local model timeout');
      break;
    }
    if (params.signal?.aborted) {
      emitPhase('local_generation', 'failed', stage.agentId, stage.index);
      failStage('ABORTED', 'dispatch aborted by caller signal');
      break;
    }
    if (synthThrew !== undefined) {
      emitPhase('local_generation', 'failed', stage.agentId, stage.index);
      failStage('LOCAL_SYNTHESIS_FAILED', synthThrew instanceof Error ? synthThrew.message : String(synthThrew));
      break;
    }
    if (!synthOutput || synthOutput.error || !synthOutput.text.trim()) {
      emitPhase('local_generation', 'failed', stage.agentId, stage.index);
      failStage(
        synthOutput?.errorCode || 'LOCAL_SYNTHESIS_FAILED',
        synthOutput?.error || 'empty local model output',
      );
      break;
    }

    if (mode === 'advisory') {
      let advisory: FleetAdvisoryOutput;
      try {
        advisory = parseStrictModelOutput(synthOutput.text, validateAdvisoryOutput);
      } catch (err) {
        emitPhase('local_generation', 'failed', stage.agentId, stage.index);
        failStage('STRICT_JSON_FAILED', err instanceof Error ? err.message : String(err));
        break;
      }
      emitPhase('local_generation', 'completed', stage.agentId, stage.index);
      emitPhase('security_syntax_gates', 'running', stage.agentId, stage.index);
      const citationCheck = checkAdvisoryCitations(advisory, workspaceDir);
      stageResult.citationsChecked = citationCheck.citationsChecked;
      if (!citationCheck.ok) {
        emitPhase('security_syntax_gates', 'failed', stage.agentId, stage.index);
        failStage(citationCheck.errorCode, citationCheck.errorDetail);
        break;
      }
      emitPhase('security_syntax_gates', 'completed', stage.agentId, stage.index);
      stageResult.status = 'completed';
      stageResult.advisory = advisory;
      stageResult.verificationCommands = advisory.verificationCommands;
    } else {
      let implementation: FleetImplementOutput;
      try {
        implementation = parseStrictModelOutput(synthOutput.text, validateImplementOutput);
      } catch (err) {
        emitPhase('local_generation', 'failed', stage.agentId, stage.index);
        failStage('STRICT_JSON_FAILED', err instanceof Error ? err.message : String(err));
        break;
      }
      emitPhase('local_generation', 'completed', stage.agentId, stage.index);
      emitPhase('security_syntax_gates', 'running', stage.agentId, stage.index);
      const targetSet = new Set(targetFiles);
      const stageFiles: Record<string, string> = {};
      let rejected = false;
      for (const file of implementation.files) {
        if (!targetSet.has(file.path)) {
          emitPhase('security_syntax_gates', 'failed', stage.agentId, stage.index);
          failStage('UNSCOPED_FILE', `model wrote outside target scope: ${file.path}`);
          rejected = true;
          break;
        }
        const placeholder = findPlaceholder(file.content);
        if (placeholder) {
          emitPhase('security_syntax_gates', 'failed', stage.agentId, stage.index);
          failStage('PLACEHOLDER_STUB', `${file.path}: placeholder marker detected (${placeholder})`);
          rejected = true;
          break;
        }
        const dangerous = findDangerousImplementPattern(file.content);
        if (dangerous) {
          stageResult.securityFindings = (stageResult.securityFindings ?? 0) + 1;
          emitPhase('security_syntax_gates', 'failed', stage.agentId, stage.index);
          failStage('SECURITY_GATE_FAILED', `${file.path}:${dangerous.line} — Forbidden pattern: ${dangerous.label}`);
          rejected = true;
          break;
        }
        stageFiles[file.path] = file.content;
      }
      if (rejected) break;

      const candidate = { ...currentFiles, ...stageFiles };
      const security = scanSecretsAndSecurity(stageFiles);
      stageResult.securityFindings = security.secrets.length + security.staticIssues.length;
      if (stageResult.securityFindings > 0) {
        const samples = [
          ...security.secrets.slice(0, 3).map((item) => `${item.file}:${item.line} — ${item.type}`),
          ...security.staticIssues.slice(0, 3),
        ];
        emitPhase('security_syntax_gates', 'failed', stage.agentId, stage.index);
        failStage('SECURITY_GATE_FAILED', samples.join(' | '));
        break;
      }
      const syntaxGate = runFastFailSyntaxGate(candidate, Object.keys(candidate).sort());
      stageResult.syntaxGate = syntaxGate;
      if (!syntaxGate.ok) {
        emitPhase('security_syntax_gates', 'failed', stage.agentId, stage.index);
        failStage(
          'SYNTAX_GATE_FAILED',
          syntaxGate.failures.slice(0, 3).map((item) => `${item.file}: ${item.message}`).join(' | '),
        );
        break;
      }
      const repoIndex = indexRepository(workspaceDir!, {
        maxFiles: 400,
        maxBytesPerFile: 256 * 1024,
        excludedDirs: ['data', 'projects', 'backups', 'dist'],
      });
      const grounding = verifyImportsAndSymbols({
        workspaceDir: workspaceDir!,
        generatedFiles: candidate,
        repoIndex,
      });
      stageResult.grounding = grounding;
      if (grounding.blocked) {
        const first = grounding.findings[0];
        emitPhase('security_syntax_gates', 'failed', stage.agentId, stage.index);
        failStage(first.code, `${first.file}:${first.line} — ${first.detail} (${first.value})`);
        break;
      }
      emitPhase('security_syntax_gates', 'completed', stage.agentId, stage.index);
      for (const file of implementation.files) changedPaths.add(file.path);
      currentFiles = candidate;
      stageResult.status = 'completed';
      stageResult.implementation = {
        architectureSummary: implementation.architectureSummary,
        files: implementation.files.map((file) => file.path).sort(),
        unresolved: implementation.unresolved,
      };
    }

    stageResult.durationMs = Math.round((performance.now() - stageStart) * 100) / 100;
    emitEvent({
      type: 'fleet.stage',
      planId: plan.id,
      mode,
      stageIndex: stage.index,
      agentId: stage.agentId,
      role: stage.role,
      status: 'completed',
      at: new Date().toISOString(),
    });
    recordAudit({
      action: 'fleet.stage',
      target: `${plan.id}/${stage.index}:${stage.agentId}`,
      outcome: {
        status: 'completed',
        mode,
        role: stage.role,
        modelUsed: stageResult.modelUsed,
        promptChars: stageResult.promptChars,
        citationsChecked: stageResult.citationsChecked ?? 0,
        files: stageResult.implementation?.files ?? [],
        syntaxOk: stageResult.syntaxGate ? stageResult.syntaxGate.ok : null,
        grounded: stageResult.grounding ? !stageResult.grounding.blocked : null,
        verificationCommandsExecuted: false,
      },
    });
  }

  if (mode === 'implement' && !failureCode && changedPaths.size > 0) {
    try {
      for (const relativePath of [...changedPaths].sort()) {
        confinedWrite(workspaceDir!, relativePath, currentFiles[relativePath]);
      }
      filesWritten = [...changedPaths].sort();
    } catch (err) {
      failureCode = 'WRITE_FAILED';
      failureDetail = err instanceof Error ? err.message : String(err);
      filesWritten = [];
    }
  }

  const expectedStages = plannedStages.length;
  const passed = !failureCode && expectedStages > 0 && results.length === expectedStages;
  return emitFinal(passed);
}
