/**
 * CI closure rules — operations layer 4 of 4 (CI loop for `verify-macos-sandbox`).
 *
 * The macOS sandbox job is the last open item of the POSIX hardening work landed
 * in commit `346cf00`. This module turns "close the loop" into a deterministic,
 * testable checklist:
 *
 *   1. the baseline commit is present in the examined history,
 *   2. `verify` and `verify-macos-sandbox` both ran green at or after it,
 *   3. no run at or after it is still failing,
 *   4. the remaining read gap is documented in `docs/sandbox-threat-model.md`
 *      under a machine-checkable marker and references the baseline commit.
 *
 * Invariants:
 *   - `src/lib/ai_pipeline.ts` is never modified by this layer.
 *   - Fail-closed: without an explicit green run for every required job, the
 *     loop stays open; nothing is inferred from a previous (pre-hardening) run.
 */

export const CI_CLOSURE_CONTRACT = 'genesis-omega/ci-closure/v1';
/** Short hash of `feat(security): confine POSIX sandbox reads and budget v6 file maps`. */
export const CI_BASELINE_COMMIT = '346cf00';
/** Anchor written into `docs/sandbox-threat-model.md` by the documentation step. */
export const READ_GAP_MARKER = '<!-- read-gap: documented -->';

export const REQUIRED_CI_JOBS = ['verify', 'verify-macos-sandbox'] as const;
export type CiJob = (typeof REQUIRED_CI_JOBS)[number];

export type CiConclusion = 'success' | 'failure' | 'cancelled' | 'skipped';

export interface CiRunRecord {
  job: CiJob;
  /** Short or full hash; it must resolve into `commitHistory`. */
  commit: string;
  conclusion: CiConclusion;
  runId?: string;
  url?: string;
}

export interface CiClosureInput {
  /** Commit history ordered oldest → newest (short or full hashes). */
  commitHistory: string[];
  runs: CiRunRecord[];
  /** Full text of `docs/sandbox-threat-model.md`. */
  threatModelDoc: string;
  /** Defaults to `CI_BASELINE_COMMIT`. */
  baselineCommit?: string;
}

export interface CiClosureReport {
  contract: typeof CI_CLOSURE_CONTRACT;
  closed: boolean;
  baselineCommit: string;
  baselineIndex: number;
  greenCommits: Partial<Record<CiJob, string>>;
  readGapDocumented: boolean;
  blockers: string[];
  satisfied: string[];
}

function normalizeCommit(value: string): string {
  return String(value ?? '').trim().toLowerCase();
}

/**
 * Resolves a run commit against the history so short and full hashes match in
 * either direction. Returns `-1` when the commit is not part of the history.
 */
function indexOfCommit(history: string[], needle: string): number {
  const target = normalizeCommit(needle);
  if (!target) return -1;
  for (let index = 0; index < history.length; index += 1) {
    const entry = history[index];
    if (entry === target || entry.startsWith(target) || target.startsWith(entry)) return index;
  }
  return -1;
}

export function evaluateCiClosure(input: CiClosureInput): CiClosureReport {
  const blockers: string[] = [];
  const satisfied: string[] = [];
  const greenCommits: Partial<Record<CiJob, string>> = {};

  const baseline = normalizeCommit(input.baselineCommit ?? CI_BASELINE_COMMIT);
  const history = (input.commitHistory ?? []).map(normalizeCommit);
  const baselineIndex = indexOfCommit(history, baseline);

  if (baselineIndex < 0) {
    blockers.push(`BASELINE_NOT_IN_HISTORY:${baseline}`);
  } else {
    satisfied.push(`baseline_in_history:${baseline}@${baselineIndex}`);
  }

  const runs = Array.isArray(input.runs) ? input.runs : [];
  const unresolved = runs.filter((run) => indexOfCommit(history, run.commit) < 0);
  for (const run of unresolved) {
    blockers.push(`RUN_COMMIT_NOT_IN_HISTORY:${run.job}@${run.commit}`);
  }

  for (const job of REQUIRED_CI_JOBS) {
    const jobRuns = runs
      .filter((run) => run.job === job && indexOfCommit(history, run.commit) >= 0)
      .map((run) => ({ run, index: indexOfCommit(history, run.commit) }))
      .filter((entry) => baselineIndex < 0 || entry.index >= baselineIndex)
      .sort((a, b) => a.index - b.index);

    if (jobRuns.length === 0) {
      blockers.push(`NO_RUNS_SINCE_BASELINE:${job}@or-after-${baseline}`);
      continue;
    }

    // The newest run decides: an older failure superseded by a later green run
    // does not keep the loop open, but a newer failure re-opens it.
    const latest = jobRuns[jobRuns.length - 1];
    const latestCommit = normalizeCommit(latest.run.commit);
    if (latest.run.conclusion !== 'success') {
      blockers.push(`LATEST_RUN_NOT_GREEN:${job}@${latestCommit}:${latest.run.conclusion}`);
      continue;
    }

    greenCommits[job] = latestCommit;
    satisfied.push(`green_${job}:${latestCommit}`);
  }

  const doc = String(input.threatModelDoc ?? '');
  const hasMarker = doc.includes(READ_GAP_MARKER);
  const mentionsBaseline = doc.includes(baseline);
  const readGapDocumented = hasMarker && mentionsBaseline;

  if (!hasMarker) blockers.push('READ_GAP_NOT_DOCUMENTED');
  if (hasMarker && !mentionsBaseline) blockers.push('BASELINE_NOT_REFERENCED_IN_THREAT_MODEL');
  if (readGapDocumented) satisfied.push(`read_gap_documented:${baseline}`);

  return {
    contract: CI_CLOSURE_CONTRACT,
    closed: blockers.length === 0,
    baselineCommit: baseline,
    baselineIndex,
    greenCommits,
    readGapDocumented,
    blockers,
    satisfied,
  };
}

/** Markdown checklist used by operators before declaring the CI loop closed. */
export function ciClosureToMarkdown(report: CiClosureReport): string {
  return [
    '# CI Closure Checklist — macOS sandbox verification',
    '',
    `Baseline commit: \`${report.baselineCommit}\` (index ${report.baselineIndex}) · Status: **${report.closed ? 'CLOSED' : 'OPEN'}**`,
    '',
    '## Satisfied',
    ...(report.satisfied.length > 0 ? report.satisfied.map((item) => `- ✅ ${item}`) : ['- none']),
    '',
    '## Blockers',
    ...(report.blockers.length > 0 ? report.blockers.map((item) => `- ❌ ${item}`) : ['- ✅ none']),
    '',
    '## Rules',
    `- \`${REQUIRED_CI_JOBS.join('` and `')}\` must both have their newest run at or after \`${report.baselineCommit}\` reporting \`success\`.`,
    `- A \`failure\`/\`cancelled\` run newer than the last green run keeps the loop open until a later green run supersedes it.`,
    `- \`${READ_GAP_MARKER}\` must be present in \`docs/sandbox-threat-model.md\` together with the baseline commit.`,
    '',
  ].join('\n');
}
