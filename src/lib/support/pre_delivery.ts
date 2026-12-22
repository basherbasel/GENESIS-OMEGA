/**
 * Pre-delivery readiness check — operations layer 4 of 4.
 *
 * One command that decides whether a build may be handed to a client: the full
 * `check` gate (lint, unit tests, secret scan, doctor), the production build,
 * the Playwright E2E suite and a dedicated sensitive-file scan.
 *
 * Invariants:
 *   - `src/lib/ai_pipeline.ts` is never modified by this layer.
 *   - Fail-closed: `ready` is true only when every core stage actually ran and
 *     passed; deselecting a stage records `STAGE_NOT_RUN` instead of quietly
 *     shrinking the gate.
 *   - Durations and exit codes come from the real runner, never from estimates.
 */

export const PRE_DELIVERY_CONTRACT = 'genesis-omega/pre-delivery/v1';

export type PreDeliveryErrorCode = 'INVALID_STAGE' | 'INVALID_INPUT';

export class PreDeliveryError extends Error {
  readonly code: PreDeliveryErrorCode;
  constructor(code: PreDeliveryErrorCode, message: string) {
    super(message);
    this.name = 'PreDeliveryError';
    this.code = code;
  }
}

export type PreDeliveryStageId = 'check' | 'build' | 'e2e' | 'secrets';

export interface PreDeliveryStage {
  id: PreDeliveryStageId;
  label: string;
  description: string;
  command: string[];
  /** Core stages may never be deselected out of the readiness decision. */
  core: boolean;
}

export const PRE_DELIVERY_STAGES: PreDeliveryStage[] = [
  {
    id: 'check',
    label: 'Full check',
    description: 'lint + unit tests + secret scan + operational doctor',
    command: ['npm', 'run', 'check'],
    core: true,
  },
  {
    id: 'build',
    label: 'Production build',
    description: 'vite production bundle',
    command: ['npm', 'run', 'build'],
    core: true,
  },
  {
    id: 'e2e',
    label: 'End-to-end tests',
    description: 'Playwright against the real server',
    command: ['npm', 'run', 'test:e2e'],
    core: true,
  },
  {
    id: 'secrets',
    label: 'Sensitive file scan',
    description: 'credential-shaped literals in tracked files',
    command: ['npm', 'run', 'check:secrets'],
    core: true,
  },
];

export interface StageResult {
  id: PreDeliveryStageId;
  label: string;
  command: string[];
  ok: boolean;
  skipped: boolean;
  durationMs: number;
  detail: string;
  exitCode: number | null;
}

export interface PreDeliveryReport {
  contract: typeof PRE_DELIVERY_CONTRACT;
  ready: boolean;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  results: StageResult[];
  blockers: string[];
}

export interface PreDeliveryDeps {
  /** Runs one stage and reports the real outcome. */
  run(stage: PreDeliveryStage): { ok: boolean; detail: string; exitCode?: number | null };
  now?: () => string;
}

function stageById(id: PreDeliveryStageId): PreDeliveryStage {
  const stage = PRE_DELIVERY_STAGES.find((item) => item.id === id);
  if (!stage) {
    throw new PreDeliveryError('INVALID_STAGE', `unknown pre-delivery stage: ${String(id)}`);
  }
  return stage;
}

function selectStages(requested?: PreDeliveryStageId[]): PreDeliveryStage[] {
  if (!requested || requested.length === 0) return [...PRE_DELIVERY_STAGES];
  const seen = new Set<PreDeliveryStageId>();
  const selected: PreDeliveryStage[] = [];
  for (const id of requested) {
    if (seen.has(id)) throw new PreDeliveryError('INVALID_STAGE', `duplicate stage: ${id}`);
    seen.add(id);
    selected.push(stageById(id));
  }
  return selected;
}

/**
 * Runs the readiness gate. Stages always all run (so the operator sees every
 * problem at once) unless `failFast` is set; either way a single failing or
 * missing core stage makes the report non-ready.
 */
export function runPreDeliveryCheck(
  deps: PreDeliveryDeps,
  options: { stages?: PreDeliveryStageId[]; failFast?: boolean } = {},
): PreDeliveryReport {
  if (!deps || typeof deps.run !== 'function') {
    throw new PreDeliveryError('INVALID_INPUT', 'deps.run is required');
  }
  const selected = selectStages(options.stages);
  const now = deps.now ?? (() => new Date().toISOString());

  const startedAt = now();
  const startedMs = Date.parse(startedAt);
  const results: StageResult[] = [];

  for (const stage of selected) {
    const stageStart = Date.now();
    let outcome: { ok: boolean; detail: string; exitCode?: number | null };
    try {
      outcome = deps.run(stage);
    } catch (error) {
      outcome = { ok: false, detail: `runner threw: ${errText(error)}`, exitCode: null };
    }
    results.push({
      id: stage.id,
      label: stage.label,
      command: stage.command,
      ok: outcome.ok === true,
      skipped: false,
      durationMs: Math.max(0, Date.now() - stageStart),
      detail: String(outcome.detail ?? '').slice(0, 500),
      exitCode: outcome.exitCode ?? null,
    });
    if (options.failFast && !outcome.ok) break;
  }

  const finishedAt = now();
  const blockers: string[] = [];
  // Readiness requires every core stage to have actually run *and* passed, so
  // `failFast` or a deselected stage records STAGE_NOT_RUN instead of silence.
  const ranIds = new Set(results.map((result) => result.id));
  for (const stage of PRE_DELIVERY_STAGES) {
    if (stage.core && !ranIds.has(stage.id)) {
      blockers.push(`STAGE_NOT_RUN:${stage.id}`);
    }
  }
  for (const result of results) {
    if (!result.ok) blockers.push(`STAGE_FAILED:${result.id}:${result.detail}`);
  }

  return {
    contract: PRE_DELIVERY_CONTRACT,
    ready: blockers.length === 0,
    startedAt,
    finishedAt,
    durationMs: Math.max(0, Date.parse(finishedAt) - startedMs),
    results,
    blockers,
  };
}

function errText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function preDeliveryToMarkdown(report: PreDeliveryReport): string {
  const rows = report.results.map(
    (result) =>
      `| ${result.id} | ${result.command.join(' ')} | ${result.ok ? '✅ pass' : '❌ fail'} | ${(result.durationMs / 1_000).toFixed(1)}s | ${result.detail} |`,
  );

  return [
    '# Pre-delivery readiness',
    '',
    `Status: **${report.ready ? 'READY FOR DELIVERY' : 'NOT READY'}** · Started ${report.startedAt} · Finished ${report.finishedAt} · ${(report.durationMs / 1_000).toFixed(1)}s`,
    '',
    '| Stage | Command | Result | Duration | Detail |',
    '|---|---|---|---:|---|',
    ...(rows.length > 0 ? rows : ['| — | — | — | — | no stage ran |']),
    '',
    '## Blockers',
    ...(report.blockers.length > 0 ? report.blockers.map((item) => `- ❌ ${item}`) : ['- ✅ none']),
    '',
  ].join('\n');
}
