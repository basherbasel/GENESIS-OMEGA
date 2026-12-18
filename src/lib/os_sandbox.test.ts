import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSandboxAvailable,
  attachProcessIsolation,
  attachWindowsJob,
  buildBubblewrapArgs,
  buildSeatbeltProfile,
  describeSandboxStatus,
  detectSandbox,
  SandboxUnavailableError,
  spawnIsolated,
} from './os_sandbox';

test('supervisor status codes are translated into actionable diagnostics', () => {
  assert.match(describeSandboxStatus('CREATE_PROCESS_FAILED_BREAKAWAY_DENIED:5'), /Job الأب/);
  assert.match(describeSandboxStatus('ASSIGN_FAILED_ACCESS_DENIED:5'), /Job متداخلة/);
  assert.match(describeSandboxStatus('RESUME_THREAD_FAILED:5'), /استئناف/);
});

test('detection reports the platform isolation kind or fails closed when missing', () => {
  const detection = detectSandbox();
  if (process.platform === 'win32') {
    assert.equal(detection.kind, 'windows-job-object');
    assert.doesNotThrow(() => assertSandboxAvailable());
    return;
  }
  const expected = process.platform === 'linux' ? 'bubblewrap' : process.platform === 'darwin' ? 'sandbox-exec' : null;
  if (detection.kind) {
    assert.equal(detection.kind, expected);
    assert.doesNotThrow(() => assertSandboxAvailable());
  } else if (expected !== null) {
    assert.throws(
      () => assertSandboxAvailable(),
      (err: unknown) => err instanceof SandboxUnavailableError && err.code === 'SANDBOX_UNAVAILABLE',
    );
  } else {
    assert.equal(detection.kind, null);
    assert.throws(
      () => assertSandboxAvailable(),
      (err: unknown) => err instanceof SandboxUnavailableError && err.code === 'SANDBOX_UNAVAILABLE',
    );
  }
});

test('attachProcessIsolation fails closed on POSIX and directs callers to spawnIsolated', { skip: process.platform === 'win32' }, async () => {
  await assert.rejects(
    attachProcessIsolation(process.pid),
    (err: unknown) =>
      err instanceof SandboxUnavailableError &&
      err.code === 'SANDBOX_UNAVAILABLE' &&
      /spawnIsolated/.test(err.message),
  );
});

function bubblewrapReadOnlyBinds(args: string[]): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  for (let i = 0; i < args.length - 2; i += 1) {
    if (args[i] === '--ro-bind-try') pairs.push([args[i + 1], args[i + 2]]);
  }
  return pairs;
}

test('bubblewrap args confine reads and writes to curated paths and unshare namespaces', () => {
  const workspace = path.resolve(os.tmpdir(), 'omega-bwrap-ws test');
  const exe = '/usr/bin/node';
  const args = buildBubblewrapArgs(workspace, exe, ['-e', 'console.log(1)', '; rm -rf /']);

  assert.equal(args.indexOf('--ro-bind'), -1, 'must not bind the host root or arbitrary paths read-only');
  const roBinds = bubblewrapReadOnlyBinds(args);
  assert.ok(roBinds.length > 0, 'must expose curated runtime paths read-only');
  assert.ok(roBinds.every(([src, dest]) => src === dest), 'read-only binds must map the same absolute path');
  const roSources = roBinds.map(([src]) => src);
  for (const required of [
    '/usr',
    '/bin',
    '/sbin',
    '/lib',
    '/etc/ld.so.cache',
    '/etc/passwd',
    '/etc/group',
    '/etc/ssl',
    '/etc/alternatives',
    '/etc/localtime',
  ]) {
    assert.ok(roSources.includes(required), `must expose curated path ${required}`);
  }
  assert.ok(!roSources.includes('/'), 'must start from an empty tmpfs root, not host /');
  assert.ok(!roSources.includes(os.homedir()), 'must not expose the host home directory');
  assert.ok(!roSources.includes('/root'));
  assert.ok(!roSources.includes('/home'));
  assert.ok(!roSources.includes('/etc'), 'the whole /etc tree must not be exposed');
  assert.ok(!roSources.includes('/etc/shadow'), 'machine secrets must stay hidden');
  assert.ok(!roSources.includes('/var'));
  assert.ok(!roSources.some((src) => src.startsWith('/tmp')));

  const bindIdx = args.indexOf('--bind');
  const roTryIdx = args.indexOf('--ro-bind-try');
  assert.ok(bindIdx > roTryIdx, 'workspace bind must come after read-only mounts');
  assert.equal(args[bindIdx + 1], workspace);
  assert.equal(args[bindIdx + 2], workspace);

  const chdirIdx = args.indexOf('--chdir');
  assert.equal(args[chdirIdx + 1], workspace);
  assert.ok(args.includes('--unshare-net'), 'default mode must isolate the network');
  assert.ok(
    buildBubblewrapArgs(workspace, exe, [], { network: 'isolated' }).includes('--unshare-net'),
    'explicit isolated mode must keep --unshare-net',
  );
  assert.ok(args.includes('--unshare-pid'));
  assert.ok(args.includes('--new-session'));
  assert.ok(args.includes('--die-with-parent'));
  assert.ok(args.includes('--dev'), 'must mount a minimal private /dev');
  assert.ok(args.includes('--proc'), 'must mount a private /proc');
  const tmpfsIdx = args.indexOf('--tmpfs');
  assert.ok(tmpfsIdx >= 0, 'must mount a private /tmp');
  assert.equal(args[tmpfsIdx + 1], '/tmp');
  assert.ok(roTryIdx > tmpfsIdx, 'curated read-only mounts must follow the private /tmp tmpfs');
  assert.ok(bindIdx > tmpfsIdx, 'workspace bind must come after the private /tmp tmpfs');

  const sep = args.indexOf('--');
  assert.ok(sep > bindIdx);
  assert.deepEqual(args.slice(sep + 1), [exe, '-e', 'console.log(1)', '; rm -rf /']);
});

test('bubblewrap host network mode drops --unshare-net but keeps the other confinement', async () => {
  const workspace = path.resolve(os.tmpdir(), 'omega-bwrap-host-ws');
  const args = buildBubblewrapArgs(workspace, '/usr/bin/node', ['-e', '0'], { network: 'host' });

  assert.ok(!args.includes('--unshare-net'), 'host mode must share the host network namespace');
  for (const flag of ['--unshare-pid', '--unshare-ipc', '--unshare-uts', '--die-with-parent', '--new-session']) {
    assert.ok(args.includes(flag), `host mode must keep ${flag}`);
  }
  assert.equal(args.indexOf('--ro-bind'), -1, 'host mode must not expose the host root');
  assert.ok(bubblewrapReadOnlyBinds(args).length > 0, 'host mode must keep curated read-only paths');
  const roTryIdx = args.indexOf('--ro-bind-try');
  const tmpfsIdx = args.indexOf('--tmpfs');
  const bindIdx = args.indexOf('--bind');
  assert.ok(tmpfsIdx > 0, 'host mode must mount a private /tmp');
  assert.ok(roTryIdx > tmpfsIdx, 'curated read-only mounts must follow the private /tmp tmpfs');
  assert.ok(bindIdx > roTryIdx, 'workspace bind must follow read-only mounts');

  const isUnavailable = (err: unknown) =>
    err instanceof SandboxUnavailableError && err.code === 'SANDBOX_UNAVAILABLE';
  assert.throws(
    () => buildBubblewrapArgs(workspace, '/bin/true', [], { network: 'bogus' as never }),
    isUnavailable,
  );
  await assert.rejects(
    spawnIsolated(process.execPath, ['-e', '0'], process.cwd(), { ...process.env }, { network: 'bogus' as never }),
    isUnavailable,
  );
});

test('POSIX sandbox builders allow validated readOnlyPaths and reject filesystem roots', () => {
  const workspace = path.resolve(os.tmpdir(), 'omega-dynamic-ro-ws');
  const bwrap = buildBubblewrapArgs(workspace, '/usr/bin/node', [], {
    readOnlyPaths: ['/opt/omega-toolchain/', '/usr/lib', 'relative/ignored', '/opt/omega-toolchain/nested'],
  });
  const roBinds = bubblewrapReadOnlyBinds(bwrap);
  const toolchainBinds = roBinds.filter(([src]) => src === '/opt/omega-toolchain');
  assert.equal(toolchainBinds.length, 1, 'normalized extra read-only root must be bound once');
  assert.equal(toolchainBinds[0][1], '/opt/omega-toolchain');
  assert.ok(!roBinds.some(([src]) => src.includes('/opt/omega-toolchain/nested')), 'nested extra roots must be pruned');
  assert.ok(!roBinds.some(([src]) => src === 'relative/ignored'), 'relative paths must be ignored');
  assert.equal(roBinds.filter(([src]) => src === '/usr/lib').length, 0, 'static-covered paths must not duplicate');
  assert.equal(roBinds.filter(([src]) => src === '/usr').length, 1);

  const profile = buildSeatbeltProfile(workspace, { readOnlyPaths: ['/opt/omega-toolchain', '/usr/local'] });
  const readLines = profile.split('\n').filter((line) => line.includes('(allow file-read*'));
  assert.equal(readLines.length, 1);
  assert.ok(readLines[0].includes('(subpath "/opt/omega-toolchain")'));
  assert.ok(!readLines[0].includes('(subpath "/private/etc")'));

  const isUnavailable = (err: unknown) =>
    err instanceof SandboxUnavailableError && err.code === 'SANDBOX_UNAVAILABLE';
  for (const build of [
    () => buildBubblewrapArgs(workspace, '/bin/true', [], { readOnlyPaths: ['/'] }),
    () => buildBubblewrapArgs(workspace, '/bin/true', [], { readOnlyPaths: ['/opt/../..'] }),
    () => buildSeatbeltProfile(workspace, { readOnlyPaths: ['/'] }),
  ]) {
    assert.throws(build, isUnavailable);
  }
});

test('workspace builders reject empty paths and filesystem roots with SANDBOX_UNAVAILABLE', () => {
  const root = path.parse(path.resolve(process.cwd())).root;
  const isUnavailable = (err: unknown) =>
    err instanceof SandboxUnavailableError && err.code === 'SANDBOX_UNAVAILABLE';

  assert.throws(() => buildBubblewrapArgs(root, '/bin/true', []), isUnavailable);
  assert.throws(() => buildBubblewrapArgs('   ', '/bin/true', []), isUnavailable);
  assert.throws(() => buildBubblewrapArgs(os.tmpdir(), '', []), isUnavailable);
  assert.throws(() => buildSeatbeltProfile(root), isUnavailable);
  assert.throws(() => buildSeatbeltProfile(''), isUnavailable);
});

test('Seatbelt profile is default-deny, limits writes and toggles network by mode', () => {
  const workspace = path.join(os.tmpdir(), 'omega-sb "quoted" \\ dir');
  const profile = buildSeatbeltProfile(workspace);
  const lines = profile.split('\n');

  assert.equal(lines[0], '(version 1)');
  assert.ok(lines.includes('(deny default)'));
  assert.ok(lines.includes('(deny network*)'), 'default isolated mode must deny network');
  assert.ok(!lines.includes('(allow network*)'), 'isolated mode must not allow network');
  const writeLines = lines.filter((line) => line.includes('file-write'));
  assert.equal(writeLines.length, 1);
  const readLines = lines.filter((line) => line.includes('file-read'));
  assert.equal(readLines.length, 1);
  assert.ok(readLines[0].startsWith('(allow file-read* '));
  assert.ok(!lines.includes('(allow file-read*)'), 'must not allow unrestricted host reads');
  for (const allowed of [
    '(subpath "/System/Library")',
    '(subpath "/System/Cryptexes")',
    '(subpath "/usr")',
    '(literal "/private/etc/passwd")',
    '(literal "/dev/null")',
  ]) {
    assert.ok(readLines[0].includes(allowed), `read rule must include ${allowed}`);
  }
  assert.ok(!readLines[0].includes('(subpath "/")'));
  assert.ok(!readLines[0].includes('/System/Volumes/Data'), 'must not expose the user data volume');
  assert.ok(!readLines[0].includes('(subpath "/Users")'), 'must not expose user home directories');
  assert.ok(!readLines[0].includes('(subpath "/private/etc")'), 'must not expose the whole /private/etc tree');
  assert.ok(!readLines[0].includes('shadow'), 'machine secrets must stay hidden');

  const escapedWorkspace = workspace.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  assert.ok(readLines[0].includes(`(subpath "${escapedWorkspace}")`));
  assert.ok(writeLines[0].includes(`(subpath "${escapedWorkspace}")`));
  assert.ok(writeLines[0].includes(`(literal "${escapedWorkspace}")`));
  assert.ok(writeLines[0].includes('(literal "/dev/null")'));
  assert.ok(!writeLines[0].includes('(subpath "/")'));

  const hostLines = buildSeatbeltProfile(workspace, { network: 'host' }).split('\n');
  assert.ok(hostLines.includes('(allow network*)'), 'explicit host mode must allow network');
  assert.ok(!hostLines.includes('(deny network*)'), 'host mode must not keep the isolated deny rule');
  assert.equal(hostLines.filter((line) => line.includes('file-write')).length, 1);
  assert.equal(hostLines.filter((line) => line.includes('file-read')).length, 1);
  assert.ok(!hostLines.includes('(allow file-read*)'));
  assert.ok(buildSeatbeltProfile(workspace, { network: 'isolated' }).includes('(deny network*)'));

  const isUnavailable = (err: unknown) =>
    err instanceof SandboxUnavailableError && err.code === 'SANDBOX_UNAVAILABLE';
  assert.throws(
    () => buildSeatbeltProfile(workspace, { network: 'bogus' as never }),
    isUnavailable,
  );
});

test('spawnIsolated fails closed with SANDBOX_UNAVAILABLE when isolation cannot start', { skip: process.platform === 'win32' }, async () => {
  const root = path.parse(path.resolve(process.cwd())).root;
  await assert.rejects(
    spawnIsolated(process.execPath, ['-e', '0'], root, { ...process.env }),
    (err: unknown) => err instanceof SandboxUnavailableError && err.code === 'SANDBOX_UNAVAILABLE',
  );
});

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitForFileText(file: string, needle: string): Promise<string> {
  let output = '';
  for (let i = 0; i < 60; i += 1) {
    if (fs.existsSync(file)) {
      output = fs.readFileSync(file, 'utf-8');
      if (output.includes(needle)) break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return output;
}

test('a live process is either attached or rejected with SANDBOX_UNAVAILABLE — never silently unisolated', { skip: process.platform !== 'win32' }, async () => {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { stdio: 'ignore' });
  try {
    const outcome = await attachWindowsJob(child.pid || 0).then(
      () => 'attached',
      (err: unknown) => (err instanceof SandboxUnavailableError ? err.code : 'other-failure'),
    );
    assert.ok(outcome === 'attached' || outcome === 'SANDBOX_UNAVAILABLE', `unexpected outcome ${outcome}`);
  } finally {
    child.kill('SIGKILL');
  }
});

test('a nonexistent pid fails closed with SANDBOX_UNAVAILABLE', { skip: process.platform !== 'win32' }, async () => {
  await assert.rejects(
    attachWindowsJob(2_000_000_000),
    (err: unknown) => err instanceof SandboxUnavailableError && err.code === 'SANDBOX_UNAVAILABLE',
  );
});

test('killing the supervisor terminates grandchildren inside the Job Object', { skip: process.platform !== 'win32' }, async () => {
  const marker = path.join(os.tmpdir(), `omega-grandchild-${Date.now()}.pid`);
  const script =
    "const cp=require('child_process'),fs=require('fs');" +
    "const g=cp.spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});" +
    `fs.writeFileSync(${JSON.stringify(marker)},String(g.pid));` +
    "console.log('SPAWNED');setInterval(()=>{},1000);";
  const isolated = await spawnIsolated(process.execPath, ['-e', script], process.cwd(), { ...process.env });
  try {
    let grandchildPid = 0;
    for (let i = 0; i < 60; i += 1) {
      if (fs.existsSync(marker)) {
        grandchildPid = Number(fs.readFileSync(marker, 'utf-8').trim());
        if (grandchildPid > 0) break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(grandchildPid > 0, 'grandchild never reported its pid');
    assert.equal(pidAlive(grandchildPid), true, 'grandchild was not alive before kill');

    isolated.supervisor.kill('SIGKILL');
    let dead = false;
    for (let i = 0; i < 40; i += 1) {
      if (!pidAlive(grandchildPid)) {
        dead = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(dead, true, 'grandchild survived supervisor termination (job leak)');
  } finally {
    isolated.supervisor.kill('SIGKILL');
    fs.rmSync(marker, { force: true });
    await new Promise((resolve) => setTimeout(resolve, 200));
    fs.rmSync(isolated.tempDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
});

test('spawnIsolated launches a real child inside a Job Object and captures its output', { skip: process.platform !== 'win32' }, async () => {
  const isolated = await spawnIsolated(
    process.execPath,
    ['-e', "console.log('isolated-ok'); setTimeout(() => {}, 10000)"],
    process.cwd(),
    { ...process.env },
  );
  try {
    assert.ok(isolated.pid > 0);
    const output = await waitForFileText(isolated.stdoutFile, 'isolated-ok');
    assert.match(output, /isolated-ok/);
  } finally {
    isolated.supervisor.kill('SIGKILL');
    await new Promise((resolve) => setTimeout(resolve, 200));
    fs.rmSync(isolated.tempDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
});

const requireSandboxE2E = process.env.OMEGA_REQUIRE_SANDBOX_E2E === '1';

test('Linux bwrap confines reads and writes, captures output and kills the process group', { skip: process.platform !== 'linux' || (!requireSandboxE2E && detectSandbox().kind !== 'bubblewrap') }, async () => {
  if (requireSandboxE2E) {
    assert.equal(detectSandbox().kind, 'bubblewrap', 'bwrap is required when OMEGA_REQUIRE_SANDBOX_E2E=1');
  }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-bwrap-test-'));
  const workspace = path.join(root, 'workspace');
  const toolchainDir = path.join(root, 'toolchain');
  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(toolchainDir, { recursive: true });
  fs.writeFileSync(path.join(toolchainDir, 'version.txt'), 'toolchain-ok\n', 'utf-8');
  // bwrap mounts a private tmpfs over /tmp; target a host path outside the
  // workspace and outside the private tmpfs so the escape/read probe is real.
  const outsideDir = fs.existsSync('/var/tmp') ? '/var/tmp' : os.homedir();
  const stamp = `${process.pid}-${Date.now()}`;
  const outsideWriteFile = path.join(outsideDir, `omega-bwrap-escape-${stamp}.txt`);
  const outsideSecretFile = path.join(outsideDir, `omega-bwrap-secret-${stamp}.txt`);
  const secret = `omega-bwrap-secret-value-${stamp}`;
  fs.writeFileSync(outsideSecretFile, secret, 'utf-8');
  const toolchainFile = path.join(fs.realpathSync(toolchainDir), 'version.txt');
  const toolchainWriteFile = path.join(fs.realpathSync(toolchainDir), 'new.txt');
  const script =
    "const fs=require('fs'),path=require('path');" +
    "fs.writeFileSync(path.join(process.cwd(),'inside.txt'),'ok');" +
    `let outsideWrite='unexpected';try{fs.writeFileSync(${JSON.stringify(outsideWriteFile)},'escape');}catch(e){outsideWrite=e.code||'DENIED';}` +
    `let outsideRead='unexpected';try{outsideRead=fs.readFileSync(${JSON.stringify(outsideSecretFile)},'utf8')===${JSON.stringify(secret)}?'LEAKED':'bad';}catch(e){outsideRead=e.code||'DENIED';}` +
    `let toolRead='unexpected';try{toolRead=fs.readFileSync(${JSON.stringify(toolchainFile)},'utf8').trim();}catch(e){toolRead=e.code||'DENIED';}` +
    `let toolWrite='unexpected';try{fs.writeFileSync(${JSON.stringify(toolchainWriteFile)},'x');toolWrite='WRITTEN';}catch(e){toolWrite=e.code||'DENIED';}` +
    "console.log('bwrap-ok '+outsideWrite+' '+outsideRead+' '+toolRead+' '+toolWrite);setInterval(()=>{},1000);";
  let isolated: Awaited<ReturnType<typeof spawnIsolated>> | null = null;
  try {
    try {
      isolated = await spawnIsolated(
        process.execPath,
        ['-e', script],
        workspace,
        { ...process.env },
        { readOnlyPaths: [fs.realpathSync(toolchainDir)] },
      );
    } catch (err) {
      if (requireSandboxE2E) throw err;
      // A host that has bwrap installed but blocks user namespaces must fail closed.
      assert.ok(err instanceof SandboxUnavailableError && err.code === 'SANDBOX_UNAVAILABLE');
      return;
    }
    const output = await waitForFileText(isolated.stdoutFile, 'bwrap-ok');
    const result = /bwrap-ok (\S+) (\S+) (\S+) (\S+)/.exec(output);
    assert.ok(result, output);
    assert.match(result[1], /EACCES|EPERM|EROFS|ENOENT|DENIED/, 'workspace write escape must fail');
    assert.match(result[2], /EACCES|EPERM|ENOENT|DENIED/, 'host secret read must be denied');
    assert.notEqual(result[2], 'LEAKED', 'host secret leaked into the sandbox');
    assert.equal(result[3], 'toolchain-ok', 'explicit readOnlyPaths must be readable');
    assert.match(result[4], /EACCES|EPERM|EROFS|DENIED/, 'readOnlyPaths must stay read-only');
    assert.equal(fs.existsSync(outsideWriteFile), false, 'write escaped the workspace');
    assert.equal(fs.existsSync(toolchainWriteFile), false, 'write escaped into read-only toolchain');
    assert.equal(fs.readFileSync(outsideSecretFile, 'utf-8'), secret);
    assert.equal(fs.readFileSync(path.join(workspace, 'inside.txt'), 'utf-8'), 'ok');

    const pid = isolated.pid;
    isolated.supervisor.kill('SIGKILL');
    let dead = false;
    for (let i = 0; i < 40; i += 1) {
      if (!pidAlive(pid)) {
        dead = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(dead, true, 'bwrap process group survived kill');
  } finally {
    fs.rmSync(outsideWriteFile, { force: true });
    fs.rmSync(outsideSecretFile, { force: true });
    if (isolated) {
      try {
        isolated.supervisor.kill('SIGKILL');
      } catch {
        // already exited
      }
      fs.rmSync(isolated.tempDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
});

test('macOS sandbox-exec confines reads and writes, captures output and kills the process group', { skip: process.platform !== 'darwin' || (!requireSandboxE2E && detectSandbox().kind !== 'sandbox-exec') }, async () => {
  if (requireSandboxE2E) {
    assert.equal(detectSandbox().kind, 'sandbox-exec', 'sandbox-exec is required when OMEGA_REQUIRE_SANDBOX_E2E=1');
  }
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'omega-seatbelt-test-')));
  const workspace = path.join(root, 'workspace');
  const toolchainDir = path.join(root, 'toolchain');
  const outsideFile = path.join(root, 'outside.txt');
  const outsideSecretFile = path.join(root, 'outside-secret.txt');
  fs.mkdirSync(workspace, { recursive: true });
  fs.mkdirSync(toolchainDir, { recursive: true });
  fs.writeFileSync(path.join(toolchainDir, 'version.txt'), 'toolchain-ok\n', 'utf-8');
  const secret = `omega-seatbelt-secret-value-${process.pid}-${Date.now()}`;
  fs.writeFileSync(outsideSecretFile, secret, 'utf-8');
  const toolchainFile = path.join(toolchainDir, 'version.txt');
  const toolchainWriteFile = path.join(toolchainDir, 'new.txt');
  const script =
    "const fs=require('fs'),path=require('path'),net=require('net');" +
    "(async()=>{" +
    "fs.writeFileSync(path.join(process.cwd(),'inside.txt'),'ok');" +
    `let outsideWrite='unexpected';try{fs.writeFileSync(${JSON.stringify(outsideFile)},'escape');}catch(e){outsideWrite=e.code||'DENIED';}` +
    `let outsideRead='unexpected';try{outsideRead=fs.readFileSync(${JSON.stringify(outsideSecretFile)},'utf8')===${JSON.stringify(secret)}?'LEAKED':'bad';}catch(e){outsideRead=e.code||'DENIED';}` +
    `let toolRead='unexpected';try{toolRead=fs.readFileSync(${JSON.stringify(toolchainFile)},'utf8').trim();}catch(e){toolRead=e.code||'DENIED';}` +
    `let toolWrite='unexpected';try{fs.writeFileSync(${JSON.stringify(toolchainWriteFile)},'x');toolWrite='WRITTEN';}catch(e){toolWrite=e.code||'DENIED';}` +
    "const netResult=await new Promise((resolve)=>{const srv=net.createServer();srv.once('error',(e)=>resolve(e.code||'DENIED'));srv.listen(0,'127.0.0.1',()=>srv.close(()=>resolve('ALLOWED')));});" +
    "console.log('seatbelt-ok '+outsideWrite+' '+outsideRead+' '+toolRead+' '+toolWrite+' net='+netResult);" +
    "setInterval(()=>{},1000);" +
    "})().catch((e)=>{console.error(e);process.exit(1);});";
  let isolated: Awaited<ReturnType<typeof spawnIsolated>> | null = null;
  try {
    try {
      isolated = await spawnIsolated(
        process.execPath,
        ['-e', script],
        workspace,
        { ...process.env },
        { readOnlyPaths: [toolchainDir] },
      );
    } catch (err) {
      if (requireSandboxE2E) throw err;
      assert.ok(err instanceof SandboxUnavailableError && err.code === 'SANDBOX_UNAVAILABLE');
      return;
    }
    const output = await waitForFileText(isolated.stdoutFile, 'seatbelt-ok');
    const result = /seatbelt-ok (\S+) (\S+) (\S+) (\S+) net=(\S+)/.exec(output);
    assert.ok(result, output);
    assert.match(result[1], /EACCES|EPERM|ENOENT|DENIED/, 'workspace write escape must fail');
    assert.match(result[2], /EACCES|EPERM|ENOENT|DENIED/, 'host secret read must be denied');
    assert.notEqual(result[2], 'LEAKED', 'host secret leaked into the sandbox');
    assert.equal(result[3], 'toolchain-ok', 'explicit readOnlyPaths must be readable');
    assert.match(result[4], /EACCES|EPERM|EROFS|DENIED/, 'readOnlyPaths must stay read-only');
    assert.match(result[5], /^[A-Z_]+$/);
    assert.notEqual(result[5], 'ALLOWED', 'isolated macOS sandbox must deny network binds');
    assert.equal(fs.existsSync(outsideFile), false, 'write escaped the workspace');
    assert.equal(fs.existsSync(toolchainWriteFile), false, 'write escaped into read-only toolchain');
    assert.equal(fs.readFileSync(outsideSecretFile, 'utf-8'), secret);

    const pid = isolated.pid;
    isolated.supervisor.kill('SIGKILL');
    let dead = false;
    for (let i = 0; i < 40; i += 1) {
      if (!pidAlive(pid)) {
        dead = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(dead, true, 'sandbox-exec process group survived kill');
  } finally {
    if (isolated) {
      try {
        isolated.supervisor.kill('SIGKILL');
      } catch {
        // already exited
      }
      fs.rmSync(isolated.tempDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
});
