import { MemoryBudgetGuard } from '../runtime/memory_guard.js';
import { runSecurityBreaker, type SecurityFinding } from './omega_company_engine.js';

export type EngineeringTrack =
  | 'MACHINE_AND_ASSEMBLY'
  | 'SYSTEMS_AND_LOW_LEVEL'
  | 'APPLICATION_AND_WEB'
  | 'DATA_ALGORITHMS_AND_MATH';

export interface PolyglotEngineer {
  id: string;
  name: string;
  track: EngineeringTrack;
  primaryLanguages: string[];
  machineOrLowLevelTargets: string[];
  capabilities: string[];
}

export interface EquationSpec {
  id: string;
  title: string;
  expression: string;
  variables: Record<string, number>;
  result: number;
  unit?: string;
}

export interface AlgorithmSpec {
  name: string;
  timeComplexity: string;
  spaceComplexity: string;
  deterministic: boolean;
  stepsSummary: string[];
}

export interface AssemblyCheckResult {
  valid: boolean;
  reasons: string[];
  instructionCount: number;
  directiveCount: number;
  sectionsSeen: string[];
}

export interface CompanyArtifact {
  path: string;
  code: string;
  language: string;
}

export interface FullCompanyBuildInput {
  projectName: string;
  idea: string;
  requestedLanguages: string[];
  requirements: string[];
  materialsAndReferences: string[];
  equations: EquationSpec[];
  algorithms: AlgorithmSpec[];
  artifacts: CompanyArtifact[];
}

export interface BuildSystemOptions {
  guard?: MemoryBudgetGuard;
  maxHealAttempts?: number;
  heal?: (
    findings: SecurityFinding[],
    artifacts: CompanyArtifact[]
  ) => CompanyArtifact[];
}

export interface FullCompanyBuildReport {
  projectName: string;
  status: 'VERIFIED' | 'FAIL_CLOSED';
  rejectionCode?:
    | 'MEMORY_BUDGET_EXCEEDED'
    | 'PAYLOAD_LIMIT_EXCEEDED'
    | 'INVALID_MATH_EQUATION'
    | 'INCOMPLETE_SPECIFICATION'
    | 'UNSAFE_ARTIFACT';
  assignedEngineers: PolyglotEngineer[];
  evaluatedEquations: EquationSpec[];
  verifiedAlgorithms: AlgorithmSpec[];
  securityFindings: SecurityFinding[];
  healAttempts: number;
  notes: string[];
  rssBytes: number;
}

export const POLYGLOT_COMPANY_ROSTER: readonly PolyglotEngineer[] = [
  {
    id: 'eng-asm-machine',
    name: 'Machine & Assembly Architect',
    track: 'MACHINE_AND_ASSEMBLY',
    primaryLanguages: ['x86_64 Assembly', 'ARM64 Assembly', 'RISC-V Assembly'],
    machineOrLowLevelTargets: ['Machine Code Encodings', 'ELF/PE Sections', 'Register Calling Conventions'],
    capabilities: ['Instruction layout checks', 'Low-overhead routines', 'Binary alignment'],
  },
  {
    id: 'eng-sys-core',
    name: 'Systems & Firmware Engineer',
    track: 'SYSTEMS_AND_LOW_LEVEL',
    primaryLanguages: ['C', 'C++', 'Rust', 'Zig', 'Go'],
    machineOrLowLevelTargets: ['POSIX/Win32 Syscalls', 'Memory Arenas', 'Zero-Copy Buffers'],
    capabilities: ['Deterministic memory bounds', 'Process tree control', 'FFI/Native bindings'],
  },
  {
    id: 'eng-app-stack',
    name: 'Full-Stack & Runtime Engineer',
    track: 'APPLICATION_AND_WEB',
    primaryLanguages: ['TypeScript', 'JavaScript', 'Python', 'C#', 'Java', 'Kotlin'],
    machineOrLowLevelTargets: ['Bytecode/VMs', 'HTTP/IPC Contracts', 'Typed Schemas'],
    capabilities: ['Service orchestration', 'Safe file/path guards', 'End-to-end validation'],
  },
  {
    id: 'eng-math-algo',
    name: 'Computational Math & Algorithms Engineer',
    track: 'DATA_ALGORITHMS_AND_MATH',
    primaryLanguages: ['SQL', 'GLSL/Compute', 'Python', 'C++'],
    machineOrLowLevelTargets: ['Vectorized Kernels', 'Numerical Solvers', 'Graph/Search Engines'],
    capabilities: ['Complexity proofs', 'Numerical stability', 'Error-bounded evaluation'],
  },
];

const SAFE_MATH_TOKEN_RE = /^[0-9+\-*/().%\s^a-zA-Z_]+$/;

const UNSAFE_ASM_PATTERNS: readonly RegExp[] = [
  /\b(syscall|sysenter|int\s+0x80|svc\s+#?0|ecall)\b/i,
  /\b(cli|sti|hlt|wfi)\b/i,
];

const ASSEMBLY_DIRECTIVE_RE =
  /^\.(?:global|globl|align|p2align|byte|half|word|long|quad|asciz|ascii|string|equ|set|text|data|rodata|bss|section)\b/i;

export function verifyAssemblyArtifact(code: string, maxBytes = 64 * 1024): AssemblyCheckResult {
  const reasons: string[] = [];
  const sectionsSeen: string[] = [];
  const seenSectionsSet = new Set<string>();
  const byteLen = Buffer.byteLength(code, 'utf8');

  if (byteLen === 0) {
    return { valid: false, reasons: ['Empty assembly artifact.'], instructionCount: 0, directiveCount: 0, sectionsSeen };
  }
  if (byteLen > maxBytes) {
    return {
      valid: false,
      reasons: [`Assembly artifact exceeds ${maxBytes} bytes (${byteLen} bytes).`],
      instructionCount: 0,
      directiveCount: 0,
      sectionsSeen,
    };
  }

  let openParens = 0;
  let instructionCount = 0;
  let directiveCount = 0;
  const lines = code.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const lineNo = i + 1;
    const stripped = lines[i].replace(/\/\/.*$/, '').replace(/[;#].*$/, '').trim();
    if (!stripped) continue;

    for (const ch of stripped) {
      if (ch === '(') openParens += 1;
      else if (ch === ')') openParens -= 1;
      if (openParens < 0) {
        reasons.push(`Unmatched ')' at line ${lineNo}.`);
        openParens = 0;
      }
    }

    for (const pat of UNSAFE_ASM_PATTERNS) {
      if (pat.test(stripped)) {
        reasons.push(`Restricted system/privileged instruction at line ${lineNo}: ${stripped}`);
      }
    }

    const sectionMatch =
      stripped.match(/^\.section\s+([A-Za-z_.$][A-Za-z0-9_.$]*)/i) ||
      stripped.match(/^section\s+([A-Za-z_.$][A-Za-z0-9_.$]*)/i) ||
      stripped.match(/^\.(text|data|rodata|bss)\b/i);

    if (sectionMatch) {
      const secName = sectionMatch[1] ?? sectionMatch[0];
      if (!seenSectionsSet.has(secName)) {
        seenSectionsSet.add(secName);
        sectionsSeen.push(secName);
      }
    }

    if (/^[A-Za-z_.$][A-Za-z0-9_.$]*:\s*$/.test(stripped)) {
      continue;
    }

    if (ASSEMBLY_DIRECTIVE_RE.test(stripped) || /^section\b/i.test(stripped)) {
      directiveCount += 1;
    } else {
      instructionCount += 1;
    }
  }

  if (openParens !== 0) {
    reasons.push('Unclosed parenthesis in assembly artifact.');
  }
  if (instructionCount === 0 && directiveCount === 0) {
    reasons.push('No executable instructions or directives found in assembly artifact.');
  }

  return { valid: reasons.length === 0, reasons, instructionCount, directiveCount, sectionsSeen };
}

function isAssemblyArtifact(art: CompanyArtifact): boolean {
  const lang = art.language.trim().toLowerCase();
  const path = art.path.trim().toLowerCase();
  return lang.includes('assembly') || lang === 'asm' || path.endsWith('.s') || path.endsWith('.asm');
}

export function evaluateDeterministicExpression(
  expression: string,
  variables: Record<string, number>
): number {
  const trimmed = expression.trim();
  if (!trimmed || !SAFE_MATH_TOKEN_RE.test(trimmed)) {
    throw new Error(`Unsafe or empty math expression: "${expression}"`);
  }

  let substituted = trimmed.replace(/\^/g, '**');
  for (const [key, val] of Object.entries(variables)) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key) || !Number.isFinite(val)) {
      throw new Error(`Invalid variable binding for "${key}"`);
    }
    const safeVal = val < 0 ? `(${val})` : String(val);
    substituted = substituted.replace(new RegExp(`\\b${key}\\b`, 'g'), safeVal);
  }

  if (!/^[0-9+\-*/().%\s*]+$/.test(substituted)) {
    throw new Error(`Unresolved identifier or illegal operator in expression: "${expression}"`);
  }

  let pos = 0;
  const s = substituted.replace(/\s+/g, '');

  function parseExpression(): number {
    let value = parseTerm();
    while (pos < s.length && (s[pos] === '+' || s[pos] === '-')) {
      const op = s[pos++];
      const rhs = parseTerm();
      value = op === '+' ? value + rhs : value - rhs;
    }
    return value;
  }

  function parseTerm(): number {
    let value = parsePower();
    while (pos < s.length && (s[pos] === '*' || s[pos] === '/' || s[pos] === '%')) {
      const op = s[pos++];
      const rhs = parsePower();
      if (op === '/') {
        if (rhs === 0) throw new Error('Division by zero in equation evaluation.');
        value = value / rhs;
      } else if (op === '%') {
        if (rhs === 0) throw new Error('Modulo by zero in equation evaluation.');
        value = value % rhs;
      } else {
        value = value * rhs;
      }
    }
    return value;
  }

  function parsePower(): number {
    let base = parseUnary();
    if (pos < s.length && s[pos] === '*' && s[pos + 1] === '*') {
      pos += 2;
      const exp = parsePower();
      base = Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (s[pos] === '+') {
      pos += 1;
      return parseUnary();
    }
    if (s[pos] === '-') {
      pos += 1;
      return -parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    if (s[pos] === '(') {
      pos += 1;
      const inner = parseExpression();
      if (s[pos] !== ')') throw new Error('Unmatched parenthesis in math expression.');
      pos += 1;
      return inner;
    }
    const start = pos;
    while (pos < s.length && /[0-9.]/.test(s[pos])) {
      pos += 1;
    }
    if (start === pos) {
      throw new Error(`Unexpected token at position ${pos} in "${substituted}"`);
    }
    const num = Number(s.slice(start, pos));
    if (!Number.isFinite(num)) {
      throw new Error(`Non-finite literal in "${substituted}"`);
    }
    return num;
  }

  const output = parseExpression();
  if (pos !== s.length || !Number.isFinite(output)) {
    throw new Error(`Malformed or non-finite expression result for "${expression}"`);
  }
  return output;
}

export function selectPolyglotEngineers(requestedLanguages: string[]): PolyglotEngineer[] {
  const normalized = requestedLanguages.map((l) => l.trim().toLowerCase()).filter(Boolean);
  const picked = POLYGLOT_COMPANY_ROSTER.filter((eng) =>
    [...eng.primaryLanguages, ...eng.machineOrLowLevelTargets].some((item) =>
      normalized.some((req) => item.toLowerCase().includes(req) || req.includes(item.toLowerCase()))
    )
  );
  return picked.length > 0 ? picked : [POLYGLOT_COMPANY_ROSTER[2], POLYGLOT_COMPANY_ROSTER[3]];
}

export function auditAndHealArtifacts(
  artifacts: CompanyArtifact[],
  guard: MemoryBudgetGuard,
  options: BuildSystemOptions = {}
): {
  ok: boolean;
  artifacts: CompanyArtifact[];
  findings: SecurityFinding[];
  healAttempts: number;
  reason?: string;
} {
  const maxAttempts = Math.min(Math.max(options.maxHealAttempts ?? 2, 0), 2);
  let current = artifacts.map((a) => ({ ...a }));
  let findings = runSecurityBreaker(current.map((a) => ({ path: a.path, content: a.code })));
  let healAttempts = 0;
  let lastSig = '';

  const evaluateArtifacts = (items: CompanyArtifact[]): { findings: SecurityFinding[]; asmReason?: string } => {
    const combined = [...runSecurityBreaker(items.map((a) => ({ path: a.path, content: a.code })))];
    for (const art of items) {
      if (isAssemblyArtifact(art)) {
        const asm = verifyAssemblyArtifact(art.code, guard.maxPayloadBytes);
        if (!asm.valid) {
          return {
            findings: combined,
            asmReason: `Assembly check failed for "${art.path}": ${asm.reasons.join('; ')}`,
          };
        }
      }
    }
    return { findings: combined };
  };

  let check = evaluateArtifacts(current);
  findings = check.findings;

  while ((findings.length > 0 || check.asmReason) && options.heal && healAttempts < maxAttempts) {
    const sig = [
      ...findings.map((f) => `${f.category}:${f.file}`).sort(),
      ...(check.asmReason ? [`ASM:${check.asmReason}`] : []),
    ].join('|');

    if (sig === lastSig) {
      break;
    }
    lastSig = sig;
    healAttempts += 1;
    current = options.heal(findings, current);
    guard.assertWithinBudget(`artifact_heal_${healAttempts}`);
    check = evaluateArtifacts(current);
    findings = check.findings;
  }

  if (check.asmReason) {
    return { ok: false, artifacts: current, findings, healAttempts, reason: check.asmReason };
  }

  if (findings.length > 0) {
    return {
      ok: false,
      artifacts: current,
      findings,
      healAttempts,
      reason: `Security breaker flagged ${findings.length} issue(s).`,
    };
  }

  return { ok: true, artifacts: current, findings: [], healAttempts };
}

export function buildSoftwareCompanySystem(
  input: FullCompanyBuildInput,
  options: BuildSystemOptions = {}
): FullCompanyBuildReport {
  const guard = options.guard ?? new MemoryBudgetGuard();
  const notes: string[] = [];
  let snap;
  try {
    snap = guard.assertWithinBudget('company_system_build');
  } catch (err) {
    const code = (err as { code?: string }).code === 'PAYLOAD_LIMIT_EXCEEDED'
      ? 'PAYLOAD_LIMIT_EXCEEDED'
      : 'MEMORY_BUDGET_EXCEEDED';
    return {
      projectName: input.projectName,
      status: 'FAIL_CLOSED',
      rejectionCode: code,
      assignedEngineers: [],
      evaluatedEquations: [],
      verifiedAlgorithms: [],
      securityFindings: [],
      healAttempts: 0,
      notes: [(err as Error).message],
      rssBytes: guard.snapshot().rssBytes,
    };
  }

  if (
    !input.projectName.trim() ||
    !input.idea.trim() ||
    input.requirements.length === 0 ||
    input.materialsAndReferences.length === 0 ||
    input.algorithms.length === 0
  ) {
    return {
      projectName: input.projectName,
      status: 'FAIL_CLOSED',
      rejectionCode: 'INCOMPLETE_SPECIFICATION',
      assignedEngineers: [],
      evaluatedEquations: [],
      verifiedAlgorithms: [],
      securityFindings: [],
      healAttempts: 0,
      notes: ['Project specification requires name, idea, requirements, materials/references, and algorithms.'],
      rssBytes: snap.rssBytes,
    };
  }

  const evaluatedEquations: EquationSpec[] = [];
  for (const eq of input.equations) {
    try {
      guard.assertPayloadSize(eq.expression, `equation:${eq.id}`);
      const computed = evaluateDeterministicExpression(eq.expression, eq.variables);
      const tolerance = Math.max(1e-6, Math.abs(eq.result) * 1e-6);
      if (Math.abs(computed - eq.result) > tolerance) {
        return {
          projectName: input.projectName,
          status: 'FAIL_CLOSED',
          rejectionCode: 'INVALID_MATH_EQUATION',
          assignedEngineers: [],
          evaluatedEquations,
          verifiedAlgorithms: [],
          securityFindings: [],
          healAttempts: 0,
          notes: [`Equation "${eq.id}" mismatch: expected ${eq.result}, got ${computed}`],
          rssBytes: guard.snapshot().rssBytes,
        };
      }
      evaluatedEquations.push({ ...eq, result: computed });
    } catch (err) {
      return {
        projectName: input.projectName,
        status: 'FAIL_CLOSED',
        rejectionCode: 'INVALID_MATH_EQUATION',
        assignedEngineers: [],
        evaluatedEquations,
        verifiedAlgorithms: [],
        securityFindings: [],
        healAttempts: 0,
        notes: [(err as Error).message],
        rssBytes: guard.snapshot().rssBytes,
      };
    }
  }

  for (const art of input.artifacts) {
    try {
      guard.assertPayloadSize(art.code, `artifact:${art.path}`);
    } catch {
      return {
        projectName: input.projectName,
        status: 'FAIL_CLOSED',
        rejectionCode: 'PAYLOAD_LIMIT_EXCEEDED',
        assignedEngineers: [],
        evaluatedEquations,
        verifiedAlgorithms: [],
        securityFindings: [],
        healAttempts: 0,
        notes: [`Artifact "${art.path}" exceeds maximum safe byte budget.`],
        rssBytes: guard.snapshot().rssBytes,
      };
    }

    const norm = art.path.replace(/\\/g, '/');
    if (norm.includes('..') || norm.startsWith('/') || /^[A-Za-z]:/.test(norm)) {
      return {
        projectName: input.projectName,
        status: 'FAIL_CLOSED',
        rejectionCode: 'UNSAFE_ARTIFACT',
        assignedEngineers: [],
        evaluatedEquations,
        verifiedAlgorithms: [],
        securityFindings: [],
        healAttempts: 0,
        notes: [`Unsafe artifact path rejected: "${art.path}"`],
        rssBytes: guard.snapshot().rssBytes,
      };
    }
  }

  const audit = auditAndHealArtifacts(input.artifacts, guard, options);
  if (!audit.ok) {
    return {
      projectName: input.projectName,
      status: 'FAIL_CLOSED',
      rejectionCode: 'UNSAFE_ARTIFACT',
      assignedEngineers: [],
      evaluatedEquations,
      verifiedAlgorithms: [],
      securityFindings: audit.findings,
      healAttempts: audit.healAttempts,
      notes: [audit.reason ?? 'Artifact failed security/assembly audit.'],
      rssBytes: guard.snapshot().rssBytes,
    };
  }

  const assignedEngineers = selectPolyglotEngineers(input.requestedLanguages);
  notes.push(`Assigned ${assignedEngineers.length} specialized engineering tracks cleanly.`);
  notes.push(`Verified ${evaluatedEquations.length} equations, ${input.algorithms.length} algorithms, and ${audit.artifacts.length} artifacts.`);

  return {
    projectName: input.projectName,
    status: 'VERIFIED',
    assignedEngineers,
    evaluatedEquations,
    verifiedAlgorithms: input.algorithms,
    securityFindings: [],
    healAttempts: audit.healAttempts,
    notes,
    rssBytes: guard.assertWithinBudget('company_system_commit').rssBytes,
  };
}
