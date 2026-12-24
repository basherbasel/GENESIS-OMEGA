/**
 * Multi-language static taint analyzer (v3 Part 2).
 *
 * Tracks untrusted external sources into dangerous sinks across JS/TS, Python,
 * C/C++, PHP, Go, Java, C# and Ruby. Bounded, deterministic and dependency-free:
 * no execution of scanned code, no network, no simulated findings.
 */

import path from 'node:path';

export type TaintCwe = 'CWE-78' | 'CWE-89' | 'CWE-22' | 'CWE-94' | 'CWE-79';

export interface TaintFinding {
  id: string;
  file: string;
  line: number;
  source: string;
  sink: string;
  cweId: TaintCwe;
  remediation: string;
  crossFileFrom?: string;
}

interface LanguageRules {
  name: string;
  sources: RegExp[];
  sinks: Array<{ cweId: TaintCwe; regex: RegExp; remediation: string }>;
}

const MAX_FILES = 120;
const MAX_LINES = 4_000;
const MAX_FINDINGS = 200;

const RULES: Record<string, LanguageRules> = {
  '.ts': {
    name: 'typescript',
    sources: [/\breq\.(?:body|query|params)\b/, /\bprocess\.argv\b/, /\blocation\.(?:hash|search)\b/],
    sinks: [
      { cweId: 'CWE-78', regex: /\b(?:exec|execSync|spawn|spawnSync)\s*\(/, remediation: 'pass an argument vector to execFile with a sanitized environment' },
      { cweId: 'CWE-94', regex: /\b(?:eval|new\s+Function|Function)\s*\(/, remediation: 'replace dynamic evaluation with an explicit allow-list' },
      { cweId: 'CWE-89', regex: /\b(?:SELECT|INSERT|UPDATE|DELETE)\b[^;\n]*(?:\+|`|\$\{)/i, remediation: 'use parameterized queries with placeholders' },
      { cweId: 'CWE-79', regex: /\.innerHTML\s*=|\bdocument\.write\s*\(/, remediation: 'use textContent or an output encoder' },
      { cweId: 'CWE-22', regex: /\bfs\.(?:readFileSync|writeFileSync|unlinkSync|createReadStream)\s*\(/, remediation: 'validate with isSafeRelativePath before any filesystem call' },
    ],
  },
  '.js': { name: 'javascript', sources: [/\breq\.(?:body|query|params)\b/, /\bprocess\.argv\b/], sinks: [] },
  '.py': {
    name: 'python',
    sources: [/\bos\.environ\b/, /\bsys\.argv\b/, /\binput\s*\(/, /\brequest\.(?:args|form|data)\b/],
    sinks: [
      { cweId: 'CWE-78', regex: /\bos\.system\s*\(|\bsubprocess\.(?:run|call|Popen)\s*\(/, remediation: 'use subprocess with shell=False and an argument list' },
      { cweId: 'CWE-94', regex: /\beval\s*\(|\bexec\s*\(/, remediation: 'parse untrusted data with json.loads instead of eval' },
      { cweId: 'CWE-89', regex: /(?:SELECT|INSERT|UPDATE|DELETE)[^;\n]*(?:\+|%|f['"])/i, remediation: 'use DB-API placeholders (?) instead of string interpolation' },
      { cweId: 'CWE-22', regex: /\bopen\s*\(|\bPath\s*\(/, remediation: 'resolve and confine the path under an allowed root' },
    ],
  },
  '.c': {
    name: 'c',
    sources: [/\bscanf\s*\(/, /\bgets\s*\(/, /\bgetenv\s*\(/, /\bargv\s*\[/],
    sinks: [
      { cweId: 'CWE-78', regex: /\bsystem\s*\(|\bpopen\s*\(/, remediation: 'use execv with a fixed argument vector' },
      { cweId: 'CWE-22', regex: /\bfopen\s*\(|\bopen\s*\(/, remediation: 'canonicalize and confine the path before opening' },
      { cweId: 'CWE-89', regex: /(?:SELECT|INSERT|UPDATE|DELETE)[^;\n]*strcat/i, remediation: 'use prepared statements' },
    ],
  },
  '.cpp': { name: 'cpp', sources: [/\bstd::cin\b/, /\bgetenv\s*\(/, /\bargv\s*\[/], sinks: [] },
  '.php': {
    name: 'php',
    sources: [/\$_(?:GET|POST|REQUEST|COOKIE)\s*\[/],
    sinks: [
      { cweId: 'CWE-78', regex: /\b(?:exec|shell_exec|system|passthru)\s*\(|`/, remediation: 'use escapeshellarg or avoid shell execution' },
      { cweId: 'CWE-94', regex: /\beval\s*\(/, remediation: 'replace eval with a dispatch table' },
      { cweId: 'CWE-89', regex: /(?:SELECT|INSERT|UPDATE|DELETE)[^;\n]*\.\s*\$/i, remediation: 'use PDO prepared statements' },
      { cweId: 'CWE-79', regex: /\becho\s+\$[A-Za-z_]\w*/, remediation: 'escape output with htmlspecialchars' },
      { cweId: 'CWE-22', regex: /\bfile_get_contents\s*\(|\bfopen\s*\(/, remediation: 'validate the path against realpath and an allowed root' },
    ],
  },
  '.go': {
    name: 'go',
    sources: [/\bos\.Args\b/, /\bos\.Getenv\s*\(/, /\br\.URL\.Query\s*\(/, /\br\.FormValue\s*\(/],
    sinks: [
      { cweId: 'CWE-78', regex: /\bexec\.Command\s*\(/, remediation: 'pass fixed arguments and a sanitized environment' },
      { cweId: 'CWE-89', regex: /(?:SELECT|INSERT|UPDATE|DELETE)[^;\n]*(?:\+|fmt\.Sprintf)/i, remediation: 'use database/sql placeholders' },
      { cweId: 'CWE-22', regex: /\bos\.(?:Open|ReadFile|WriteFile)\s*\(/, remediation: 'validate with filepath.Clean and confine to an allowed root' },
    ],
  },
  '.java': {
    name: 'java',
    sources: [/\brequest\.getParameter\s*\(/, /\bSystem\.getenv\s*\(/, /\bargs\s*\[/],
    sinks: [
      { cweId: 'CWE-78', regex: /Runtime\.getRuntime\(\)\.exec\s*\(|ProcessBuilder\s*\(/, remediation: 'use ProcessBuilder with a fixed argument list' },
      { cweId: 'CWE-89', regex: /(?:SELECT|INSERT|UPDATE|DELETE)[^;\n]*\+/i, remediation: 'use PreparedStatement placeholders' },
      { cweId: 'CWE-79', regex: /\.getWriter\(\)\.print(?:ln)?\s*\(/, remediation: 'encode output before writing to the response' },
      { cweId: 'CWE-22', regex: /\bnew\s+File(?:InputStream|OutputStream|Reader|Writer)?\s*\(/, remediation: 'canonicalize and confine the path' },
    ],
  },
  '.cs': {
    name: 'csharp',
    sources: [/\bRequest\.QueryString\b/, /\bEnvironment\.GetEnvironmentVariable\s*\(/, /\bargs\s*\[/],
    sinks: [
      { cweId: 'CWE-78', regex: /Process\.Start\s*\(/, remediation: 'use ProcessStartInfo.ArgumentList with a sanitized environment' },
      { cweId: 'CWE-89', regex: /(?:SELECT|INSERT|UPDATE|DELETE)[^;\n]*\+/i, remediation: 'use parameterized SqlCommand' },
      { cweId: 'CWE-22', regex: /\bFile\.(?:ReadAllText|WriteAllText|OpenRead|Delete)\s*\(/, remediation: 'use Path.GetFullPath and confine to an allowed root' },
    ],
  },
  '.rb': {
    name: 'ruby',
    sources: [/\bparams\s*\[/, /\bENV\s*\[/, /\bARGV\b/],
    sinks: [
      { cweId: 'CWE-78', regex: /\b(?:system|exec|`)\b|\bKernel\.system\s*\(/, remediation: 'use system with an argument array, never a shell string' },
      { cweId: 'CWE-94', regex: /\beval\s*\(/, remediation: 'replace eval with send on an allow-listed method' },
      { cweId: 'CWE-89', regex: /(?:SELECT|INSERT|UPDATE|DELETE)[^;\n]*#\{/i, remediation: 'use ActiveRecord placeholders' },
      { cweId: 'CWE-22', regex: /\bFile\.(?:read|write|open|delete)\s*\(/, remediation: 'use File.expand_path and confine to an allowed root' },
    ],
  },
};

function rulesFor(file: string): LanguageRules | null {
  let key = path.extname(file).toLowerCase();
  const alias: Record<string, string> = { '.tsx': '.ts', '.jsx': '.js', '.mjs': '.js', '.cjs': '.js', '.cc': '.c', '.h': '.c', '.hpp': '.c' };
  key = alias[key] || key;
  const base = RULES[key];
  if (!base) return null;
  if (key === '.js' && RULES['.ts']) return RULES['.ts'];
  if (key === '.cpp' && RULES['.c']) return RULES['.c'];
  return base;
}

const SANITIZERS = /isSafeRelativePath|resolveSafeWatchPath|sanitize|escape|encodeURIComponent|htmlspecialchars|escapeshellarg|parameteriz|placeholder|Number\s*\(|parseInt\s*\(|Math\.floor\s*\(/i;

function taintedNames(line: string, sources: RegExp[], carried: Set<string>): Set<string> {
  const next = new Set(carried);
  const isSource = sources.some((regex) => regex.test(line));
  if (isSource) {
    const names = line.match(/\b[A-Za-z_$][\w$]*(?=\s*=(?!=))/g) || [];
    for (const name of names.slice(0, 8)) next.add(name);
  }
  return next;
}

function usesTainted(line: string, names: Set<string>): boolean {
  for (const name of names) {
    if (new RegExp(`\\b${name.replace(/[$]/g, '\\$')}\\b`).test(line)) return true;
  }
  return false;
}

interface SinkWrapper {
  file: string;
  fnName: string;
  line: number;
  cweId: TaintCwe;
  remediation: string;
}

interface SourceExporter {
  file: string;
  fnName: string;
}

function resolveRelativeTarget(fromFile: string, spec: string, allFiles: Set<string>): string | null {
  if (!spec.startsWith('.')) return null;
  const baseDir = path.posix.dirname(fromFile.split(path.sep).join('/'));
  const joined = path.posix.normalize(path.posix.join(baseDir, spec));
  const candidates = [
    joined,
    `${joined}.ts`,
    `${joined}.tsx`,
    `${joined}.js`,
    `${joined}.mjs`,
    `${joined}.py`,
    `${joined}/index.ts`,
    `${joined}/index.js`,
  ];
  return candidates.find((c) => allFiles.has(c)) || null;
}

function extractModuleImports(file: string, raw: string, allFiles: Set<string>): Array<{ target: string; names: string[] }> {
  const out: Array<{ target: string; names: string[] }> = [];
  const lines = raw.split('\n').slice(0, MAX_LINES);
  for (const line of lines) {
    const jsMatch = line.match(/^\s*import\s+(?:\{([^}]+)\}|([A-Za-z_$][\w$]*))\s+from\s+['"]([^'"]+)['"]/);
    if (jsMatch) {
      const target = resolveRelativeTarget(file, jsMatch[3], allFiles);
      if (target) {
        const names = jsMatch[1]
          ? jsMatch[1].split(',').map((s) => s.trim().split(/\s+as\s+/).pop()!.trim()).filter(Boolean)
          : [jsMatch[2]];
        out.push({ target, names });
      }
      continue;
    }
    const pyMatch = line.match(/^\s*from\s+(\.{1,2}[A-Za-z0-9_.]*|[A-Za-z0-9_]+)\s+import\s+([A-Za-z0-9_,\s*]+)/);
    if (pyMatch) {
      const mod = pyMatch[1].replace(/\./g, '/');
      const target = resolveRelativeTarget(file, mod.startsWith('.') ? mod : `./${mod}`, allFiles)
        || (allFiles.has(`${mod}.py`) ? `${mod}.py` : null);
      if (target) {
        const names = pyMatch[2].split(',').map((s) => s.trim().split(/\s+as\s+/).pop()!.trim()).filter(Boolean);
        out.push({ target, names });
      }
    }
  }
  return out;
}

function extractFileSummaries(file: string, raw: string, rules: LanguageRules): {
  sinkWrappers: SinkWrapper[];
  sourceExporters: SourceExporter[];
} {
  const sinkWrappers: SinkWrapper[] = [];
  const sourceExporters: SourceExporter[] = [];
  const lines = raw.split('\n').slice(0, MAX_LINES);

  let currentFn: string | null = null;
  let currentParams = new Set<string>();
  let currentSanitized = new Set<string>();
  let fnHasSource = false;
  let braceDepth = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const jsFn = line.match(/(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/);
    const pyFn = line.match(/^\s*def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*:/);
    const fnMatch = jsFn || pyFn;
    if (fnMatch) {
      currentFn = fnMatch[1];
      currentParams = new Set(
        fnMatch[2]
          .split(',')
          .map((p) => p.trim().split(/[:=]/)[0].trim())
          .filter((p) => p.length > 0 && /^[A-Za-z_$][\w$]*$/.test(p)),
      );
      currentSanitized = new Set();
      fnHasSource = false;
      braceDepth = (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
      if (jsFn && !(line.includes('{') && braceDepth <= 0)) {
        continue;
      }
      if (pyFn && line.trim().endsWith(':')) {
        continue;
      }
    }

    if (currentFn) {
      if (rules.sources.some((r) => r.test(line))) fnHasSource = true;
      if (SANITIZERS.test(line)) {
        for (const p of currentParams) if (line.includes(p)) currentSanitized.add(p);
      }
      for (const sink of rules.sinks) {
        if (!sink.regex.test(line)) continue;
        const paramUsed = Array.from(currentParams).some(
          (p) => !currentSanitized.has(p) && new RegExp(`\\b${p.replace(/[$]/g, '\\$')}\\b`).test(line),
        );
        if (paramUsed) {
          sinkWrappers.push({
            file,
            fnName: currentFn,
            line: i + 1,
            cweId: sink.cweId,
            remediation: sink.remediation,
          });
        }
      }
      if (fnHasSource && /\breturn\b/.test(line)) {
        sourceExporters.push({ file, fnName: currentFn });
      }
      braceDepth += (line.match(/\{/g) || []).length - (line.match(/\}/g) || []).length;
      if (jsFn === null && pyFn === null && braceDepth <= 0 && !/^\s+/.test(line) && line.trim().length > 0) {
        currentFn = null;
      }
    }
  }
  return { sinkWrappers, sourceExporters };
}

/** Real per-line and cross-file source-to-sink propagation with a conservative sanitizer gate. */
export function scanTaintFlows(
  files: Record<string, string>,
  options: { maxFiles?: number; maxFindings?: number } = {},
): TaintFinding[] {
  const findings: TaintFinding[] = [];
  const seenIds = new Set<string>();
  const maxFiles = Math.max(1, options.maxFiles ?? MAX_FILES);
  const maxFindings = Math.max(1, options.maxFindings ?? MAX_FINDINGS);
  const entries = Object.entries(files).sort((a, b) => a[0].localeCompare(b[0])).slice(0, maxFiles);
  const allFileKeys = new Set(entries.map(([f]) => f.split(path.sep).join('/')));

  const pushFinding = (finding: TaintFinding): boolean => {
    if (seenIds.has(finding.id)) return findings.length < maxFindings;
    seenIds.add(finding.id);
    findings.push(finding);
    return findings.length < maxFindings;
  };

  const wrappersByFile = new Map<string, Map<string, SinkWrapper[]>>();
  const exportersByFile = new Map<string, Set<string>>();

  // Pass 1: intra-file taint scan + build per-file exported sink/source summaries.
  for (const [rawFile, raw] of entries) {
    const file = rawFile.split(path.sep).join('/');
    const rules = rulesFor(file);
    if (!rules) continue;
    const summary = extractFileSummaries(file, raw, rules);
    if (summary.sinkWrappers.length > 0) {
      const byFn = new Map<string, SinkWrapper[]>();
      for (const w of summary.sinkWrappers) {
        const list = byFn.get(w.fnName) || [];
        list.push(w);
        byFn.set(w.fnName, list);
      }
      wrappersByFile.set(file, byFn);
    }
    if (summary.sourceExporters.length > 0) {
      exportersByFile.set(file, new Set(summary.sourceExporters.map((e) => e.fnName)));
    }

    const lines = raw.split('\n').slice(0, MAX_LINES);
    let carried = new Set<string>();
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const isSource = rules.sources.some((regex) => regex.test(line));
      carried = taintedNames(line, rules.sources, carried);
      if (SANITIZERS.test(line)) {
        for (const name of Array.from(carried)) if (line.includes(name)) carried.delete(name);
      }
      for (const sink of rules.sinks) {
        if (!sink.regex.test(line)) continue;
        const direct = isSource && usesTainted(line, carried);
        const propagated = usesTainted(line, carried);
        if (!direct && !propagated) continue;
        if (
          !pushFinding({
            id: `taint-${file}-${index + 1}-${sink.cweId}`,
            file,
            line: index + 1,
            source: isSource ? (rules.sources.find((regex) => regex.test(line))?.source || 'untrusted-input') : 'tainted-variable',
            sink: sink.regex.source,
            cweId: sink.cweId,
            remediation: sink.remediation,
          })
        ) {
          return findings;
        }
      }
    }
  }

  // Pass 2: cross-file taint propagation through relative/module imports.
  for (const [rawFile, raw] of entries) {
    if (findings.length >= maxFindings) break;
    const file = rawFile.split(path.sep).join('/');
    const rules = rulesFor(file);
    if (!rules) continue;
    const imports = extractModuleImports(file, raw, allFileKeys);
    if (imports.length === 0) continue;

    const importedSinks = new Map<string, SinkWrapper[]>();
    const importedSources = new Map<string, string>();
    for (const imp of imports) {
      const targetWrappers = wrappersByFile.get(imp.target);
      const targetExporters = exportersByFile.get(imp.target);
      for (const name of imp.names) {
        const w = targetWrappers?.get(name);
        if (w) importedSinks.set(name, w);
        if (targetExporters?.has(name)) importedSources.set(name, imp.target);
      }
    }
    if (importedSinks.size === 0 && importedSources.size === 0) continue;

    const lines = raw.split('\n').slice(0, MAX_LINES);
    let carried = new Set<string>();
    const varOrigins = new Map<string, string>();
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const externalSources: RegExp[] = [...rules.sources];
      let lineOrigin: string | undefined;
      for (const [srcFn, originFile] of importedSources.entries()) {
        if (new RegExp(`\\b${srcFn}\\s*\\(`).test(line)) {
          externalSources.push(new RegExp(`\\b${srcFn}\\s*\\(`));
          lineOrigin = originFile;
        }
      }
      const prevCarried = carried;
      carried = taintedNames(line, externalSources, carried);
      if (lineOrigin) {
        for (const name of carried) {
          if (!prevCarried.has(name)) varOrigins.set(name, lineOrigin);
        }
      }
      if (SANITIZERS.test(line)) {
        for (const name of Array.from(carried)) {
          if (line.includes(name)) {
            carried.delete(name);
            varOrigins.delete(name);
          }
        }
      }
      const resolvedOrigin =
        lineOrigin ||
        Array.from(carried)
          .filter((name) => new RegExp(`\\b${name.replace(/[$]/g, '\\$')}\\b`).test(line))
          .map((name) => varOrigins.get(name))
          .find((o): o is string => Boolean(o));

      // Check calls to imported sink wrappers with tainted arguments.
      for (const [sinkFn, wrappers] of importedSinks.entries()) {
        const callMatch = line.match(new RegExp(`\\b${sinkFn}\\s*\\(([^)]*)\\)`));
        if (!callMatch) continue;
        const argText = callMatch[1];
        const argTainted =
          usesTainted(argText, carried) ||
          externalSources.some((r) => r.test(argText));
        if (!argTainted || SANITIZERS.test(argText)) continue;
        for (const w of wrappers) {
          if (
            !pushFinding({
              id: `taint-xfile-${file}-${index + 1}-${w.file}-${w.cweId}`,
              file,
              line: index + 1,
              source: resolvedOrigin ? `cross-file:${resolvedOrigin}` : 'tainted-variable',
              sink: `cross-file:${w.file}:${w.fnName} (line ${w.line})`,
              cweId: w.cweId,
              remediation: w.remediation,
              crossFileFrom: w.file,
            })
          ) {
            return findings;
          }
        }
      }

      // Check local sinks fed by an imported tainted source function.
      if (resolvedOrigin || carried.size > 0) {
        for (const sink of rules.sinks) {
          if (!sink.regex.test(line)) continue;
          if (!usesTainted(line, carried)) continue;
          if (
            !pushFinding({
              id: `taint-${file}-${index + 1}-${sink.cweId}`,
              file,
              line: index + 1,
              source: resolvedOrigin ? `cross-file:${resolvedOrigin}` : 'tainted-variable',
              sink: sink.regex.source,
              cweId: sink.cweId,
              remediation: sink.remediation,
              crossFileFrom: resolvedOrigin,
            })
          ) {
            return findings;
          }
        }
      }
    }
  }
  return findings;
}
