/**
 * Deterministic OS verification for the v6 End-to-End pipeline.
 *
 * Every gate runs against a real confined workspace with child processes
 * spawned via shell:false, sanitized environment variables, bounded output and
 * explicit timeouts. Supported blueprint commands are parsed into argv steps;
 * shell metacharacters and unsupported shapes fail closed. No cloud model is
 * ever called here.
 *
 * Complexity: planning is O(files + command tokens), execution is bounded by
 * the number of steps and per-step timeout. Space is O(captured output) with
 * each stream capped at MAX_STREAM_CHARS.
 */

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { sanitizeCommercialChildEnv } from '../commercial/blueprint_factory';
import { killProcessTree } from '../runtime/resilience_guard';
import { isSafeRelativePath } from '../security';

export type VerificationErrorCode =
  | 'TEST_FILE_MISSING'
  | 'TEST_COMMAND_UNSUPPORTED'
  | 'VERIFICATION_TOOL_MISSING'
  | 'NO_TESTS_RAN'
  | 'ABORTED'
  | 'VERIFICATION_TIMEOUT'
  | 'SYNTAX_CHECK_FAILED'
  | 'TEST_FAILED'
  | 'VERIFICATION_FAILED';

export class VerificationError extends Error {
  readonly code: VerificationErrorCode;

  constructor(code: VerificationErrorCode, message: string) {
    super(message);
    this.name = 'VerificationError';
    this.code = code;
  }
}

export type VerificationStepKind = 'syntax_check' | 'test' | 'compile' | 'run';

export interface VerificationStepResult {
  id: string;
  title: string;
  kind: VerificationStepKind;
  command: string;
  exitCode: number | null;
  signal: string | null;
  durationMs: number;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  passed: boolean;
  errorCode?: VerificationErrorCode;
  errorDetail?: string;
}

export interface DeterministicVerificationReport {
  ran: boolean;
  passed: boolean;
  command: string;
  steps: VerificationStepResult[];
  durationMs: number;
  summary: string;
  errorCode?: VerificationErrorCode;
  errorDetail?: string;
}

export interface VerificationBlueprintLike {
  id: string;
  testCommand: string;
  ecosystem?: string;
  language?: string;
}

export interface RunDeterministicVerificationParams {
  workspaceDir: string;
  blueprint: VerificationBlueprintLike;
  targetFiles: string[];
  signal?: AbortSignal;
  /** Per-step timeout in milliseconds (default 120s). */
  timeoutMs?: number;
  /** Optional wall-clock deadline across the entire plan; maps to VERIFICATION_TIMEOUT. */
  overallTimeoutMs?: number;
  /** Test-only overrides merged into the sanitized child environment. */
  env?: NodeJS.ProcessEnv;
}

const MAX_STREAM_CHARS = 16_384;
const DEFAULT_STEP_TIMEOUT_MS = 120_000;
const PROBE_TIMEOUT_MS = 8_000;
const SKIP_DIRS = new Set(['node_modules', '.git', '__pycache__', 'dist', 'data', 'backups', '.venv', 'venv']);
const SHELL_METACHARS = /[\u0000-\u001f\u007f|;<>$`(){}[\]*?~\\]/;

function displayCommand(command: string, args: string[]): string {
  return [command, ...args]
    .map((part) => (/[\s"']/.test(part) ? JSON.stringify(part) : part))
    .join(' ');
}

/**
 * Splits a blueprint test command on `&&` and tokenizes each segment with a
 * strict whitespace/quote parser. Shell metacharacters, expansion, redirection
 * and command substitution are rejected before any child process is spawned.
 */
export function parseSafeTestCommand(command: string): string[][] {
  const raw = String(command || '').trim();
  if (!raw) throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'test command is empty');

  const segmentsRaw = raw.split('&&');
  const segments: string[][] = [];
  for (const rawSegment of segmentsRaw) {
    const segment = rawSegment.trim();
    if (!segment) throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'test command contains an empty segment');
    // Reject a lone ampersand, shell pipes, redirection, substitution and
    // expansion characters. `&&` was already consumed as a separator.
    if (segment.includes('&')) {
      throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'shell background/ampersand operators are forbidden');
    }
    if (SHELL_METACHARS.test(segment)) {
      throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'shell metacharacters are forbidden in test commands');
    }
    const tokens: string[] = [];
    let index = 0;
    while (index < segment.length) {
      while (index < segment.length && /\s/.test(segment[index])) index += 1;
      if (index >= segment.length) break;
      const quote = segment[index] === '"' || segment[index] === "'" ? segment[index] : '';
      if (quote) {
        index += 1;
        const start = index;
        while (index < segment.length && segment[index] !== quote) index += 1;
        if (index >= segment.length) {
          throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'unterminated quote in test command');
        }
        const token = segment.slice(start, index).trim();
        if (!token) throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'empty quoted token in test command');
        tokens.push(token);
        index += 1;
        if (index < segment.length && !/\s/.test(segment[index])) {
          throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'quoted token must end at whitespace');
        }
      } else {
        const start = index;
        while (index < segment.length && !/\s/.test(segment[index])) {
          if (segment[index] === '"' || segment[index] === "'") {
            throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'quotes must surround a complete token');
          }
          index += 1;
        }
        tokens.push(segment.slice(start, index));
      }
    }
    if (tokens.length === 0) throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'test command segment is empty');
    for (const token of tokens) {
      if (token.includes('\0')) throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'NUL byte in test command');
    }
    segments.push(tokens);
  }
  return segments;
}

interface SpawnOutcome {
  exitCode: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  durationMs: number;
  spawnErrorCode?: string;
  spawnErrorMessage?: string;
  timedOut: boolean;
  aborted: boolean;
}

/**
 * Runs one child process directly (never through a shell) with bounded output,
 * a hard timeout and AbortSignal support. Time and space are O(MAX_STREAM_CHARS)
 * plus the child's own runtime.
 */
function spawnBounded(
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number; signal?: AbortSignal },
): Promise<SpawnOutcome> {
  const started = performance.now();
  return new Promise<SpawnOutcome>((resolve) => {
    let settled = false;
    let stdout = '';
    let stderr = '';
    let stdoutTruncated = false;
    let stderrTruncated = false;
    let timedOut = false;
    let aborted = false;
    let timer: NodeJS.Timeout | undefined;
    let child: ReturnType<typeof spawn> | undefined;

    let killTimer: NodeJS.Timeout | undefined;
    let treeKillStarted = false;
    const finish = (outcome: Omit<SpawnOutcome, 'durationMs' | 'stdout' | 'stderr' | 'stdoutTruncated' | 'stderrTruncated' | 'timedOut' | 'aborted'>) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      if (options.signal) options.signal.removeEventListener('abort', onAbort);
      resolve({
        ...outcome,
        stdout,
        stderr,
        stdoutTruncated,
        stderrTruncated,
        durationMs: Math.round((performance.now() - started) * 100) / 100,
        timedOut,
        aborted,
      });
    };

    const killChild = () => {
      if (settled) return;
      const pid = child?.pid;
      if (pid && !treeKillStarted) {
        treeKillStarted = true;
        // Terminate the whole process tree (taskkill /T on Windows, process
        // group on POSIX) so verification grandchildren cannot keep pipes open.
        void killProcessTree(pid)
          .then((result) => {
            if (!result.killed) {
              try {
                child?.kill('SIGKILL');
              } catch {
                // The process may already have exited.
              }
            }
          })
          .catch(() => {
            try {
              child?.kill('SIGKILL');
            } catch {
              // The process may already have exited.
            }
          });
      } else if (!pid) {
        try {
          child?.kill('SIGKILL');
        } catch {
          // The process may already have exited.
        }
      }
      if (!killTimer) {
        killTimer = setTimeout(() => {
          finish({ exitCode: null, signal: 'SIGKILL' });
        }, 2_000);
        killTimer.unref?.();
      }
    };

    const onAbort = () => {
      aborted = true;
      killChild();
    };

    const append = (chunk: string, stream: 'stdout' | 'stderr') => {
      const current = stream === 'stdout' ? stdout : stderr;
      const remaining = MAX_STREAM_CHARS - current.length;
      if (remaining <= 0) {
        if (stream === 'stdout') stdoutTruncated = true;
        else stderrTruncated = true;
        return;
      }
      const slice = chunk.length > remaining ? chunk.slice(0, remaining) : chunk;
      if (chunk.length > remaining) {
        if (stream === 'stdout') stdoutTruncated = true;
        else stderrTruncated = true;
      }
      if (stream === 'stdout') stdout += slice;
      else stderr += slice;
    };

    if (options.signal?.aborted) {
      aborted = true;
      finish({ exitCode: null, signal: null });
      return;
    }

    try {
      child = spawn(command, args, {
        cwd: options.cwd,
        env: options.env,
        shell: false,
        windowsHide: true,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      finish({
        exitCode: null,
        signal: null,
        spawnErrorCode: err instanceof Error ? (err as NodeJS.ErrnoException).code || 'SPAWN_FAILED' : 'SPAWN_FAILED',
        spawnErrorMessage: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string | Buffer) => append(String(chunk), 'stdout'));
    child.stderr?.on('data', (chunk: string | Buffer) => append(String(chunk), 'stderr'));

    timer = setTimeout(() => {
      timedOut = true;
      killChild();
    }, options.timeoutMs);
    timer.unref?.();

    if (options.signal) options.signal.addEventListener('abort', onAbort, { once: true });

    child.on('error', (err: NodeJS.ErrnoException) => {
      finish({
        exitCode: null,
        signal: null,
        spawnErrorCode: err.code || 'SPAWN_FAILED',
        spawnErrorMessage: err.message,
      });
    });
    child.on('close', (code, signal) => {
      finish({ exitCode: code, signal: signal ? String(signal) : null });
    });
  });
}

function walkFiles(workspaceDir: string, extensions: string[]): string[] {
  const found: string[] = [];
  const allowed = new Set(extensions.map((ext) => ext.toLowerCase()));
  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name.toLowerCase())) continue;
        walk(absolute);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (allowed.has(ext)) {
          found.push(path.relative(workspaceDir, absolute).replace(/\\/g, '/'));
        }
      }
    }
  };
  walk(workspaceDir);
  return found.sort((a, b) => a.localeCompare(b));
}

function isCanonicalWithin(rootReal: string, candidateReal: string): boolean {
  const rel = path.relative(rootReal, candidateReal);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function resolveWorkspaceFile(workspaceDir: string, relativePath: string): string {
  const safe = isSafeRelativePath(relativePath);
  if (!safe) throw new VerificationError('TEST_FILE_MISSING', `unsafe workspace path: ${String(relativePath).slice(0, 160)}`);
  const realRoot = fs.realpathSync(workspaceDir);
  const segments = safe.split('/');
  let current = realRoot;
  for (const segment of segments) {
    current = path.join(current, segment);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(current);
    } catch {
      throw new VerificationError('TEST_FILE_MISSING', `file does not exist in workspace: ${safe}`);
    }
    if (stat.isSymbolicLink()) {
      throw new VerificationError('TEST_FILE_MISSING', `symlink is forbidden in verification path: ${safe}`);
    }
  }
  const absolute = path.resolve(realRoot, ...segments);
  if (!isCanonicalWithin(realRoot, absolute)) {
    throw new VerificationError('TEST_FILE_MISSING', `path escapes workspace: ${safe}`);
  }
  const realTarget = fs.realpathSync(absolute);
  if (!isCanonicalWithin(realRoot, realTarget)) {
    throw new VerificationError('TEST_FILE_MISSING', `canonical path escapes workspace: ${safe}`);
  }
  if (!fs.statSync(realTarget).isFile()) {
    throw new VerificationError('TEST_FILE_MISSING', `file does not exist in workspace: ${safe}`);
  }
  return realTarget;
}

function safeTargetFiles(targetFiles: string[]): string[] {
  const normalized: string[] = [];
  for (const raw of Array.isArray(targetFiles) ? targetFiles : []) {
    const safe = isSafeRelativePath(String(raw || '').trim());
    if (!safe) throw new VerificationError('TEST_FILE_MISSING', `unsafe target path: ${String(raw).slice(0, 120)}`);
    if (!normalized.includes(safe)) normalized.push(safe);
  }
  return normalized;
}

interface PlannedStep {
  id: string;
  title: string;
  kind: VerificationStepKind;
  display: string;
  spawn?: { command: string; args: string[] };
  resolveSpawn?: () => { command: string; args: string[]; missingCode?: VerificationErrorCode; missingDetail?: string };
  inProcess?: () => { stdout: string; stderr: string; passed: boolean; errorCode?: VerificationErrorCode; errorDetail?: string };
  failureCode: VerificationErrorCode;
  postCheck?: () => string | null;
}

interface RunContext {
  workspaceDir: string;
  env: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  timeoutMs: number;
}

interface PythonTools {
  command: string;
}

function resolveTsTools(): { tsxLoaderUrl: string; tscBin: string; typeRoots: string } {
  const require = createRequire(import.meta.url);
  let tsxResolved = '';
  let tscBin = '';
  let typeRoots = '';
  try {
    tsxResolved = require.resolve('tsx');
  } catch {
    throw new VerificationError('VERIFICATION_TOOL_MISSING', 'tsx package cannot be resolved for TypeScript tests');
  }
  try {
    const tsPkg = require.resolve('typescript/package.json');
    tscBin = path.join(path.dirname(tsPkg), 'bin', 'tsc');
  } catch {
    throw new VerificationError('VERIFICATION_TOOL_MISSING', 'typescript package cannot be resolved for tsc --noEmit');
  }
  try {
    const nodeTypesPkg = require.resolve('@types/node/package.json');
    typeRoots = path.dirname(path.dirname(nodeTypesPkg));
  } catch {
    throw new VerificationError('VERIFICATION_TOOL_MISSING', '@types/node package cannot be resolved for tsc --noEmit');
  }
  if (!fs.existsSync(tsxResolved)) {
    throw new VerificationError('VERIFICATION_TOOL_MISSING', `resolved tsx loader does not exist: ${tsxResolved}`);
  }
  if (!fs.existsSync(tscBin)) {
    throw new VerificationError('VERIFICATION_TOOL_MISSING', `resolved tsc binary does not exist: ${tscBin}`);
  }
  if (!fs.existsSync(typeRoots) || !fs.statSync(typeRoots).isDirectory()) {
    throw new VerificationError('VERIFICATION_TOOL_MISSING', `resolved @types root does not exist: ${typeRoots}`);
  }
  return {
    tsxLoaderUrl: pathToFileURL(tsxResolved).href,
    tscBin,
    typeRoots,
  };
}

function verificationAbortError(signal: AbortSignal | undefined, fallback: string): VerificationError {
  const reason = signal?.reason;
  if (reason instanceof VerificationError) return reason;
  return new VerificationError('ABORTED', fallback);
}

async function resolvePythonTool(ctx: RunContext): Promise<PythonTools> {
  const explicit = String(ctx.env.OMEGA_PYTHON || '').trim();
  const candidates = explicit ? [explicit] : ['python3', 'python'];
  const details: string[] = [];
  for (const candidate of candidates) {
    if (ctx.signal?.aborted) throw verificationAbortError(ctx.signal, 'verification aborted while probing Python');
    const probe = await spawnBounded(candidate, ['--version'], {
      cwd: ctx.workspaceDir,
      env: ctx.env,
      timeoutMs: Math.min(ctx.timeoutMs, PROBE_TIMEOUT_MS),
      signal: ctx.signal,
    });
    if (probe.aborted) throw verificationAbortError(ctx.signal, 'verification aborted while probing Python');
    const versionText = `${probe.stdout}\n${probe.stderr}`.trim();
    if (!probe.spawnErrorCode && !probe.timedOut && probe.exitCode === 0 && /Python\s+\d+\.\d+/i.test(versionText)) {
      return { command: candidate };
    }
    details.push(`${candidate}: ${probe.spawnErrorMessage || versionText || 'probe failed'}`);
  }
  throw new VerificationError(
    'VERIFICATION_TOOL_MISSING',
    `Python interpreter unavailable (set OMEGA_PYTHON or install python3/python): ${details.join(' | ').slice(0, 500)}`,
  );
}

function addJsonTargetSteps(planned: PlannedStep[], workspaceDir: string, targets: string[]): void {
  for (const relativePath of targets.filter((file) => file.toLowerCase().endsWith('.json'))) {
    const absolute = resolveWorkspaceFile(workspaceDir, relativePath);
    planned.push({
      id: `json_syntax:${relativePath}`,
      title: `JSON syntax check (${relativePath})`,
      kind: 'syntax_check',
      display: `JSON.parse(${relativePath})`,
      failureCode: 'SYNTAX_CHECK_FAILED',
      inProcess: () => {
        try {
          const content = fs.readFileSync(absolute, 'utf8');
          JSON.parse(content);
          return {
            stdout: `valid JSON (${content.length} chars): ${relativePath}`,
            stderr: '',
            passed: true,
          };
        } catch (err) {
          const detail = err instanceof Error ? err.message : String(err);
          return {
            stdout: '',
            stderr: detail,
            passed: false,
            errorCode: 'SYNTAX_CHECK_FAILED',
            errorDetail: `${relativePath}: ${detail}`,
          };
        }
      },
    });
  }
}

function addCppSyntaxStepIfNeeded(planned: PlannedStep[], workspaceDir: string, targets: string[]): void {
  const targetCpp = targets.filter((file) => /\.(?:cpp|cc|cxx)$/i.test(file));
  const cppFiles = targetCpp.length > 0 ? targetCpp : walkFiles(workspaceDir, ['.cpp', '.cc', '.cxx']);
  if (cppFiles.length === 0) return;
  for (const file of cppFiles) resolveWorkspaceFile(workspaceDir, file);
  const args = ['-std=c++17', '-fsyntax-only', '-I.', '-Iinclude', '-Isrc', ...cppFiles];
  planned.push({
    id: 'cpp_syntax',
    title: 'C++17 syntax check',
    kind: 'syntax_check',
    display: displayCommand('g++', args),
    spawn: { command: 'g++', args },
    failureCode: 'SYNTAX_CHECK_FAILED',
  });
}

function addCConditionalSyntaxStepIfNeeded(planned: PlannedStep[], workspaceDir: string, targets: string[]): void {
  // C syntax is handled by the C command family. Python/C++ blueprints may
  // still target a .c file; cover that edge case explicitly.
  if (planned.some((step) => step.id === 'c_syntax')) return;
  const targetC = targets.filter((file) => /\.c$/i.test(file));
  const cFiles = targetC.length > 0 ? targetC : walkFiles(workspaceDir, ['.c']);
  if (cFiles.length === 0) return;
  for (const file of cFiles) resolveWorkspaceFile(workspaceDir, file);
  const args = ['-std=c17', '-fsyntax-only', '-I.', '-Iinclude', '-Isrc', ...cFiles];
  planned.push({
    id: 'c_syntax',
    title: 'C17 syntax check',
    kind: 'syntax_check',
    display: displayCommand('cc', args),
    spawn: { command: 'cc', args },
    failureCode: 'SYNTAX_CHECK_FAILED',
  });
}

function addTypeScriptSteps(planned: PlannedStep[], workspaceDir: string, tokens: string[]): void {
  if (tokens[0] !== 'node') {
    throw new VerificationError('TEST_COMMAND_UNSUPPORTED', `unsupported TypeScript test runner: ${tokens[0]}`);
  }
  let index = 1;
  let hasTsxImport = false;
  if (tokens[index] === '--import') {
    if (tokens[index + 1] !== 'tsx') {
      throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'only "--import tsx" is supported for TypeScript tests');
    }
    hasTsxImport = true;
    index += 2;
  }
  if (!hasTsxImport) {
    throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'TypeScript tests require "node --import tsx --test <file>"');
  }
  if (tokens[index] !== '--test') {
    throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'TypeScript command must use "--test"');
  }
  index += 1;
  const testFilesRaw = tokens.slice(index);
  if (testFilesRaw.length === 0) {
    throw new VerificationError('TEST_FILE_MISSING', 'TypeScript test command does not name a test file');
  }
  const testFiles: string[] = [];
  for (const raw of testFilesRaw) {
    if (raw.startsWith('-')) {
      throw new VerificationError('TEST_COMMAND_UNSUPPORTED', `unsupported node flag in test file position: ${raw}`);
    }
    const safe = isSafeRelativePath(raw);
    if (!safe) throw new VerificationError('TEST_FILE_MISSING', `unsafe test file path: ${raw.slice(0, 120)}`);
    resolveWorkspaceFile(workspaceDir, safe);
    testFiles.push(safe);
  }

  const tools = resolveTsTools();
  const tsFiles = walkFiles(workspaceDir, ['.ts']);
  if (tsFiles.length === 0) {
    throw new VerificationError('VERIFICATION_FAILED', 'no TypeScript files found in workspace for tsc --noEmit');
  }
  const tscArgs = [
    tools.tscBin,
    '--noEmit',
    '--skipLibCheck',
    '--target',
    'ES2022',
    '--module',
    'NodeNext',
    '--moduleResolution',
    'NodeNext',
    '--allowImportingTsExtensions',
    '--typeRoots',
    tools.typeRoots,
    '--types',
    'node',
    ...tsFiles,
  ];
  planned.push({
    id: 'typescript_syntax',
    title: 'TypeScript tsc --noEmit',
    kind: 'syntax_check',
    display: displayCommand(process.execPath, tscArgs),
    spawn: { command: process.execPath, args: tscArgs },
    failureCode: 'SYNTAX_CHECK_FAILED',
  });
  const nodeArgs = ['--import', tools.tsxLoaderUrl, '--test', ...testFiles];
  planned.push({
    id: 'typescript_tests',
    title: 'TypeScript node:test verification',
    kind: 'test',
    display: displayCommand(process.execPath, nodeArgs),
    spawn: { command: process.execPath, args: nodeArgs },
    failureCode: 'TEST_FAILED',
  });
}

async function addPythonSteps(
  planned: PlannedStep[],
  workspaceDir: string,
  targets: string[],
  ctx: RunContext,
): Promise<void> {
  const rootTestFiles = fs
    .readdirSync(workspaceDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^test.*\.py$/.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
  if (rootTestFiles.length === 0) {
    throw new VerificationError('TEST_FILE_MISSING', 'Python verification requires a root test*.py file');
  }
  const targetPy = targets.filter((file) => file.toLowerCase().endsWith('.py'));
  const pyFiles = targetPy.length > 0 ? targetPy : walkFiles(workspaceDir, ['.py']);
  if (pyFiles.length === 0) {
    throw new VerificationError('VERIFICATION_FAILED', 'no Python files found in workspace for py_compile');
  }
  for (const file of pyFiles) resolveWorkspaceFile(workspaceDir, file);

  const tools = await resolvePythonTool(ctx);
  const compileArgs = ['-m', 'py_compile', ...pyFiles];
  planned.push({
    id: 'python_syntax',
    title: 'Python py_compile',
    kind: 'syntax_check',
    display: displayCommand(tools.command, compileArgs),
    spawn: { command: tools.command, args: compileArgs },
    failureCode: 'SYNTAX_CHECK_FAILED',
  });
  const testArgs = ['-m', 'unittest', 'discover', '-v'];
  planned.push({
    id: 'python_tests',
    title: 'Python unittest discover -v',
    kind: 'test',
    display: displayCommand(tools.command, testArgs),
    spawn: { command: tools.command, args: testArgs },
    failureCode: 'TEST_FAILED',
    postCheck: () => null,
  });
}

function addCSteps(planned: PlannedStep[], workspaceDir: string, targets: string[], segments: string[][]): void {
  if (segments.length !== 2) {
    throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'C test commands must contain a compile step && run step');
  }
  const [compileTokens, runTokens] = segments;
  if (!['cc', 'gcc', 'clang'].includes(compileTokens[0])) {
    throw new VerificationError('TEST_COMMAND_UNSUPPORTED', `unsupported C compiler: ${compileTokens[0]}`);
  }
  if (runTokens.length !== 1) {
    throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'C test run step must be a single executable token');
  }
  const outputFlag = compileTokens.indexOf('-o');
  if (outputFlag < 0 || outputFlag + 1 >= compileTokens.length) {
    throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'C compile step must specify -o <output>');
  }
  if (outputFlag === 0 || compileTokens[outputFlag + 1].startsWith('-')) {
    throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'C compile -o output is malformed');
  }
  const rawOutput = compileTokens[outputFlag + 1].replace(/^\.\//, '');
  const safeOutput = isSafeRelativePath(rawOutput);
  if (!safeOutput) throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'C compile output must be a safe relative path');
  const rawExec = runTokens[0].replace(/^\.\//, '');
  const safeExec = isSafeRelativePath(rawExec);
  if (!safeExec) throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'C test executable must be a safe relative path');
  const sameExecutable =
    safeExec === safeOutput ||
    safeExec === `${safeOutput}.exe` ||
    (process.platform === 'win32' && safeOutput === `${safeExec}.exe`);
  if (!sameExecutable) {
    throw new VerificationError(
      'TEST_COMMAND_UNSUPPORTED',
      `C run target "${runTokens[0]}" does not match compile output "${compileTokens[outputFlag + 1]}"`,
    );
  }

  const targetC = targets.filter((file) => /\.c$/i.test(file));
  const cFiles = targetC.length > 0 ? targetC : walkFiles(workspaceDir, ['.c']);
  if (cFiles.length === 0) {
    throw new VerificationError('VERIFICATION_FAILED', 'no C files found in workspace for cc -fsyntax-only');
  }
  for (const file of cFiles) resolveWorkspaceFile(workspaceDir, file);
  const syntaxArgs = ['-std=c17', '-fsyntax-only', '-I.', '-Iinclude', '-Isrc', ...cFiles];
  planned.push({
    id: 'c_syntax',
    title: 'C17 syntax check',
    kind: 'syntax_check',
    display: displayCommand(compileTokens[0], syntaxArgs),
    spawn: { command: compileTokens[0], args: syntaxArgs },
    failureCode: 'SYNTAX_CHECK_FAILED',
  });

  const compileArgs = compileTokens.slice(1);
  planned.push({
    id: 'c_compile',
    title: 'C host self-test compile',
    kind: 'compile',
    display: displayCommand(compileTokens[0], compileArgs),
    spawn: { command: compileTokens[0], args: compileArgs },
    failureCode: 'TEST_FAILED',
    postCheck: () => {
      const outputAbsolute = path.resolve(workspaceDir, ...safeOutput.split('/'));
      const candidates = [outputAbsolute, `${outputAbsolute}.exe`];
      if (candidates.some((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile())) return null;
      return `compiled executable was not produced: ${safeOutput}`;
    },
  });
  planned.push({
    id: 'c_run',
    title: 'C host self-test execution',
    kind: 'run',
    display: `./${safeExec}`,
    failureCode: 'TEST_FAILED',
    resolveSpawn: () => {
      const outputAbsolute = path.resolve(workspaceDir, ...safeOutput.split('/'));
      const candidates = [outputAbsolute, `${outputAbsolute}.exe`];
      const existing = candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
      if (!existing) {
        return {
          command: existing || outputAbsolute,
          args: [],
          missingCode: 'TEST_FAILED',
          missingDetail: `compiled executable is missing: ${safeOutput}`,
        };
      }
      // Verify the run target resolves to the exact compiled output.
      const expected = path.resolve(workspaceDir, ...safeExec.split('/'));
      const expectedSet = new Set([expected, `${expected}.exe`]);
      if (![...expectedSet].some((candidate) => path.resolve(candidate) === path.resolve(existing))) {
        return {
          command: existing,
          args: [],
          missingCode: 'TEST_COMMAND_UNSUPPORTED',
          missingDetail: `run target does not match compiled executable: ${safeExec}`,
        };
      }
      return { command: existing, args: [] };
    },
  });
}

async function planSteps(
  workspaceDir: string,
  blueprint: VerificationBlueprintLike,
  targets: string[],
  ctx: RunContext,
): Promise<PlannedStep[]> {
  const planned: PlannedStep[] = [];
  addJsonTargetSteps(planned, workspaceDir, targets);

  const segments = parseSafeTestCommand(blueprint.testCommand);
  const first = segments[0];
  if (!first || first.length === 0) {
    throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'empty test command');
  }
  const head = first[0];
  if (head === 'node') {
    if (segments.length !== 1) {
      throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'compound node test commands are not supported');
    }
    addTypeScriptSteps(planned, workspaceDir, first);
  } else if (head === 'python' || head === 'python3' || /^python3(?:\.\d+)?$/i.test(head)) {
    if (segments.length !== 1) {
      throw new VerificationError('TEST_COMMAND_UNSUPPORTED', 'compound Python test commands are not supported');
    }
    if (
      first.length !== 5 ||
      first[1] !== '-m' ||
      first[2] !== 'unittest' ||
      first[3] !== 'discover' ||
      first[4] !== '-v'
    ) {
      throw new VerificationError(
        'TEST_COMMAND_UNSUPPORTED',
        `unsupported Python test command: ${displayCommand(first[0], first.slice(1))}`,
      );
    }
    await addPythonSteps(planned, workspaceDir, targets, ctx);
  } else if (['cc', 'gcc', 'clang'].includes(head)) {
    addCSteps(planned, workspaceDir, targets, segments);
  } else {
    throw new VerificationError('TEST_COMMAND_UNSUPPORTED', `unsupported test command head: ${head}`);
  }

  // Independent syntax gates for target languages even when the test command
  // itself belongs to a different ecosystem (e.g. Python blueprint with C++).
  addCppSyntaxStepIfNeeded(planned, workspaceDir, targets);
  addCConditionalSyntaxStepIfNeeded(planned, workspaceDir, targets);
  return planned;
}

function unstartedStep(
  command: string,
  title: string,
  errorCode: VerificationErrorCode,
  errorDetail: string,
): VerificationStepResult {
  return {
    id: 'aborted',
    title,
    kind: 'test',
    command,
    exitCode: null,
    signal: null,
    durationMs: 0,
    stdout: '',
    stderr: '',
    stdoutTruncated: false,
    stderrTruncated: false,
    passed: false,
    errorCode,
    errorDetail,
  };
}

/**
 * Runs the deterministic verification plan for one ticket inside `workspaceDir`.
 * Every failure returns a structured failed report with explicit error codes;
 * only a fully passing plan yields `passed: true`.
 */
export async function runDeterministicVerification(
  params: RunDeterministicVerificationParams,
): Promise<DeterministicVerificationReport> {
  const started = performance.now();
  const command = String(params.blueprint?.testCommand || '');
  const workspaceDir = path.resolve(String(params.workspaceDir || ''));
  const stepTimeoutMs = Math.max(50, Math.floor(Number(params.timeoutMs) || DEFAULT_STEP_TIMEOUT_MS));
  const rawOverallTimeout = Number(params.overallTimeoutMs);
  const overallTimeoutMs =
    params.overallTimeoutMs !== undefined && Number.isFinite(rawOverallTimeout) && rawOverallTimeout > 0
      ? Math.max(50, Math.floor(rawOverallTimeout))
      : 0;
  const env = sanitizeCommercialChildEnv({ ...process.env, ...(params.env || {}) });
  // Node's test runner propagates NODE_TEST_CONTEXT to children, which causes
  // a spawned `node --test` to skip executing test files and exit 0.
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_TEST_REPORTER;
  const controller = new AbortController();
  let overallTimedOut = false;
  let overallTimer: NodeJS.Timeout | undefined;
  const onCallerAbort = () => controller.abort(params.signal?.reason);
  if (params.signal) {
    if (params.signal.aborted) controller.abort(params.signal.reason);
    else params.signal.addEventListener('abort', onCallerAbort, { once: true });
  }
  if (overallTimeoutMs > 0) {
    overallTimer = setTimeout(() => {
      overallTimedOut = true;
      controller.abort(
        new VerificationError(
          'VERIFICATION_TIMEOUT',
          `verification exceeded overall timeout of ${overallTimeoutMs}ms`,
        ),
      );
    }, overallTimeoutMs);
    overallTimer.unref?.();
  }
  const currentAbortError = (fallback: string): VerificationError => {
    if (overallTimedOut) {
      return new VerificationError(
        'VERIFICATION_TIMEOUT',
        `verification exceeded overall timeout of ${overallTimeoutMs}ms`,
      );
    }
    return verificationAbortError(controller.signal, fallback);
  };
  const ctx: RunContext = { workspaceDir, env, signal: controller.signal, timeoutMs: stepTimeoutMs };
  const steps: VerificationStepResult[] = [];

  const buildReport = (passed: boolean, errorCode?: VerificationErrorCode, errorDetail?: string): DeterministicVerificationReport => ({
    ran: true,
    passed,
    command,
    steps,
    durationMs: Math.round((performance.now() - started) * 100) / 100,
    summary: passed
      ? `All ${steps.length} deterministic verification step(s) passed.`
      : errorDetail || errorCode || 'deterministic verification failed',
    ...(errorCode ? { errorCode } : {}),
    ...(errorDetail ? { errorDetail: errorDetail.slice(0, 2_000) } : {}),
  });

  try {
    if (!workspaceDir || !fs.existsSync(workspaceDir) || !fs.statSync(workspaceDir).isDirectory()) {
      throw new VerificationError('VERIFICATION_FAILED', `verification workspace does not exist: ${workspaceDir}`);
    }
    if (params.signal?.aborted) {
      throw new VerificationError('ABORTED', 'verification aborted before start');
    }
    const targets = safeTargetFiles(params.targetFiles);
    const planned = await planSteps(workspaceDir, params.blueprint, targets, ctx);

    for (const step of planned) {
      if (controller.signal.aborted) {
        const abortErr = currentAbortError('verification aborted by caller signal before the next step');
        const abortedStep = unstartedStep(step.display, step.title, abortErr.code, abortErr.message);
        abortedStep.id = step.id;
        abortedStep.kind = step.kind;
        steps.push(abortedStep);
        return buildReport(false, abortErr.code, abortErr.message);
      }

      if (step.inProcess) {
        const inStarted = performance.now();
        const outcome = step.inProcess();
        const result: VerificationStepResult = {
          id: step.id,
          title: step.title,
          kind: step.kind,
          command: step.display,
          exitCode: outcome.passed ? 0 : 1,
          signal: null,
          durationMs: Math.round((performance.now() - inStarted) * 100) / 100,
          stdout: outcome.stdout,
          stderr: outcome.stderr,
          stdoutTruncated: false,
          stderrTruncated: false,
          passed: outcome.passed,
          ...(outcome.errorCode ? { errorCode: outcome.errorCode } : {}),
          ...(outcome.errorDetail ? { errorDetail: outcome.errorDetail } : {}),
        };
        steps.push(result);
        if (!result.passed) {
          return buildReport(false, result.errorCode || step.failureCode, result.errorDetail || `${step.title} failed`);
        }
        continue;
      }

      if (!step.spawn && !step.resolveSpawn) {
        throw new VerificationError('VERIFICATION_FAILED', `step ${step.id} has no executable definition`);
      }

      let spawnSpec = step.spawn;
      if (!spawnSpec && step.resolveSpawn) {
        const resolved = step.resolveSpawn();
        if (resolved.missingDetail) {
          const missingResult: VerificationStepResult = {
            id: step.id,
            title: step.title,
            kind: step.kind,
            command: step.display,
            exitCode: null,
            signal: null,
            durationMs: 0,
            stdout: '',
            stderr: resolved.missingDetail,
            stdoutTruncated: false,
            stderrTruncated: false,
            passed: false,
            errorCode: resolved.missingCode || step.failureCode,
            errorDetail: resolved.missingDetail,
          };
          steps.push(missingResult);
          return buildReport(false, missingResult.errorCode!, resolved.missingDetail);
        }
        spawnSpec = { command: resolved.command, args: resolved.args };
      }

      const outcome = await spawnBounded(spawnSpec!.command, spawnSpec!.args, {
        cwd: workspaceDir,
        env,
        timeoutMs: stepTimeoutMs,
        signal: controller.signal,
      });

      const result: VerificationStepResult = {
        id: step.id,
        title: step.title,
        kind: step.kind,
        command: step.display,
        exitCode: outcome.exitCode,
        signal: outcome.signal,
        durationMs: outcome.durationMs,
        stdout: outcome.stdout,
        stderr: outcome.stderr,
        stdoutTruncated: outcome.stdoutTruncated,
        stderrTruncated: outcome.stderrTruncated,
        passed: false,
      };

      if (outcome.aborted) {
        const abortErr = currentAbortError('verification aborted by caller signal');
        result.errorCode = abortErr.code;
        result.errorDetail = abortErr.message;
      } else if (outcome.timedOut) {
        result.errorCode = 'VERIFICATION_TIMEOUT';
        result.errorDetail = `${step.title} exceeded ${stepTimeoutMs}ms`;
      } else if (outcome.spawnErrorCode) {
        result.errorCode = 'VERIFICATION_TOOL_MISSING';
        result.errorDetail = `${spawnSpec!.command}: ${outcome.spawnErrorMessage || outcome.spawnErrorCode}`;
      } else if (outcome.exitCode !== 0 && !(step.id === 'python_tests' && outcome.exitCode === 5)) {
        result.errorCode = step.failureCode;
        result.errorDetail = `${step.title} exited with code ${String(outcome.exitCode)}`;
      } else if (step.id === 'python_tests') {
        const combined = `${outcome.stdout}\n${outcome.stderr}`;
        const match = /Ran\s+(\d+)\s+tests?\s+in\s+/i.exec(combined);
        const ran = match ? Number(match[1]) : 0;
        if (outcome.exitCode === 5 || !match || !Number.isFinite(ran) || ran <= 0) {
          result.errorCode = 'NO_TESTS_RAN';
          result.errorDetail =
            outcome.exitCode === 5
              ? 'unittest discover exited 5 (no tests ran)'
              : 'unittest discover exited 0 but reported zero executed tests';
        } else {
          result.passed = true;
        }
      } else if (step.id === 'typescript_tests') {
        const combined = `${outcome.stdout}\n${outcome.stderr}`;
        const summaryMatch = /(?:#\s*tests\s+|ℹ\s*tests\s+)(\d+)/i.exec(combined);
        const tapMatch = /^1\.\.(\d+)/m.exec(combined);
        const ran = summaryMatch ? Number(summaryMatch[1]) : tapMatch ? Number(tapMatch[1]) : 0;
        if (!Number.isFinite(ran) || ran <= 0) {
          result.errorCode = 'NO_TESTS_RAN';
          result.errorDetail = 'node --test exited 0 but reported zero executed tests';
        } else {
          result.passed = true;
        }
      } else if (step.postCheck) {
        const checkError = step.postCheck();
        if (checkError) {
          result.errorCode = step.failureCode;
          result.errorDetail = checkError;
        } else {
          result.passed = true;
        }
      } else {
        result.passed = true;
      }

      steps.push(result);
      if (!result.passed) {
        return buildReport(false, result.errorCode || step.failureCode, result.errorDetail || `${step.title} failed`);
      }
    }

    return buildReport(true);
  } catch (err) {
    if (err instanceof VerificationError) {
      return buildReport(false, err.code, err.message);
    }
    return buildReport(false, 'VERIFICATION_FAILED', err instanceof Error ? err.message : String(err));
  } finally {
    if (overallTimer) clearTimeout(overallTimer);
    params.signal?.removeEventListener('abort', onCallerAbort);
  }
}
