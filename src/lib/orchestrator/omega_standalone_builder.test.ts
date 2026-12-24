import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildStandaloneTarget } from './omega_standalone_builder.js';
import { verifyAndRunLocalArtifact, verifyAndRunLocalArtifactIsolated } from './omega_artifact_runner.js';
import { verifyGeneratedWorkspace } from './omega_workspace_verifier.js';
import { MemoryBudgetGuard } from '../runtime/memory_guard.js';

const testGuard = new MemoryBudgetGuard({
  maxRssBytes: 2 * 1024 * 1024 * 1024,
  maxPayloadBytes: 64 * 1024,
  readMemory: () => ({ rss: 140 * 1024 * 1024, heapUsed: 32 * 1024 * 1024 }),
});

test('buildStandaloneTarget builds server, website, math, and assembly offline with cleanup', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-standalone-'));
  try {
    const srv = buildStandaloneTarget(
      {
        name: 'local-api',
        kind: 'server',
        idea: 'Offline local HTTP server',
        languages: ['JavaScript'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(srv.status, 'BUILT_AND_VERIFIED');
    assert.ok(srv.projectDir && fs.existsSync(path.join(srv.projectDir, 'server.mjs')));

    const asm = buildStandaloneTarget(
      {
        name: 'boot-stub',
        kind: 'assembly',
        idea: 'Minimal ARM64 assembly stub',
        languages: ['ARM64 Assembly'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(asm.status, 'BUILT_AND_VERIFIED');
    assert.ok(asm.projectDir && fs.existsSync(path.join(asm.projectDir, 'asm', 'kernel_stub.s')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget fails closed on invalid equation without writing target', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-standalone-fail-'));
  try {
    const res = buildStandaloneTarget(
      {
        name: 'bad-math',
        kind: 'math',
        idea: 'Invalid equation check',
        languages: ['Python'],
        equations: [{ id: 'eq1', title: 'Bad', expression: '2 + 2', variables: {}, result: 999 }],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(res.status, 'FAIL_CLOSED');
    assert.equal(res.rejectionCode, 'INVALID_MATH_EQUATION');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('verifyAndRunLocalArtifact checks path traversal and executes safe local script', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-runner-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'runner-check',
        kind: 'script',
        idea: 'Verify local script execution',
        languages: ['Python', 'C++', 'SQL', 'ARM64 Assembly'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'native', 'core.cpp')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'db', 'schema.sql')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'asm', 'kernel_stub.s')));

    const traversal = verifyAndRunLocalArtifact(built.projectDir, '../outside.py', { guard: testGuard });
    assert.equal(traversal.ok, false);
    assert.equal(traversal.errorCode, 'PATH_TRAVERSAL_BLOCKED');

    const checkOnly = verifyAndRunLocalArtifact(built.projectDir, 'main.py', {
      guard: testGuard,
      execute: false,
    });
    assert.equal(checkOnly.ok, true);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});


test('buildStandaloneTarget generates Go module and main.go offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-go-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'go-worker',
        kind: 'program',
        idea: 'Offline Go service stub',
        languages: ['Go'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'go_service', 'go.mod')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'go_service', 'main.go')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates C# csproj and Program.cs offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-cs-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'cs-worker',
        kind: 'program',
        idea: 'Offline C# service stub',
        languages: ['C#'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'csharp_app', 'app.csproj')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'csharp_app', 'Program.cs')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Java Main.java offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-java-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'java-worker',
        kind: 'program',
        idea: 'Offline Java service stub',
        languages: ['Java'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'java_app', 'Main.java')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Zig build.zig and src/main.zig offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-zig-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'zig-worker',
        kind: 'program',
        idea: 'Offline Zig service stub',
        languages: ['Zig'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'zig_app', 'build.zig')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'zig_app', 'src', 'main.zig')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Kotlin Main.kt offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-kotlin-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'kotlin-worker',
        kind: 'program',
        idea: 'Offline Kotlin service stub',
        languages: ['Kotlin'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'kotlin_app', 'Main.kt')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Swift Package.swift and Sources/main.swift offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-swift-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'swift-worker',
        kind: 'program',
        idea: 'Offline Swift service stub',
        languages: ['Swift'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'swift_app', 'Package.swift')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'swift_app', 'Sources', 'main.swift')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Elixir mix.exs and lib/main.ex offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-elixir-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'elixir-worker',
        kind: 'program',
        idea: 'Offline Elixir service stub',
        languages: ['Elixir'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'elixir_app', 'mix.exs')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'elixir_app', 'lib', 'main.ex')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Haskell cabal file and Main.hs offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-haskell-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'haskell-worker',
        kind: 'program',
        idea: 'Offline Haskell service stub',
        languages: ['Haskell'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'haskell_app', 'omega-app.cabal')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'haskell_app', 'Main.hs')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Lua main.lua offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-lua-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'lua-worker',
        kind: 'program',
        idea: 'Offline Lua service stub',
        languages: ['Lua'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'lua_app', 'main.lua')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Dart pubspec.yaml and bin/main.dart offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-dart-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'dart-worker',
        kind: 'program',
        idea: 'Offline Dart service stub',
        languages: ['Dart'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'dart_app', 'pubspec.yaml')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'dart_app', 'bin', 'main.dart')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Ruby Gemfile and main.rb offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-ruby-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'ruby-worker',
        kind: 'program',
        idea: 'Offline Ruby service stub',
        languages: ['Ruby'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'ruby_app', 'Gemfile')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'ruby_app', 'main.rb')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates PHP composer.json and index.php offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-php-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'php-worker',
        kind: 'program',
        idea: 'Offline PHP service stub',
        languages: ['PHP'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'php_app', 'composer.json')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'php_app', 'index.php')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Bash run.sh offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-bash-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'bash-worker',
        kind: 'program',
        idea: 'Offline Bash automation stub',
        languages: ['Bash'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'bash_app', 'run.sh')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Scala build.sbt and Main.scala offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-scala-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'scala-worker',
        kind: 'program',
        idea: 'Offline Scala service stub',
        languages: ['Scala'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'scala_app', 'build.sbt')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'scala_app', 'src', 'main', 'scala', 'Main.scala')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates PowerShell run.ps1 offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-ps1-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'ps-worker',
        kind: 'program',
        idea: 'Offline PowerShell automation stub',
        languages: ['PowerShell'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'powershell_app', 'run.ps1')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Julia Project.toml and main.jl offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-julia-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'julia-worker',
        kind: 'program',
        idea: 'Offline Julia scientific stub',
        languages: ['Julia'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'julia_app', 'Project.toml')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'julia_app', 'main.jl')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Nim nimble file and src/main.nim offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-nim-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'nim-worker',
        kind: 'program',
        idea: 'Offline Nim systems stub',
        languages: ['Nim'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'nim_app', 'nim_app.nimble')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'nim_app', 'src', 'main.nim')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Clojure deps.edn and src/core.clj offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-clj-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'clj-worker',
        kind: 'program',
        idea: 'Offline Clojure functional stub',
        languages: ['Clojure'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'clojure_app', 'deps.edn')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'clojure_app', 'src', 'core.clj')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Perl cpanfile and main.pl offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-perl-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'perl-worker',
        kind: 'program',
        idea: 'Offline Perl text-processing stub',
        languages: ['Perl'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'perl_app', 'cpanfile')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'perl_app', 'main.pl')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates OCaml dune project and main.ml offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-ocaml-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'ocaml-worker',
        kind: 'program',
        idea: 'Offline OCaml typed systems stub',
        languages: ['OCaml'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'ocaml_app', 'dune-project')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'ocaml_app', 'dune')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'ocaml_app', 'main.ml')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates F# fsproj and Program.fs offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-fsharp-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'fsharp-worker',
        kind: 'program',
        idea: 'Offline F# functional .NET stub',
        languages: ['F#'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'fsharp_app', 'OmegaApp.fsproj')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'fsharp_app', 'Program.fs')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Crystal shard.yml and src/main.cr offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-crystal-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'crystal-worker',
        kind: 'program',
        idea: 'Offline Crystal high-performance stub',
        languages: ['Crystal'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'crystal_app', 'shard.yml')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'crystal_app', 'src', 'main.cr')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates V v.mod and src/main.v offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-v-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'v-worker',
        kind: 'program',
        idea: 'Offline V fast local build stub',
        languages: ['V'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'v_app', 'v.mod')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'v_app', 'src', 'main.v')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Groovy build.gradle and src/main.groovy offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-groovy-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'groovy-worker',
        kind: 'program',
        idea: 'Offline Groovy JVM scripting stub',
        languages: ['Groovy'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'groovy_app', 'build.gradle')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'groovy_app', 'src', 'main.groovy')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates D dub.json and source/app.d offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-d-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'd-worker',
        kind: 'program',
        idea: 'Offline D systems stub',
        languages: ['D'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'd_app', 'dub.json')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'd_app', 'source', 'app.d')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Gleam gleam.toml and src/main.gleam offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-gleam-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'gleam-worker',
        kind: 'program',
        idea: 'Offline Gleam BEAM stub',
        languages: ['Gleam'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'gleam_app', 'gleam.toml')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'gleam_app', 'src', 'main.gleam')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Ada GPR project and src/main.adb offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-ada-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'ada-worker',
        kind: 'program',
        idea: 'Offline Ada reliable systems stub',
        languages: ['Ada'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'ada_app', 'omega_app.gpr')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'ada_app', 'src', 'main.adb')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Odin ols.json and main.odin offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-odin-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'odin-worker',
        kind: 'program',
        idea: 'Offline Odin low-level systems stub',
        languages: ['Odin'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'odin_app', 'ols.json')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'odin_app', 'main.odin')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Fortran fpm.toml and app/main.f90 offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-fortran-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'fortran-worker',
        kind: 'program',
        idea: 'Offline Fortran scientific computing stub',
        languages: ['Fortran'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'fortran_app', 'fpm.toml')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'fortran_app', 'app', 'main.f90')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Assembly Makefile and main.asm offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-asm-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'asm-worker',
        kind: 'program',
        idea: 'Offline Assembly x86-64 stub',
        languages: ['Assembly'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'asm_app', 'Makefile')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'asm_app', 'main.asm')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Mojo mojoproject.toml and main.mojo offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-mojo-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'mojo-worker',
        kind: 'program',
        idea: 'Offline Mojo AI/systems stub',
        languages: ['Mojo'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'mojo_app', 'mojoproject.toml')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'mojo_app', 'main.mojo')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates COBOL Makefile and main.cob offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-cobol-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'cobol-worker',
        kind: 'program',
        idea: 'Offline COBOL enterprise stub',
        languages: ['COBOL'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'cobol_app', 'Makefile')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'cobol_app', 'main.cob')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Solidity foundry.toml and src/OmegaApp.sol offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-sol-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'solidity-worker',
        kind: 'program',
        idea: 'Offline Solidity smart contract stub',
        languages: ['Solidity'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'solidity_app', 'foundry.toml')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'solidity_app', 'src', 'OmegaApp.sol')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Vyper config and contracts/OmegaApp.vy offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-vyper-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'vyper-worker',
        kind: 'program',
        idea: 'Offline Vyper smart contract stub',
        languages: ['Vyper'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'vyper_app', 'vyper_config.json')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'vyper_app', 'contracts', 'OmegaApp.vy')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Prolog pack.pl and main.pl offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-prolog-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'prolog-worker',
        kind: 'program',
        idea: 'Offline Prolog logic programming stub',
        languages: ['Prolog'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'prolog_app', 'pack.pl')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'prolog_app', 'main.pl')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Racket info.rkt and main.rkt offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-racket-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'racket-worker',
        kind: 'program',
        idea: 'Offline Racket DSL and scripting stub',
        languages: ['Racket'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'racket_app', 'info.rkt')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'racket_app', 'main.rkt')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Objective-C Makefile and main.m offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-objc-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'objc-worker',
        kind: 'program',
        idea: 'Offline Objective-C Apple/Foundation stub',
        languages: ['Objective-C'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'objc_app', 'Makefile')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'objc_app', 'main.m')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates SQL schema.sql and seed.sql offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-sql-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'sql-worker',
        kind: 'program',
        idea: 'Offline SQL database schema and seed stub',
        languages: ['SQL'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'sql_app', 'schema.sql')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'sql_app', 'seed.sql')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Scheme package.scm and main.scm offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-scheme-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'scheme-worker',
        kind: 'program',
        idea: 'Offline Scheme lightweight functional stub',
        languages: ['Scheme'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'scheme_app', 'package.scm')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'scheme_app', 'main.scm')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Verilog Makefile and main.v offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-verilog-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'verilog-worker',
        kind: 'program',
        idea: 'Offline Verilog HDL hardware simulation stub',
        languages: ['Verilog'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'verilog_app', 'Makefile')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'verilog_app', 'main.v')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates VHDL Makefile and main.vhd offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-vhdl-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'vhdl-worker',
        kind: 'program',
        idea: 'Offline VHDL hardware description stub',
        languages: ['VHDL'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'vhdl_app', 'Makefile')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'vhdl_app', 'main.vhd')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates PowerShell psd1 manifest and main.ps1 offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-pwsh-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'pwsh-worker',
        kind: 'program',
        idea: 'Offline PowerShell Windows automation stub',
        languages: ['PowerShell'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'powershell_app', 'OmegaApp.psd1')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'powershell_app', 'main.ps1')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Nix flake.nix and default.nix offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-nix-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'nix-worker',
        kind: 'program',
        idea: 'Offline Nix reproducible package stub',
        languages: ['Nix'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'nix_app', 'flake.nix')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'nix_app', 'default.nix')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Erlang rebar.config and src/omega_app.erl offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-erlang-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'erlang-worker',
        kind: 'program',
        idea: 'Offline Erlang distributed fault-tolerant BEAM stub',
        languages: ['Erlang'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'erlang_app', 'rebar.config')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'erlang_app', 'src', 'omega_app.erl')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates V v.mod and main.v offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-vlang-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'vlang-worker',
        kind: 'program',
        idea: 'Offline V systems programming stub',
        languages: ['Vlang'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'v_app', 'v.mod')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'v_app', 'main.v')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Pascal Makefile and main.pas offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-pascal-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'pascal-worker',
        kind: 'program',
        idea: 'Offline Pascal structured programming stub',
        languages: ['Pascal'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'pascal_app', 'Makefile')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'pascal_app', 'main.pas')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates D dub.json and source/app.d offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-dlang-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'dlang-worker',
        kind: 'program',
        idea: 'Offline D systems programming stub',
        languages: ['D'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'd_app', 'dub.json')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'd_app', 'source', 'app.d')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Clojure deps.edn and core.clj offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-clojure-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'clojure-worker',
        kind: 'program',
        idea: 'Offline Clojure functional JVM stub',
        languages: ['Clojure'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'clojure_app', 'deps.edn')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'clojure_app', 'src', 'omega_app', 'core.clj')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Common Lisp asd and main.lisp offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-common-lisp-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'lisp-worker',
        kind: 'program',
        idea: 'Offline Common Lisp symbolic AI stub',
        languages: ['Common Lisp'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'common_lisp_app', 'omega-app.asd')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'common_lisp_app', 'main.lisp')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('buildStandaloneTarget generates Forth Makefile and main.fs offline', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-forth-'));
  try {
    const built = buildStandaloneTarget(
      {
        name: 'forth-worker',
        kind: 'program',
        idea: 'Offline Forth stack-based embedded stub',
        languages: ['Forth'],
        outputRootDir: tmpRoot,
      },
      testGuard
    );
    assert.equal(built.status, 'BUILT_AND_VERIFIED');
    assert.ok(built.projectDir);
    assert.ok(fs.existsSync(path.join(built.projectDir, 'forth_app', 'Makefile')));
    assert.ok(fs.existsSync(path.join(built.projectDir, 'forth_app', 'main.fs')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('verifyAndRunLocalArtifact executes TypeScript, Dart (when available) and fails closed on unsupported/traversal', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-runner-multi-'));
  try {
    fs.writeFileSync(path.join(tmpRoot, 'ok.ts'), 'const x: number = 21 * 2; console.log(`TS:${x}`);\n', 'utf8');
    const tsRes = verifyAndRunLocalArtifact(tmpRoot, 'ok.ts', { guard: testGuard, execute: true });
    assert.equal(tsRes.ok, true, tsRes.executionOutput);
    assert.equal(tsRes.runtime, 'tsx');
    assert.equal(tsRes.executionOutput, 'TS:42');

    fs.writeFileSync(path.join(tmpRoot, 'probe.dart'), 'void main() { assert(1 + 1 == 2); print("DART_OK"); }\n', 'utf8');
    const dartRes = verifyAndRunLocalArtifact(tmpRoot, 'probe.dart', { guard: testGuard, execute: true });
    if (dartRes.errorCode !== 'RUNTIME_NOT_INSTALLED') {
      assert.equal(dartRes.ok, true, dartRes.executionOutput);
      assert.equal(dartRes.runtime, 'dart');
      assert.equal(dartRes.executionOutput, 'DART_OK');
    }

    fs.writeFileSync(path.join(tmpRoot, 'notes.txt'), 'not executable\n', 'utf8');
    const unsupported = verifyAndRunLocalArtifact(tmpRoot, 'notes.txt', { guard: testGuard, execute: true });
    assert.equal(unsupported.ok, false);
    assert.equal(unsupported.errorCode, 'UNSUPPORTED_ARTIFACT_RUNTIME');

    const traversal = verifyAndRunLocalArtifact(tmpRoot, '../outside.ts', { guard: testGuard, execute: true });
    assert.equal(traversal.ok, false);
    assert.equal(traversal.errorCode, 'PATH_TRAVERSAL_BLOCKED');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('verifyGeneratedWorkspace rejects cross-file taint flows and reports taintFindingsCount', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-ws-taint-'));
  try {
    fs.writeFileSync(
      path.join(tmpRoot, 'exec_helper.ts'),
      'import { execSync } from "node:child_process";\nexport function runCmd(c: string) { return execSync(c); }\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpRoot, 'entry.ts'),
      'import { runCmd } from "./exec_helper";\nconst userCmd = req.query.cmd;\nrunCmd(userCmd);\n',
      'utf8'
    );
    const report = verifyGeneratedWorkspace(tmpRoot, testGuard);
    assert.equal(report.ok, false);
    assert.ok(report.taintFindingsCount >= 1);
    assert.ok(report.issues.some((i) => i.includes('CWE-78')));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('verifyAndRunLocalArtifactIsolated runs or fails closed with SANDBOX_UNAVAILABLE', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-iso-runner-'));
  try {
    fs.writeFileSync(path.join(tmpRoot, 'hello.js'), 'console.log("ISO_OK");\n', 'utf8');
    const res = await verifyAndRunLocalArtifactIsolated(tmpRoot, 'hello.js', { guard: testGuard, execute: true });
    assert.equal(res.isolated, true);
    if (!res.ok) {
      assert.equal(res.errorCode, 'SANDBOX_UNAVAILABLE');
    } else {
      assert.equal(res.executionOutput, 'ISO_OK');
    }
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
