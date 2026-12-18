/**
 * Curated capability matrix for the GENESIS-OMEGA programmer fleet (v6 Part 2).
 *
 * Pure, deterministic reference data: languages, algorithm families, data
 * structures, math domains and data formats. Nothing here calls a model; the
 * router and dispatcher use these tables to pick specialists, build bounded
 * prompts and record verifiable coverage. Lookups are O(1) on id maps and
 * O(n) on catalog scans (n <= 40), with zero external dependencies.
 */

import type { EcosystemKey } from '../types';
import type { FleetAgentId } from './agent_roster';

export type FleetLanguageId =
  | 'python'
  | 'typescript'
  | 'javascript'
  | 'go'
  | 'rust'
  | 'c'
  | 'cpp'
  | 'csharp'
  | 'java'
  | 'php'
  | 'ruby'
  | 'bash'
  | 'powershell'
  | 'pascal'
  | 'fortran'
  | 'cobol'
  | 'lua'
  | 'dart'
  | 'kotlin'
  | 'swift'
  | 'scala'
  | 'sql'
  | 'html'
  | 'css'
  | 'julia'
  | 'r'
  | 'matlab'
  | 'haskell'
  | 'elixir'
  | 'clojure'
  | 'ocaml'
  | 'zig'
  | 'assembly'
  | 'solidity'
  | 'verilog'
  | 'vhdl'
  | 'perl'
  | 'objectivec'
  | 'ada'
  | 'visualbasic';

export interface FleetLanguage {
  id: FleetLanguageId;
  name: string;
  extensions: string[];
  paradigms: string[];
  typing: string;
  runtime: string;
  toolchain: string;
  testCommand: string;
  /** Routing keywords and aliases (English + Arabic). */
  keywords: string[];
  primaryAgents: FleetAgentId[];
  /** Existing studio ecosystem key when this language is a first-class ecosystem. */
  ecosystem?: EcosystemKey;
}

function L(
  id: FleetLanguageId,
  name: string,
  extensions: string[],
  paradigms: string[],
  typing: string,
  runtime: string,
  toolchain: string,
  testCommand: string,
  keywords: string[],
  primaryAgents: FleetAgentId[],
  ecosystem?: EcosystemKey,
): FleetLanguage {
  return {
    id,
    name,
    extensions,
    paradigms,
    typing,
    runtime,
    toolchain,
    testCommand,
    keywords,
    primaryAgents,
    ...(ecosystem ? { ecosystem } : {}),
  };
}

/** Forty languages covering the studio ecosystems plus industry-wide stacks. */
export const FLEET_LANGUAGES: FleetLanguage[] = [
  L('python', 'Python 3', ['.py'], ['imperative', 'object-oriented', 'functional', 'async'], 'dynamic', 'CPython 3.12', 'pip / venv (stdlib first)', 'python -m unittest discover -v', ['python', 'بايثون'], ['backend-engineer', 'data-engineer', 'ai-ml-engineer', 'scientific-computing-engineer', 'algorithms-engineer', 'test-engineer'], 'python'),
  L('typescript', 'TypeScript 5', ['.ts', '.tsx'], ['typed', 'object-oriented', 'functional', 'async'], 'static (structural)', 'Node 20 / browser', 'tsc / tsx / vite', 'npx tsc --noEmit && node --test', ['typescript', 'type script', 'تايب سكربت'], ['frontend-engineer', 'backend-engineer', 'mobile-engineer', 'desktop-engineer', 'test-engineer'], 'typescript'),
  L('javascript', 'JavaScript (ES2023)', ['.js', '.jsx', '.mjs', '.cjs'], ['dynamic', 'event-driven', 'functional'], 'dynamic', 'Node 20 / browser', 'node --test', 'node --test', ['javascript', 'ecmascript', 'جافاسكربت'], ['frontend-engineer', 'backend-engineer', 'test-engineer'], 'nodejs'),
  L('go', 'Go 1.22', ['.go'], ['imperative', 'concurrent', 'statically typed'], 'static', 'Go toolchain', 'go build / go test', 'go test ./...', ['golang', 'go language', 'go lang', 'in go', 'with go', 'using go', 'go service', 'لغة go', 'لغة جو'], ['backend-engineer', 'cloud-engineer', 'systems-engineer', 'devops-engineer'], 'go'),
  L('rust', 'Rust 1.77', ['.rs'], ['ownership', 'borrowing', 'trait-based', 'zero-cost abstractions'], 'static (ownership)', 'rustc', 'cargo', 'cargo test', ['rust', 'cargo', 'رست'], ['systems-engineer', 'embedded-engineer', 'backend-engineer', 'algorithms-engineer', 'blockchain-engineer'], 'rust'),
  L('c', 'C17', ['.c', '.h'], ['procedural', 'low-level', 'manual memory'], 'static (weak)', 'native (libc)', 'gcc / clang + make', 'gcc -Wall -Wextra -std=c17 main.c -o app && ./app', ['c language', 'ansi c', 'c17', 'c11', 'c99', 'لغة سي', 'embedded c'], ['systems-engineer', 'embedded-engineer', 'hardware-engineer', 'network-engineer'], 'c'),
  L('cpp', 'C++20', ['.cpp', '.cc', '.hpp', '.hh'], ['procedural', 'object-oriented', 'generic', 'RAII'], 'static (strong)', 'native C++20', 'g++ / clang++ + cmake / make', 'g++ -std=c++20 -Wall main.cpp -o app && ./app', ['c++', 'cpp', 'c++20', 'c++17', 'سي بلس'], ['systems-engineer', 'embedded-engineer', 'game-engineer', 'graphics-engineer', 'scientific-computing-engineer', 'algorithms-engineer'], 'cpp'),
  L('csharp', 'C# / .NET 8', ['.cs'], ['object-oriented', 'async', 'LINQ', 'strongly typed'], 'static', '.NET 8 runtime', 'dotnet SDK', 'dotnet test', ['c#', 'csharp', 'dotnet', '.net', 'سي شارب'], ['backend-engineer', 'desktop-engineer', 'game-engineer', 'test-engineer'], 'csharp'),
  L('java', 'Java 21 LTS', ['.java'], ['object-oriented', 'JVM', 'concurrent'], 'static', 'JVM 21 LTS', 'javac / Maven / Gradle', 'javac Main.java && java Main', ['java', 'jvm', 'spring boot', 'جافا'], ['backend-engineer', 'cloud-engineer', 'algorithms-engineer', 'test-engineer'], 'java'),
  L('php', 'PHP 8.3', ['.php'], ['procedural', 'object-oriented', 'dynamic'], 'dynamic', 'PHP CLI / FPM', 'php -l / composer', 'php index.php', ['php', 'laravel', 'بي اتش بي'], ['backend-engineer', 'legacy-engineer'], 'php'),
  L('ruby', 'Ruby 3.3', ['.rb'], ['object-oriented', 'dynamic', 'functional'], 'dynamic', 'Ruby runtime', 'ruby / bundler / minitest', 'ruby -c main.rb && ruby main.rb', ['ruby', 'rails', 'روبي'], ['backend-engineer', 'legacy-engineer', 'test-engineer'], 'ruby'),
  L('bash', 'Bash / POSIX Shell', ['.sh', '.bash'], ['shell', 'pipeline-oriented'], 'dynamic (untyped)', 'POSIX sh / bash', 'shellcheck / sh -n', 'sh -n main.sh', ['bash', 'shell script', 'posix shell', 'شل', 'سكربت شل'], ['devops-engineer', 'test-engineer'], 'bash'),
  L('powershell', 'PowerShell 7', ['.ps1', '.psm1'], ['shell', 'object pipeline', 'cmdlets'], 'dynamic (typed)', 'PowerShell 7', 'pwsh / PSScriptAnalyzer', 'pwsh -File main.ps1', ['powershell', 'pwsh', 'ps1', 'باورشيل'], ['devops-engineer'], 'powershell'),
  L('pascal', 'Free Pascal', ['.pas', '.pp'], ['procedural', 'imperative'], 'static', 'Free Pascal runtime', 'fpc / Lazarus', 'fpc main.pas && ./main', ['pascal', 'delphi', 'free pascal', 'باسكال', 'دلفي'], ['legacy-engineer'], 'pascal'),
  L('fortran', 'Fortran 90/2018', ['.f90', '.f95', '.f', '.for'], ['imperative', 'array-oriented', 'scientific'], 'static', 'GNU / Intel Fortran', 'gfortran', 'gfortran -O2 main.f90 -o app && ./app', ['fortran', 'فورتران'], ['scientific-computing-engineer', 'legacy-engineer'], 'fortran'),
  L('cobol', 'GnuCOBOL', ['.cob', '.cbl'], ['procedural', 'record-oriented', 'enterprise'], 'static', 'GnuCOBOL runtime', 'cobc', 'cobc -x -free main.cob -o app && ./app', ['cobol', 'mainframe', 'كوبول'], ['legacy-engineer'], 'cobol'),
  L('lua', 'Lua 5.4', ['.lua'], ['procedural', 'prototype-based', 'embeddable'], 'dynamic', 'Lua / LuaJIT', 'lua / luac', 'lua main.lua', ['lua', 'لوا'], ['game-engineer', 'embedded-engineer'], 'lua'),
  L('dart', 'Dart / Flutter', ['.dart'], ['object-oriented', 'async', 'reactive'], 'static (sound)', 'Dart VM / Flutter', 'dart analyze / dart test', 'dart analyze && dart test', ['dart', 'flutter', 'فلاتر', 'دارت'], ['mobile-engineer', 'frontend-engineer'], 'flutter'),
  L('kotlin', 'Kotlin', ['.kt', '.kts'], ['object-oriented', 'functional', 'coroutines'], 'static', 'JVM / Android ART', 'kotlinc / Gradle', './gradlew test', ['kotlin', 'kotlin multiplatform', 'كوتلن'], ['mobile-engineer', 'backend-engineer']),
  L('swift', 'Swift', ['.swift'], ['protocol-oriented', 'value types', 'async'], 'static', 'Swift runtime', 'swift build / XCTest', 'swift test', ['swift', 'سويفت'], ['mobile-engineer', 'backend-engineer']),
  L('scala', 'Scala', ['.scala', '.sc'], ['functional', 'object-oriented', 'JVM'], 'static', 'JVM', 'sbt / scala-cli', 'sbt test', ['scala', 'scala.js', 'سكالا'], ['data-engineer', 'cloud-engineer', 'backend-engineer']),
  L('sql', 'SQL', ['.sql'], ['declarative', 'set-based'], 'static (schema)', 'SQLite / PostgreSQL / MySQL', 'sqlite3 / psql / migrations', 'sqlite3 :memory: < schema.sql', ['sql', 'postgresql', 'postgres', 'mysql', 'sqlite', 'استعلام', 'قاعدة بيانات'], ['database-engineer', 'data-engineer', 'backend-engineer']),
  L('html', 'HTML5', ['.html', '.htm'], ['markup', 'declarative'], 'n/a (markup)', 'browser DOM', 'html-validate / W3C', 'html-validate', ['html', 'html5', 'لغة ترميز'], ['frontend-engineer']),
  L('css', 'CSS / SCSS', ['.css', '.scss', '.sass', '.less'], ['style sheet', 'declarative'], 'n/a (stylesheet)', 'browser CSS engine', 'stylelint / postcss', 'stylelint', ['css', 'scss', 'tailwind', 'stylesheet', 'تنسيقات'], ['frontend-engineer']),
  L('julia', 'Julia', ['.jl'], ['multiple dispatch', 'scientific', 'JIT'], 'dynamic (typed annotations)', 'Julia runtime', 'Pkg / Test', 'julia --project -e "using Pkg; Pkg.test()"', ['julia', 'جوليا'], ['scientific-computing-engineer', 'algorithms-engineer', 'ai-ml-engineer']),
  L('r', 'R', ['.r'], ['vectorized', 'statistical', 'functional'], 'dynamic', 'R runtime', 'Rscript / testthat', 'Rscript -e "testthat::test_local()"', ['r language', 'rstats', 'cran', 'لغة r'], ['scientific-computing-engineer', 'data-engineer']),
  L('matlab', 'MATLAB / GNU Octave', ['.m'], ['matrix-oriented', 'numerical'], 'dynamic', 'MATLAB / Octave', 'GNU Octave compatible', 'octave --eval "run tests.m"', ['matlab', 'octave', 'ماتلاب'], ['scientific-computing-engineer', 'robotics-engineer']),
  L('haskell', 'Haskell', ['.hs'], ['purely functional', 'lazy', 'strong types'], 'static (Hindley-Milner)', 'GHC', 'cabal / stack', 'cabal test', ['haskell', 'هسكل'], ['algorithms-engineer', 'language-engineer']),
  L('elixir', 'Elixir / OTP', ['.ex', '.exs'], ['functional', 'actor concurrency', 'fault-tolerant'], 'dynamic (typed specs)', 'BEAM / OTP', 'mix', 'mix test', ['elixir', 'phoenix framework', 'إليكسير'], ['backend-engineer', 'cloud-engineer']),
  L('clojure', 'Clojure', ['.clj', '.cljs'], ['functional', 'immutable', 'Lisp'], 'dynamic', 'JVM / Node', 'clojure CLI / lein', 'clojure -M:test', ['clojure', 'clojurescript', 'كلوجر'], ['backend-engineer', 'algorithms-engineer']),
  L('ocaml', 'OCaml', ['.ml', '.mli'], ['functional', 'module system', 'static'], 'static (Hindley-Milner)', 'OCaml native/bytecode', 'dune', 'dune test', ['ocaml', 'reasonml'], ['language-engineer', 'systems-engineer']),
  L('zig', 'Zig', ['.zig'], ['imperative', 'comptime', 'manual memory'], 'static', 'Zig toolchain', 'zig build / zig test', 'zig test src/main.zig', ['zig', 'ziglang', 'زيغ'], ['systems-engineer', 'embedded-engineer']),
  L('assembly', 'Assembly (x86-64/ARM/RISC-V)', ['.asm', '.s', '.S'], ['imperative', 'register-level'], 'untyped', 'CPU ISA', 'nasm / gas / llvm-mc', 'nasm -f elf64 main.asm', ['assembly language', 'x86 assembly', 'arm assembly', 'risc-v assembly', 'nasm', 'أسمبلي', 'لغة التجميع'], ['systems-engineer', 'embedded-engineer', 'hardware-engineer', 'reverse-engineer']),
  L('solidity', 'Solidity', ['.sol'], ['contract-oriented', 'EVM'], 'static', 'EVM', 'solc / foundry / hardhat', 'forge test', ['solidity', 'smart contract', 'evm', 'سوليديتي', 'عقد ذكي'], ['blockchain-engineer']),
  L('verilog', 'Verilog / SystemVerilog', ['.v', '.sv'], ['hardware description', 'concurrent'], 'n/a (HDL)', 'simulation / FPGA', 'iverilog / verilator / yosys', 'iverilog -g2012 -o sim main.v && vvp sim', ['verilog', 'systemverilog', 'rtl', 'فيريلوج'], ['hardware-engineer']),
  L('vhdl', 'VHDL', ['.vhd', '.vhdl'], ['hardware description', 'strongly typed'], 'n/a (HDL)', 'simulation / FPGA', 'ghdl', 'ghdl -a main.vhd && ghdl -e main', ['vhdl', 'في اتش دي ال'], ['hardware-engineer']),
  L('perl', 'Perl 5', ['.pl', '.pm'], ['text-processing', 'dynamic'], 'dynamic', 'Perl runtime', 'perl -c / prove', 'perl -c main.pl && prove', ['perl', 'بيرل'], ['devops-engineer', 'legacy-engineer']),
  L('objectivec', 'Objective-C', ['.mm'], ['object-oriented', 'C superset'], 'static (weak)', 'Apple runtime', 'clang / Xcode', 'xcodebuild test', ['objective-c', 'objc', 'أوبجكتف سي'], ['mobile-engineer', 'desktop-engineer']),
  L('ada', 'Ada', ['.adb', '.ads'], ['imperative', 'strongly typed', 'safety-critical'], 'static', 'GNAT', 'gnatmake / gprbuild', 'gnatmake main.adb && ./main', ['ada language', 'gnat', 'لغة ada'], ['embedded-engineer', 'systems-engineer']),
  L('visualbasic', 'Visual Basic .NET', ['.vb'], ['event-driven', 'object-oriented'], 'static (option strict)', '.NET runtime', 'dotnet SDK', 'dotnet test', ['visual basic', 'vb.net', 'في بي'], ['legacy-engineer', 'desktop-engineer']),
];

export const FLEET_LANGUAGE_IDS: FleetLanguageId[] = FLEET_LANGUAGES.map((language) => language.id);

const LANGUAGE_BY_ID = new Map<string, FleetLanguage>(FLEET_LANGUAGES.map((language) => [language.id, language]));

const EXTENSION_INDEX = new Map<string, FleetLanguageId[]>();
for (const language of FLEET_LANGUAGES) {
  for (const extension of language.extensions) {
    const key = extension.toLowerCase();
    const list = EXTENSION_INDEX.get(key) || [];
    list.push(language.id);
    EXTENSION_INDEX.set(key, list);
  }
}

/** Maps all 18 existing studio ecosystems onto fleet languages. */
export const ECOSYSTEM_LANGUAGE_MAP: Record<EcosystemKey, FleetLanguageId> = {
  python: 'python',
  nodejs: 'javascript',
  typescript: 'typescript',
  go: 'go',
  rust: 'rust',
  cpp: 'cpp',
  c: 'c',
  csharp: 'csharp',
  java: 'java',
  php: 'php',
  ruby: 'ruby',
  bash: 'bash',
  powershell: 'powershell',
  pascal: 'pascal',
  fortran: 'fortran',
  cobol: 'cobol',
  lua: 'lua',
  flutter: 'dart',
};

export function getFleetLanguage(id: string): FleetLanguage | undefined {
  return LANGUAGE_BY_ID.get(String(id || '').toLowerCase());
}

export function languagesForFile(file: string): FleetLanguageId[] {
  const name = String(file || '').replace(/\\/g, '/');
  const base = name.slice(name.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return [];
  return EXTENSION_INDEX.get(base.slice(dot).toLowerCase()) || [];
}

/** Resolve an explicit language input (id, name or alias). */
export function resolveFleetLanguage(input: string): FleetLanguage | undefined {
  const raw = String(input || '').trim().toLowerCase();
  if (!raw) return undefined;
  const direct = LANGUAGE_BY_ID.get(raw);
  if (direct) return direct;
  return FLEET_LANGUAGES.find(
    (language) => language.name.toLowerCase() === raw || language.keywords.some((kw) => kw.toLowerCase() === raw),
  );
}

/* ------------------------------ algorithm families --------------------------- */

export interface AlgorithmFamily {
  id: string;
  nameAr: string;
  nameEn: string;
  algorithms: string[];
  timeComplexity: string;
  spaceComplexity: string;
  correctnessRule: string;
  verification: string[];
}

export const ALGORITHM_FAMILIES: AlgorithmFamily[] = [
  {
    id: 'sorting',
    nameAr: 'الترتيب',
    nameEn: 'Sorting',
    algorithms: ['merge sort', 'quicksort', 'heapsort', 'counting sort', 'radix sort'],
    timeComplexity: 'O(n log n) comparison; O(n) bounded-integer counting',
    spaceComplexity: 'O(n) auxiliary for merge; O(log n) in-place quicksort stack',
    correctnessRule: 'Output is a permutation of the input and is non-decreasing; stability stated explicitly when required.',
    verification: ['property test against a reference sort', 'empty/one/duplicate inputs', 'stability assertion when claimed'],
  },
  {
    id: 'searching',
    nameAr: 'البحث',
    nameEn: 'Searching',
    algorithms: ['binary search', 'lower/upper bound', 'exponential search', 'two-pointer scan'],
    timeComplexity: 'O(log n) for sorted binary search; O(n) for linear scan',
    spaceComplexity: 'O(1) iterative',
    correctnessRule: 'Loop invariants keep the answer inside [lo, hi]; overflow-safe mid = lo + (hi - lo) / 2.',
    verification: ['boundary indices (first, last, absent)', 'duplicate keys', 'invariant assertion per iteration'],
  },
  {
    id: 'graph-traversal',
    nameAr: 'اجتياز الرسوم البيانية',
    nameEn: 'Graph Traversal',
    algorithms: ['BFS', 'DFS', 'topological sort (Kahn / DFS)', 'connected components'],
    timeComplexity: 'O(V + E)',
    spaceComplexity: 'O(V) visited set plus frontier',
    correctnessRule: 'Each vertex is visited at most once; cycles are detected or explicitly excluded by contract.',
    verification: ['disconnected graphs', 'self-loops and cycles', 'empty graph and single vertex'],
  },
  {
    id: 'shortest-paths',
    nameAr: 'أقصر المسارات',
    nameEn: 'Shortest Paths',
    algorithms: ['Dijkstra', 'Bellman-Ford', 'A*', '0-1 BFS'],
    timeComplexity: 'Dijkstra O((V+E) log V); Bellman-Ford O(VE)',
    spaceComplexity: 'O(V) distance table plus priority queue',
    correctnessRule: 'Dijkstra requires non-negative weights; negative weights must be rejected or routed to Bellman-Ford.',
    verification: ['negative-edge rejection', 'unreachable target', 'brute-force comparison on small graphs'],
  },
  {
    id: 'minimum-spanning-tree',
    nameAr: 'الشجرة الممتدة الدنيا',
    nameEn: 'Minimum Spanning Tree',
    algorithms: ['Kruskal + union-find', 'Prim + binary heap'],
    timeComplexity: 'O(E log E) Kruskal; O(E log V) Prim with heap',
    spaceComplexity: 'O(V) disjoint-set forest',
    correctnessRule: 'Union-find uses path compression and union by rank; the cut property justifies each greedy pick.',
    verification: ['disconnected graph reports a forest', 'parallel edges', 'total weight cross-check'],
  },
  {
    id: 'dynamic-programming',
    nameAr: 'البرمجة الديناميكية',
    nameEn: 'Dynamic Programming',
    algorithms: ['memoized recursion', 'tabular DP', 'knapsack', 'edit distance', 'LCS'],
    timeComplexity: 'O(states × transitions), stated explicitly per state definition',
    spaceComplexity: 'O(states) or O(width) after rolling-array reduction',
    correctnessRule: 'State meaning, transition and base case are written before code; overlapping subproblems are proven by index domain.',
    verification: ['brute-force cross-check on tiny inputs', 'base cases at index 0/1', 'monotonic width reduction check'],
  },
  {
    id: 'greedy',
    nameAr: 'الخوارزميات الجشعة',
    nameEn: 'Greedy Algorithms',
    algorithms: ['interval scheduling', 'Huffman coding', 'fractional knapsack', 'activity selection'],
    timeComplexity: 'O(n log n) dominated by sorting',
    spaceComplexity: 'O(n) for sorted input / heap',
    correctnessRule: 'An exchange argument must justify the greedy choice; if it cannot be stated, use DP instead.',
    verification: ['brute-force optimality on random small inputs', 'tie-breaking determinism', 'non-greedy counterexample rejection'],
  },
  {
    id: 'backtracking',
    nameAr: 'التراجع',
    nameEn: 'Backtracking',
    algorithms: ['N-queens', 'sudoku solver', 'permutations', 'subset sum'],
    timeComplexity: 'O(b^d) worst case, pruned by invariants',
    spaceComplexity: 'O(d) recursion depth plus pruning state',
    correctnessRule: 'Partial assignments are checked incrementally; pruning never removes a valid completion.',
    verification: ['solution validity check', 'count compared to brute force for n <= 8', 'unsatisfiable instance terminates'],
  },
  {
    id: 'string-algorithms',
    nameAr: 'خوارزميات النصوص',
    nameEn: 'String Algorithms',
    algorithms: ['KMP', 'Z-algorithm', 'Rabin-Karp', 'suffix array', 'trie lookup'],
    timeComplexity: 'KMP O(n + m); suffix array O(n log n)',
    spaceComplexity: 'O(m) failure table for KMP',
    correctnessRule: 'Prefix-function invariants are maintained; Unicode input is normalized or treated as code points explicitly.',
    verification: ['random comparison against naive search', 'all-same and alternating patterns', 'empty pattern rejection'],
  },
  {
    id: 'computational-geometry',
    nameAr: 'الهندسة الحسابية',
    nameEn: 'Computational Geometry',
    algorithms: ['convex hull (Monotone Chain)', 'segment intersection', 'point in polygon', 'closest pair'],
    timeComplexity: 'O(n log n) hull and closest pair',
    spaceComplexity: 'O(n)',
    correctnessRule: 'Cross-product orientation is computed in a wide-enough type; collinear and duplicate points are handled explicitly.',
    verification: ['collinear point sets', 'duplicate points', 'orientation sign tests and tolerance bounds'],
  },
  {
    id: 'number-theory',
    nameAr: 'نظرية الأعداد',
    nameEn: 'Number Theory',
    algorithms: ['Euclid gcd', 'extended Euclid', 'modular exponentiation', 'sieve of Eratosthenes', 'Miller-Rabin'],
    timeComplexity: 'gcd O(log min(a,b)); modpow O(log e)',
    spaceComplexity: 'O(1) iterative; O(n) sieve',
    correctnessRule: 'Integer overflow is bounded explicitly; 0 and negative inputs have declared domains.',
    verification: ['big-integer boundary cases', 'zero/one/negative domain checks', 'modpow compared to built-in pow for small cases'],
  },
  {
    id: 'linear-programming',
    nameAr: 'البرمجة الخطية',
    nameEn: 'Linear Programming',
    algorithms: ['simplex', 'revised simplex', 'interior point', 'branch and bound for ILP'],
    timeComplexity: 'Exponential worst case for simplex; polynomial for interior point',
    spaceComplexity: 'O(m × n) tableau or factorization storage',
    correctnessRule: 'Objective, constraints and variable bounds are explicit; infeasible/unbounded dual certificates are reported.',
    verification: ['dual feasibility tolerance', 'brute-force on small 2D cases', 'infeasible and unbounded fixtures'],
  },
  {
    id: 'network-flow',
    nameAr: 'تدفق الشبكات',
    nameEn: 'Network Flow',
    algorithms: ['Edmonds-Karp', 'Dinic', 'min-cost max-flow'],
    timeComplexity: 'Edmonds-Karp O(VE²); Dinic O(V²E)',
    spaceComplexity: 'O(V + E) residual graph',
    correctnessRule: 'Residual capacities stay non-negative; conservation holds at every internal node; max-flow equals min-cut.',
    verification: ['cut capacity equals flow value', 'disconnected sink', 'zero-capacity edges'],
  },
  {
    id: 'randomized',
    nameAr: 'الخوارزميات العشوائية',
    nameEn: 'Randomized Algorithms',
    algorithms: ['reservoir sampling', 'Monte Carlo estimation', 'Las Vegas retry', 'Bloom filter'],
    timeComplexity: 'O(n) single pass; O(k) Bloom probe',
    spaceComplexity: 'O(k) samples or bitset',
    correctnessRule: 'Randomness is seeded explicitly; error probability or false-positive rate is stated and never hidden.',
    verification: ['fixed-seed reproducibility', 'statistical bound over repeated trials', 'zero-false-negative Bloom assertion'],
  },
  {
    id: 'streaming',
    nameAr: 'الخوارزميات التدفقية',
    nameEn: 'Streaming Algorithms',
    algorithms: ['HyperLogLog', 'Count-Min sketch', 'sliding-window aggregates', 'Misra-Gries heavy hitters'],
    timeComplexity: 'O(1) amortized update per item',
    spaceComplexity: 'O(k) sublinear sketch memory',
    correctnessRule: 'Error bounds are documented as functions of sketch width; single-pass memory limits are respected.',
    verification: ['error within documented bound', 'single-pass memory assertion', 'empty and skewed streams'],
  },
  {
    id: 'compression-coding',
    nameAr: 'الضغط والترميز',
    nameEn: 'Compression & Coding',
    algorithms: ['Huffman coding', 'LZ77 / LZ78', 'run-length encoding', 'base64 / varint'],
    timeComplexity: 'O(n log σ) Huffman; O(n) LZ-style passes',
    spaceComplexity: 'O(σ) code table',
    correctnessRule: 'Encoding is prefix-free when required; the compressed bitstream decodes to the exact input bytes.',
    verification: ['round-trip byte equality', 'prefix-free tree assertion', 'empty and single-symbol inputs'],
  },
  {
    id: 'concurrent-parallel',
    nameAr: 'التزامن والتوازي',
    nameEn: 'Concurrency & Parallelism',
    algorithms: ['work stealing', 'lock-free queue', 'actor mailbox', 'parallel reduction', 'read-copy-update'],
    timeComplexity: 'O(n / p) work divided across p workers, overhead stated',
    spaceComplexity: 'O(p) worker state plus queue buffers',
    correctnessRule: 'Every shared mutation has an ownership rule: mutex,atomic or message-passing; no data race is left unspecified.',
    verification: ['stress test with bounded iterations', 'race-detector run when available', 'deterministic reduction order where required'],
  },
];

/* -------------------------------- data structures --------------------------- */

export interface DataStructureSpec {
  id: string;
  nameAr: string;
  nameEn: string;
  operations: string[];
  complexity: string;
  invariants: string[];
  verification: string[];
}

export const DATA_STRUCTURES: DataStructureSpec[] = [
  {
    id: 'array',
    nameAr: 'المصفوفة',
    nameEn: 'Array',
    operations: ['index', 'slice', 'in-place partition'],
    complexity: 'O(1) index; O(n) insert/delete in the middle',
    invariants: ['length matches the logical element count', 'no sparse holes unless declared'],
    verification: ['empty and single-element cases', 'out-of-range rejection', 'aliasing check on copies'],
  },
  {
    id: 'linked-list',
    nameAr: 'القائمة المترابطة',
    nameEn: 'Linked List',
    operations: ['push_front', 'push_back', 'remove', 'reverse', 'detect cycle'],
    complexity: 'O(1) head insert; O(n) search; O(1) splice when node known',
    invariants: ['tail.next is null (or sentinel-linked) in acyclic lists', 'no shared nodes between independent lists'],
    verification: ['cycle detection via Floyd algorithm', 'empty and one-node cases', 'iteration never loops forever on valid input'],
  },
  {
    id: 'stack-queue',
    nameAr: 'المكدس والطابور',
    nameEn: 'Stack & Queue / Deque',
    operations: ['push', 'pop', 'peek', 'enqueue', 'dequeue', 'rotate'],
    complexity: 'O(1) amortized',
    invariants: ['LIFO for stack, FIFO for queue', 'underflow returns a typed error, never a sentinel'],
    verification: ['underflow and overflow behavior', 'interleaved push/pop sequences', 'two-stack queue transfer'],
  },
  {
    id: 'hash-map',
    nameAr: 'جدول التجزئة',
    nameEn: 'Hash Map / Set',
    operations: ['get', 'put', 'delete', 'resize', 'iterate'],
    complexity: 'O(1) average; O(n) worst case with adversarial collisions',
    invariants: ['load factor remains below the configured threshold', 'resize preserves every key exactly once'],
    verification: ['collision-heavy keys', 'deletion then reinsertion', 'iteration after resize'],
  },
  {
    id: 'heap',
    nameAr: 'الكومة (قائمة الأولوية)',
    nameEn: 'Heap / Priority Queue',
    operations: ['push', 'pop', 'peek', 'heapify', 'decrease-key'],
    complexity: 'O(log n) push/pop; O(n) heapify',
    invariants: ['parent priority outranks children for the declared comparator', 'array layout is complete and compact'],
    verification: ['pop order matches sorted reference', 'duplicate priorities', 'empty heap pop error'],
  },
  {
    id: 'balanced-bst',
    nameAr: 'شجرة البحث المتوازنة',
    nameEn: 'Balanced BST (AVL / Red-Black)',
    operations: ['insert', 'delete', 'search', 'range query', 'in-order walk'],
    complexity: 'O(log n) height-bounded operations',
    invariants: ['AVL balance factor in {-1,0,1} or red-black invariants hold after every rotation', 'in-order walk is sorted'],
    verification: ['adversarial sorted insertions', 'delete node with two children', 'height bound assertion'],
  },
  {
    id: 'trie',
    nameAr: 'شجرة البادئات',
    nameEn: 'Trie',
    operations: ['insert', 'search', 'starts_with', 'delete', 'prefix enumeration'],
    complexity: 'O(L) per operation where L is key length',
    invariants: ['terminal flag marks a complete key', 'every prefix path exists for every key'],
    verification: ['shared prefixes', 'delete then search', 'empty-string policy asserted'],
  },
  {
    id: 'union-find',
    nameAr: 'مجموعات الاقتران',
    nameEn: 'Union-Find (Disjoint Set)',
    operations: ['find', 'union', 'connected', 'component count'],
    complexity: 'O(α(n)) amortized with path compression + union by rank',
    invariants: ['roots point to themselves', 'rank is monotonic; parent chains end at an in-range root'],
    verification: ['union of already-connected nodes', 'component count after each union', 'path compression preserves roots'],
  },
  {
    id: 'segment-tree',
    nameAr: 'شجرة القطاعات / شجرة فينويك',
    nameEn: 'Segment Tree / Fenwick Tree',
    operations: ['point update', 'range query', 'prefix sum', 'range add'],
    complexity: 'O(log n) per operation; O(n) build',
    invariants: ['tree node values are exact aggregates of their covered ranges', 'Fenwick index bounds stay inside 1..n'],
    verification: ['range query cross-checked against prefix differences', 'all-update positions 1 and n', 'non-power-of-two sizes'],
  },
  {
    id: 'bloom-filter',
    nameAr: 'مرشح بلوم',
    nameEn: 'Bloom Filter',
    operations: ['add', 'may_contain', 'estimated false-positive rate'],
    complexity: 'O(k) per operation where k is hash count',
    invariants: ['zero false negatives', 'bit count is m = ceil(-n ln p / (ln 2)²) for declared n and p'],
    verification: ['inserted items always report present', 'measured false-positive rate under bound', 'empty filter contains nothing'],
  },
  {
    id: 'ring-buffer',
    nameAr: 'المخزن الحلقي',
    nameEn: 'Ring Buffer',
    operations: ['write', 'read', 'peek', 'overwrite-oldest mode'],
    complexity: 'O(1)',
    invariants: ['head/tail indices advance modulo capacity', 'size never exceeds capacity'],
    verification: ['wrap-around after many writes', 'capacity boundary', 'overflow policy asserted'],
  },
  {
    id: 'lru-cache',
    nameAr: 'ذاكرة LRU',
    nameEn: 'LRU Cache',
    operations: ['get', 'put', 'evict', 'resize'],
    complexity: 'O(1) with hash map + doubly linked list',
    invariants: ['recency order is updated on every get and put', 'capacity is never exceeded after eviction'],
    verification: ['eviction order fixture', 'update of existing key refreshes recency', 'capacity 1 edge case'],
  },
  {
    id: 'b-tree-lsm',
    nameAr: 'شجرة B / LSM',
    nameEn: 'B-Tree / LSM Tree',
    operations: ['insert', 'lookup', 'scan', 'range delete (tombstone)', 'compaction'],
    complexity: 'O(log_B n) B-tree; O(log n) LSM lookup with levels',
    invariants: ['node keys are sorted and bounded by the order B', 'tombstones suppress older values until compaction'],
    verification: ['node split/merge at boundary sizes', 'tombstone resurrection test', 'scan over multiple leaves'],
  },
  {
    id: 'kd-tree',
    nameAr: 'شجرة KD',
    nameEn: 'KD-Tree',
    operations: ['build', 'nearest neighbor', 'range search', 'insert'],
    complexity: 'O(log n) average nearest neighbor; O(n) worst case',
    invariants: ['each level splits on the declared axis', 'bounding boxes contain their points'],
    verification: ['brute-force nearest-neighbor cross-check', 'duplicate coordinates', '2D and 3D fixtures'],
  },
  {
    id: 'skip-list',
    nameAr: 'القائمة المتخطية',
    nameEn: 'Skip List',
    operations: ['search', 'insert', 'delete', 'range scan'],
    complexity: 'O(log n) expected per operation',
    invariants: ['forward pointers never skips a key of the same level', 'level distribution is bounded by the declared max height'],
    verification: ['sorted traversal matches reference set', 'max-height cap respected', 'delete head and tail'],
  },
  {
    id: 'suffix-structure',
    nameAr: 'بنية اللواحق',
    nameEn: 'Suffix Array / Automaton',
    operations: ['build', 'pattern search', 'longest repeated substring', 'LCP query'],
    complexity: 'O(n log n) build; O(m + occurrences) search',
    invariants: ['suffix ranks are lexicographic', 'LCP array satisfies lcp[i] <= lcp[i+1] + 1 when required'],
    verification: ['search compared to naive scan', 'repeated-character strings', 'pattern longer than the text'],
  },
];

/* --------------------------------- math domains ----------------------------- */

export interface MathDomainSpec {
  id: string;
  nameAr: string;
  nameEn: string;
  /** Governing relations the agent must state and respect. */
  equations: string[];
  methods: string[];
  guards: string[];
  verification: string[];
}

export const MATH_DOMAINS: MathDomainSpec[] = [
  {
    id: 'linear-algebra',
    nameAr: 'الجبر الخطي',
    nameEn: 'Linear Algebra',
    equations: ['A x = b', 'PA = LU', 'A = U Σ Vᵀ', 'κ(A) = ||A|| · ||A⁻¹||'],
    methods: ['Gaussian elimination with partial pivoting', 'LU / Cholesky', 'QR', 'Jacobi / power iteration'],
    guards: ['residual check ||Ax − b|| <= tol', 'condition-number warning for ill-conditioned systems', 'explicit shape checks'],
    verification: ['residual below tolerance', 'identity and zero matrix fixtures', 'singular matrix rejection'],
  },
  {
    id: 'calculus-analysis',
    nameAr: 'التفاضل والتحليل',
    nameEn: 'Calculus & Analysis',
    equations: ['f\'(x) = lim_{h→0} (f(x+h) − f(x)) / h', 'f(x) ≈ Σ f⁽ⁿ⁾(a)(x−a)ⁿ / n!'],
    methods: ['Taylor series', 'central finite differences', 'Newton-Raphson', 'bisection'],
    guards: ['step size h > 0', 'domain of f checked before evaluation', 'error estimate reported with the result'],
    verification: ['convergence order observed on a reference function', 'boundary and singular points', 'tolerance assertion'],
  },
  {
    id: 'ode-pde',
    nameAr: 'المعادلات التفاضلية',
    nameEn: 'ODE / PDE',
    equations: ['y\' = f(t, y), y(t₀) = y₀', 'k₁ = h f(t, y); k₂ = h f(t + h/2, y + k₁/2); k₃ = h f(t + h/2, y + k₂/2); k₄ = h f(t + h, y + k₃); y_{n+1} = y_n + (k₁ + 2k₂ + 2k₃ + k₄)/6', 'CFL: c Δt / Δx <= 1'],
    methods: ['RK4', 'Verlet', 'explicit/implicit Euler', 'finite differences (FDM)', 'Crank-Nicolson'],
    guards: ['CFL/stability condition enforced', 'step size h named and logged', 'conservation residual tracked numerically'],
    verification: ['analytic-solution comparison for a known case', 'step-halving convergence study', 'energy/mass residual within tolerance'],
  },
  {
    id: 'numerical-analysis',
    nameAr: 'التحليل العددي',
    nameEn: 'Numerical Analysis',
    equations: ['x_{n+1} = x_n − f(x_n)/f\'(x_n)', 'x_{n+1} = (a_n + b_n)/2, sign(f(a_n) f(x_{n+1})) selects the bracket', 'Simpson: (b−a)/6 · [f(a) + 4f((a+b)/2) + f(b)]'],
    methods: ['bisection', 'Newton', 'secant', 'Simpson / Gauss quadrature'],
    guards: ['tolerance > machine epsilon', 'iteration cap enforced', 'floating-point NaN/Infinity rejection'],
    verification: ['reference integral or root comparison', 'iteration cap reached returns explicit failure', 'NaN/Infinity input rejection'],
  },
  {
    id: 'probability-statistics',
    nameAr: 'الاحتمالات والإحصاء',
    nameEn: 'Probability & Statistics',
    equations: ['P(A|B) = P(B|A) · P(A) / P(B)', 'Var(X) = E[X²] − (E[X])²', 'CI: x̄ ± z · s / √n'],
    methods: ['maximum likelihood', 'bootstrap', 'hypothesis testing', 'Bayesian updating'],
    guards: ['sample size n reported with every metric', 'zero-variance and division-by-zero guards', 'seed fixed for resampling'],
    verification: ['seeded resampling reproducibility', 'hand-computed small fixture', 'confidence interval contains the known mean'],
  },
  {
    id: 'discrete-math',
    nameAr: 'الرياضيات المتقطعة',
    nameEn: 'Discrete Mathematics',
    equations: ['|A ∪ B| = |A| + |B| − |A ∩ B|', 'Σ_{k=0}^{n} C(n,k) = 2ⁿ', 'a_n = a_{n−1} + a_{n−2}'],
    methods: ['mathematical induction', 'recurrence solving', 'inclusion-exclusion', 'counting with generating functions'],
    guards: ['base case and inductive step written explicitly', 'modular bounds declared', 'off-by-one indices checked'],
    verification: ['small brute-force enumeration', 'base-case assertions', 'closed-form vs recurrence equality for n <= 20'],
  },
  {
    id: 'optimization',
    nameAr: 'التحسين',
    nameEn: 'Optimization',
    equations: ['x_{k+1} = x_k − α ∇f(x_k)', 'KKT: ∇f(x*) + Σ λ_i ∇g_i(x*) = 0, λ_i >= 0'],
    methods: ['gradient descent', 'coordinate descent', 'Lagrange multipliers', 'LP / ILP'],
    guards: ['step size/learning rate bounded', 'convergence test on gradient norm', 'convexity assumption stated or removed'],
    verification: ['objective decreases monotonically for convex fixtures', 'KKT check for equality-constrained small case', 'divergence detection'],
  },
  {
    id: 'signal-processing',
    nameAr: 'معالجة الإشارات',
    nameEn: 'Signal Processing',
    equations: ['X[k] = Σ_{n=0}^{N−1} x[n] e^{−i 2π k n / N}', 'Nyquist: f_s >= 2 · f_max', '(x * h)[n] = Σ_k x[k] h[n−k]'],
    methods: ['DFT / FFT', 'FIR / IIR filtering', 'windowing (Hann/Hamming)', 'convolution'],
    guards: ['sample rate stated', 'Nyquist condition checked', 'energy/frequency bin normalization documented'],
    verification: ['Parseval/energy check', 'known sinusoid bin peak', 'impulse response round-trip'],
  },
  {
    id: 'information-theory',
    nameAr: 'نظرية المعلومات',
    nameEn: 'Information Theory',
    equations: ['H(X) = −Σ p(x) log₂ p(x)', 'I(X;Y) = H(X) − H(X|Y)', 'C = B log₂(1 + S/N)'],
    methods: ['Shannon entropy', 'KL divergence', 'mutual information', 'Huffman coding'],
    guards: ['articulation: log₂(0) = 0 by convention with p=0 skipped', 'probability normalization check', 'base-2 units stated'],
    verification: ['uniform distribution equals log₂ n bits', 'normalization rejection', 'KL >= 0 assertion'],
  },
  {
    id: 'cryptography-math',
    nameAr: 'رياضيات التشفير',
    nameEn: 'Cryptography Mathematics',
    equations: ['a^φ(n) ≡ 1 (mod n) for gcd(a,n)=1', 'RSA: c = m^e mod n; m = c^d mod n', 'H(X) uniqueness: SHA-256 outputs 256 bits'],
    methods: ['modular exponentiation', 'Euler totient', 'CSPRNG via crypto.randomBytes', 'constant-time comparison'],
    guards: ['never hand-roll production ciphers', 'nonces/tokens generated from CSPRNG', 'constant-time comparison for secrets', 'no hardcoded keys'],
    verification: ['round-trip on test fixtures only', 'constant-time comparison test', 'secret scan returns zero findings'],
  },
  {
    id: 'geometry-trigonometry',
    nameAr: 'الهندسة وحساب المثلثات',
    nameEn: 'Geometry & Trigonometry',
    equations: ['||u − v||² = Σ (u_i − v_i)²', 'u · v = ||u|| ||v|| cos θ', 'R(θ) = [[cos θ, −sin θ], [sin θ, cos θ]]'],
    methods: ['dot/cross product', 'rotation matrices', 'quaternions', 'coordinate transforms'],
    guards: ['degrees vs radians declared', 'degenerate vectors guarded', 'epsilon tolerance for orthogonality'],
    verification: ['orthogonality and unit-length assertions', 'rotation composition equals angle sum', 'reflection invariance'],
  },
  {
    id: 'graph-theory',
    nameAr: 'نظرية الرسوم البيانية',
    nameEn: 'Graph Theory',
    equations: ['Σ_{v∈V} deg(v) = 2|E|', 'max-flow = min-cut', 'Euler: |E| = |V| − 1 for a spanning tree'],
    methods: ['BFS/DFS', 'topological order', 'max-flow min-cut', 'chromatic bounds'],
    guards: ['directed vs undirected adjacency declared', 'self-loop and multi-edge policy stated', 'disconnected components handled'],
    verification: ['handshake lemma assertion', 'cycle/forest property tests', 'random small graph cross-check'],
  },
  {
    id: 'control-theory',
    nameAr: 'نظرية التحكم',
    nameEn: 'Control Theory',
    equations: ['u(t) = K_p e(t) + K_i ∫ e dt + K_d de/dt', 'state space: x\' = A x + B u, y = C x + D u', 'Kalman: K = P Hᵀ (H P Hᵀ + R)⁻¹'],
    methods: ['PID tuning', 'state-space design', 'Kalman filter', 'Lyapunov stability check'],
    guards: ['sample time stated', 'integral anti-windup present', 'stability eigenvalues checked', 'actuator saturation bounds enforced'],
    verification: ['step-response overshoot/settling measured', 'closed-loop eigenvalues inside unit circle/left half-plane', 'saturation and sensor-noise fixtures'],
  },
  {
    id: 'symbolic-logic',
    nameAr: 'المنطق الرمزي',
    nameEn: 'Symbolic Logic',
    equations: ['¬(p ∧ q) ≡ ¬p ∨ ¬q', 'p → q ≡ ¬p ∨ q', 'Σ ⊢ φ implies Σ ⊨ φ (soundness)'],
    methods: ['truth tables', 'resolution', 'DPLL/CDCL', 'natural deduction'],
    guards: ['free variables and quantifier scope declared', 'tautology checks decidable for finite models', 'soundness vs completeness distinction stated'],
    verification: ['truth-table equivalence on small formulas', 'unsatisfiable and tautology fixtures', 'parser round-trip'],
  },
  {
    id: 'financial-math',
    nameAr: 'الرياضيات المالية',
    nameEn: 'Financial Mathematics',
    equations: ['A = P (1 + r/n)^{nt}', 'NPV = Σ CF_t / (1 + r)^t − C₀', 'annuity: PMT = P · r / (1 − (1 + r)^{−n})'],
    methods: ['compound interest', 'NPV/IRR', 'amortization schedule', 'depreciation'],
    guards: ['rate expressed as a decimal per period', 'rounding at the line-item boundary with documented policy', 'negative/zero rate handled explicitly'],
    verification: ['closed-form vs iterative schedule', 'zero-rate edge case', 'sum of principal repayments equals loan amount'],
  },
];

/* --------------------------------- data formats ----------------------------- */

export interface DataFormatSpec {
  id: string;
  name: string;
  extensions: string[];
  schemaRule: string;
  validator: string;
  owners: FleetAgentId[];
}

export const DATA_FORMATS: DataFormatSpec[] = [
  { id: 'json', name: 'JSON', extensions: ['.json'], schemaRule: 'RFC 8259 strict; no comments or trailing commas.', validator: 'JSON.parse + schema validator', owners: ['backend-engineer', 'frontend-engineer', 'data-engineer'] },
  { id: 'yaml', name: 'YAML', extensions: ['.yml', '.yaml'], schemaRule: 'Declared subset only; avoid implicit typing traps and duplicate keys.', validator: 'YAML parser + key uniqueness check', owners: ['devops-engineer', 'backend-engineer'] },
  { id: 'toml', name: 'TOML', extensions: ['.toml'], schemaRule: 'Keys unique per table; dates and arrays typed explicitly.', validator: 'TOML parser + schema check', owners: ['devops-engineer', 'systems-engineer'] },
  { id: 'csv', name: 'CSV', extensions: ['.csv'], schemaRule: 'Header row required; consistent column count; quoting per RFC 4180.', validator: 'row/column count and type checks', owners: ['data-engineer', 'database-engineer'] },
  { id: 'xml', name: 'XML', extensions: ['.xml'], schemaRule: 'Well-formed document; entity expansion disabled to prevent XXE.', validator: 'safe parser (no external entities)', owners: ['backend-engineer', 'legacy-engineer'] },
  { id: 'protobuf', name: 'Protocol Buffers', extensions: ['.proto'], schemaRule: 'Field numbers never reused; reserved ranges respected.', validator: 'descriptor validation + wire round-trip', owners: ['backend-engineer', 'network-engineer'] },
  { id: 'parquet', name: 'Parquet', extensions: ['.parquet'], schemaRule: 'Typed columnar schema; partition keys documented.', validator: 'schema and row-count verification', owners: ['data-engineer'] },
  { id: 'sqlite', name: 'SQLite Database', extensions: ['.db', '.sqlite'], schemaRule: 'WAL journal mode; foreign keys enforced; forward-only migrations.', validator: 'PRAGMA integrity_check + schema tests', owners: ['database-engineer', 'data-engineer'] },
];

/* ----------------------------------- helpers -------------------------------- */

const ALGORITHM_BY_ID = new Map(ALGORITHM_FAMILIES.map((item) => [item.id, item]));
const DATA_STRUCTURE_BY_ID = new Map(DATA_STRUCTURES.map((item) => [item.id, item]));
const MATH_BY_ID = new Map(MATH_DOMAINS.map((item) => [item.id, item]));
const DATA_FORMAT_BY_ID = new Map(DATA_FORMATS.map((item) => [item.id, item]));

export function getAlgorithmFamily(id: string): AlgorithmFamily | undefined {
  return ALGORITHM_BY_ID.get(String(id || '').toLowerCase());
}

export function getDataStructure(id: string): DataStructureSpec | undefined {
  return DATA_STRUCTURE_BY_ID.get(String(id || '').toLowerCase());
}

export function getMathDomain(id: string): MathDomainSpec | undefined {
  return MATH_BY_ID.get(String(id || '').toLowerCase());
}

export function getDataFormat(id: string): DataFormatSpec | undefined {
  return DATA_FORMAT_BY_ID.get(String(id || '').toLowerCase());
}

export function getFleetMatrixStats(): {
  languageCount: number;
  algorithmFamilyCount: number;
  dataStructureCount: number;
  mathDomainCount: number;
  dataFormatCount: number;
} {
  return {
    languageCount: FLEET_LANGUAGES.length,
    algorithmFamilyCount: ALGORITHM_FAMILIES.length,
    dataStructureCount: DATA_STRUCTURES.length,
    mathDomainCount: MATH_DOMAINS.length,
    dataFormatCount: DATA_FORMATS.length,
  };
}
