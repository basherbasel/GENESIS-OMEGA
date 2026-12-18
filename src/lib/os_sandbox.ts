/**
 * OS-level process containment for generated sandboxes.
 *
 * Windows: a detached PowerShell supervisor assigns the child process to a
 * Job Object with KILL_ON_JOB_CLOSE, so descendants cannot outlive the sandbox.
 * Linux: the child is wrapped in bubblewrap (`bwrap`) with a read-only root,
 * a read-write bind limited to the workspace, and unshared PID/IPC/UTS
 * namespaces plus parent-death signalling and process-group termination;
 * network is unshared by default (`isolated`) and shared only on explicit
 * `host` mode for live-preview loopback reachability.
 * macOS: the child is wrapped in `sandbox-exec` with a default-deny Seatbelt
 * profile whose only writable file locations are the workspace and /dev/null,
 * and which denies network operations in `isolated` mode unless `host` is
 * explicitly requested. Windows Job Objects do not isolate the network.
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
 * Builds the bubblewrap argv for one isolated process.
 *
 * `--ro-bind / /` exposes the host runtime read-only; the workspace is then
 * re-bound read-write at the same absolute path, `/tmp` gets a private tmpfs,
 * and PID/IPC/UTS namespaces are unshared. `network: 'isolated'` (the default)
 * additionally adds `--unshare-net`; `network: 'host'` keeps the host network
 * namespace so live-preview servers stay reachable from host loopback. The
 * same mode is enforced on macOS through `buildSeatbeltProfile`; Windows Job
 * Objects do not isolate the network. `--die-with-parent` and `--new-session`
 * stop descendants outliving the wrapper or injecting terminal input. The
 * trailing `--` keeps executable arguments out of bwrap's parser.
 */
export function buildBubblewrapArgs(
  workspaceDir: string,
  exe: string,
  args: string[],
  options: { network?: SandboxNetworkMode } = {},
): string[] {
  if (!exe || !exe.trim()) throw new SandboxUnavailableError('sandbox executable path is required');
  const workspace = resolveSandboxWorkspace(workspaceDir);
  const network = resolveNetworkMode(options.network);
  return [
    '--die-with-parent',
    '--new-session',
    ...(network === 'isolated' ? ['--unshare-net'] : []),
    '--unshare-pid',
    '--unshare-ipc',
    '--unshare-uts',
    '--ro-bind',
    '/',
    '/',
    '--dev',
    '/dev',
    '--proc',
    '/proc',
    '--tmpfs',
    '/tmp',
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

/**
 * Builds a default-deny Seatbelt profile for `sandbox-exec`.
 *
 * The only writable locations are the resolved workspace subtree and
 * `/dev/null`; host reads/process execution are allowed so local toolchains can
 * run, while file writes outside the workspace are denied by the kernel.
 * `options.network` defaults to `'isolated'`, which emits `(deny network*)`;
 * only an explicit `'host'` mode adds `(allow network*)` for live-preview
 * loopback reachability. Invalid modes fail closed before a profile is built.
 */
export function buildSeatbeltProfile(
  workspaceDir: string,
  options: { network?: SandboxNetworkMode } = {},
): string {
  const workspace = resolveSandboxWorkspace(workspaceDir);
  const network = resolveNetworkMode(options.network);
  const escaped = escapeSeatbeltString(workspace);
  return [
    '(version 1)',
    '(deny default)',
    '(allow process*)',
    '(allow signal (target self))',
    '(allow sysctl-read)',
    '(allow mach-lookup)',
    network === 'host' ? '(allow network*)' : '(deny network*)',
    '(allow file-read*)',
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

async function spawnPosixIsolated(
  kind: 'bubblewrap' | 'sandbox-exec',
  exe: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  options: { network?: SandboxNetworkMode } = {},
): Promise<IsolatedProcess> {
  const rawCwd = String(cwd || '').trim();
  if (!rawCwd) throw new SandboxUnavailableError('working directory is required for isolated spawn');
  let realCwd: string;
  try {
    realCwd = fs.realpathSync(rawCwd);
    if (!fs.statSync(realCwd).isDirectory()) throw new Error('not a directory');
  } catch (err) {
    throw new SandboxUnavailableError(
      `working directory unavailable: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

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
      spawnArgs = buildBubblewrapArgs(realCwd, exe, args, options);
      // Probe the real namespace/bind setup before launching generated code.
      const probe = spawnSync(command, buildBubblewrapArgs(realCwd, process.execPath, ['-e', '0'], options), {
        encoding: 'utf8',
        timeout: 8000,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      if (probe.error || probe.status !== 0) {
        const detail =
          (probe.error?.message || probe.stderr || '').trim().slice(0, 400) ||
          `exit ${String(probe.status)}`;
        throw new SandboxUnavailableError(`bwrap isolation probe failed: ${detail}`);
      }
    } else {
      command = '/usr/bin/sandbox-exec';
      const profileFile = path.join(tempDir, 'seatbelt.sb');
      fs.writeFileSync(profileFile, buildSeatbeltProfile(realCwd, options), 'utf-8');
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
      spawnArgs = ['-f', profileFile, exe, ...args.map((arg) => String(arg))];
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
 * Job Objects do not isolate the network at all. Invalid values fail closed
 * before any spawn.
 */
export async function spawnIsolated(
  exe: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  options: { network?: SandboxNetworkMode } = {},
): Promise<IsolatedProcess> {
  const network = resolveNetworkMode(options.network);
  const detection = assertSandboxAvailable();
  if (detection.kind === 'bubblewrap' || detection.kind === 'sandbox-exec') {
    return spawnPosixIsolated(detection.kind, exe, args, cwd, env, { network });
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
