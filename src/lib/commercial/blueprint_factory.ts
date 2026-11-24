/**
 * Commercial starter-kit factory (v6 Part 1).
 *
 * Materializes eight complete, runnable starter kits with real source files,
 * manifests and self-tests. Every target path is canonicalized and confined to
 * an explicit workspace root; system roots, drive-relative paths, UNC shares,
 * traversal segments and symlink escapes are rejected before any write.
 *
 * This module never spawns a process and never calls a cloud model.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  BLUEPRINT_SOURCES,
  type BlueprintId,
  type BlueprintSourceContext,
} from './blueprint_sources';
import { runFastFailSyntaxGate, type SyntaxGateResult } from '../runtime/fast_cache';
import { isSafeRelativePath } from '../security';
import type { EcosystemKey } from '../types';

export type { BlueprintId } from './blueprint_sources';

export class CommercialSecurityError extends Error {
  readonly code:
    | 'UNKNOWN_BLUEPRINT'
    | 'UNSAFE_PATH'
    | 'PATH_ESCAPE'
    | 'TARGET_NOT_DIRECTORY'
    | 'TARGET_NOT_EMPTY'
    | 'INVALID_TEMPLATE'
    | 'SYNTAX_GATE_FAILED';

  constructor(code: CommercialSecurityError['code'], message: string) {
    super(message);
    this.name = 'CommercialSecurityError';
    this.code = code;
  }
}

export interface CommercialBlueprint {
  id: BlueprintId;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  language: string;
  ecosystem: EcosystemKey;
  entryFile: string;
  testCommand: string;
  tags: string[];
  /** 1..5; feeds the deterministic proposal estimator. */
  complexity: number;
  fileCount: number;
  includesHardware: boolean;
  includesUi: boolean;
}

const CATALOG: Array<Omit<CommercialBlueprint, 'fileCount'>> = [
  {
    id: 'web-saas-rbac',
    titleAr: 'منصة SaaS متعددة المستأجرين بلوحة إدارة',
    titleEn: 'Multi-Tenant Web SaaS & Admin Dashboard',
    descriptionAr: 'مصادقة وقاعدة SQLite وصلاحيات RBAC وسجل اشتراكات وواجهة متجاوبة.',
    descriptionEn: 'SQLite auth, RBAC roles, subscription ledger, REST API and responsive UI.',
    language: 'TypeScript / Node.js 24 / SQLite WAL',
    ecosystem: 'typescript',
    entryFile: 'src/server.ts',
    testCommand: 'node --import tsx --test test_web_saas_rbac.ts',
    tags: ['saas', 'rbac', 'billing', 'dashboard', 'typescript'],
    complexity: 3,
    includesHardware: false,
    includesUi: true,
  },
  {
    id: 'desktop-pos-repair-suite',
    titleAr: 'نظام نقطة البيع وإدارة الصيانة للمحلات',
    titleEn: 'Desktop Shop, Inventory & Maintenance Management',
    descriptionAr: 'عملاء وأجهزة وقطع غيار وتذاكر صيانة وفواتير قابلة للطباعة وضمان.',
    descriptionEn: 'Customer devices, spare-parts stock, repair tickets, printable invoices and warranty.',
    language: 'Python 3 stdlib / SQLite / Tkinter',
    ecosystem: 'python',
    entryFile: 'desktop_app.py',
    testCommand: 'python3 -m unittest discover -v',
    tags: ['pos', 'inventory', 'repair', 'invoicing', 'python'],
    complexity: 3,
    includesHardware: false,
    includesUi: true,
  },
  {
    id: 'hardware-serial-protocol-lab',
    titleAr: 'مختبر تشخيص وقياس المنافذ والتسلسل',
    titleEn: 'Hardware / Serial / USB Diagnostic & Telemetry Workbench',
    descriptionAr: 'محلل إطارات ثنائية بـ C++17 ومتحقق CRC-16 ومسجّل قياسات ومحلل بروتوكول.',
    descriptionEn: 'C++17 binary frame parser, CRC-16 verifier, live sensor logger and protocol analyzer.',
    language: 'Python 3 + C++17',
    ecosystem: 'python',
    entryFile: 'analyzer_cli.py',
    testCommand: 'python3 -m unittest discover -v',
    tags: ['hardware', 'serial', 'usb', 'telemetry', 'crc'],
    complexity: 4,
    includesHardware: true,
    includesUi: false,
  },
  {
    id: 'embedded-mcu-firmware',
    titleAr: 'برنامج ثابت وحد تحكم طرفي',
    titleEn: 'Embedded Firmware & Edge Controller',
    descriptionAr: 'تجريد عتاد ومخزن حلقي وآلة حالة ومراقب زمني ومشغّل اختبارات مضيف.',
    descriptionEn: 'HAL abstraction, deterministic ring buffer, state machine, watchdog and host test runner.',
    language: 'C17 / C++17 / CMake',
    ecosystem: 'c',
    entryFile: 'firmware/main.c',
    testCommand: 'cc -O2 -std=c17 -Wall main.c -o host_selftest && ./host_selftest',
    tags: ['firmware', 'mcu', 'hal', 'cmake', 'watchdog'],
    complexity: 5,
    includesHardware: true,
    includesUi: false,
  },
  {
    id: 'cybersec-audit-toolkit',
    titleAr: 'مجموعة تدقيق دفاعي وتحليل ثنائي',
    titleEn: 'Defensive Security, Port/Banner & File Integrity Auditor',
    descriptionAr: 'ماسح إنتروبيا شانون وتحقق خط أساس تجزئة وقواعد تلوث وتقرير JSON/HTML.',
    descriptionEn: 'Shannon entropy scanner, hash baseline verifier, static taint rules and JSON/HTML report.',
    language: 'Python 3 + C++17',
    ecosystem: 'python',
    entryFile: 'audit_report.py',
    testCommand: 'python3 -m unittest discover -v',
    tags: ['security', 'audit', 'entropy', 'integrity', 'taint'],
    complexity: 4,
    includesHardware: false,
    includesUi: false,
  },
  {
    id: 'local-ai-automation-agent',
    titleAr: 'محرك أتمتة ذكاء اصطناعي محلي',
    titleEn: 'Local AI & Business Workflow Automation Engine',
    descriptionAr: 'عامل Python وطابور مهام SQLite دائم وعميل Ollama محلي ومحقق مخطط حتمي.',
    descriptionEn: 'Python worker, persistent SQLite job queue, local Ollama client and deterministic schema validator.',
    language: 'Python 3 stdlib / SQLite / local Ollama',
    ecosystem: 'python',
    entryFile: 'worker.py',
    testCommand: 'python3 -m unittest discover -v',
    tags: ['ai', 'agent', 'workflow', 'ollama', 'queue'],
    complexity: 4,
    includesHardware: false,
    includesUi: false,
  },
  {
    id: 'ecommerce-inventory-sync',
    titleAr: 'محرك مزامنة الطلبات والمخزون متعدد القنوات',
    titleEn: 'E-Commerce & Multi-Channel Order/Stock Engine',
    descriptionAr: 'مزامنة SKU وويب هوكس وتنبيهات إعادة الطلب وتحليل هامش الربح.',
    descriptionEn: 'SKU stock synchronization, webhook processor, reorder alerts and net-margin analytics.',
    language: 'TypeScript / Node.js 24 / SQLite WAL',
    ecosystem: 'typescript',
    entryFile: 'src/api.ts',
    testCommand: 'node --import tsx --test test_ecommerce_sync.ts',
    tags: ['ecommerce', 'inventory', 'webhooks', 'analytics', 'typescript'],
    complexity: 3,
    includesHardware: false,
    includesUi: false,
  },
  {
    id: 'mobile-offline-sync-backend',
    titleAr: 'خلفية تطبيق جوال مع مزامنة دون اتصال',
    titleEn: 'Mobile App Backend & Offline-First Sync Engine',
    descriptionAr: 'مصادقة رموز ودelta-sync لحل التعارض وخنق الطلبات ومواصفة OpenAPI.',
    descriptionEn: 'Token auth, delta-sync conflict resolver, rate limiter and OpenAPI JSON spec.',
    language: 'TypeScript / Node.js 24 / SQLite WAL',
    ecosystem: 'typescript',
    entryFile: 'src/server.ts',
    testCommand: 'node --import tsx --test test_mobile_sync.ts',
    tags: ['mobile', 'offline', 'sync', 'auth', 'openapi'],
    complexity: 4,
    includesHardware: false,
    includesUi: false,
  },
];

function fileCountOf(id: BlueprintId): number {
  // Source files + the generated manifest.json; no recursion into the catalog.
  return Object.keys(BLUEPRINT_SOURCES[id]({ projectName: id, clientName: 'probe' })).length + 1;
}

export function listCommercialBlueprints(): CommercialBlueprint[] {
  return CATALOG.map((item) => ({ ...item, tags: [...item.tags], fileCount: fileCountOf(item.id) }));
}

export function getCommercialBlueprint(blueprintId: string): CommercialBlueprint {
  const found = CATALOG.find((item) => item.id === blueprintId);
  if (!found) {
    throw new CommercialSecurityError('UNKNOWN_BLUEPRINT', `unknown blueprint: ${blueprintId}`);
  }
  return { ...found, tags: [...found.tags], fileCount: fileCountOf(found.id) };
}

export const COMMERCIAL_BLUEPRINT_IDS: BlueprintId[] = CATALOG.map((item) => item.id);

/* --------------------------- canonical path guards -------------------------- */

const FORBIDDEN_SEGMENTS = new Set([
  'windows', 'winnt', 'system', 'system32', 'systemapps', 'program files',
  'program files (x86)', 'programdata', 'system volume information',
  '$recycle.bin', 'etc', 'usr', 'bin', 'sbin', 'boot', 'dev', 'proc',
  'sys', 'var', 'root', 'lib', 'lib64',
]);

const SENSITIVE_ENV_TOKENS = ['API_KEY', 'TOKEN', 'SECRET', 'PASSWORD', 'CREDENTIAL', 'AUTH'];

export interface SafeTargetOptions {
  allowedRoots?: string[];
}

/** Workspace roots owned by this studio plus the OS temp root used by tests. */
export function defaultCommercialWorkspaceRoots(): string[] {
  return [
    path.join(process.cwd(), 'data', 'workspaces'),
    path.join(process.cwd(), 'projects'),
    path.resolve(os.tmpdir()),
  ];
}

function normalizedSegments(value: string): string[] {
  return value
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment.length > 0 && segment !== '.');
}

function rejectSystemRoots(normalized: string, segments: string[]): void {
  if (normalized.startsWith('//')) {
    throw new CommercialSecurityError('UNSAFE_PATH', 'UNC network shares are forbidden');
  }
  // A drive letter followed by a separator is a legitimate absolute Windows
  // path (e.g. C:\Temp). A bare "C:relative" is drive-relative and forbidden.
  if (/^[a-zA-Z]:(?![\/\\])/.test(normalized)) {
    throw new CommercialSecurityError('UNSAFE_PATH', 'drive-relative paths are forbidden');
  }
  for (const segment of segments) {
    if (segment === '..') {
      throw new CommercialSecurityError('UNSAFE_PATH', 'parent traversal (..) is forbidden');
    }
    if (/^[a-zA-Z]:$/.test(segment) && segment !== segments[0]) {
      throw new CommercialSecurityError('UNSAFE_PATH', 'drive-qualified segments are forbidden');
    }
    const lower = segment.toLowerCase().trim();
    if (FORBIDDEN_SEGMENTS.has(lower)) {
      throw new CommercialSecurityError('UNSAFE_PATH', `OS system root segment is forbidden: ${segment}`);
    }
  }
}

function assertNoSymlink(target: string): void {
  let current = path.resolve(target);
  for (;;) {
    try {
      if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) {
        throw new CommercialSecurityError('PATH_ESCAPE', `symlink is forbidden in target path: ${current}`);
      }
    } catch (err) {
      if (err instanceof CommercialSecurityError) throw err;
      // Unreadable ancestors are handled by containment checks below.
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
}

function canonicalize(target: string): string {
  let ancestor = path.resolve(target);
  const tail: string[] = [];
  while (!fs.existsSync(ancestor)) {
    const parent = path.dirname(ancestor);
    if (parent === ancestor) break;
    tail.unshift(path.basename(ancestor));
    ancestor = parent;
  }
  assertNoSymlink(ancestor);
  if (!fs.existsSync(ancestor)) return path.resolve(target);
  return path.resolve(fs.realpathSync(ancestor), ...tail);
}

function isWithin(child: string, root: string): boolean {
  const rel = path.relative(root, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Canonical, symlink-aware target guard. Returns the canonical absolute path.
 * Throws CommercialSecurityError with an explicit code on the first violation.
 */
export function assertSafeCommercialTarget(targetDir: string, options: SafeTargetOptions = {}): string {
  const original = String(targetDir || '').trim();
  if (!original || original.includes('\0')) {
    throw new CommercialSecurityError('UNSAFE_PATH', 'targetDir must be a non-empty path');
  }
  const normalized = original.replace(/\\/g, '/');
  rejectSystemRoots(normalized, normalizedSegments(normalized));

  const lexical = path.resolve(original);
  const roots = options.allowedRoots && options.allowedRoots.length > 0
    ? options.allowedRoots
    : defaultCommercialWorkspaceRoots();
  if (roots.length === 0) {
    throw new CommercialSecurityError('UNSAFE_PATH', 'at least one allowed root is required');
  }
  const lexicalRoots = roots.map((root) => path.resolve(String(root || '')));
  assertNoSymlink(lexical);

  let canonical = '';
  try {
    canonical = canonicalize(lexical);
  } catch (err) {
    if (err instanceof CommercialSecurityError) throw err;
    throw new CommercialSecurityError('UNSAFE_PATH', `cannot canonicalize target: ${String(err)}`);
  }

  const lexicalOk = lexicalRoots.some((root) => isWithin(lexical, root));
  const canonicalOk = lexicalRoots.some((root) => {
    try {
      return isWithin(canonical, canonicalize(root));
    } catch {
      return false;
    }
  });
  if (!lexicalOk || !canonicalOk) {
    throw new CommercialSecurityError('PATH_ESCAPE', 'targetDir escapes all allowed workspace roots');
  }
  if (fs.existsSync(canonical) && !fs.statSync(canonical).isDirectory()) {
    throw new CommercialSecurityError('TARGET_NOT_DIRECTORY', 'targetDir exists and is not a directory');
  }
  return canonical;
}

/** Removes every credential-shaped variable before any child process is spawned. */
export function sanitizeCommercialChildEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const safe: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) continue;
    const upper = key.toUpperCase();
    if (SENSITIVE_ENV_TOKENS.some((token) => upper.includes(token))) continue;
    safe[key] = value;
  }
  return safe;
}

/* ------------------------------ materialization ----------------------------- */

function safeText(value: unknown, fallback: string, maxLength: number): string {
  const text = String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maxLength);
  return text || fallback;
}

function renderTemplate(content: string, ctx: BlueprintSourceContext & { year: string }): string {
  const slug = ctx.projectName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'omega-project';
  return content
    .replace(/\{\{BT\}\}/g, '`')
    .replace(/\{\{(PROJECT_NAME|CLIENT_NAME|PROJECT_SLUG|YEAR)\}\}/g, (_match, key: string) => {
      if (key === 'PROJECT_NAME') return ctx.projectName;
      if (key === 'CLIENT_NAME') return ctx.clientName;
      if (key === 'PROJECT_SLUG') return slug;
      return ctx.year;
    });
}

export interface MaterializeBlueprintInput {
  blueprintId: string;
  targetDir: string;
  projectName?: string;
  clientName?: string;
  allowedRoots?: string[];
  overwrite?: boolean;
}

export interface BlueprintManifest {
  schema: 'genesis-omega/commercial-blueprint/v1';
  blueprintId: BlueprintId;
  titleAr: string;
  titleEn: string;
  projectName: string;
  clientName: string;
  language: string;
  ecosystem: EcosystemKey;
  entryFile: string;
  testCommand: string;
  tags: string[];
  files: string[];
  hashes: Record<string, string>;
  generatedAt: string;
}

export interface BlueprintMaterialization {
  blueprintId: BlueprintId;
  projectName: string;
  clientName: string;
  targetDir: string;
  files: string[];
  manifest: BlueprintManifest;
  syntaxGate: SyntaxGateResult;
  byteCount: number;
  createdAt: string;
}

/** Builds the full file map (including manifest) without touching the disk. */
export function buildBlueprintFileMap(
  blueprintId: string,
  ctx: BlueprintSourceContext & { year?: string; generatedAt?: string },
): Record<string, string> {
  const blueprint = getCommercialBlueprint(blueprintId);
  const safeCtx: BlueprintSourceContext & { year: string } = {
    projectName: safeText(ctx.projectName, blueprint.titleEn, 120),
    clientName: safeText(ctx.clientName, 'GENESIS-OMEGA Client', 120),
    year: String(ctx.year || new Date().getUTCFullYear()),
  };
  const rendered: Record<string, string> = {};
  for (const [relativePath, content] of Object.entries(BLUEPRINT_SOURCES[blueprint.id](safeCtx))) {
    const safe = isSafeRelativePath(relativePath);
    if (!safe) {
      throw new CommercialSecurityError('INVALID_TEMPLATE', `unsafe template path: ${relativePath}`);
    }
    const text = renderTemplate(content, safeCtx).replace(/\r\n/g, '\n');
    if (!text.trim() || /TODO|FIXME|XXX:/.test(text) || text.includes('\0')) {
      throw new CommercialSecurityError('INVALID_TEMPLATE', `empty/stub template content: ${safe}`);
    }
    if (Buffer.byteLength(text, 'utf8') > 200_000) {
      throw new CommercialSecurityError('INVALID_TEMPLATE', `template too large: ${safe}`);
    }
    rendered[safe] = text.endsWith('\n') ? text : `${text}\n`;
  }

  const hashes: Record<string, string> = {};
  for (const name of Object.keys(rendered).sort()) {
    hashes[name] = crypto.createHash('sha256').update(rendered[name], 'utf8').digest('hex');
  }
  const manifest: BlueprintManifest = {
    schema: 'genesis-omega/commercial-blueprint/v1',
    blueprintId: blueprint.id,
    titleAr: blueprint.titleAr,
    titleEn: blueprint.titleEn,
    projectName: safeCtx.projectName,
    clientName: safeCtx.clientName,
    language: blueprint.language,
    ecosystem: blueprint.ecosystem,
    entryFile: blueprint.entryFile,
    testCommand: blueprint.testCommand,
    tags: [...blueprint.tags],
    files: Object.keys(rendered).sort(),
    hashes,
    generatedAt: ctx.generatedAt || new Date().toISOString(),
  };
  rendered['manifest.json'] = `${JSON.stringify(manifest, null, 2)}\n`;
  return rendered;
}

/** Materializes a complete starter kit inside a confined workspace root. */
export function materializeBlueprint(input: MaterializeBlueprintInput): BlueprintMaterialization {
  const blueprint = getCommercialBlueprint(input.blueprintId);
  const targetDir = assertSafeCommercialTarget(input.targetDir, { allowedRoots: input.allowedRoots });
  if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });

  const existing = fs.readdirSync(targetDir);
  if (existing.length > 0 && input.overwrite !== true) {
    throw new CommercialSecurityError('TARGET_NOT_EMPTY', `targetDir is not empty: ${targetDir}`);
  }

  const projectName = safeText(input.projectName, blueprint.titleEn, 120);
  const clientName = safeText(input.clientName, 'GENESIS-OMEGA Client', 120);
  const files = buildBlueprintFileMap(blueprint.id, { projectName, clientName });

  const syntaxGate = runFastFailSyntaxGate(files);
  if (!syntaxGate.ok) {
    throw new CommercialSecurityError(
      'SYNTAX_GATE_FAILED',
      syntaxGate.failures.slice(0, 4).map((item) => `${item.file}: ${item.message}`).join(' | '),
    );
  }

  const root = path.resolve(targetDir);
  const written: string[] = [];
  let byteCount = 0;
  for (const relativePath of Object.keys(files).sort()) {
    const safe = isSafeRelativePath(relativePath);
    if (!safe) throw new CommercialSecurityError('UNSAFE_PATH', `unsafe file path: ${relativePath}`);
    const destination = path.resolve(root, ...safe.split('/'));
    if (destination !== root && !destination.startsWith(root + path.sep)) {
      throw new CommercialSecurityError('UNSAFE_PATH', `file escaped workspace: ${relativePath}`);
    }
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    const content = files[relativePath];
    fs.writeFileSync(destination, content, 'utf8');
    written.push(safe);
    byteCount += Buffer.byteLength(content, 'utf8');
  }

  const manifest = JSON.parse(files['manifest.json']) as BlueprintManifest;
  return {
    blueprintId: blueprint.id,
    projectName,
    clientName,
    targetDir: root,
    files: written,
    manifest,
    syntaxGate,
    byteCount,
    createdAt: new Date().toISOString(),
  };
}
