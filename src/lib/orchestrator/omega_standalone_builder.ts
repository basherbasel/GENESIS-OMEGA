import fs from 'node:fs';
import path from 'node:path';
import { MemoryBudgetGuard } from '../runtime/memory_guard.js';
import {
  buildSoftwareCompanySystem,
  evaluateDeterministicExpression,
  type AlgorithmSpec,
  type CompanyArtifact,
  type EquationSpec,
} from './omega_math_and_polyglot.js';

export type ProjectTargetKind =
  | 'project'
  | 'app'
  | 'program'
  | 'server'
  | 'website'
  | 'script'
  | 'code'
  | 'data'
  | 'math'
  | 'assembly';

export interface StandaloneBuildRequest {
  name: string;
  kind: ProjectTargetKind;
  idea: string;
  languages: string[];
  requirements?: string[];
  materialsAndReferences?: string[];
  equations?: EquationSpec[];
  algorithms?: AlgorithmSpec[];
  outputRootDir?: string;
  maxDurationMs?: number;
}

export interface StandaloneBuildResult {
  status: 'BUILT_AND_VERIFIED' | 'FAIL_CLOSED';
  rejectionCode?: string;
  projectDir?: string;
  generatedFiles: string[];
  reportSummary: string[];
  rssBytes: number;
}

function sanitizeSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'omega-target';
}

function defaultStarterArtifacts(kind: ProjectTargetKind, safeName: string): CompanyArtifact[] {
  switch (kind) {
    case 'server':
      return [
        {
          path: 'server.mjs',
          language: 'JavaScript',
          code: [
            "import http from 'node:http';",
            "const port = Number(process.env.PORT || 3080);",
            "const server = http.createServer((req, res) => {",
            "  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });",
            `  res.end(JSON.stringify({ ok: true, service: '${safeName}', mode: 'offline-local' }));`,
            "});",
            "server.listen(port, '127.0.0.1');",
            "",
          ].join('\n'),
        },
      ];
    case 'website':
      return [
        {
          path: 'index.html',
          language: 'HTML',
          code: [
            '<!doctype html>',
            '<html lang="ar" dir="rtl">',
            '<head><meta charset="utf-8" /><title>' + safeName + '</title></head>',
            '<body><main><h1>' + safeName + '</h1><p>مشروع محلي مستقل بدون إنترنت.</p></main></body>',
            '</html>',
            '',
          ].join('\n'),
        },
      ];
    case 'script':
    case 'program':
    case 'app':
      return [
        {
          path: 'main.py',
          language: 'Python',
          code: [
            'def run():',
            `    return {"status": "ok", "target": "${safeName}"}`,
            '',
            "if __name__ == '__main__':",
            '    print(run())',
            '',
          ].join('\n'),
        },
      ];
    case 'data':
      return [
        {
          path: 'dataset_schema.sql',
          language: 'SQL',
          code: [
            'CREATE TABLE IF NOT EXISTS records (',
            '  id INTEGER PRIMARY KEY AUTOINCREMENT,',
            '  label TEXT NOT NULL,',
            '  metric_value REAL NOT NULL',
            ');',
            '',
          ].join('\n'),
        },
      ];
    case 'math':
      return [
        {
          path: 'math_kernel.py',
          language: 'Python',
          code: [
            'def linear_combination(x: float, scale: float, bias: float) -> float:',
            '    return (x * scale) + bias',
            '',
          ].join('\n'),
        },
      ];
    case 'assembly':
      return [
        {
          path: 'entry.s',
          language: 'ARM64 Assembly',
          code: [
            '.section .text',
            '.global _start',
            '_start:',
            '  mov x0, #0',
            '  ret',
            '',
          ].join('\n'),
        },
      ];
    case 'project':
    case 'code':
    default:
      return [
        {
          path: 'index.ts',
          language: 'TypeScript',
          code: `export const projectName = '${safeName}';\nexport const offlineMode = true;\n`,
        },
      ];
  }
}

export function buildStandaloneTarget(
  req: StandaloneBuildRequest,
  guard: MemoryBudgetGuard = new MemoryBudgetGuard()
): StandaloneBuildResult {
  const startedAt = Date.now();
  const safeName = sanitizeSegment(req.name || req.kind);
  const rootDir = path.resolve(req.outputRootDir || path.join(process.cwd(), 'generated_targets'));
  const targetDir = path.join(rootDir, `${req.kind}-${safeName}`);

  let snap;
  try {
    snap = guard.assertWithinBudget('standalone_builder_start');
  } catch (err) {
    return {
      status: 'FAIL_CLOSED',
      rejectionCode: (err as { code?: string }).code ?? 'MEMORY_BUDGET_EXCEEDED',
      generatedFiles: [],
      reportSummary: [(err as Error).message],
      rssBytes: guard.snapshot().rssBytes,
    };
  }

  const requirements =
    req.requirements && req.requirements.length > 0
      ? req.requirements
      : ['Offline local execution without cloud fallback', 'Strict memory and path boundaries'];

  const materialsAndReferences =
    req.materialsAndReferences && req.materialsAndReferences.length > 0
      ? req.materialsAndReferences
      : ['GENESIS-OMEGA offline runtime specification', 'Deterministic I/O & schema contract'];

  const equations: EquationSpec[] =
    req.equations && req.equations.length > 0
      ? req.equations
      : [
          {
            id: 'eq-budget-ratio',
            title: 'Memory budget ratio check',
            expression: 'used_mb / max_mb',
            variables: { used_mb: 128, max_mb: 2048 },
            result: evaluateDeterministicExpression('used_mb / max_mb', { used_mb: 128, max_mb: 2048 }),
          },
        ];

  const algorithms: AlgorithmSpec[] =
    req.algorithms && req.algorithms.length > 0
      ? req.algorithms
      : [
          {
            name: 'Deterministic Artifact Pipeline',
            timeComplexity: 'O(n)',
            spaceComplexity: 'O(n)',
            deterministic: true,
            stepsSummary: ['Validate budget and equations', 'Write artifacts atomically or roll back'],
          },
        ];

  const artifacts = buildArtifactsForTarget(req.kind, safeName, req.languages.length > 0 ? req.languages : ['TypeScript', 'Python']);
  const companyReport = buildSoftwareCompanySystem(
    {
      projectName: safeName,
      idea: req.idea,
      requestedLanguages: req.languages.length > 0 ? req.languages : ['TypeScript', 'Python'],
      requirements,
      materialsAndReferences,
      equations,
      algorithms,
      artifacts,
    },
    { guard }
  );

  if (companyReport.status !== 'VERIFIED') {
    return {
      status: 'FAIL_CLOSED',
      rejectionCode: companyReport.rejectionCode ?? 'VERIFICATION_FAILED',
      generatedFiles: [],
      reportSummary: companyReport.notes,
      rssBytes: companyReport.rssBytes,
    };
  }

  if (typeof req.maxDurationMs === 'number' && req.maxDurationMs > 0 && Date.now() - startedAt > req.maxDurationMs) {
    return {
      status: 'FAIL_CLOSED',
      rejectionCode: 'EXECUTION_TIMEOUT',
      generatedFiles: [],
      reportSummary: ['Exceeded maxDurationMs before writing files.'],
      rssBytes: guard.snapshot().rssBytes,
    };
  }

  const stagingDir = path.join(rootDir, `.staging-${req.kind}-${safeName}-${Date.now()}`);
  const writtenFiles: string[] = [];

  try {
    fs.mkdirSync(stagingDir, { recursive: true });
    for (const art of artifacts) {
      guard.assertPayloadSize(art.code, `write:${art.path}`);
      const resolvedStaged = path.resolve(stagingDir, art.path);
      if (!resolvedStaged.startsWith(path.resolve(stagingDir) + path.sep) && resolvedStaged !== path.resolve(stagingDir)) {
        throw new Error(`Path escape blocked for ${art.path}`);
      }
      fs.mkdirSync(path.dirname(resolvedStaged), { recursive: true });
      fs.writeFileSync(resolvedStaged, art.code, 'utf8');
      writtenFiles.push(art.path);
    }

    fs.mkdirSync(path.dirname(targetDir), { recursive: true });
    fs.rmSync(targetDir, { recursive: true, force: true });
    fs.renameSync(stagingDir, targetDir);

    return {
      status: 'BUILT_AND_VERIFIED',
      projectDir: targetDir,
      generatedFiles: writtenFiles,
      reportSummary: [
        `Target "${req.kind}" built locally at ${targetDir} without internet/cloud calls.`,
        ...companyReport.notes,
      ],
      rssBytes: guard.snapshot().rssBytes,
    };
  } catch (err) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
    return {
      status: 'FAIL_CLOSED',
      rejectionCode: 'ATOMIC_WRITE_FAILED',
      generatedFiles: [],
      reportSummary: [(err as Error).message],
      rssBytes: guard.snapshot().rssBytes,
    };
  }
}

export function buildArtifactsForTarget(
  kind: ProjectTargetKind,
  safeName: string,
  languages: string[]
): CompanyArtifact[] {
  const langs = new Set(languages.map((l) => l.trim().toLowerCase()));
  const artifacts: CompanyArtifact[] = [];

  if (langs.has('go') || langs.has('golang')) {
    artifacts.push({
      path: 'go_service/go.mod',
      language: 'Go',
      code: [
        `module omega/${safeName}`,
        '',
        'go 1.22',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'go_service/main.go',
      language: 'Go',
      code: [
        'package main',
        '',
        'import "fmt"',
        '',
        'func main() {',
        `fmt.Println("{\\"service\\":\\"` + safeName + `\\",\\"lang\\":\\"go\\",\\"mode\\":\\"offline\\"}")`,
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('c#') || langs.has('csharp') || langs.has('dotnet')) {
    artifacts.push({
      path: 'csharp_app/app.csproj',
      language: 'C#',
      code: [
        '<Project Sdk="Microsoft.NET.Sdk">',
        '  <PropertyGroup>',
        '    <OutputType>Exe</OutputType>',
        '    <TargetFramework>net8.0</TargetFramework>',
        '    <ImplicitUsings>enable</ImplicitUsings>',
        '    <Nullable>enable</Nullable>',
        '  </PropertyGroup>',
        '</Project>',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'csharp_app/Program.cs',
      language: 'C#',
      code: [
        'using System;',
        '',
        `Console.WriteLine("{\\"service\\":\\"` + safeName + `\\",\\"lang\\":\\"csharp\\",\\"mode\\":\\"offline\\"}");`,
        '',
      ].join('\n'),
    });
  }

  if (langs.has('java')) {
    artifacts.push({
      path: 'java_app/Main.java',
      language: 'Java',
      code: [
        'public class Main {',
        '    public static void main(String[] args) {',
        `        System.out.println("{\\"service\\":\\"` + safeName + `\\",\\"lang\\":\\"java\\",\\"mode\\":\\"offline\\"}");`,
        '    }',
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('zig')) {
    artifacts.push({
      path: 'zig_app/build.zig',
      language: 'Zig',
      code: [
        'const std = @import("std");',
        '',
        'pub fn build(b: *std.Build) void {',
        '    const target = b.standardTargetOptions(.{});',
        '    const optimize = b.standardOptimizeOption(.{});',
        '    const exe = b.addExecutable(.{',
        `        .name = "${safeName}",`,
        '        .root_source_file = b.path("src/main.zig"),',
        '        .target = target,',
        '        .optimize = optimize,',
        '    });',
        '    b.installArtifact(exe);',
        '}',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'zig_app/src/main.zig',
      language: 'Zig',
      code: [
        'const std = @import("std");',
        '',
        'pub fn main() !void {',
        '    const stdout = std.io.getStdOut().writer();',
        `    try stdout.print("{{\\"service\\":\\"` + safeName + `\\",\\"lang\\":\\"zig\\",\\"mode\\":\\"offline\\"}}\\n", .{});`,
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('kotlin') || langs.has('kt')) {
    artifacts.push({
      path: 'kotlin_app/Main.kt',
      language: 'Kotlin',
      code: [
        'fun main() {',
        `    println("{\\"service\\":\\"` + safeName + `\\",\\"lang\\":\\"kotlin\\",\\"mode\\":\\"offline\\"}")`,
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('swift')) {
    artifacts.push({
      path: 'swift_app/Package.swift',
      language: 'Swift',
      code: [
        '// swift-tools-version: 5.9',
        'import PackageDescription',
        '',
        'let package = Package(',
        `    name: "${safeName}",`,
        '    targets: [',
        `        .executableTarget(name: "${safeName}", path: "Sources")`,
        '    ]',
        ')',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'swift_app/Sources/main.swift',
      language: 'Swift',
      code: [
        'import Foundation',
        '',
        `print("{\\"service\\":\\"` + safeName + `\\",\\"lang\\":\\"swift\\",\\"mode\\":\\"offline\\"}")`,
        '',
      ].join('\n'),
    });
  }

  if (langs.has('elixir') || langs.has('ex')) {
    artifacts.push({
      path: 'elixir_app/mix.exs',
      language: 'Elixir',
      code: [
        'defmodule OmegaApp.MixProject do',
        '  use Mix.Project',
        '',
        '  def project do',
        '    [',
        `      app: :${safeName.replace(/[^a-z0-9_]/gi, '_').toLowerCase()},`,
        '      version: "0.1.0",',
        '      elixir: "~> 1.15"',
        '    ]',
        '  end',
        'end',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'elixir_app/lib/main.ex',
      language: 'Elixir',
      code: [
        'defmodule OmegaApp.Main do',
        '  def run do',
        `    IO.puts("{\\"service\\":\\"` + safeName + `\\",\\"lang\\":\\"elixir\\",\\"mode\\":\\"offline\\"}")`,
        '  end',
        'end',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('haskell') || langs.has('hs')) {
    artifacts.push({
      path: 'haskell_app/omega-app.cabal',
      language: 'Haskell',
      code: [
        'cabal-version: 3.0',
        `name: ${safeName.replace(/[^a-z0-9-]/gi, '-').toLowerCase()}`,
        'version: 0.1.0.0',
        '',
        'executable omega-app',
        '  main-is: Main.hs',
        '  build-depends: base >=4.16 && <5',
        '  default-language: Haskell2010',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'haskell_app/Main.hs',
      language: 'Haskell',
      code: [
        'module Main where',
        '',
        'main :: IO ()',
        `main = putStrLn "{\\"service\\":\\"` + safeName + `\\",\\"lang\\":\\"haskell\\",\\"mode\\":\\"offline\\"}"`,
        '',
      ].join('\n'),
    });
  }

  if (langs.has('lua')) {
    artifacts.push({
      path: 'lua_app/main.lua',
      language: 'Lua',
      code: [
        `local service = "${safeName}"`,
        'print(string.format(\'{"service":"%s","lang":"lua","mode":"offline"}\', service))',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('dart')) {
    const pkgName = safeName.replace(/[^a-z0-9_]/gi, '_').toLowerCase();
    artifacts.push({
      path: 'dart_app/pubspec.yaml',
      language: 'Dart',
      code: [
        `name: ${pkgName}`,
        'version: 0.1.0',
        'environment:',
        "  sdk: '>=3.0.0 <4.0.0'",
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'dart_app/bin/main.dart',
      language: 'Dart',
      code: [
        'void main() {',
        `  print('{"service":"${safeName}","lang":"dart","mode":"offline"}');`,
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('ruby') || langs.has('rb')) {
    artifacts.push({
      path: 'ruby_app/Gemfile',
      language: 'Ruby',
      code: [
        "source 'https://rubygems.org'",
        '',
        "# Offline local runtime stub for " + safeName,
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'ruby_app/main.rb',
      language: 'Ruby',
      code: [
        `service = "${safeName}"`,
        'puts %({"service":"#{service}","lang":"ruby","mode":"offline"})',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('php')) {
    const pkgName = safeName.replace(/[^a-z0-9-]/gi, '-').toLowerCase();
    artifacts.push({
      path: 'php_app/composer.json',
      language: 'PHP',
      code: [
        '{',
        `  "name": "omega/${pkgName}",`,
        '  "description": "Offline local PHP runtime stub",',
        '  "require": {',
        '    "php": ">=8.1"',
        '  }',
        '}',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'php_app/index.php',
      language: 'PHP',
      code: [
        '<?php',
        'declare(strict_types=1);',
        `$service = "${safeName}";`,
        'echo json_encode(["service" => $service, "lang" => "php", "mode" => "offline"]) . PHP_EOL;',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('bash') || langs.has('sh') || langs.has('shell')) {
    artifacts.push({
      path: 'bash_app/run.sh',
      language: 'Bash',
      code: [
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        '',
        `SERVICE="${safeName}"`,
        'printf \'{"service":"%s","lang":"bash","mode":"offline"}\n\' "$SERVICE"',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('scala')) {
    artifacts.push({
      path: 'scala_app/build.sbt',
      language: 'Scala',
      code: [
        `ThisBuild / version := "0.1.0"`,
        `ThisBuild / scalaVersion := "3.3.3"`,
        '',
        'lazy val root = (project in file("."))',
        '  .settings(',
        `    name := "${safeName}"`,
        '  )',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'scala_app/src/main/scala/Main.scala',
      language: 'Scala',
      code: [
        '@main def run(): Unit =',
        `  println("{\\"service\\":\\"` + safeName + `\\",\\"lang\\":\\"scala\\",\\"mode\\":\\"offline\\"}")`,
        '',
      ].join('\n'),
    });
  }

  if (langs.has('r') || langs.has('rlang')) {
    const pkgName = safeName.replace(/[^a-zA-Z0-9.]/g, '');
    artifacts.push({
      path: 'r_app/DESCRIPTION',
      language: 'R',
      code: [
        `Package: ${pkgName || 'omegaapp'}`,
        'Title: Offline R Analytics Stub',
        'Version: 0.1.0',
        'Description: Local offline R runtime template.',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'r_app/main.R',
      language: 'R',
      code: [
        `service <- "${safeName}"`,
        'cat(sprintf(\'{"service":"%s","lang":"r","mode":"offline"}\\n\', service))',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('powershell') || langs.has('ps1') || langs.has('pwsh')) {
    artifacts.push({
      path: 'powershell_app/run.ps1',
      language: 'PowerShell',
      code: [
        '$ErrorActionPreference = "Stop"',
        `$service = "${safeName}"`,
        '$payload = @{ service = $service; lang = "powershell"; mode = "offline" } | ConvertTo-Json -Compress',
        'Write-Output $payload',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('julia') || langs.has('jl')) {
    const pkgName = safeName.replace(/[^a-zA-Z0-9_]/g, '');
    artifacts.push({
      path: 'julia_app/Project.toml',
      language: 'Julia',
      code: [
        `name = "${pkgName || 'OmegaApp'}"`,
        'version = "0.1.0"',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'julia_app/main.jl',
      language: 'Julia',
      code: [
        `service = "${safeName}"`,
        'println("{\\"service\\":\\"$service\\",\\"lang\\":\\"julia\\",\\"mode\\":\\"offline\\"}")',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('nim')) {
    const pkgName = safeName.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase();
    artifacts.push({
      path: 'nim_app/nim_app.nimble',
      language: 'Nim',
      code: [
        `# Package: ${pkgName || 'omega_app'}`,
        'version       = "0.1.0"',
        'author        = "GENESIS-OMEGA"',
        'description   = "Offline local Nim runtime stub"',
        'license       = "MIT"',
        'srcDir        = "src"',
        'bin           = @["main"]',
        '',
        'requires "nim >= 2.0.0"',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'nim_app/src/main.nim',
      language: 'Nim',
      code: [
        `let service = "${safeName}"`,
        'echo "{\\"service\\":\\"" & service & "\\",\\"lang\\":\\"nim\\",\\"mode\\":\\"offline\\"}"',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('clojure') || langs.has('clj')) {
    artifacts.push({
      path: 'clojure_app/deps.edn',
      language: 'Clojure',
      code: [
        '{:paths ["src"]',
        ' :deps {}}',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'clojure_app/src/core.clj',
      language: 'Clojure',
      code: [
        '(ns core)',
        '',
        '(defn -main [& _args]',
        `  (println "{\\"service\\":\\"` + safeName + `\\",\\"lang\\":\\"clojure\\",\\"mode\\":\\"offline\\"}"))`,
        '',
      ].join('\n'),
    });
  }

  if (langs.has('perl') || langs.has('pl')) {
    artifacts.push({
      path: 'perl_app/cpanfile',
      language: 'Perl',
      code: [
        `# Offline local Perl runtime stub for ${safeName}`,
        "requires 'perl', '5.032';",
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'perl_app/main.pl',
      language: 'Perl',
      code: [
        '#!/usr/bin/env perl',
        'use strict;',
        'use warnings;',
        '',
        `my $service = "${safeName}";`,
        'print "{\\"service\\":\\"$service\\",\\"lang\\":\\"perl\\",\\"mode\\":\\"offline\\"}\\n";',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('ocaml') || langs.has('ml')) {
    const pkgName = safeName.replace(/[^a-z0-9_]/gi, '_').toLowerCase();
    artifacts.push({
      path: 'ocaml_app/dune-project',
      language: 'OCaml',
      code: [
        '(lang dune 3.11)',
        `(name ${pkgName || 'omega_app'})`,
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'ocaml_app/dune',
      language: 'OCaml',
      code: [
        '(executable',
        ' (name main))',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'ocaml_app/main.ml',
      language: 'OCaml',
      code: [
        `let service = "${safeName}"`,
        'let () = Printf.printf "{\\"service\\":\\"%s\\",\\"lang\\":\\"ocaml\\",\\"mode\\":\\"offline\\"}\\n" service',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('f#') || langs.has('fsharp') || langs.has('fs')) {
    artifacts.push({
      path: 'fsharp_app/OmegaApp.fsproj',
      language: 'F#',
      code: [
        '<Project Sdk="Microsoft.NET.Sdk">',
        '  <PropertyGroup>',
        '    <OutputType>Exe</OutputType>',
        '    <TargetFramework>net8.0</TargetFramework>',
        '  </PropertyGroup>',
        '  <ItemGroup>',
        '    <Compile Include="Program.fs" />',
        '  </ItemGroup>',
        '</Project>',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'fsharp_app/Program.fs',
      language: 'F#',
      code: [
        `let service = "${safeName}"`,
        'printfn "{\\"service\\":\\"%s\\",\\"lang\\":\\"fsharp\\",\\"mode\\":\\"offline\\"}" service',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('erlang') || langs.has('erl')) {
    artifacts.push({
      path: 'erlang_app/rebar.config',
      language: 'Erlang',
      code: [
        '{erl_opts, [debug_info]}.',
        '{deps, []}.',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'erlang_app/src/main.erl',
      language: 'Erlang',
      code: [
        '-module(main).',
        '-export([run/0]).',
        '',
        'run() ->',
        `    io:format("{\\"service\\":\\"` + safeName + `\\",\\"lang\\":\\"erlang\\",\\"mode\\":\\"offline\\"}\\n").`,
        '',
      ].join('\n'),
    });
  }

  if (langs.has('crystal') || langs.has('cr')) {
    const pkgName = safeName.replace(/[^a-z0-9_]/gi, '_').toLowerCase();
    artifacts.push({
      path: 'crystal_app/shard.yml',
      language: 'Crystal',
      code: [
        `name: ${pkgName || 'omega_app'}`,
        'version: 0.1.0',
        'targets:',
        '  main:',
        '    main: src/main.cr',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'crystal_app/src/main.cr',
      language: 'Crystal',
      code: [
        `service = "${safeName}"`,
        'puts %({"service":"#{service}","lang":"crystal","mode":"offline"})',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('v') || langs.has('vlang')) {
    const pkgName = safeName.replace(/[^a-z0-9_]/gi, '_').toLowerCase();
    artifacts.push({
      path: 'v_app/v.mod',
      language: 'V',
      code: [
        'Module {',
        `\tname: '${pkgName || 'omega_app'}'`,
        "\tdescription: 'Offline local V runtime stub'",
        "\tversion: '0.1.0'",
        "\tlicense: 'MIT'",
        '\tdependencies: []',
        '}',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'v_app/src/main.v',
      language: 'V',
      code: [
        'module main',
        '',
        'fn main() {',
        `\tservice := '${safeName}'`,
        '\tprintln(\'{"service":"\' + service + \'","lang":"v","mode":"offline"}\')',
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('groovy') || langs.has('gvy')) {
    artifacts.push({
      path: 'groovy_app/build.gradle',
      language: 'Groovy',
      code: [
        "plugins {",
        "    id 'groovy'",
        "    id 'application'",
        "}",
        '',
        'application {',
        "    mainClass = 'Main'",
        '}',
        '',
        `// Offline local Groovy runtime stub for ${safeName}`,
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'groovy_app/src/main.groovy',
      language: 'Groovy',
      code: [
        'class Main {',
        '    static void main(String[] args) {',
        `        def service = "${safeName}"`,
        '        println """{"service":"${service}","lang":"groovy","mode":"offline"}"""',
        '    }',
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('d') || langs.has('dlang')) {
    const pkgName = safeName.replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
    artifacts.push({
      path: 'd_app/dub.json',
      language: 'D',
      code: [
        '{',
        `  "name": "${pkgName || 'omega-app'}",`,
        '  "description": "Offline local D runtime stub",',
        '  "targetType": "executable",',
        '  "sourcePaths": ["source"],',
        '  "mainSourceFile": "source/app.d"',
        '}',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'd_app/source/app.d',
      language: 'D',
      code: [
        'import std.stdio;',
        '',
        'void main() {',
        `    string service = "${safeName}";`,
        '    writefln(`{"service":"%s","lang":"d","mode":"offline"}`, service);',
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('gleam')) {
    const pkgName = safeName.replace(/[^a-z0-9_]/gi, '_').toLowerCase();
    artifacts.push({
      path: 'gleam_app/gleam.toml',
      language: 'Gleam',
      code: [
        `name = "${pkgName || 'omega_app'}"`,
        'version = "0.1.0"',
        'description = "Offline local Gleam runtime stub"',
        '',
        '[dependencies]',
        'gleam_stdlib = ">= 0.34.0 and < 2.0.0"',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'gleam_app/src/main.gleam',
      language: 'Gleam',
      code: [
        'import gleam/io',
        '',
        'pub fn main() {',
        `  let service = "${safeName}"`,
        '  io.println("{\\"service\\":\\"" <> service <> "\\",\\"lang\\":\\"gleam\\",\\"mode\\":\\"offline\\"}")',
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('ada') || langs.has('adb')) {
    artifacts.push({
      path: 'ada_app/omega_app.gpr',
      language: 'Ada',
      code: [
        'project Omega_App is',
        '   for Source_Dirs use ("src");',
        '   for Object_Dir use "obj";',
        '   for Main use ("main.adb");',
        'end Omega_App;',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'ada_app/src/main.adb',
      language: 'Ada',
      code: [
        'with Ada.Text_IO;',
        '',
        'procedure Main is',
        'begin',
        `   Ada.Text_IO.Put_Line ("{""service"":""${safeName}"",""lang"":""ada"",""mode"":""offline""}");`,
        'end Main;',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('odin')) {
    artifacts.push({
      path: 'odin_app/ols.json',
      language: 'Odin',
      code: [
        '{',
        '  "$schema": "https://raw.githubusercontent.com/DanielGavin/ols/master/misc/ols.schema.json",',
        '  "collections": [],',
        '  "enable_document_symbols": true,',
        '  "enable_semantic_tokens": true',
        '}',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'odin_app/main.odin',
      language: 'Odin',
      code: [
        'package main',
        '',
        'import "core:fmt"',
        '',
        'main :: proc() {',
        `    service := "${safeName}"`,
        '    fmt.printf("{\\"service\\":\\"%s\\",\\"lang\\":\\"odin\\",\\"mode\\":\\"offline\\"}\\n", service)',
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('fortran') || langs.has('f90') || langs.has('f95')) {
    const pkgName = safeName.replace(/[^a-z0-9_-]/gi, '_').toLowerCase();
    artifacts.push({
      path: 'fortran_app/fpm.toml',
      language: 'Fortran',
      code: [
        `name = "${pkgName || 'omega_app'}"`,
        'version = "0.1.0"',
        'license = "MIT"',
        'author = "GENESIS-OMEGA"',
        '',
        '[[executable]]',
        'name = "omega-app"',
        'source-dir = "app"',
        'main = "main.f90"',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'fortran_app/app/main.f90',
      language: 'Fortran',
      code: [
        'program main',
        '  implicit none',
        `  print '(a)', '{"service":"${safeName}","lang":"fortran","mode":"offline"}'`,
        'end program main',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('assembly') || langs.has('asm') || langs.has('nasm')) {
    artifacts.push({
      path: 'asm_app/Makefile',
      language: 'Makefile',
      code: [
        'all: main',
        '',
        'main: main.asm',
        '\tnasm -f elf64 main.asm -o main.o',
        '\tld main.o -o main',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'asm_app/main.asm',
      language: 'Assembly',
      code: [
        'section .data',
        `    msg db '{"service":"${safeName}","lang":"assembly","mode":"offline"}', 10`,
        '    msg_len equ $ - msg',
        '',
        'section .text',
        '    global _start',
        '',
        '_start:',
        '    mov rax, 1',
        '    mov rdi, 1',
        '    mov rsi, msg',
        '    mov rdx, msg_len',
        '    syscall',
        '    mov rax, 60',
        '    xor rdi, rdi',
        '    syscall',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('mojo')) {
    const pkgName = safeName.replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
    artifacts.push({
      path: 'mojo_app/mojoproject.toml',
      language: 'TOML',
      code: [
        '[project]',
        `name = "${pkgName || 'omega-app'}"`,
        'version = "0.1.0"',
        'description = "Offline local Mojo runtime stub"',
        '',
        '[dependencies]',
        'max = ">=24.0"',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'mojo_app/main.mojo',
      language: 'Mojo',
      code: [
        'fn main():',
        `    var service = "${safeName}"`,
        '    print("{\\"service\\":\\"" + service + "\\",\\"lang\\":\\"mojo\\",\\"mode\\":\\"offline\\"}")',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('cobol') || langs.has('cob')) {
    artifacts.push({
      path: 'cobol_app/Makefile',
      language: 'Makefile',
      code: [
        'all: main',
        '',
        'main: main.cob',
        '\tcobc -x -free main.cob -o main',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'cobol_app/main.cob',
      language: 'COBOL',
      code: [
        'IDENTIFICATION DIVISION.',
        'PROGRAM-ID. OMEGA-APP.',
        'PROCEDURE DIVISION.',
        `    DISPLAY \'{"service":"${safeName}","lang":"cobol","mode":"offline"}\'.`,
        '    STOP RUN.',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('solidity') || langs.has('sol')) {
    artifacts.push({
      path: 'solidity_app/foundry.toml',
      language: 'TOML',
      code: [
        '[profile.default]',
        'src = "src"',
        'out = "out"',
        'libs = ["lib"]',
        'solc_version = "0.8.24"',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'solidity_app/src/OmegaApp.sol',
      language: 'Solidity',
      code: [
        '// SPDX-License-Identifier: MIT',
        'pragma solidity ^0.8.24;',
        '',
        'contract OmegaApp {',
        `    string public constant SERVICE = "${safeName}";`,
        '    string public constant LANG = "solidity";',
        '    string public constant MODE = "offline";',
        '',
        '    function status() external pure returns (string memory) {',
        `        return '{"service":"${safeName}","lang":"solidity","mode":"offline"}';`,
        '    }',
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('haskell') || langs.has('hs')) {
    const pkgName = safeName.replace(/[^a-z0-9-]/gi, '-').toLowerCase();
    artifacts.push({
      path: 'haskell_app/omega-app.cabal',
      language: 'Cabal',
      code: [
        'cabal-version:      3.0',
        `name:               ${pkgName || 'omega-app'}`,
        'version:            0.1.0.0',
        'license:            MIT',
        'build-type:         Simple',
        '',
        'executable omega-app',
        '    main-is:          Main.hs',
        '    build-depends:    base ^>=4.17.0.0',
        '    hs-source-dirs:   app',
        '    default-language: Haskell2010',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'haskell_app/app/Main.hs',
      language: 'Haskell',
      code: [
        'module Main where',
        '',
        'main :: IO ()',
        `main = putStrLn "{\\"service\\":\\"${safeName}\\",\\"lang\\":\\"haskell\\",\\"mode\\":\\"offline\\"}"`,
        '',
      ].join('\n'),
    });
  }

  if (langs.has('vyper') || langs.has('vy')) {
    artifacts.push({
      path: 'vyper_app/vyper_config.json',
      language: 'JSON',
      code: [
        '{',
        '  "version": "0.3.10",',
        '  "contracts": ["contracts/OmegaApp.vy"]',
        '}',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'vyper_app/contracts/OmegaApp.vy',
      language: 'Vyper',
      code: [
        '# @version ^0.3.10',
        '',
        `SERVICE: public(constant(String[64])) = "${safeName}"`,
        'LANG: public(constant(String[16])) = "vyper"',
        'MODE: public(constant(String[16])) = "offline"',
        '',
        '@external',
        '@pure',
        'def status() -> String[128]:',
        `    return "{\\"service\\":\\"${safeName}\\",\\"lang\\":\\"vyper\\",\\"mode\\":\\"offline\\"}"`,
        '',
      ].join('\n'),
    });
  }

  if (langs.has('prolog') || langs.has('plg')) {
    const pkgName = safeName.replace(/[^a-z0-9_]/gi, '_').toLowerCase();
    artifacts.push({
      path: 'prolog_app/pack.pl',
      language: 'Prolog',
      code: [
        `name('${pkgName || 'omega_app'}').`,
        "title('Offline local Prolog runtime stub').",
        "version('0.1.0').",
        "author('GENESIS-OMEGA').",
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'prolog_app/main.pl',
      language: 'Prolog',
      code: [
        ':- initialization(main, main).',
        '',
        'main :-',
        `    format('{"service":"${safeName}","lang":"prolog","mode":"offline"}~n').`,
        '',
      ].join('\n'),
    });
  }

  if (langs.has('racket') || langs.has('rkt')) {
    const pkgName = safeName.replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
    artifacts.push({
      path: 'racket_app/info.rkt',
      language: 'Racket',
      code: [
        '#lang info',
        `(define collection "${pkgName || 'omega-app'}")`,
        '(define deps \'("base"))',
        '(define version "0.1.0")',
        '(define pkg-desc "Offline local Racket runtime stub")',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'racket_app/main.rkt',
      language: 'Racket',
      code: [
        '#lang racket',
        '',
        `(define service "${safeName}")`,
        '(printf "{\\"service\\":\\"~a\\",\\"lang\\":\\"racket\\",\\"mode\\":\\"offline\\"}\\n" service)',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('objective-c') || langs.has('objc') || langs.has('objectivec')) {
    artifacts.push({
      path: 'objc_app/Makefile',
      language: 'Makefile',
      code: [
        'all: main',
        '',
        'main: main.m',
        '\tclang -fobjc-arc -framework Foundation main.m -o main',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'objc_app/main.m',
      language: 'Objective-C',
      code: [
        '#import <Foundation/Foundation.h>',
        '',
        'int main(int argc, const char * argv[]) {',
        '    @autoreleasepool {',
        `        NSString *service = @"${safeName}";`,
        '        NSLog(@"{\\"service\\":\\"%@\\",\\"lang\\":\\"objective-c\\",\\"mode\\":\\"offline\\"}", service);',
        '    }',
        '    return 0;',
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('sql') || langs.has('sqlite') || langs.has('postgres') || langs.has('postgresql')) {
    artifacts.push({
      path: 'sql_app/schema.sql',
      language: 'SQL',
      code: [
        `-- Offline local SQL schema stub for ${safeName}`,
        'CREATE TABLE IF NOT EXISTS omega_services (',
        '    id INTEGER PRIMARY KEY,',
        '    service_name TEXT NOT NULL UNIQUE,',
        '    lang TEXT NOT NULL,',
        '    mode TEXT NOT NULL,',
        '    created_at TEXT DEFAULT CURRENT_TIMESTAMP',
        ');',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'sql_app/seed.sql',
      language: 'SQL',
      code: [
        'INSERT OR IGNORE INTO omega_services (service_name, lang, mode)',
        `VALUES ('${safeName}', 'sql', 'offline');`,
        '',
        'SELECT service_name, lang, mode FROM omega_services;',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('scheme') || langs.has('scm') || langs.has('guile')) {
    const pkgName = safeName.replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
    artifacts.push({
      path: 'scheme_app/package.scm',
      language: 'Scheme',
      code: [
        '(define-library (omega app)',
        '  (export service-name)',
        '  (import (scheme base))',
        '  (begin',
        `    (define service-name "${pkgName || 'omega-app'}")))`,
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'scheme_app/main.scm',
      language: 'Scheme',
      code: [
        '(import (scheme base) (scheme write))',
        '',
        `(display "{\\"service\\":\\"${safeName}\\",\\"lang\\":\\"scheme\\",\\"mode\\":\\"offline\\"}")`,
        '(newline)',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('verilog') || langs.has('v') || langs.has('sv') || langs.has('systemverilog')) {
    artifacts.push({
      path: 'verilog_app/Makefile',
      language: 'Makefile',
      code: [
        'all: sim',
        '',
        'sim: main.v',
        '\tiverilog -o main.vvp main.v',
        '\tvvp main.vvp',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'verilog_app/main.v',
      language: 'Verilog',
      code: [
        'module main;',
        '  initial begin',
        `    $display("{\\"service\\":\\"${safeName}\\",\\"lang\\":\\"verilog\\",\\"mode\\":\\"offline\\"}");`,
        '    $finish;',
        '  end',
        'endmodule',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('vhdl') || langs.has('vhd')) {
    artifacts.push({
      path: 'vhdl_app/Makefile',
      language: 'Makefile',
      code: [
        'all: sim',
        '',
        'sim: main.vhd',
        '\tghdl -a main.vhd',
        '\tghdl -e main',
        '\tghdl -r main',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'vhdl_app/main.vhd',
      language: 'VHDL',
      code: [
        'entity main is',
        'end entity main;',
        '',
        'architecture behavior of main is',
        'begin',
        '  process',
        '  begin',
        `    report "{\\"service\\":\\"${safeName}\\",\\"lang\\":\\"vhdl\\",\\"mode\\":\\"offline\\"}";`,
        '    wait;',
        '  end process;',
        'end architecture behavior;',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('bash') || langs.has('sh') || langs.has('shell')) {
    artifacts.push({
      path: 'bash_app/Makefile',
      language: 'Makefile',
      code: [
        'all: run',
        '',
        'run: main.sh',
        '\tchmod +x main.sh',
        '\t./main.sh',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'bash_app/main.sh',
      language: 'Bash',
      code: [
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        '',
        `SERVICE="${safeName}"`,
        'printf \'{"service":"%s","lang":"bash","mode":"offline"}\n\' "$SERVICE"',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('powershell') || langs.has('ps1') || langs.has('pwsh')) {
    artifacts.push({
      path: 'powershell_app/OmegaApp.psd1',
      language: 'PowerShell',
      code: [
        '@{',
        "    RootModule = 'main.ps1'",
        "    ModuleVersion = '0.1.0'",
        "    GUID = '00000000-0000-0000-0000-000000000050'",
        "    Author = 'GENESIS-OMEGA'",
        `    Description = 'Offline local PowerShell runtime stub for ${safeName}'`,
        '}',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'powershell_app/main.ps1',
      language: 'PowerShell',
      code: [
        '$ErrorActionPreference = "Stop"',
        `$service = "${safeName}"`,
        'Write-Output ("{\\"service\\":\\"$service\\",\\"lang\\":\\"powershell\\",\\"mode\\":\\"offline\\"}")',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('nix')) {
    artifacts.push({
      path: 'nix_app/flake.nix',
      language: 'Nix',
      code: [
        '{',
        `  description = "Offline local Nix runtime stub for ${safeName}";`,
        '  outputs = { self }: {',
        '    defaultPackage = {',
        `      service = "${safeName}";`,
        '      lang = "nix";',
        '      mode = "offline";',
        '    };',
        '  };',
        '}',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'nix_app/default.nix',
      language: 'Nix',
      code: [
        '{',
        `  service = "${safeName}";`,
        '  lang = "nix";',
        '  mode = "offline";',
        '  output = builtins.toJSON {',
        `    service = "${safeName}";`,
        '    lang = "nix";',
        '    mode = "offline";',
        '  };',
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('gleam')) {
    const pkgName = safeName.replace(/[^a-z0-9_]/gi, '_').toLowerCase();
    artifacts.push({
      path: 'gleam_app/gleam.toml',
      language: 'TOML',
      code: [
        `name = "${pkgName || 'omega_app'}"`,
        'version = "0.1.0"',
        'description = "Offline local Gleam BEAM runtime stub"',
        '',
        '[dependencies]',
        'gleam_stdlib = ">= 0.34.0 and < 2.0.0"',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'gleam_app/src/omega_app.gleam',
      language: 'Gleam',
      code: [
        'import gleam/io',
        '',
        'pub fn main() {',
        `  let service = "${safeName}"`,
        '  io.println("{\\"service\\":\\"" <> service <> "\\",\\"lang\\":\\"gleam\\",\\"mode\\":\\"offline\\"}")',
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('odin')) {
    artifacts.push({
      path: 'odin_app/Makefile',
      language: 'Makefile',
      code: [
        'all: build',
        '',
        'build: src/main.odin',
        '\todin build src -out:omega-app',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'odin_app/src/main.odin',
      language: 'Odin',
      code: [
        'package main',
        '',
        'import "core:fmt"',
        '',
        'main :: proc() {',
        `    service := "${safeName}"`,
        '    fmt.printf("{\\"service\\":\\"%s\\",\\"lang\\":\\"odin\\",\\"mode\\":\\"offline\\"}\\n", service)',
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('erlang') || langs.has('erl')) {
    artifacts.push({
      path: 'erlang_app/rebar.config',
      language: 'Erlang',
      code: [
        '{erl_opts, [debug_info]}.',
        '{deps, []}.',
        '{escript_main_app, omega_app}.',
        '{escript_name, omega_app}.',
        '{escript_emu_args, "%%! +sbtu +A1\\n"}.',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'erlang_app/src/omega_app.erl',
      language: 'Erlang',
      code: [
        '-module(omega_app).',
        '-export([main/1]).',
        '',
        'main(_Args) ->',
        `    io:format("{\\"service\\":\\"${safeName}\\",\\"lang\\":\\"erlang\\",\\"mode\\":\\"offline\\"}\\n"),`,
        '    ok.',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('vlang') || langs.has('v-lang')) {
    const pkgName = safeName.replace(/[^a-z0-9_]/gi, '_').toLowerCase();
    artifacts.push({
      path: 'v_app/v.mod',
      language: 'V',
      code: [
        'Module {',
        `name: '${pkgName || 'omega_app'}'`,
        `description: 'Offline local V runtime stub for ${safeName}'`,
        "version: '0.1.0'",
        "license: 'MIT'",
        'dependencies: []',
        '}',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'v_app/main.v',
      language: 'V',
      code: [
        'module main',
        '',
        'fn main() {',
        `service := '${safeName}'`,
        'println(\'{"service":"\' + service + \'","lang":"v","mode":"offline"}\')',
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('julia') || langs.has('jl')) {
    const pkgName = safeName.replace(/[^a-z0-9_]/gi, '_').toLowerCase();
    artifacts.push({
      path: 'julia_app/Project.toml',
      language: 'TOML',
      code: [
        `name = "${pkgName || 'omega_app'}"`,
        'uuid = "00000000-0000-0000-0000-000000000060"',
        'version = "0.1.0"',
        'authors = ["GENESIS-OMEGA"]',
        '',
        '[compat]',
        'julia = "1.10"',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'julia_app/src/main.jl',
      language: 'Julia',
      code: [
        `service = "${safeName}"`,
        'println("{\\"service\\":\\"$service\\",\\"lang\\":\\"julia\\",\\"mode\\":\\"offline\\"}")',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('pascal') || langs.has('pas') || langs.has('fpc') || langs.has('delphi')) {
    artifacts.push({
      path: 'pascal_app/Makefile',
      language: 'Makefile',
      code: [
        'all: build',
        '',
        'build: main.pas',
        '\tfpc main.pas -oomega-app',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'pascal_app/main.pas',
      language: 'Pascal',
      code: [
        'program OmegaApp;',
        'begin',
        `  WriteLn('{"service":"${safeName}","lang":"pascal","mode":"offline"}');`,
        'end.',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('clojure') || langs.has('clj')) {
    artifacts.push({
      path: 'clojure_app/deps.edn',
      language: 'EDN',
      code: [
        '{:paths ["src"]',
        ' :deps {}}',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'clojure_app/src/omega_app/core.clj',
      language: 'Clojure',
      code: [
        '(ns omega-app.core',
        '  (:gen-class))',
        '',
        '(defn -main [& _args]',
        `  (println "{\\"service\\":\\"${safeName}\\",\\"lang\\":\\"clojure\\",\\"mode\\":\\"offline\\"}"))`,
        '',
      ].join('\n'),
    });
  }

  if (langs.has('common lisp') || langs.has('common-lisp') || langs.has('cl') || langs.has('lisp')) {
    artifacts.push({
      path: 'common_lisp_app/omega-app.asd',
      language: 'Common Lisp',
      code: [
        '(asdf:defsystem "omega-app"',
        `  :description "Offline local Common Lisp runtime stub for ${safeName}"`,
        '  :version "0.1.0"',
        '  :serial t',
        '  :components ((:file "main")))',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'common_lisp_app/main.lisp',
      language: 'Common Lisp',
      code: [
        '(defun main ()',
        `  (format t "{\\"service\\":\\"${safeName}\\",\\"lang\\":\\"common-lisp\\",\\"mode\\":\\"offline\\"}\\n"))`,
        '',
        '(main)',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('groovy') || langs.has('gvy')) {
    artifacts.push({
      path: 'groovy_app/build.gradle',
      language: 'Gradle',
      code: [
        'plugins {',
        "    id 'groovy'",
        "    id 'application'",
        '}',
        '',
        'application {',
        "    mainClass = 'Main'",
        '}',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'groovy_app/src/main/groovy/Main.groovy',
      language: 'Groovy',
      code: [
        `def service = "${safeName}"`,
        'println "{\\"service\\":\\"${service}\\",\\"lang\\":\\"groovy\\",\\"mode\\":\\"offline\\"}"',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('forth') || langs.has('fth') || langs.has('gforth')) {
    artifacts.push({
      path: 'forth_app/Makefile',
      language: 'Makefile',
      code: [
        'run:',
        '\tgforth main.fs -e bye',
        '',
      ].join('\n'),
    });
    artifacts.push({
      path: 'forth_app/main.fs',
      language: 'Forth',
      code: [
        `\\ Offline local Forth stack-based runtime stub for ${safeName}`,
        `." {""service"":""${safeName}"",""lang"":""forth"",""mode"":""offline""}" cr`,
        '',
      ].join('\n'),
    });
  }

  if (langs.has('c++') || langs.has('cpp')) {
    artifacts.push({
      path: 'native/core.cpp',
      language: 'C++',
      code: [
        '#include <iostream>',
        '',
        'int main() {',
        `  std::cout << "{\\"engine\\":\\"` + safeName + `\\",\\"mode\\":\\"offline\\"}\\n";`,
        '  return 0;',
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('rust')) {
    artifacts.push({
      path: 'rust_core/src/main.rs',
      language: 'Rust',
      code: [
        'fn main() {',
        `    println!("{{\\"module\\":\\"` + safeName + `\\",\\"offline\\":true}}");`,
        '}',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('sql')) {
    artifacts.push({
      path: 'db/schema.sql',
      language: 'SQL',
      code: [
        'CREATE TABLE IF NOT EXISTS omega_runs (',
        '  id INTEGER PRIMARY KEY AUTOINCREMENT,',
        '  target_name TEXT NOT NULL,',
        '  status TEXT NOT NULL,',
        '  created_at TEXT NOT NULL',
        ');',
        '',
      ].join('\n'),
    });
  }

  if (langs.has('arm64 assembly') || langs.has('x86_64 assembly') || langs.has('assembly')) {
    artifacts.push({
      path: 'asm/kernel_stub.s',
      language: 'ARM64 Assembly',
      code: [
        '.section .text',
        '.global _start',
        '_start:',
        '  mov x0, #0',
        '  ret',
        '',
      ].join('\n'),
    });
  }

  if (artifacts.length === 0 || langs.has('typescript') || langs.has('javascript') || langs.has('python')) {
    artifacts.push(...defaultStarterArtifacts(kind, safeName));
  }

  return artifacts;
}


























































