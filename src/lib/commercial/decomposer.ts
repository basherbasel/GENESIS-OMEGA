/**
 * Hierarchical commercial mission decomposer (v6 Part 1).
 *
 * Splits a large commercial brief into an ordered DAG of atomic micro-tickets.
 * Each slice owns one to three real files and belongs to exactly one of four
 * deterministic phases. Slices execute sequentially: model context is pruned
 * to the slice target, then an import/symbol gate and a fast syntax gate are
 * run on the accumulated workspace before the next slice is allowed to start.
 *
 * All inference goes through local_synthesis -> llama-bridge (mutex, explicit
 * bounds, AbortSignal, fail-closed). There is no cloud fallback anywhere.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  assertSafeCommercialTarget,
  buildBlueprintFileMap,
  getCommercialBlueprint,
} from './blueprint_factory';
import {
  parseStrictModelOutput,
  verifyImportsAndSymbols,
  type GroundingResult,
} from '../brains/anti_hallucination';
import {
  pruneContextForLocalModel,
  runFastFailSyntaxGate,
  type SyntaxGateResult,
} from '../runtime/fast_cache';
import { synthesizeTextWithBridge } from '../local_synthesis';
import { isSafeRelativePath } from '../security';

export type CommercialPhaseId =
  | '1_FOUNDATION_SCHEMA'
  | '2_CORE_DOMAIN_LOGIC'
  | '3_API_AND_UI'
  | '4_VERIFICATION_HARDENING';

export const COMMERCIAL_PHASES: CommercialPhaseId[] = [
  '1_FOUNDATION_SCHEMA',
  '2_CORE_DOMAIN_LOGIC',
  '3_API_AND_UI',
  '4_VERIFICATION_HARDENING',
];

export interface PhaseLabel {
  id: CommercialPhaseId;
  titleAr: string;
  titleEn: string;
  objectiveAr: string;
  objectiveEn: string;
}

export const COMMERCIAL_PHASE_LABELS: PhaseLabel[] = [
  {
    id: '1_FOUNDATION_SCHEMA',
    titleAr: 'المرحلة ١ — الأساس والمخطط',
    titleEn: 'Phase 1 — Foundation & Schema',
    objectiveAr: 'تأسيس البيانات الوصفية ومخططات قاعدة البيانات وعقود الواجهة.',
    objectiveEn: 'Establish manifests, database schema and interface contracts.',
  },
  {
    id: '2_CORE_DOMAIN_LOGIC',
    titleAr: 'المرحلة ٢ — منطق المجال الأساسي',
    titleEn: 'Phase 2 — Core Domain Logic',
    objectiveAr: 'بناء الوحدات المنطقية الخالصة والخوارزميات وقواعد العمل.',
    objectiveEn: 'Build pure domain modules, algorithms and business rules.',
  },
  {
    id: '3_API_AND_UI',
    titleAr: 'المرحلة ٣ — الواجهة البرمجية والعرض',
    titleEn: 'Phase 3 — API & UI',
    objectiveAr: 'ربط المنطق بنقاط HTTP وواجهات المستخدم وسجلات الأجهزة.',
    objectiveEn: 'Expose the domain through HTTP endpoints and user interfaces.',
  },
  {
    id: '4_VERIFICATION_HARDENING',
    titleAr: 'المرحلة ٤ — التحقق والتحصين',
    titleEn: 'Phase 4 — Verification & Hardening',
    objectiveAr: 'إضافة اختبارات OS حقيقية ووثائق تشغيل وتحقق نهائي.',
    objectiveEn: 'Add real OS tests, operating docs and the final verification gate.',
  },
];

export interface MicroTicket {
  id: string;
  phase: CommercialPhaseId;
  titleAr: string;
  titleEn: string;
  objective: string;
  files: string[];
  /** Earlier ticket IDs only — the DAG never contains a forward edge. */
  dependsOn: string[];
  acceptance: string[];
  /** Bounded prompt already pruned for a 1.5B-3B local model. */
  prompt: string;
  contextChars: number;
  testGate: string;
}

export interface PlanPhase {
  id: CommercialPhaseId;
  titleAr: string;
  titleEn: string;
  ticketIds: string[];
  fileCount: number;
}

export interface CommercialMissionPlan {
  id: string;
  blueprintId: string;
  brief: string;
  targetLang: string;
  phases: PlanPhase[];
  tickets: MicroTicket[];
  totalFiles: number;
  maxPromptChars: number;
  createdAt: string;
}

export interface DecomposeMissionInput {
  brief: string;
  blueprintId: string;
  targetLang?: string;
  /** Override the number of files per atomic slice (1..3, default 3). */
  filesPerSlice?: number;
}

const MAX_FILES_PER_SLICE = 3;
const MAX_PROMPT_CHARS = 6_000;
const CONTEXT_CHARS = 3_600;
const MODEL_TIMEOUT_MS = 60_000;

const COMMERCIAL_SYSTEM =
  'You are the GENESIS-OMEGA local micro-ticket builder. Write ONLY the assigned 1-3 files. ' +
  'Use standard libraries only, parameterized queries, bounded buffers and fail-closed errors. ' +
  'Never emit secrets, eval/exec, shell execution, containers or TODO stubs. Return STRICT JSON only.';

/* --------------------------- deterministic slicing -------------------------- */

function phaseOfFile(file: string): CommercialPhaseId {
  const base = path.posix.basename(file).toLowerCase();
  // The firmware entrypoint is a Phase 3 deliverable; the root host test
  // runner (also named main.c) belongs to Phase 4.
  if (file === 'firmware/main.c') return '3_API_AND_UI';
  if (base.startsWith('test_') || base === 'main.c' || base.endsWith('.md')) {
    return '4_VERIFICATION_HARDENING';
  }
  if (
    /^(manifest\.json|package\.json|requirements\.txt|cmakelists\.txt|openapi\.json)$/.test(base) ||
    file.startsWith('migrations/') || file.startsWith('frames/') || file.startsWith('rules/')
  ) {
    return '1_FOUNDATION_SCHEMA';
  }
  if (
    base === 'server.ts' || base === 'api.ts' || base === 'ui.ts' || base === 'webhooks.ts' ||
    base === 'desktop_app.py' || base === 'api_server.py' || base === 'analyzer_cli.py' ||
    base === 'telemetry_logger.py' || base === 'audit_report.py' || base === 'worker.py' ||
    file === 'firmware/main.c'
  ) {
    return '3_API_AND_UI';
  }
  return '2_CORE_DOMAIN_LOGIC';
}

function chunk<T>(items: T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let i = 0; i < items.length; i += size) groups.push(items.slice(i, i + size));
  return groups;
}

function acceptanceFor(phase: CommercialPhaseId, files: string[]): string[] {
  const common = [
    `Only these paths may change: ${files.join(', ')}.`,
    'No secrets, dynamic evaluation, shell execution or TODO stubs.',
    'Every file must be non-empty and compile/parse with the declared toolchain.',
  ];
  const specific: Record<CommercialPhaseId, string> = {
    '1_FOUNDATION_SCHEMA': 'Schema and manifests must be valid and internally consistent.',
    '2_CORE_DOMAIN_LOGIC': 'Pure domain functions must be deterministic and bounded.',
    '3_API_AND_UI': 'All routes must be explicit; input is validated; bind only to 127.0.0.1.',
    '4_VERIFICATION_HARDENING': 'Self-tests must run on the real OS with no fabricated pass count.',
  };
  return [specific[phase], ...common];
}

function buildPrompt(input: {
  ticketId: string;
  phase: PhaseLabel;
  files: string[];
  objective: string;
  acceptance: string[];
  testGate: string;
  prunedContext: string;
  brief: string;
  targetLang: string;
}): string {
  const prompt = [
    `Local micro-ticket ${input.ticketId} | ${input.phase.titleEn}`,
    `Mission brief (bounded): ${input.brief.slice(0, 900)}`,
    `Language: ${input.targetLang}`,
    `Objective: ${input.objective}`,
    `Files you own (1-3): ${input.files.join(', ')}`,
    `Acceptance criteria:\n- ${input.acceptance.join('\n- ')}`,
    `Verification gate: ${input.testGate}`,
    'Context below shows full source for the target file and signatures for everything else:',
    input.prunedContext,
    'Return STRICT JSON: {"architectureSummary": string, "files": [{"path": string, "content": string}]}',
    'Do not modify any file outside the assigned list. No cloud calls. No placeholders.',
  ].join('\n\n');
  return prompt.length > MAX_PROMPT_CHARS
    ? `${prompt.slice(0, MAX_PROMPT_CHARS - 160)}\n\n[CONTEXT TRUNCATED — BOUNDED LOCALLY]`
    : prompt;
}

/**
 * Deterministically decomposes a commercial mission into a four-phase DAG.
 * No LLM is called: the plan is reproducible for the same inputs.
 */
export function decomposeCommercialMission(input: DecomposeMissionInput): CommercialMissionPlan {
  const blueprint = getCommercialBlueprint(input.blueprintId);
  const brief = String(input.brief || '').replace(/\r\n/g, '\n').slice(0, 12_000);
  const targetLang = String(input.targetLang || 'ar').slice(0, 12);
  const perSlice = Math.max(1, Math.min(MAX_FILES_PER_SLICE, Math.floor(input.filesPerSlice ?? MAX_FILES_PER_SLICE)));

  const fileMap = buildBlueprintFileMap(blueprint.id, {
    projectName: blueprint.titleEn,
    clientName: 'GENESIS-OMEGA',
    // Planning context must be reproducible byte-for-byte, including the
    // embedded manifest, so a fixed epoch is used instead of wall-clock time.
    generatedAt: '1970-01-01T00:00:00.000Z',
  });
  const files = Object.keys(fileMap).sort();
  const byPhase = new Map<CommercialPhaseId, string[]>(COMMERCIAL_PHASES.map((id) => [id, []]));
  for (const file of files) byPhase.get(phaseOfFile(file))!.push(file);

  const tickets: MicroTicket[] = [];
  const phases: PlanPhase[] = [];
  let maxPromptChars = 0;

  for (const label of COMMERCIAL_PHASE_LABELS) {
    const phaseFiles = byPhase.get(label.id)!;
    const groups = chunk(phaseFiles, perSlice);
    const ticketIds: string[] = [];
    for (let index = 0; index < groups.length; index += 1) {
      const owned = groups[index];
      const ticketId = `T${COMMERCIAL_PHASES.indexOf(label.id) + 1}.${index + 1}`;
      const objective = label.objectiveEn;
      const acceptance = acceptanceFor(label.id, owned);
      const pruned = pruneContextForLocalModel({
        files: fileMap,
        blastRadiusFiles: owned,
        targetFile: owned[0],
        maxChars: CONTEXT_CHARS,
      });
      const testGate = blueprint.testCommand;
      const prompt = buildPrompt({
        ticketId,
        phase: label,
        files: owned,
        objective,
        acceptance,
        testGate,
        prunedContext: pruned,
        brief,
        targetLang,
      });
      maxPromptChars = Math.max(maxPromptChars, prompt.length);
      tickets.push({
        id: ticketId,
        phase: label.id,
        titleAr: `${label.titleAr} — شريحة ${index + 1}`,
        titleEn: `${label.titleEn} — slice ${index + 1}`,
        objective,
        files: [...owned],
        dependsOn: tickets.map((ticket) => ticket.id),
        acceptance,
        prompt,
        contextChars: pruned.length,
        testGate,
      });
      ticketIds.push(ticketId);
    }
    phases.push({
      id: label.id,
      titleAr: label.titleAr,
      titleEn: label.titleEn,
      ticketIds,
      fileCount: phaseFiles.length,
    });
  }

  const digest = crypto.createHash('sha256')
    .update(`${blueprint.id}\u0000${targetLang}\u0000${brief}`, 'utf8')
    .digest('hex')
    .slice(0, 16);

  return {
    id: `plan-${digest}`,
    blueprintId: blueprint.id,
    brief,
    targetLang,
    phases,
    tickets,
    totalFiles: files.length,
    maxPromptChars,
    createdAt: new Date().toISOString(),
  };
}

/* ------------------------------- execution --------------------------------- */

export interface MicroSynthesisInput {
  ticket: MicroTicket;
  prompt: string;
  model: string;
  numCtx: number;
  numPredict: number;
  signal: AbortSignal;
}

export interface MicroSynthesisOutput {
  text: string;
  error?: string;
  errorCode?: string;
}

export interface TicketExecutionResult {
  ticketId: string;
  phase: CommercialPhaseId;
  status: 'applied' | 'failed' | 'skipped';
  files: string[];
  durationMs: number;
  syntaxGate: SyntaxGateResult;
  grounding?: GroundingResult;
  errorCode?: string;
  errorDetail?: string;
  contextChars: number;
}

export interface CommercialPlanEvent {
  type: 'commercial.ticket';
  planId: string;
  ticketId: string;
  phase: CommercialPhaseId;
  status: TicketExecutionResult['status'];
  at: string;
  errorCode?: string;
}

export interface ExecuteMicroTicketParams {
  workspaceDir: string;
  plan: CommercialMissionPlan;
  /** false = deterministic dry run that writes the real starter slices. */
  autoRun?: boolean;
  model?: string;
  numCtx?: number;
  numPredict?: number;
  signal?: AbortSignal;
  allowedRoots?: string[];
  deps?: {
    synthesize?: (input: MicroSynthesisInput) => Promise<MicroSynthesisOutput>;
    audit?: (input: { action: string; target: string; outcome: unknown; detail?: string }) => void;
    onEvent?: (event: CommercialPlanEvent) => void;
  };
}

export interface MicroTicketExecutionReport {
  planId: string;
  blueprintId: string;
  workspaceDir: string;
  autoRun: boolean;
  startedAt: string;
  finishedAt: string;
  results: TicketExecutionResult[];
  filesWritten: string[];
  passed: boolean;
  errorCode?: string;
  errorDetail?: string;
}

/** Default inference path: local_synthesis -> llama-bridge only. */
async function defaultSynthesize(input: MicroSynthesisInput): Promise<MicroSynthesisOutput> {
  const output = await synthesizeTextWithBridge({
    prompt: input.prompt,
    model: input.model,
    system: COMMERCIAL_SYSTEM,
    numCtx: input.numCtx,
    numPredict: input.numPredict,
    signal: input.signal,
  });
  if (output.error) {
    return { text: '', error: output.error, errorCode: output.errorCode || 'LOCAL_SYNTHESIS_FAILED' };
  }
  return { text: output.text };
}

interface ParsedFileBatch {
  architectureSummary?: string;
  files: Array<{ path: string; content: string }>;
}

function validateFileBatch(value: unknown): ParsedFileBatch {
  if (!value || typeof value !== 'object') throw new Error('model output must be an object');
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.files)) throw new Error('files must be an array');
  const files: ParsedFileBatch['files'] = [];
  for (const item of record.files.slice(0, 12)) {
    const entry = item as { path?: unknown; content?: unknown };
    if (typeof entry?.path !== 'string' || typeof entry?.content !== 'string') {
      throw new Error('each file requires string path and content');
    }
    if (!isSafeRelativePath(entry.path)) throw new Error(`unsafe file path: ${entry.path}`);
    if (!entry.content.trim() || entry.content.length > 120_000) throw new Error('invalid file content length');
    files.push({ path: entry.path, content: entry.content.trimEnd() + '\n' });
  }
  if (files.length === 0) throw new Error('model returned no files');
  return {
    architectureSummary: typeof record.architectureSummary === 'string' ? record.architectureSummary : undefined,
    files,
  };
}

function confinedWrite(workspaceRoot: string, relativePath: string, content: string): void {
  const safe = isSafeRelativePath(relativePath);
  if (!safe) throw new Error(`UNSAFE_PATH: ${relativePath}`);
  const target = path.resolve(workspaceRoot, ...safe.split('/'));
  if (target !== workspaceRoot && !target.startsWith(workspaceRoot + path.sep)) {
    throw new Error(`PATH_ESCAPE: ${relativePath}`);
  }
  if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) {
    throw new Error(`PATH_ESCAPE: symlink at ${relativePath}`);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
}

function withTimeout(signal: AbortSignal | undefined): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('MICRO_TICKET_TIMEOUT')), MODEL_TIMEOUT_MS);
  timer.unref?.();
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
  };
}

/**
 * Executes the plan one atomic slice at a time. Each slice is syntax/import
 * gated before the next slice starts; any failure is terminal and fail-closed.
 */
export async function executeMicroTicketPlan(
  params: ExecuteMicroTicketParams,
): Promise<MicroTicketExecutionReport> {
  const workspaceDir = assertSafeCommercialTarget(params.workspaceDir, { allowedRoots: params.allowedRoots });
  if (!fs.existsSync(workspaceDir)) fs.mkdirSync(workspaceDir, { recursive: true });

  const blueprint = getCommercialBlueprint(params.plan.blueprintId);
  const starterFiles = buildBlueprintFileMap(blueprint.id, {
    projectName: params.plan.brief.slice(0, 80) || blueprint.titleEn,
    clientName: 'GENESIS-OMEGA',
  });
  const autoRun = params.autoRun === true;
  const startedAt = new Date().toISOString();
  const synthesize = params.deps?.synthesize || defaultSynthesize;
  const results: TicketExecutionResult[] = [];
  const filesWritten: string[] = [];
  let accumulated: Record<string, string> = {};
  let failureCode: string | undefined;
  let failureDetail: string | undefined;

  for (const ticket of params.plan.tickets) {
    const started = performance.now();
    let sliceFiles: Record<string, string> = {};

    if (autoRun) {
      const timed = withTimeout(params.signal);
      try {
        const output = await synthesize({
          ticket,
          prompt: ticket.prompt,
          model: params.model || 'qwen2.5-coder:1.5b',
          numCtx: params.numCtx || 4096,
          numPredict: params.numPredict || 2048,
          signal: timed.signal,
        });
        if (output.error || !output.text) {
          failureCode = output.errorCode || 'LOCAL_SYNTHESIS_FAILED';
          failureDetail = output.error || 'empty local model output';
          break;
        }
        let parsed: ParsedFileBatch;
        try {
          parsed = parseStrictModelOutput(output.text, validateFileBatch);
        } catch (err) {
          failureCode = 'STRICT_JSON_FAILED';
          failureDetail = err instanceof Error ? err.message : String(err);
          break;
        }
        for (const file of parsed.files) {
          if (!ticket.files.includes(file.path)) {
            failureCode = 'UNSCOPED_FILE';
            failureDetail = `model wrote outside slice: ${file.path}`;
            break;
          }
          sliceFiles[file.path] = file.content;
        }
        if (failureCode) break;
        // A slice stays runnable even when the small local model omits a file.
        for (const owned of ticket.files) {
          if (!sliceFiles[owned] && starterFiles[owned]) sliceFiles[owned] = starterFiles[owned];
        }
      } catch (err) {
        failureCode = 'LOCAL_SYNTHESIS_FAILED';
        failureDetail = err instanceof Error ? err.message : String(err);
        break;
      } finally {
        timed.done();
      }
    } else {
      for (const owned of ticket.files) {
        if (starterFiles[owned]) sliceFiles[owned] = starterFiles[owned];
      }
    }

    try {
      for (const [relativePath, content] of Object.entries(sliceFiles)) {
        confinedWrite(workspaceDir, relativePath, content);
      }
    } catch (err) {
      failureCode = 'UNSAFE_PATH';
      failureDetail = err instanceof Error ? err.message : String(err);
      break;
    }
    accumulated = { ...accumulated, ...sliceFiles };

    const syntaxGate = runFastFailSyntaxGate(accumulated, ticket.files);
    let result: TicketExecutionResult = {
      ticketId: ticket.id,
      phase: ticket.phase,
      status: 'applied',
      files: Object.keys(sliceFiles).sort(),
      durationMs: Math.round((performance.now() - started) * 100) / 100,
      syntaxGate,
      contextChars: ticket.contextChars,
    };
    if (!syntaxGate.ok) {
      result.status = 'failed';
      result.errorCode = 'SYNTAX_GATE_FAILED';
      result.errorDetail = syntaxGate.failures.slice(0, 3).map((f) => `${f.file}: ${f.message}`).join(' | ');
    } else {
      const grounding = verifyImportsAndSymbols({ workspaceDir, generatedFiles: accumulated });
      result.grounding = grounding;
      if (grounding.blocked) {
        const first = grounding.findings[0];
        result.status = 'failed';
        result.errorCode = first.code;
        result.errorDetail = `${first.file}:${first.line} — ${first.detail}`;
      }
    }
    results.push(result);
    params.deps?.onEvent?.({
      type: 'commercial.ticket',
      planId: params.plan.id,
      ticketId: ticket.id,
      phase: ticket.phase,
      status: result.status,
      at: new Date().toISOString(),
      errorCode: result.errorCode,
    });
    params.deps?.audit?.({
      action: 'commercial.micro_ticket',
      target: `${params.plan.id}/${ticket.id}`,
      outcome: {
        status: result.status,
        phase: ticket.phase,
        files: result.files,
        syntaxOk: syntaxGate.ok,
        grounded: result.grounding ? !result.grounding.blocked : null,
      },
      detail: result.errorDetail,
    });
    filesWritten.push(...result.files);
    if (result.status === 'failed') {
      failureCode = result.errorCode;
      failureDetail = result.errorDetail;
      break;
    }
  }

  const report: MicroTicketExecutionReport = {
    planId: params.plan.id,
    blueprintId: params.plan.blueprintId,
    workspaceDir,
    autoRun,
    startedAt,
    finishedAt: new Date().toISOString(),
    results,
    filesWritten: [...new Set(filesWritten)].sort(),
    passed: !failureCode && results.length === params.plan.tickets.length,
    ...(failureCode ? { errorCode: failureCode } : {}),
    ...(failureDetail ? { errorDetail: failureDetail.slice(0, 800) } : {}),
  };
  params.deps?.audit?.({
    action: 'commercial.plan_complete',
    target: params.plan.id,
    outcome: { passed: report.passed, tickets: results.length, files: report.filesWritten.length, autoRun },
    detail: report.errorDetail,
  });
  return report;
}
