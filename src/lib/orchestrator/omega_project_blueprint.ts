import type { ProjectTargetKind } from './omega_standalone_builder.js';

export interface ProjectBlueprintPlan {
  projectName: string;
  kind: ProjectTargetKind;
  idea: string;
  languages: string[];
  memoryCeilingMb: number;
  maxDurationMs: number;
  acceptanceGates: string[];
  plannedOutputs: string[];
}

export function createProjectBlueprint(input: {
  name: string;
  kind: ProjectTargetKind;
  idea: string;
  languages: string[];
  memoryCeilingMb?: number;
  maxDurationMs?: number;
}): ProjectBlueprintPlan {
  const safeName = input.name.trim().replace(/[^a-zA-Z0-9_-]+/g, '-') || 'omega-app';
  const langs = input.languages.length > 0 ? input.languages : ['TypeScript', 'Python'];

  const plannedOutputs: string[] = ['BUILD_REPORT.json'];
  if (input.kind === 'server') plannedOutputs.push('server.mjs');
  if (input.kind === 'website') plannedOutputs.push('index.html');
  if (input.kind === 'data') plannedOutputs.push('dataset_schema.sql');
  if (input.kind === 'math') plannedOutputs.push('math_kernel.py');
  if (input.kind === 'assembly') plannedOutputs.push('asm/kernel_stub.s');
  if (langs.some((l) => l.toLowerCase().includes('c++') || l.toLowerCase() === 'cpp')) {
    plannedOutputs.push('native/core.cpp');
  }
  if (langs.some((l) => l.toLowerCase() === 'go' || l.toLowerCase() === 'golang')) {
    plannedOutputs.push('go_service/go.mod', 'go_service/main.go');
  }
  if (langs.some((l) => ['c#', 'csharp', 'dotnet'].includes(l.toLowerCase()))) {
    plannedOutputs.push('csharp_app/app.csproj', 'csharp_app/Program.cs');
  }
  if (langs.some((l) => l.toLowerCase() === 'java')) {
    plannedOutputs.push('java_app/Main.java');
  }
  if (langs.some((l) => l.toLowerCase() === 'zig')) {
    plannedOutputs.push('zig_app/build.zig', 'zig_app/src/main.zig');
  }
  if (langs.some((l) => ['kotlin', 'kt'].includes(l.toLowerCase()))) {
    plannedOutputs.push('kotlin_app/Main.kt');
  }
  if (langs.some((l) => l.toLowerCase() === 'swift')) {
    plannedOutputs.push('swift_app/Package.swift', 'swift_app/Sources/main.swift');
  }
  if (langs.some((l) => ['elixir', 'ex'].includes(l.toLowerCase()))) {
    plannedOutputs.push('elixir_app/mix.exs', 'elixir_app/lib/main.ex');
  }
  if (langs.some((l) => ['haskell', 'hs'].includes(l.toLowerCase()))) {
    plannedOutputs.push('haskell_app/omega-app.cabal', 'haskell_app/Main.hs');
  }
  if (langs.some((l) => l.toLowerCase() === 'lua')) {
    plannedOutputs.push('lua_app/main.lua');
  }
  if (langs.some((l) => l.toLowerCase() === 'dart')) {
    plannedOutputs.push('dart_app/pubspec.yaml', 'dart_app/bin/main.dart');
  }
  if (langs.some((l) => ['ruby', 'rb'].includes(l.toLowerCase()))) {
    plannedOutputs.push('ruby_app/Gemfile', 'ruby_app/main.rb');
  }
  if (langs.some((l) => l.toLowerCase() === 'php')) {
    plannedOutputs.push('php_app/composer.json', 'php_app/index.php');
  }
  if (langs.some((l) => ['bash', 'sh', 'shell'].includes(l.toLowerCase()))) {
    plannedOutputs.push('bash_app/run.sh');
  }
  if (langs.some((l) => l.toLowerCase() === 'scala')) {
    plannedOutputs.push('scala_app/build.sbt', 'scala_app/src/main/scala/Main.scala');
  }
  if (langs.some((l) => ['r', 'rlang'].includes(l.toLowerCase()))) {
    plannedOutputs.push('r_app/DESCRIPTION', 'r_app/main.R');
  }
  if (langs.some((l) => ['powershell', 'ps1', 'pwsh'].includes(l.toLowerCase()))) {
    plannedOutputs.push('powershell_app/run.ps1');
  }
  if (langs.some((l) => ['julia', 'jl'].includes(l.toLowerCase()))) {
    plannedOutputs.push('julia_app/Project.toml', 'julia_app/main.jl');
  }
  if (langs.some((l) => l.toLowerCase() === 'nim')) {
    plannedOutputs.push('nim_app/nim_app.nimble', 'nim_app/src/main.nim');
  }
  if (langs.some((l) => ['clojure', 'clj'].includes(l.toLowerCase()))) {
    plannedOutputs.push('clojure_app/deps.edn', 'clojure_app/src/core.clj');
  }
  if (langs.some((l) => ['perl', 'pl'].includes(l.toLowerCase()))) {
    plannedOutputs.push('perl_app/cpanfile', 'perl_app/main.pl');
  }
  if (langs.some((l) => ['ocaml', 'ml'].includes(l.toLowerCase()))) {
    plannedOutputs.push('ocaml_app/dune-project', 'ocaml_app/dune', 'ocaml_app/main.ml');
  }
  if (langs.some((l) => ['f#', 'fsharp', 'fs'].includes(l.toLowerCase()))) {
    plannedOutputs.push('fsharp_app/OmegaApp.fsproj', 'fsharp_app/Program.fs');
  }
  if (langs.some((l) => ['erlang', 'erl'].includes(l.toLowerCase()))) {
    plannedOutputs.push('erlang_app/rebar.config', 'erlang_app/src/main.erl');
  }
  if (langs.some((l) => ['crystal', 'cr'].includes(l.toLowerCase()))) {
    plannedOutputs.push('crystal_app/shard.yml', 'crystal_app/src/main.cr');
  }
  if (langs.some((l) => ['v', 'vlang'].includes(l.toLowerCase()))) {
    plannedOutputs.push('v_app/v.mod', 'v_app/src/main.v');
  }
  if (langs.some((l) => ['groovy', 'gvy'].includes(l.toLowerCase()))) {
    plannedOutputs.push('groovy_app/build.gradle', 'groovy_app/src/main.groovy');
  }
  if (langs.some((l) => ['d', 'dlang'].includes(l.toLowerCase()))) {
    plannedOutputs.push('d_app/dub.json', 'd_app/source/app.d');
  }
  if (langs.some((l) => l.toLowerCase() === 'gleam')) {
    plannedOutputs.push('gleam_app/gleam.toml', 'gleam_app/src/main.gleam');
  }
  if (langs.some((l) => ['ada', 'adb'].includes(l.toLowerCase()))) {
    plannedOutputs.push('ada_app/omega_app.gpr', 'ada_app/src/main.adb');
  }
  if (langs.some((l) => l.toLowerCase() === 'odin')) {
    plannedOutputs.push('odin_app/ols.json', 'odin_app/main.odin');
  }
  if (langs.some((l) => ['fortran', 'f90', 'f95'].includes(l.toLowerCase()))) {
    plannedOutputs.push('fortran_app/fpm.toml', 'fortran_app/app/main.f90');
  }
  if (langs.some((l) => ['assembly', 'asm', 'nasm'].includes(l.toLowerCase()))) {
    plannedOutputs.push('asm_app/Makefile', 'asm_app/main.asm');
  }
  if (langs.some((l) => l.toLowerCase() === 'mojo')) {
    plannedOutputs.push('mojo_app/mojoproject.toml', 'mojo_app/main.mojo');
  }
  if (langs.some((l) => ['cobol', 'cob'].includes(l.toLowerCase()))) {
    plannedOutputs.push('cobol_app/Makefile', 'cobol_app/main.cob');
  }
  if (langs.some((l) => ['solidity', 'sol'].includes(l.toLowerCase()))) {
    plannedOutputs.push('solidity_app/foundry.toml', 'solidity_app/src/OmegaApp.sol');
  }
  if (langs.some((l) => ['haskell', 'hs'].includes(l.toLowerCase()))) {
    plannedOutputs.push('haskell_app/omega-app.cabal', 'haskell_app/app/Main.hs');
  }
  if (langs.some((l) => ['vyper', 'vy'].includes(l.toLowerCase()))) {
    plannedOutputs.push('vyper_app/vyper_config.json', 'vyper_app/contracts/OmegaApp.vy');
  }
  if (langs.some((l) => ['prolog', 'plg'].includes(l.toLowerCase()))) {
    plannedOutputs.push('prolog_app/pack.pl', 'prolog_app/main.pl');
  }
  if (langs.some((l) => ['racket', 'rkt'].includes(l.toLowerCase()))) {
    plannedOutputs.push('racket_app/info.rkt', 'racket_app/main.rkt');
  }
  if (langs.some((l) => ['objective-c', 'objc', 'objectivec'].includes(l.toLowerCase()))) {
    plannedOutputs.push('objc_app/Makefile', 'objc_app/main.m');
  }
  if (langs.some((l) => ['sql', 'sqlite', 'postgres', 'postgresql'].includes(l.toLowerCase()))) {
    plannedOutputs.push('sql_app/schema.sql', 'sql_app/seed.sql');
  }
  if (langs.some((l) => ['scheme', 'scm', 'guile'].includes(l.toLowerCase()))) {
    plannedOutputs.push('scheme_app/package.scm', 'scheme_app/main.scm');
  }
  if (langs.some((l) => ['verilog', 'v', 'sv', 'systemverilog'].includes(l.toLowerCase()))) {
    plannedOutputs.push('verilog_app/Makefile', 'verilog_app/main.v');
  }
  if (langs.some((l) => ['vhdl', 'vhd'].includes(l.toLowerCase()))) {
    plannedOutputs.push('vhdl_app/Makefile', 'vhdl_app/main.vhd');
  }
  if (langs.some((l) => ['bash', 'sh', 'shell'].includes(l.toLowerCase()))) {
    plannedOutputs.push('bash_app/Makefile', 'bash_app/main.sh');
  }
  if (langs.some((l) => ['powershell', 'ps1', 'pwsh'].includes(l.toLowerCase()))) {
    plannedOutputs.push('powershell_app/OmegaApp.psd1', 'powershell_app/main.ps1');
  }
  if (langs.some((l) => l.toLowerCase() === 'nix')) {
    plannedOutputs.push('nix_app/flake.nix', 'nix_app/default.nix');
  }
  if (langs.some((l) => l.toLowerCase() === 'gleam')) {
    plannedOutputs.push('gleam_app/gleam.toml', 'gleam_app/src/omega_app.gleam');
  }
  if (langs.some((l) => l.toLowerCase() === 'odin')) {
    plannedOutputs.push('odin_app/Makefile', 'odin_app/src/main.odin');
  }
  if (langs.some((l) => ['erlang', 'erl'].includes(l.toLowerCase()))) {
    plannedOutputs.push('erlang_app/rebar.config', 'erlang_app/src/omega_app.erl');
  }
  if (langs.some((l) => ['vlang', 'v-lang'].includes(l.toLowerCase()))) {
    plannedOutputs.push('v_app/v.mod', 'v_app/main.v');
  }
  if (langs.some((l) => ['julia', 'jl'].includes(l.toLowerCase()))) {
    plannedOutputs.push('julia_app/Project.toml', 'julia_app/src/main.jl');
  }
  if (langs.some((l) => ['pascal', 'pas', 'fpc', 'delphi'].includes(l.toLowerCase()))) {
    plannedOutputs.push('pascal_app/Makefile', 'pascal_app/main.pas');
  }
  if (langs.some((l) => ['clojure', 'clj'].includes(l.toLowerCase()))) {
    plannedOutputs.push('clojure_app/deps.edn', 'clojure_app/src/omega_app/core.clj');
  }
  if (langs.some((l) => ['common lisp', 'common-lisp', 'cl', 'lisp'].includes(l.toLowerCase()))) {
    plannedOutputs.push('common_lisp_app/omega-app.asd', 'common_lisp_app/main.lisp');
  }
  if (langs.some((l) => ['groovy', 'gvy'].includes(l.toLowerCase()))) {
    plannedOutputs.push('groovy_app/build.gradle', 'groovy_app/src/main/groovy/Main.groovy');
  }
  if (langs.some((l) => ['forth', 'fth', 'gforth'].includes(l.toLowerCase()))) {
    plannedOutputs.push('forth_app/Makefile', 'forth_app/main.fs');
  }
  if (langs.some((l) => l.toLowerCase() === 'rust')) {
    plannedOutputs.push('rust_core/src/main.rs');
  }

  return {
    projectName: safeName,
    kind: input.kind,
    idea: input.idea.trim() || 'Offline autonomous target',
    languages: langs,
    memoryCeilingMb: Math.min(Math.max(input.memoryCeilingMb ?? 2048, 128), 2048),
    maxDurationMs: Math.min(Math.max(input.maxDurationMs ?? 30000, 1000), 120000),
    acceptanceGates: [
      'MEMORY_BUDGET_GUARD_PASS',
      'PATH_TRAVERSAL_CLEAN',
      'SECRET_HYGIENE_CLEAN',
      'DETERMINISTIC_ATOMIC_WRITE',
    ],
    plannedOutputs: Array.from(new Set(plannedOutputs)),
  };
}

























































