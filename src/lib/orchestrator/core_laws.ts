/**
 * Embedded core-law checks for the orchestrator.
 *
 * Every check is deterministic and fail-closed: incomplete specifications,
 * cloud dependencies, oversized payloads/context or unverifiable execution
 * claims produce a violation report that callers must reject atomically.
 */

import {
  MemoryBudgetError,
  MemoryBudgetGuard,
  type ContextSlice,
  type MemoryBudgetSnapshot,
} from '../runtime/memory_guard.js';

export const CORE_LAWS = [
  {
    id: 'COMPLETE_SPECIFICATION',
    description: 'Idea, requirements, materials, algorithms and equations must be concrete.',
  },
  {
    id: 'LOCAL_ONLY_EXECUTION',
    description: 'Artifacts and pipeline options must not depend on cloud services.',
  },
  {
    id: 'BOUNDED_CONTEXT',
    description: 'Payloads and context slices must stay within MemoryBudgetGuard limits.',
  },
  {
    id: 'TRUTHFUL_EXECUTION',
    description: 'Execution and verification claims require real executed evidence.',
  },
] as const;

export type CoreLawId = (typeof CORE_LAWS)[number]['id'];

export interface ExecutionEvidence {
  executed: boolean;
  verified: boolean;
  evidence?: string;
}

export interface CoreLawSubject {
  idea: string;
  requirements: readonly string[];
  materialsAndLibs: readonly string[];
  algorithmsAndEquations: readonly string[];
  artifacts: ReadonlyArray<{ path: string; content: string }>;
  contextSlices?: readonly ContextSlice[];
  execution?: ExecutionEvidence;
  allowCloud?: boolean;
}

export interface CoreLawOptions {
  guard?: MemoryBudgetGuard;
  /** When true, a subject must include real executed+verified evidence. */
  requireExecution?: boolean;
}

export interface CoreLawViolation {
  law: CoreLawId;
  message: string;
}

export interface CoreLawReport {
  passed: boolean;
  laws: readonly CoreLawId[];
  violations: CoreLawViolation[];
  totalContextBytes: number;
  snapshot: MemoryBudgetSnapshot;
}

export class CoreLawError extends Error {
  public readonly code = 'CORE_LAWS_REJECTED' as const;
  public readonly report: CoreLawReport;

  constructor(report: CoreLawReport) {
    const summary = report.violations.map((v) => `${v.law}: ${v.message}`).join(' | ');
    super(`[CORE_LAWS_REJECTED] ${summary || 'Core law validation failed.'}`);
    this.name = 'CoreLawError';
    this.report = report;
  }
}

const PLACEHOLDER_RE = /^(?:todo|tbd|n\/?a|none|null|placeholder|pending|unknown|\.{3,}|-+)$/i;

const CLOUD_REFERENCE_PATTERNS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  { name: 'Google GenAI SDK', pattern: /@google\/genai/ },
  { name: 'Google Generative Language API', pattern: /generativelanguage\.googleapis\.com/i },
  { name: 'OpenAI SDK', pattern: /(?:from\s+|require\s*\(\s*|import\s+)['"]openai['"]/i },
  { name: 'OpenAI API', pattern: /api\.openai\.com/i },
  { name: 'Anthropic SDK', pattern: /@anthropic-ai\/sdk/ },
  { name: 'Anthropic API', pattern: /api\.anthropic\.com/i },
  { name: 'AWS Bedrock', pattern: /bedrock-runtime\.[a-z0-9-]+\.amazonaws\.com/i },
];

function isConcreteText(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.length > 0 && !PLACEHOLDER_RE.test(trimmed);
}

function missingEntries(label: string, values: readonly string[] | undefined): string | null {
  if (!Array.isArray(values) || values.length === 0) return `${label} is missing.`;
  if (values.some((value) => !isConcreteText(value))) {
    return `${label} contains a blank or placeholder entry.`;
  }
  return null;
}

function failureSnapshot(guard: MemoryBudgetGuard): MemoryBudgetSnapshot {
  return {
    rssBytes: Number.POSITIVE_INFINITY,
    heapUsedBytes: Number.POSITIVE_INFINITY,
    maxRssBytes: guard.maxRssBytes,
    utilizationRatio: Number.POSITIVE_INFINITY,
    withinBudget: false,
  };
}

/**
 * Evaluates all core laws without side effects.
 * Time O(total artifact bytes + context slices), space O(violations).
 */
export function checkCoreLaws(
  subject: CoreLawSubject,
  options: CoreLawOptions = {}
): CoreLawReport {
  const guard = options.guard ?? new MemoryBudgetGuard();
  const violations: CoreLawViolation[] = [];
  let totalContextBytes = 0;

  // 1. Completeness of idea, requirements, materials and algorithms/equations.
  if (!isConcreteText(subject.idea)) {
    violations.push({ law: 'COMPLETE_SPECIFICATION', message: 'Project idea is missing or placeholder.' });
  }
  for (const [label, values] of [
    ['Requirements', subject.requirements],
    ['Materials and references', subject.materialsAndLibs],
    ['Algorithms and equations', subject.algorithmsAndEquations],
  ] as const) {
    const finding = missingEntries(label, values);
    if (finding) violations.push({ law: 'COMPLETE_SPECIFICATION', message: finding });
  }

  // 2. Local-only rule: explicit cloud opt-in is rejected and artifacts are scanned.
  if (subject.allowCloud === true) {
    violations.push({
      law: 'LOCAL_ONLY_EXECUTION',
      message: 'Cloud execution is forbidden; use local_synthesis -> llama-bridge only.',
    });
  }

  // 3. Bounded payloads and context via the shared MemoryBudgetGuard.
  let snapshot: MemoryBudgetSnapshot;
  try {
    snapshot = guard.snapshot();
  } catch (err) {
    snapshot = failureSnapshot(guard);
    violations.push({
      law: 'BOUNDED_CONTEXT',
      message: `Memory reading failed closed: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  let contextWithinBudget = false;
  if (!snapshot.withinBudget) {
    violations.push({
      law: 'BOUNDED_CONTEXT',
      message: `RSS ${snapshot.rssBytes} bytes exceeds ceiling ${guard.maxRssBytes} bytes.`,
    });
  } else {
    const slices: ContextSlice[] = [
      ...subject.artifacts.map((artifact) => ({
        label: `artifact:${artifact.path}`,
        content: artifact.content,
      })),
      ...(subject.contextSlices ?? []),
    ];
    try {
      const budget = guard.assertContextSlices(slices, 'core_law_context');
      totalContextBytes = budget.totalBytes;
      contextWithinBudget = true;
    } catch (err) {
      const code = err instanceof MemoryBudgetError ? err.code : 'BOUNDED_CONTEXT';
      violations.push({
        law: 'BOUNDED_CONTEXT',
        message: `[${code}] ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  // Scan artifact contents only after they are proven to be within budget.
  if (contextWithinBudget) {
    for (const artifact of subject.artifacts) {
      for (const cloudRef of CLOUD_REFERENCE_PATTERNS) {
        if (cloudRef.pattern.test(artifact.content)) {
          violations.push({
            law: 'LOCAL_ONLY_EXECUTION',
            message: `Artifact "${artifact.path}" references forbidden cloud dependency: ${cloudRef.name}.`,
          });
        }
      }
    }
  }

  // 4. Truthful execution: no verified claim without a real run and evidence.
  const execution = subject.execution;
  if (options.requireExecution && (!execution || !execution.executed)) {
    violations.push({
      law: 'TRUTHFUL_EXECUTION',
      message: 'Real execution is required before this subject can be accepted.',
    });
  }
  if (execution) {
    if (execution.verified && !execution.executed) {
      violations.push({
        law: 'TRUTHFUL_EXECUTION',
        message: 'Verification cannot be claimed without executed=true.',
      });
    }
    if (execution.executed && !execution.verified) {
      violations.push({
        law: 'TRUTHFUL_EXECUTION',
        message: 'Executed artifact is not verified; unverified runs cannot be accepted.',
      });
    }
    if (
      (execution.executed || execution.verified) &&
      !(typeof execution.evidence === 'string' && execution.evidence.trim().length > 0)
    ) {
      violations.push({
        law: 'TRUTHFUL_EXECUTION',
        message: 'Execution/verification claim lacks concrete evidence.',
      });
    }
  }

  return {
    passed: violations.length === 0,
    laws: CORE_LAWS.map((law) => law.id),
    violations,
    totalContextBytes,
    snapshot,
  };
}

/** Fail-closed assertion wrapper: throws CoreLawError when any law is violated. */
export function assertCoreLaws(
  subject: CoreLawSubject,
  options: CoreLawOptions = {}
): CoreLawReport {
  const report = checkCoreLaws(subject, options);
  if (!report.passed) throw new CoreLawError(report);
  return report;
}
