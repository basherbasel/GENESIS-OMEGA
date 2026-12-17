param(
  [ValidateSet('test','build','full')]
  [string]$Mode = 'full',
  [ValidateSet('project','app','program','server','website','script','code','data','math','assembly')]
  [string]$Kind = 'project',
  [string]$Name = 'apex-studio',
  [string]$Idea = 'Local offline multi-language software suite',
  [string]$Langs = 'TypeScript,Python,C++,Rust,SQL,ARM64 Assembly'
)

$ErrorActionPreference = 'Stop'

Write-Host "==> 1) Checking ai_pipeline.ts integrity..." -ForegroundColor Cyan
$touched = git diff --name-only 22ca7cb..HEAD -- src/lib/ai_pipeline.ts
if ($touched) {
  Write-Error "ABORT: src/lib/ai_pipeline.ts was modified!"
  exit 1
}

if ($Mode -eq 'test' -or $Mode -eq 'full') {
  Write-Host "==> 2) Running TypeScript check (tsc --noEmit)..." -ForegroundColor Cyan
  npx tsc --noEmit

  Write-Host "==> 3) Running all unit tests..." -ForegroundColor Cyan
  npx tsx --test `
    src/lib/runtime/memory_guard.test.ts `
    src/lib/orchestrator/omega_company_engine.test.ts `
    src/lib/orchestrator/omega_math_and_polyglot.test.ts `
    src/lib/orchestrator/omega_company_cli.test.ts `
    src/lib/orchestrator/omega_standalone_builder.test.ts `
    src/lib/orchestrator/omega_full_pipeline.test.ts
}

if ($Mode -eq 'build' -or $Mode -eq 'full') {
  Write-Host "==> 4) Running full autonomous pipeline ($Kind / $Name)..." -ForegroundColor Cyan
  npx tsx src/lib/orchestrator/omega_full_pipeline_cli.ts `
    --kind $Kind `
    --name $Name `
    --idea $Idea `
    --langs $Langs
}

Write-Host "==> DONE: Offline pipeline verified cleanly." -ForegroundColor Green
