/**
 * OS-level process containment for generated sandboxes.
 *
 * Windows: a detached PowerShell supervisor assigns the child process to a
 * Job Object with KILL_ON_JOB_CLOSE, so descendants cannot outlive the sandbox.
 * Linux: the child is wrapped in bubblewrap (`bwrap`) with a minimal empty
 * tmpfs root, read-only binds limited to system toolchain/config paths plus
 * the workspace, a read-write bind limited to the workspace, and unshared
 * PID/IPC/UTS namespaces plus parent-death signalling and process-group
 * termination; host home/arbitrary paths are not mounted. Network is unshared
 * by default (`isolated`) and shared only on explicit `host` mode for
 * live-preview loopback reachability.
 * macOS: the child is wrapped in `sandbox-exec` with a default-deny Seatbelt
 * profile whose read rules are limited to system/toolchain paths, curated
 * /etc files and the workspace, whose only writable file locations are the
 * workspace and /dev/null, and which denies network operations in `isolated`
 * mode unless `host` is explicitly requested. Windows Job Objects do not
 * isolate the network.
 *
 * Failures are explicit `SANDBOX_UNAVAILABLE` errors; a startup isolation probe
 * runs before every POSIX launch so a missing or broken wrapper fails closed
 * and no silent path starts an unisolated process.
 */

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { killProcessTree } from './runtime/resilience_guard';

export type SandboxKind = 'windows-job-object' | 'bubblewrap' | 'sandbox-exec';

export interface SandboxDetection {
  kind: SandboxKind | null;
  detail: string;
}

/** Translate supervisor status codes into actionable Arabic diagnostics. */
export function describeSandboxStatus(status: string): string {
  if (status.startsWith('CREATE_PROCESS_FAILED_BREAKAWAY_DENIED:5')) {
    return 'الـ Job الأب لا يسمح CREATE_BREAKAWAY_FROM_JOB (ACCESS_DENIED 5) — بيئة CI/حاوية';
  }
  if (status.startsWith('ASSIGN_FAILED_ACCESS_DENIED:5')) {
    return 'سياسة Job متداخلة منعت إسناد العملية المعزولة (ACCESS_DENIED 5)';
  }
  if (status.startsWith('RESUME_THREAD_FAILED:')) {
    return 'فشل استئناف العملية بعد إسنادها للـ Job — أُوقفت حمايةً';
  }
  if (status.startsWith('CREATE_PROCESS_FAILED:')) {
    return `فشل إنشاء العملية المعزولة: ${status}`;
  }
  if (status.startsWith('ASSIGN_FAILED:')) {
    return `فشل إسناد العملية إلى Job Object: ${status}`;
  }
  if (status.startsWith('CREATE_JOB_FAILED:') || status.startsWith('SET_LIMIT_FAILED:')) {
    return `فشل إعداد Job Object: ${status}`;
  }
  return `حالة مشرف غير معروفة: ${status}`;
}

export class SandboxUnavailableError extends Error {
  readonly code = 'SANDBOX_UNAVAILABLE' as const;

  constructor(detail: string) {
    super(`OS sandbox unavailable: ${detail}`);
    this.name = 'SandboxUnavailableError';
  }
}

function projectRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('package.json not found');
    dir = parent;
  }
}

function commandSucceeds(command: string, args: string[]): boolean {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 5000 });
  return result.status === 0;
}

export function detectSandbox(): SandboxDetection {
  if (process.platform === 'win32') {
    const script = path.join(projectRoot(), 'scripts', 'windows_job_sandbox.ps1');
    // Only the script's presence is checked here; the real Job Object attach
    // is verified at runtime by attachWindowsJob, which fails closed.
    return fs.existsSync(script)
      ? { kind: 'windows-job-object', detail: 'Job Object supervisor script present (attach verified at runtime)' }
      : { kind: null, detail: 'PowerShell Job Object supervisor missing' };
  }
  if (process.platform === 'linux') {
    return commandSucceeds('bwrap', ['--version'])
      ? { kind: 'bubblewrap', detail: 'bwrap present (namespace probe verified at spawn)' }
      : { kind: null, detail: 'bwrap not found' };
  }
  if (process.platform === 'darwin') {
    return fs.existsSync('/usr/bin/sandbox-exec')
      ? { kind: 'sandbox-exec', detail: 'sandbox-exec present (Seatbelt probe verified at spawn)' }
      : { kind: null, detail: 'sandbox-exec missing' };
  }
  return { kind: null, detail: `unsupported platform ${process.platform}` };
}

export function assertSandboxAvailable(): SandboxDetection {
  const detection = detectSandbox();
  if (!detection.kind) throw new SandboxUnavailableError(detection.detail);
  return detection;
}

/**
 * Rejects empty paths and filesystem roots before a workspace is bound as
 * writable in any isolation profile.
 */
function resolveSandboxWorkspace(workspaceDir: string): string {
  const raw = String(workspaceDir || '').trim();
  if (!raw) throw new SandboxUnavailableError('workspace directory is required for OS sandboxing');
  const resolved = path.resolve(raw);
  const parsed = path.parse(resolved);
  if (!parsed.root || resolved === parsed.root) {
    throw new SandboxUnavailableError(`refusing to expose filesystem root as sandbox workspace: ${resolved}`);
  }
  return resolved;
}

/** Network namespace policy for isolated spawns. */
export type SandboxNetworkMode = 'isolated' | 'host';

export interface SandboxSpawnOptions {
  network?: SandboxNetworkMode;
  /**
   * Extra host paths exposed read-only inside POSIX sandboxes (toolchain roots
   * only). Filesystem roots are rejected; relative paths are ignored.
   */
  readOnlyPaths?: string[];
}

/**
 * Validates the requested network mode before any process is spawned.
 * Anything outside the two supported values fails closed.
 */
function resolveNetworkMode(network: SandboxNetworkMode | undefined): SandboxNetworkMode {
  if (network === undefined) return 'isolated';
  if (network !== 'isolated' && network !== 'host') {
    throw new SandboxUnavailableError(`unsupported sandbox network mode: ${String(network)}`);
  }
  return network;
}

/**
 * System paths exposed read-only on Linux. `--ro-bind-try` ignores entries
 * absent on a given distro; the probe still fails closed if no usable
 * toolchain is available. The host root, home directories and `/var` are never
 * exposed.
 */
const BUBBLEWRAP_SYSTEM_READONLY_PATHS = [
  '/usr',
  '/bin',
  '/sbin',
  '/lib',
  '/lib32',
  '/lib64',
  '/libx32',
] as const;

/**
 * Curated `/etc` entries needed by the dynamic loader, NSS, TLS and timezone
 * handling. The whole `/etc` tree (shadow, SSH host keys, machine secrets) is
 * deliberately not mounted.
 */
const BUBBLEWRAP_ETC_READONLY_PATHS = [
  '/etc/ld.so.cache',
  '/etc/ld.so.conf',
  '/etc/ld.so.conf.d',
  '/etc/alternatives',
  '/etc/ssl',
  '/etc/ca-certificates',
  '/etc/pki',
  '/etc/nsswitch.conf',
  '/etc/host.conf',
  '/etc/gai.conf',
  '/etc/hosts',
  '/etc/resolv.conf',
  '/etc/services',
  '/etc/protocols',
  '/etc/passwd',
  '/etc/group',
  '/etc/localtime',
  '/etc/timezone',
  '/etc/os-release',
  '/etc/lsb-release',
  '/etc/terminfo',
] as const;

/**
 * macOS system subtrees required for dyld, system frameworks, local binaries
 * and validated toolchains. `/System/Volumes/Data` (which holds user homes) is
 * deliberately excluded even though it lives under `/System`.
 */
const SEATBELT_SYSTEM_READ_SUBPATHS = [
  '/System/Library',
  '/System/Cryptexes',
  '/System/Volumes/Preboot',
  '/usr',
  '/bin',
  '/sbin',
  '/Library/Frameworks',
  '/Library/Developer',
  '/opt/homebrew',
  '/private/var/db/dyld',
  '/private/var/db/timezone',
  '/dev/fd',
] as const;

const SEATBELT_ETC_READ_SUBPATHS = ['/private/etc/ssl'] as const;

const SEATBELT_ETC_READ_LITERALS = [
  '/private/etc/passwd',
  '/private/etc/group',
  '/private/etc/hosts',
  '/private/etc/resolv.conf',
  '/private/etc/nsswitch.conf',
  '/private/etc/protocols',
  '/private/etc/services',
  '/private/etc/localtime',
  '/private/etc/timezone',
  '/private/etc/locale.alias',
  '/private/etc/host.conf',
  '/private/etc/gai.conf',
] as const;

const SEATBELT_DEV_READ_LITERALS = [
  '/dev/null',
  '/dev/zero',
  '/dev/random',
  '/dev/urandom',
  '/dev/tty',
] as const;

function normalizeReadOnlyHostPath(raw: string): string | null {
  const value = String(raw || '').trim();
  if (!value || !value.startsWith('/')) return null;
  const resolved = path.posix.resolve(value);
  if (resolved === '/') {
    throw new SandboxUnavailableError('refusing to expose filesystem root as readable sandbox path: /');
  }
  return resolved;
}

/**
 * Derives minimal read-only roots for a POSIX executable: its install prefix
 * (for runtimes such as Node/Python) and, when the executable lives inside a
 * `node_modules` tree (e.g. the local `tsx` shim), that node_modules root.
 * Windows and nonexistent paths contribute nothing.
 */
function executableReadOnlyRoots(executable: string): string[] {
  if (process.platform === 'win32') return [];
  const value = String(executable || '').trim();
  if (!value.startsWith('/')) return [];
  let realExecutable: string;
  try {
    realExecutable = fs.realpathSync(value);
  } catch {
    return [];
  }
  if (!realExecutable.startsWith('/')) return [];
  const roots = new Set<string>();
  const binDir = path.dirname(realExecutable);
  const binName = path.basename(binDir);
  const prefix = binName === 'bin' || binName === 'sbin' ? path.dirname(binDir) : binDir;
  if (prefix && prefix !== '/') roots.add(prefix);
  const marker = `${path.sep}node_modules${path.sep}`;
  const markerIndex = realExecutable.indexOf(marker);
  if (markerIndex >= 0) {
    const nodeModulesRoot = realExecutable.slice(0, markerIndex + `${path.sep}node_modules`.length);
    if (nodeModulesRoot && nodeModulesRoot !== '/') roots.add(nodeModulesRoot);
  }
  return [...roots]
    .map((root) => normalizeReadOnlyHostPath(root))
    .filter((root): root is string => Boolean(root));
}

/**
 * Collects extra read-only host paths for POSIX sandboxes, excluding anything
 * already covered by the static allowlist and pruning nested duplicates.
 */
function collectReadOnlyHostPaths(
  executable: string | undefined,
  options: SandboxSpawnOptions,
  staticCoverage: readonly string[],
): string[] {
  const candidates: string[] = [];
  for (const raw of options.readOnlyPaths ?? []) {
    const normalized = normalizeReadOnlyHostPath(String(raw));
    if (normalized) candidates.push(normalized);
  }
  if (process.platform !== 'win32') {
    candidates.push(...executableReadOnlyRoots(process.execPath));
    if (executable) candidates.push(...executableReadOnlyRoots(executable));
  }
  const result: string[] = [];
  for (const candidate of candidates) {
    if (staticCoverage.some((base) => candidate === base || candidate.startsWith(`${base}/`))) continue;
    if (result.some((existing) => candidate === existing || candidate.startsWith(`${existing}/`))) continue;
    for (let index = result.length - 1; index >= 0; index -= 1) {
      if (result[index].startsWith(`${candidate}/`)) result.splice(index, 1);
    }
    if (!result.includes(candidate)) result.push(candidate);
  }
  return result.sort((a, b) => a.localeCompare(b));
}

/**
 * Builds the bubblewrap argv for one isolated process.
 *
 * The sandbox starts from bubblewrap's empty tmpfs root instead of binding `/`.
 * Only curated system/toolchain paths and `/etc` loader config are bound
 * read-only (`--ro-bind-try` tolerates distro-specific absences); the workspace
 * is bound read-write at the same absolute path and `/tmp` gets a private
 * tmpfs. Host home directories and arbitrary host paths are therefore absent
 * inside the sandbox. PID/IPC/UTS namespaces are unshared. `network:
 * 'isolated'` (the default) adds `--unshare-net`; `network: 'host'` keeps the
 * host network namespace so live-preview servers stay reachable from host
 * loopback. `--die-with-parent` and `--new-session` stop descendants
 * outliving the wrapper or injecting terminal input. The trailing `--` keeps
 * executable arguments out of bwrap's parser.
 */
export function buildBubblewrapArgs(
  workspaceDir: string,
  exe: string,
  args: string[],
  options: SandboxSpawnOptions = {},
): string[] {
  if (!exe || !exe.trim()) throw new SandboxUnavailableError('sandbox executable path is required');
  const workspace = resolveSandboxWorkspace(workspaceDir);
  const network = resolveNetworkMode(options.network);
  const readOnlyPaths = collectReadOnlyHostPaths(exe, options, [
    ...BUBBLEWRAP_SYSTEM_READONLY_PATHS,
    ...BUBBLEWRAP_ETC_READONLY_PATHS,
  ]);
  const readOnlyArgs: string[] = [];
  for (const hostPath of [
    ...BUBBLEWRAP_SYSTEM_READONLY_PATHS,
    ...BUBBLEWRAP_ETC_READONLY_PATHS,
    ...readOnlyPaths,
  ]) {
    readOnlyArgs.push('--ro-bind-try', hostPath, hostPath);
  }
  return [
    '--die-with-parent',
    '--new-session',
    ...(network === 'isolated' ? ['--unshare-net'] : []),
    '--unshare-pid',
    '--unshare-ipc',
    '--unshare-uts',
    '--dev',
    '/dev',
    '--proc',
    '/proc',
    '--tmpfs',
    '/tmp',
    ...readOnlyArgs,
    '--bind',
    workspace,
    workspace,
    '--chdir',
    workspace,
    '--',
    exe,
    ...args.map((arg) => String(arg)),
  ];
}

function escapeSeatbeltString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, ' ');
}

function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values)];
}

/**
 * Builds a default-deny Seatbelt profile for `sandbox-exec`.
 *
 * Read access is limited to curated system/toolchain subtrees, curated
 * `/private/etc` entries, device files and the workspace; user homes and
 * arbitrary host paths are denied. The only writable locations are the
 * resolved workspace subtree and `/dev/null`. `options.network` defaults to
 * `'isolated'`, which emits `(deny network*)`; only an explicit `'host'` mode
 * adds `(allow network*)` for live-preview loopback reachability. Invalid
 * modes fail closed before a profile is built.
 */
export function buildSeatbeltProfile(
  workspaceDir: string,
  options: SandboxSpawnOptions = {},
): string {
  const workspace = resolveSandboxWorkspace(workspaceDir);
  const network = resolveNetworkMode(options.network);
  const escaped = escapeSeatbeltString(workspace);
  const extraRoots = collectReadOnlyHostPaths(process.execPath, options, [
    ...SEATBELT_SYSTEM_READ_SUBPATHS,
    ...SEATBELT_ETC_READ_SUBPATHS,
    ...SEATBELT_ETC_READ_LITERALS,
    ...SEATBELT_DEV_READ_LITERALS,
  ]);
  const readSubpaths = uniqueStrings([
    ...SEATBELT_SYSTEM_READ_SUBPATHS,
    ...SEATBELT_ETC_READ_SUBPATHS,
    ...extraRoots,
    workspace,
  ]);
  const readLiterals = uniqueStrings([
    ...SEATBELT_ETC_READ_LITERALS,
    ...SEATBELT_DEV_READ_LITERALS,
    workspace,
  ]);
  const readClauses = [
    ...readSubpaths.map((entry) => `(subpath "${escapeSeatbeltString(entry)}")`),
    ...readLiterals.map((entry) => `(literal "${escapeSeatbeltString(entry)}")`),
  ];
  return [
    '(version 1)',
    '(deny default)',
    '(allow process*)',
    '(allow signal (target self))',
    '(allow sysctl-read)',
    '(allow mach-lookup)',
    network === 'host' ? '(allow network*)' : '(deny network*)',
    `(allow file-read* ${readClauses.join(' ')})`,
    `(allow file-write* (subpath "${escaped}") (literal "${escaped}") (literal "/dev/null"))`,
  ].join('\n');
}

/**
 * Replaces `supervisor.kill` so terminating the returned handle always tears
 * down the whole containment unit: the POSIX process group (the wrapper is
 * spawned detached as group leader) or the Windows job/process tree.
 */
function hardenSupervisorKill(supervisor: ChildProcess, rootPid: number, mode: 'posix' | 'windows'): void {
  const rawKill = supervisor.kill.bind(supervisor);
  const patched = ((signal?: NodeJS.Signals | number): boolean => {
    let killed = false;
    if (mode === 'posix') {
      try {
        process.kill(-rootPid, signal === undefined ? 'SIGTERM' : signal);
        killed = true;
      } catch {
        // group already gone; fall through to the direct handle kill
      }
    } else {
      // Fire-and-forget taskkill /T /F complement; closing the supervisor still
      // closes the Job Object and triggers KILL_ON_JOB_CLOSE.
      void killProcessTree(rootPid).catch(() => undefined);
    }
    try {
      if (rawKill(signal)) killed = true;
    } catch {
      // process may have exited between checks
    }
    return killed;
  }) as ChildProcess['kill'];
  try {
    supervisor.kill = patched;
  } catch {
    // keep original handle if the method cannot be overridden
  }
}

/** Attach a running child to the Windows Job Object. Throws on any failure. */
export async function attachWindowsJob(pid: number): Promise<void> {
  const statusFile = path.join(os.tmpdir(), `omega-job-${pid}-${Date.now()}.status`);
  const script = path.join(projectRoot(), 'scripts', 'windows_job_sandbox.ps1');
  const supervisor = spawn(
    'powershell',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      script,
      '-TargetPid',
      String(pid),
      '-StatusFile',
      statusFile,
    ],
    { detached: true, stdio: 'ignore' },
  );
  supervisor.unref();

  // PowerShell Add-Type compiles the P/Invoke shim on first use (~3s here).
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    if (fs.existsSync(statusFile)) {
      const status = fs.readFileSync(statusFile, 'utf-8').trim();
      fs.rmSync(statusFile, { force: true });
      if (status === 'ATTACHED') return;
      throw new SandboxUnavailableError(`Job Object attach failed: ${describeSandboxStatus(status)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  fs.rmSync(statusFile, { force: true });
  throw new SandboxUnavailableError('Job Object supervisor did not report within 12s');
}

/** Dispatch containment by platform; never returns silently on unsupported hosts. */
export async function attachProcessIsolation(pid: number): Promise<SandboxDetection> {
  if (process.platform !== 'win32') {
    throw new SandboxUnavailableError(
      `attachProcessIsolation is unsupported on ${process.platform}; use spawnIsolated() so bwrap/sandbox-exec wraps the child at launch`,
    );
  }
  const detection = assertSandboxAvailable();
  if (detection.kind === 'windows-job-object') {
    await attachWindowsJob(pid);
    return detection;
  }
  throw new SandboxUnavailableError(`${detection.detail}; wrapping not implemented`);
}

export interface IsolatedProcess {
  /** PID reported by the supervisor after the Job Object assignment (Windows) or the wrapper PID (POSIX). */
  pid: number;
  /** Supervisor process; killing it tears down the containment unit and descendants. */
  supervisor: ChildProcess;
  stdoutFile: string;
  stderrFile: string;
  tempDir: string;
}

/**
 * Resolves a bare executable name against the host PATH before wrapping it in
 * bwrap/Seatbelt. The resolved absolute path is what the sandbox builders use
 * to derive minimal read-only toolchain roots; an absolute path is returned
 * unchanged and an unresolvable name is left for the wrapper to report.
 */
function resolveExecutableOnHost(exe: string, env: NodeJS.ProcessEnv): string {
  const value = String(exe || '').trim();
  if (!value || value.includes('/')) return value;
  const searchPath = String(env.PATH ?? env.Path ?? process.env.PATH ?? '');
  for (const dir of searchPath.split(path.posix.delimiter)) {
    if (!dir) continue;
    const candidate = path.posix.join(dir, value);
    try {
      const stat = fs.statSync(candidate);
      if (!stat.isFile()) continue;
      fs.accessSync(candidate, fs.constants.X_OK);
      return fs.realpathSync(candidate);
    } catch {
      // keep searching remaining PATH entries
    }
  }
  return value;
}

async function spawnPosixIsolated(
  kind: 'bubblewrap' | 'sandbox-exec',
  exe: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  options: SandboxSpawnOptions = {},
): Promise<IsolatedProcess> {
  const rawCwd = String(cwd || '').trim();
  if (!rawCwd) throw new SandboxUnavailableError('working directory is required for isolated spawn');
  const network = resolveNetworkMode(options.network);
  let realCwd: string;
  try {
    realCwd = fs.realpathSync(rawCwd);
    if (!fs.statSync(realCwd).isDirectory()) throw new Error('not a directory');
  } catch (err) {
    throw new SandboxUnavailableError(
      `working directory unavailable: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const resolvedExe = resolveExecutableOnHost(exe, env);
  // Seatbelt profiles have no executable argument, so executable-derived
  // read-only roots are folded into options for both wrappers.
  const effectiveOptions: SandboxSpawnOptions = {
    network,
    readOnlyPaths: [
      ...(options.readOnlyPaths ?? []),
      ...executableReadOnlyRoots(resolvedExe),
    ],
  };

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-iso-'));
  const stdoutFile = path.join(tempDir, 'stdout.log');
  const stderrFile = path.join(tempDir, 'stderr.log');
  fs.writeFileSync(stdoutFile, '', 'utf-8');
  fs.writeFileSync(stderrFile, '', 'utf-8');
  const cleanup = () => fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 });

  let command: string;
  let spawnArgs: string[];
  try {
    if (kind === 'bubblewrap') {
      command = 'bwrap';
      spawnArgs = buildBubblewrapArgs(realCwd, resolvedExe, args, effectiveOptions);
      // Probe the real namespace/bind setup before launching generated code.
      const probe = spawnSync(
        command,
        buildBubblewrapArgs(realCwd, process.execPath, ['-e', '0'], effectiveOptions),
        {
          encoding: 'utf8',
          timeout: 8000,
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      if (probe.error || probe.status !== 0) {
        const detail =
          (probe.error?.message || probe.stderr || '').trim().slice(0, 400) ||
          `exit ${String(probe.status)}`;
        throw new SandboxUnavailableError(`bwrap isolation probe failed: ${detail}`);
      }
    } else {
      command = '/usr/bin/sandbox-exec';
      const profileFile = path.join(tempDir, 'seatbelt.sb');
      fs.writeFileSync(profileFile, buildSeatbeltProfile(realCwd, effectiveOptions), 'utf-8');
      const probe = spawnSync(command, ['-f', profileFile, process.execPath, '-e', '0'], {
        cwd: realCwd,
        encoding: 'utf8',
        timeout: 8000,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      if (probe.error || probe.status !== 0) {
        const detail =
          (probe.error?.message || probe.stderr || '').trim().slice(0, 400) ||
          `exit ${String(probe.status)}`;
        throw new SandboxUnavailableError(`sandbox-exec isolation probe failed: ${detail}`);
      }
      spawnArgs = ['-f', profileFile, resolvedExe, ...args.map((arg) => String(arg))];
    }
  } catch (err) {
    cleanup();
    throw err;
  }

  let supervisor: ChildProcess;
  try {
    const outFd = fs.openSync(stdoutFile, 'a');
    const errFd = fs.openSync(stderrFile, 'a');
    try {
      supervisor = spawn(command, spawnArgs, {
        cwd: realCwd,
        env,
        detached: true,
        stdio: ['ignore', outFd, errFd],
      });
    } finally {
      fs.closeSync(outFd);
      fs.closeSync(errFd);
    }
  } catch (err) {
    cleanup();
    throw new SandboxUnavailableError(
      `isolated spawn failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  let spawnError: Error | null = null;
  supervisor.on('error', (err) => {
    spawnError = err;
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  if (spawnError || !supervisor.pid || supervisor.pid <= 0) {
    try {
      supervisor.kill('SIGKILL');
    } catch {
      // already gone
    }
    cleanup();
    const detail = spawnError ? (spawnError as Error).message : 'supervisor did not receive a pid';
    throw new SandboxUnavailableError(`isolated spawn failed: ${detail}`);
  }

  const pid = supervisor.pid;
  hardenSupervisorKill(supervisor, pid, 'posix');
  return { pid, supervisor, stdoutFile, stderrFile, tempDir };
}

/**
 * Spawn a process inside OS isolation.
 *
 * Windows: detached PowerShell supervisor places the child in a Job Object
 * using CREATE_BREAKAWAY_FROM_JOB|CREATE_SUSPENDED so descendants cannot
 * escape or outlive it. Linux/macOS: bubblewrap/sandbox-exec wrap the child
 * (after a real startup probe) and the returned supervisor handle kills the
 * entire process group/tree.
 *
 * `options.network` defaults to `'isolated'`. On POSIX, `isolated` denies
 * network access (`bwrap --unshare-net` and Seatbelt `(deny network*)`) while
 * `host` explicitly shares the host network for live-preview loopback; Windows
 * Job Objects do not isolate the network at all. POSIX sandboxes also expose
 * only curated system/toolchain paths, the resolved executable's runtime
 * roots, optional `options.readOnlyPaths` and the workspace for reading;
 * arbitrary host paths are hidden. Invalid values fail closed before any spawn.
 */
export async function spawnIsolated(
  exe: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  options: SandboxSpawnOptions = {},
): Promise<IsolatedProcess> {
  const network = resolveNetworkMode(options.network);
  const detection = assertSandboxAvailable();
  if (detection.kind === 'bubblewrap' || detection.kind === 'sandbox-exec') {
    return spawnPosixIsolated(detection.kind, exe, args, cwd, env, {
      network,
      ...(options.readOnlyPaths ? { readOnlyPaths: options.readOnlyPaths } : {}),
    });
  }
  if (process.platform !== 'win32') {
    throw new SandboxUnavailableError('Windows Job Object isolation is only available on Windows');
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-iso-'));
  const stdoutFile = path.join(tempDir, 'stdout.log');
  const stderrFile = path.join(tempDir, 'stderr.log');
  const statusFile = path.join(tempDir, 'status.txt');
  fs.writeFileSync(stdoutFile, '', 'utf-8');
  fs.writeFileSync(stderrFile, '', 'utf-8');

  const script = path.join(projectRoot(), 'scripts', 'windows_job_sandbox.ps1');
  const supervisor = spawn(
    'powershell',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      script,
      '-Mode',
      'Launch',
      '-Exe',
      exe,
      '-ArgsPacked',
      args.join('\u001f'),
      '-WorkingDirectory',
      cwd,
      '-StdoutFile',
      stdoutFile,
      '-StderrFile',
      stderrFile,
      '-StatusFile',
      statusFile,
    ],
    { env, stdio: 'ignore' },
  );

  const deadline = Date.now() + 12_000;
  try {
    while (Date.now() < deadline) {
      if (fs.existsSync(statusFile)) {
        const status = fs.readFileSync(statusFile, 'utf-8').trim();
        if (!status.startsWith('ATTACHED|')) {
          throw new SandboxUnavailableError(`isolated spawn failed: ${describeSandboxStatus(status)}`);
        }
        const pid = Number(status.split('|')[1]);
        if (!Number.isFinite(pid) || pid <= 0) {
          throw new SandboxUnavailableError(`isolated spawn returned invalid pid: ${status}`);
        }
        hardenSupervisorKill(supervisor, pid, 'windows');
        return { pid, supervisor, stdoutFile, stderrFile, tempDir };
      }
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    throw new SandboxUnavailableError('isolated supervisor did not report within 12s');
  } catch (err) {
    supervisor.kill('SIGKILL');
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    throw err;
  }
}
