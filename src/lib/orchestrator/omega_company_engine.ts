import { MemoryBudgetError, MemoryBudgetGuard, type ContextSlice } from '../runtime/memory_guard.js';
import { checkCoreLaws, type CoreLawViolation, type ExecutionEvidence } from './core_laws.js';

export type LanguagePair = [string, string];

export interface EngineerProfile {
  id: string;
  role: string;
  languages: LanguagePair;
  specialties: string[];
}

export interface ExpertReview {
  domain: string;
  passed: boolean;
  findings: string[];
  requiredArtifacts: string[];
}

export interface SecurityFinding {
  id: string;
  severity: 'critical' | 'high' | 'medium';
  category: 'PATH_TRAVERSAL' | 'SYMLINK' | 'SECRET_LEAK' | 'UNSAFE_EXEC';
  evidence: string;
  file: string;
}

export interface CompanyBlueprintInput {
  idea: string;
  targetLanguages: string[];
  requirements: string[];
  materialsAndLibs: string[];
  algorithmsAndEquations: string[];
  files: Array<{ path: string; content: string }>;
  contextSlices?: readonly ContextSlice[];
  execution?: ExecutionEvidence;
  allowCloud?: boolean;
}

export interface CompanyPipelineOptions {
  guard?: MemoryBudgetGuard;
  maxHealAttempts?: number;
  maxDurationMs?: number;
  requireExecution?: boolean;
  heal?: (
    findings: SecurityFinding[],
    files: Array<{ path: string; content: string }>
  ) => Array<{ path: string; content: string }>;
}

export interface CompanyRunResult {
  status: 'VERIFIED' | 'FAIL_CLOSED';
  reason?: string;
  selectedEngineers: EngineerProfile[];
  expertReviews: ExpertReview[];
  securityFindings: SecurityFinding[];
  healAttempts: number;
  memoryRssBytes: number;
  coreLawViolations?: CoreLawViolation[];
}

export const DUAL_LANGUAGE_ENGINEERS: readonly EngineerProfile[] = [
  { id: 'eng-web-py', role: 'Full-Stack & AI Engineer', languages: ['TypeScript', 'Python'], specialties: ['APIs', 'Automation', 'ML'] },
  { id: 'eng-sys-cpp', role: 'Systems & Performance Engineer', languages: ['C', 'C++'], specialties: ['Embedded', 'Memory', 'Parsers'] },
  { id: 'eng-sec-rust', role: 'Safe Systems & Network Engineer', languages: ['Rust', 'Go'], specialties: ['Concurrency', 'Security', 'CLI'] },
  { id: 'eng-jvm-mobile', role: 'Enterprise & Mobile Engineer', languages: ['Java', 'Kotlin'], specialties: ['Android', 'Backend', 'Architecture'] },
  { id: 'eng-data-ops', role: 'Data & Shell Engineer', languages: ['SQL', 'Bash'], specialties: ['Pipelines', 'Databases', 'Hardening'] },
];

const SECRET_PATTERNS: readonly RegExp[] = [
  /AKIA[0-9A-Z]{16}/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /api[_-]?key\s*[:=]\s*["'][A-Za-z0-9_\-]{16,}["']/i,
];

const UNSAFE_EXEC_PATTERNS: readonly RegExp[] = [
  /\beval\s*\(/,
  /new\s+Function\s*\(/,
  /shell\s*:\s*true/,
];

/** Adversarial Cyber-Security Breaker: finds vulnerabilities before commit */
export function runSecurityBreaker(files: Array<{ path: string; content: string }>): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  for (const file of files) {
    const normalized = file.path.replace(/\\/g, '/');
    if (normalized.includes('..') || normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
      findings.push({
        id: `sec-path-${findings.length + 1}`,
        severity: 'critical',
        category: 'PATH_TRAVERSAL',
        evidence: `Unsafe relative path: ${file.path}`,
        file: file.path,
      });
    }
    for (const pat of SECRET_PATTERNS) {
      if (pat.test(file.content)) {
        findings.push({
          id: `sec-secret-${findings.length + 1}`,
          severity: 'critical',
          category: 'SECRET_LEAK',
          evidence: `Matched secret pattern: ${pat.source}`,
          file: file.path,
        });
      }
    }
    for (const pat of UNSAFE_EXEC_PATTERNS) {
      if (pat.test(file.content)) {
        findings.push({
          id: `sec-exec-${findings.length + 1}`,
          severity: 'high',
          category: 'UNSAFE_EXEC',
          evidence: `Matched unsafe execution pattern: ${pat.source}`,
          file: file.path,
        });
      }
    }
  }
  return findings;
}

/** Central Orchestrator: selects only needed dual-language engineers (lazy, low RAM) */
export function selectEngineersForLanguages(targetLanguages: string[]): EngineerProfile[] {
  const wanted = new Set(targetLanguages.map((l) => l.trim().toLowerCase()).filter(Boolean));
  const matched = DUAL_LANGUAGE_ENGINEERS.filter((eng) =>
    eng.languages.some((lang) => wanted.has(lang.toLowerCase()))
  );
  return matched.length > 0 ? matched : [DUAL_LANGUAGE_ENGINEERS[0]];
}

/** Expert Layer: verifies embedded laws (requirements, materials, algorithms/equations) */
export function runExpertReviews(input: CompanyBlueprintInput): ExpertReview[] {
  const reqFindings: string[] = [];
  if (!input.idea.trim()) reqFindings.push('Missing project idea/objective.');
  if (input.requirements.length === 0) reqFindings.push('Missing concrete technical requirements.');
  if (input.materialsAndLibs.length === 0) reqFindings.push('Missing materials, libraries, or runtime dependencies.');

  const algoFindings: string[] = [];
  if (input.algorithmsAndEquations.length === 0) {
    algoFindings.push('Missing explicit algorithms, equations, or core logic specification.');
  }

  return [
    {
      domain: 'Requirements & Materials Expert',
      passed: reqFindings.length === 0,
      findings: reqFindings,
      requiredArtifacts: ['requirements', 'materialsAndLibs'],
    },
    {
      domain: 'Architecture, Algorithms & Equations Expert',
      passed: algoFindings.length === 0,
      findings: algoFindings,
      requiredArtifacts: ['algorithmsAndEquations'],
    },
  ];
}

/**
 * Unified Company Engine:
 * Central Brain -> Experts -> Dual-Language Engineers -> Self-Healing Loop -> Security Breaker
 * Enforces strict 2GB RAM ceiling, optional maxDurationMs deadline, and Fail-Closed semantics.
 */
export function executeCompanyPipeline(
  input: CompanyBlueprintInput,
  options: CompanyPipelineOptions = {}
): CompanyRunResult {
  const startedAt = Date.now();
  const guard = options.guard ?? new MemoryBudgetGuard();
  const maxHealAttempts = Math.min(Math.max(options.maxHealAttempts ?? 2, 0), 2);
  let snap;
  try {
    snap = guard.assertWithinBudget('company_pipeline_start');
  } catch (err) {
    return {
      status: 'FAIL_CLOSED',
      reason: err instanceof MemoryBudgetError ? err.code : 'MEMORY_BUDGET_EXCEEDED',
      selectedEngineers: [],
      expertReviews: [],
      securityFindings: [],
      healAttempts: 0,
      memoryRssBytes: err instanceof MemoryBudgetError ? err.snapshot.rssBytes : 0,
    };
  }

  const withinDeadline = (): boolean => {
    if (typeof options.maxDurationMs === 'number' && options.maxDurationMs > 0) {
      return Date.now() - startedAt <= options.maxDurationMs;
    }
    return true;
  };

  let totalBytes = 0;
  try {
    for (const file of input.files) {
      totalBytes += guard.assertPayloadSize(file.content, `file:${file.path}`);
    }
  } catch (err) {
    return {
      status: 'FAIL_CLOSED',
      reason: err instanceof MemoryBudgetError ? err.code : 'PAYLOAD_LIMIT_EXCEEDED',
      selectedEngineers: [],
      expertReviews: [],
      securityFindings: [],
      healAttempts: 0,
      memoryRssBytes: err instanceof MemoryBudgetError ? err.snapshot.rssBytes : snap.rssBytes,
    };
  }
  if (totalBytes > guard.maxPayloadBytes * 4) {
    return {
      status: 'FAIL_CLOSED',
      reason: 'TOTAL_PROJECT_SLICE_EXCEEDED',
      selectedEngineers: [],
      expertReviews: [],
      securityFindings: [],
      healAttempts: 0,
      memoryRssBytes: snap.rssBytes,
    };
  }

  const selectedEngineers = selectEngineersForLanguages(input.targetLanguages);
  const expertReviews = runExpertReviews(input);
  if (expertReviews.some((r) => !r.passed)) {
    return {
      status: 'FAIL_CLOSED',
      reason: 'EXPERT_LAWS_REJECTED',
      selectedEngineers,
      expertReviews,
      securityFindings: [],
      healAttempts: 0,
      memoryRssBytes: guard.snapshot().rssBytes,
    };
  }

  const coreLaws = checkCoreLaws(
    {
      idea: input.idea,
      requirements: input.requirements,
      materialsAndLibs: input.materialsAndLibs,
      algorithmsAndEquations: input.algorithmsAndEquations,
      artifacts: input.files,
      contextSlices: input.contextSlices,
      execution: input.execution,
      allowCloud: input.allowCloud,
    },
    { guard, requireExecution: options.requireExecution === true }
  );
  if (!coreLaws.passed) {
    return {
      status: 'FAIL_CLOSED',
      reason: 'CORE_LAWS_REJECTED',
      selectedEngineers,
      expertReviews,
      securityFindings: [],
      healAttempts: 0,
      memoryRssBytes: coreLaws.snapshot.withinBudget ? coreLaws.snapshot.rssBytes : snap.rssBytes,
      coreLawViolations: coreLaws.violations,
    };
  }

  if (!withinDeadline()) {
    return {
      status: 'FAIL_CLOSED',
      reason: 'EXECUTION_TIMEOUT',
      selectedEngineers,
      expertReviews,
      securityFindings: [],
      healAttempts: 0,
      memoryRssBytes: guard.snapshot().rssBytes,
    };
  }

  let workingFiles = input.files.map((f) => ({ ...f }));
  let findings = runSecurityBreaker(workingFiles);
  let healAttempts = 0;
  let lastSignature = '';

  while (findings.length > 0 && options.heal && healAttempts < maxHealAttempts) {
    if (!withinDeadline()) {
      return {
        status: 'FAIL_CLOSED',
        reason: 'EXECUTION_TIMEOUT',
        selectedEngineers,
        expertReviews,
        securityFindings: findings,
        healAttempts,
        memoryRssBytes: guard.snapshot().rssBytes,
      };
    }

    const signature = findings.map((f) => `${f.category}:${f.file}`).sort().join('|');
    if (signature === lastSignature) {
      break;
    }
    lastSignature = signature;
    healAttempts += 1;
    workingFiles = options.heal(findings, workingFiles);
    try {
      guard.assertContextSlices(
        workingFiles.map((file) => ({ label: `healed:${file.path}`, content: file.content })),
        `heal_attempt_${healAttempts}`
      );
    } catch (err) {
      return {
        status: 'FAIL_CLOSED',
        reason: err instanceof MemoryBudgetError ? err.code : 'MEMORY_BUDGET_EXCEEDED',
        selectedEngineers,
        expertReviews,
        securityFindings: findings,
        healAttempts,
        memoryRssBytes: err instanceof MemoryBudgetError ? err.snapshot.rssBytes : snap.rssBytes,
      };
    }
    findings = runSecurityBreaker(workingFiles);

    if (!withinDeadline()) {
      return {
        status: 'FAIL_CLOSED',
        reason: 'EXECUTION_TIMEOUT',
        selectedEngineers,
        expertReviews,
        securityFindings: findings,
        healAttempts,
        memoryRssBytes: guard.snapshot().rssBytes,
      };
    }
  }

  if (findings.length > 0) {
    return {
      status: 'FAIL_CLOSED',
      reason: 'SECURITY_BREAKER_REJECTED',
      selectedEngineers,
      expertReviews,
      securityFindings: findings,
      healAttempts,
      memoryRssBytes: guard.snapshot().rssBytes,
    };
  }

  return {
    status: 'VERIFIED',
    selectedEngineers,
    expertReviews,
    securityFindings: [],
    healAttempts,
    memoryRssBytes: guard.assertWithinBudget('company_pipeline_commit').rssBytes,
  };
}
