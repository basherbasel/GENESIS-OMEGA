/**
 * Deterministic technical & commercial proposal engine (v6 Part 1).
 *
 * Analyzes the brief with explicit keyword evidence, sizes engineering effort
 * from the chosen starter kit, applies a transparent risk buffer and urgency
 * multiplier, then emits a bilingual (ar + en) Markdown proposal plus a
 * structured JSON object. No inference and no network access is involved: the
 * same inputs always produce the same estimate, milestones and identifiers.
 */

import crypto from 'node:crypto';

import { getCommercialBlueprint } from './blueprint_factory';
import { COMMERCIAL_PHASE_LABELS } from './decomposer';

export type CommercialCurrency = 'EGP' | 'USD' | 'SAR';
export type CommercialUrgency = 'standard' | 'accelerated' | 'critical';

export const COMMERCIAL_CURRENCIES: CommercialCurrency[] = ['EGP', 'USD', 'SAR'];
export const COMMERCIAL_URGENCIES: CommercialUrgency[] = ['standard', 'accelerated', 'critical'];

export const URGENCY_MULTIPLIERS: Record<CommercialUrgency, number> = {
  standard: 1,
  accelerated: 1.2,
  critical: 1.45,
};

const HOURLY_RATES: Record<CommercialCurrency, number> = {
  EGP: 900,
  USD: 30,
  SAR: 115,
};

const CURRENCY_NAMES: Record<CommercialCurrency, { ar: string; en: string }> = {
  EGP: { ar: 'جنيه مصري', en: 'Egyptian Pound' },
  USD: { ar: 'دولار أمريكي', en: 'US Dollar' },
  SAR: { ar: 'ريال سعودي', en: 'Saudi Riyal' },
};

export class CommercialProposalError extends Error {
  readonly code: 'INVALID_INPUT' | 'UNKNOWN_BLUEPRINT';
  constructor(code: CommercialProposalError['code'], message: string) {
    super(message);
    this.name = 'CommercialProposalError';
    this.code = code;
  }
}

export interface RequirementSignal {
  id: string;
  labelAr: string;
  labelEn: string;
  hours: number;
  evidence: string[];
  category: 'functional' | 'security' | 'hardware' | 'delivery';
}

interface SignalDefinition {
  id: string;
  keywords: string[];
  hours: number;
  labelAr: string;
  labelEn: string;
  category: RequirementSignal['category'];
}

const SIGNAL_DEFINITIONS: SignalDefinition[] = [
  {
    id: 'MULTI_TENANT_AUTH',
    keywords: ['tenant', 'multi-tenant', 'login', 'auth', 'rbac', 'صلاحيات', 'مصادقة', 'متعدد المستأجرين'],
    hours: 16, labelAr: 'مصادقة متعددة المستأجرين وصلاحيات RBAC', labelEn: 'Multi-tenant authentication and RBAC', category: 'functional',
  },
  {
    id: 'OFFLINE_DELTA_SYNC',
    keywords: ['offline', 'delta sync', 'conflict', 'sync', 'تزامن', 'دون اتصال', 'تعارض'],
    hours: 24, labelAr: 'مزامنة تفاضلية وحل تعارضات دون اتصال', labelEn: 'Offline delta sync and conflict resolution', category: 'functional',
  },
  {
    id: 'SERIAL_TELEMETRY',
    keywords: ['serial', 'usb', 'telemetry', 'crc', 'protocol', 'منفذ تسلسلي', 'قياس', 'بروتوكول'],
    hours: 28, labelAr: 'تحليل بروتوكول وتسلسل وقياسات حية', labelEn: 'Serial/USB protocol analysis and live telemetry', category: 'hardware',
  },
  {
    id: 'FIRMWARE_HAL',
    keywords: ['firmware', 'mcu', 'hal', 'watchdog', 'embedded', 'برنامج ثابت', 'عتاد', 'مستوى منخفض'],
    hours: 32, labelAr: 'برنامج ثابت وتجريد عتاد ومراقب زمني', labelEn: 'Firmware, HAL and deterministic watchdog', category: 'hardware',
  },
  {
    id: 'SECURITY_AUDIT',
    keywords: ['audit', 'entropy', 'hash', 'taint', 'compliance', 'integrity', 'تدقيق', 'تجزئة', 'امتثال', 'سلامة'],
    hours: 20, labelAr: 'تدقيق أمني: إنتروبيا وتجزئة وتحليل تلوث', labelEn: 'Security audit: entropy, hashing and taint analysis', category: 'security',
  },
  {
    id: 'LOCAL_AI_WORKFLOW',
    keywords: ['agent', 'ollama', 'workflow', 'automation', 'schema', 'وكيل', 'أتمتة', 'نموذج محلي'],
    hours: 22, labelAr: 'وكيل ذكاء محلي وأتمتة سير أعمال', labelEn: 'Local AI agent and workflow automation', category: 'functional',
  },
  {
    id: 'POS_INVOICING',
    keywords: ['pos', 'invoice', 'warranty', 'repair', 'tax', 'فاتورة', 'صيانة', 'ضمان', 'نقطة بيع'],
    hours: 18, labelAr: 'نقطة بيع وفواتير وضمان وقطع غيار', labelEn: 'POS, invoicing, warranty and spare parts', category: 'functional',
  },
  {
    id: 'INVENTORY_WEBHOOKS',
    keywords: ['inventory', 'webhook', 'reorder', 'margin', 'stock', 'sku', 'مخزون', 'طلب', 'هامش'],
    hours: 16, labelAr: 'مخزون وويب هوكس وتنبيهات وهامش ربح', labelEn: 'Inventory, webhooks, reorder alerts and margin analytics', category: 'functional',
  },
  {
    id: 'DASHBOARD_UI',
    keywords: ['dashboard', 'ui', 'responsive', 'admin', 'لوحة', 'واجهة', 'متجاوبة'],
    hours: 12, labelAr: 'لوحة إدارة متجاوبة وواجهات مستخدم', labelEn: 'Responsive admin dashboard and user interfaces', category: 'delivery',
  },
  {
    id: 'BILINGUAL_I18N',
    keywords: ['arabic', 'bilingual', 'i18n', 'عربي', 'ثنائي اللغة', 'ترجمة'],
    hours: 8, labelAr: 'دعم ثنائي اللغة (عربي/إنجليزي)', labelEn: 'Bilingual Arabic/English localization', category: 'delivery',
  },
  {
    id: 'HIGH_AVAILABILITY',
    keywords: ['high availability', 'scale', 'concurrency', 'wal', 'ha', 'تزامن عالٍ', 'توسع'],
    hours: 18, labelAr: 'تزامن عالٍ ومتانة قاعدة البيانات', labelEn: 'High concurrency and database durability', category: 'functional',
  },
];

export interface CommercialProposalInput {
  clientName: string;
  projectTitle: string;
  rawBrief: string;
  blueprintId: string;
  currency: CommercialCurrency;
  urgency: CommercialUrgency;
}

export interface ProposalAnalysis {
  signals: RequirementSignal[];
  securityScopeAr: string[];
  securityScopeEn: string[];
  deliverablesAr: string[];
  deliverablesEn: string[];
  hardwareComplexity: 'low' | 'medium' | 'high';
  baseHours: number;
  signalHours: number;
  engineeringHours: number;
  riskFactors: string[];
  riskBufferPct: number;
}

export interface ProposalMilestone {
  id: string;
  phase: string;
  nameAr: string;
  nameEn: string;
  pct: number;
  hours: number;
  amount: number;
  deliverablesAr: string[];
  deliverablesEn: string[];
}

export interface ProposalPricing {
  currency: CommercialCurrency;
  currencyNameAr: string;
  currencyNameEn: string;
  hourlyRate: number;
  engineeringHours: number;
  urgency: CommercialUrgency;
  urgencyMultiplier: number;
  subtotal: number;
  riskBufferPct: number;
  riskBufferAmount: number;
  total: number;
  formattedSubtotal: string;
  formattedRiskBuffer: string;
  formattedTotal: string;
}

export interface CommercialProposal {
  id: string;
  generatedAt: string;
  clientName: string;
  projectTitle: string;
  blueprintId: string;
  blueprintTitleAr: string;
  blueprintTitleEn: string;
  language: string;
  currency: CommercialCurrency;
  urgency: CommercialUrgency;
  analysis: ProposalAnalysis;
  milestones: ProposalMilestone[];
  pricing: ProposalPricing;
  paymentTermsAr: string[];
  paymentTermsEn: string[];
  markdownAr: string;
  markdownEn: string;
  markdown: string;
  structured: Record<string, unknown>;
}

function boundedText(value: unknown, fallback: string, max: number): string {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) || fallback;
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(Math.round(value));
}

function formatMoney(amount: number, currency: CommercialCurrency): string {
  return `${currency} ${formatNumber(amount)}`;
}

function detectSignals(haystack: string): RequirementSignal[] {
  const lower = haystack.toLowerCase();
  const found: RequirementSignal[] = [];
  for (const definition of SIGNAL_DEFINITIONS) {
    const evidence = definition.keywords.filter((keyword) => lower.includes(keyword.toLowerCase()));
    if (evidence.length > 0) {
      found.push({
        id: definition.id,
        labelAr: definition.labelAr,
        labelEn: definition.labelEn,
        hours: definition.hours,
        evidence: evidence.slice(0, 4),
        category: definition.category,
      });
    }
  }
  return found;
}

function paymentTerms(urgency: CommercialUrgency): { ar: string[]; en: string[] } {
  if (urgency === 'critical') {
    return {
      ar: ['٥٠٪ عقد عند التوقيع لتأمين نافذة التسليم العاجلة.', '٥٠٪ عند الاستلام النهائي واجتياز اختبارات التشغيل.'],
      en: ['50% on signature to reserve the accelerated delivery window.', '50% on final acceptance after real OS tests pass.'],
    };
  }
  return {
    ar: ['٣٠٪ عقد عند التوقيع.', '٤٠٪ عند اعتماد المرحلة الثانية (المنطق الأساسي).', '٣٠٪ عند الاستلام النهائي واجتياز اختبارات التشغيل.'],
    en: ['30% on signature.', '40% on sign-off of Phase 2 (core domain logic).', '30% on final acceptance after real OS tests pass.'],
  };
}

function buildMarkdownAr(proposal: Omit<CommercialProposal, 'markdownAr' | 'markdownEn' | 'markdown'>): string {
  const p = proposal.pricing;
  const m = proposal.analysis;
  return [
    `# مقترح فني وتجاري — ${proposal.projectTitle}`,
    '',
    `**العميل:** ${proposal.clientName} · **المعرّف:** ${proposal.id} · **التاريخ:** ${proposal.generatedAt}`,
    `**القالب التجاري:** ${proposal.blueprintTitleAr} · **العملة:** ${p.currency} (${p.currencyNameAr})`,
    '',
    '## 1. ملخص تنفيذي (Executive Summary)',
    `نبني ${proposal.projectTitle} على أساس ${proposal.blueprintTitleAr} باستخدام ${proposal.language}.`,
    `الجهد الهندسي المقدَّر: ${m.engineeringHours} ساعة (أساس ${m.baseHours} + متطلبات ${m.signalHours}).`,
    `القيمة الإجمالية بعد هامش المخاطر (${Math.round(m.riskBufferPct * 100)}٪) ومعامل الاستعجال (×${p.urgencyMultiplier}): **${p.formattedTotal}**.`,
    '',
    '## 2. نطاق العمل (Scope of Work)',
    ...m.signals.map((s) => `- ${s.labelAr} (${s.hours} ساعة؛ الدليل: ${s.evidence.join(', ')})`),
    ...m.deliverablesAr.map((d) => `- ${d}`),
    '',
    '## 3. المعمارية Systems Architecture',
    `- النواة (Core): ${proposal.blueprintTitleAr} — ${proposal.language}.`,
    '- الوسيط (Middleware): منطق مجال نقي وقواعد أعمال حتمية وقاعدة بيانات WAL.',
    '- العرض (Presentation): واجهات صريحة وتقارير قابلة للتصدير مع تدقيق على SSE.',
    `- نقطة الدخول: ${proposal.structured['entryFile'] || 'README.md'}.`,
    '',
    '## 4. مراحل التسليم (Delivery Milestones)',
    '| المرحلة | النسبة | الساعات | القيمة |',
    '|---|---:|---:|---:|',
    ...proposal.milestones.map((ms) => `| ${ms.nameAr} | ${ms.pct}٪ | ${ms.hours} | ${formatMoney(ms.amount, p.currency)} |`),
    '',
    '## 5. ضمانات الأمان والجودة (Security & Quality Guarantees)',
    ...proposal.analysis.securityScopeAr.map((item) => `- ${item}`),
    '- اختبارات تشغيل حقيقية على نظام التشغيل دون أرقام مُختلقة.',
    '- سجل تدقيق متسلسل التجزئة لكل مرحلة وتغيير.',
    '- الاستنتاج المحلي أولاً بفشل مغلق؛ لا بدائل سحابية.',
    '',
    '## 6. شروط الدفع (Payment Terms)',
    ...proposal.paymentTermsAr.map((term, index) => `${index + 1}. ${term}`),
    '',
    `> هامش المخاطر: ${p.formattedRiskBuffer} · المجموع قبل الاستعجال: ${p.formattedSubtotal}.`,
    '',
  ].join('\n');
}

function buildMarkdownEn(proposal: Omit<CommercialProposal, 'markdownAr' | 'markdownEn' | 'markdown'>): string {
  const p = proposal.pricing;
  const m = proposal.analysis;
  return [
    `# Technical & Commercial Proposal — ${proposal.projectTitle}`,
    '',
    `**Client:** ${proposal.clientName} · **ID:** ${proposal.id} · **Date:** ${proposal.generatedAt}`,
    `**Commercial starter:** ${proposal.blueprintTitleEn} · **Currency:** ${p.currency} (${p.currencyNameEn})`,
    '',
    '## 1. Executive Summary',
    `We deliver ${proposal.projectTitle} on the ${proposal.blueprintTitleEn} foundation using ${proposal.language}.`,
    `Estimated engineering effort: ${m.engineeringHours} hours (base ${m.baseHours} + requirements ${m.signalHours}).`,
    `Total after risk buffer (${Math.round(m.riskBufferPct * 100)}%) and urgency multiplier (x${p.urgencyMultiplier}): **${p.formattedTotal}**.`,
    '',
    '## 2. Scope of Work',
    ...m.signals.map((s) => `- ${s.labelEn} (${s.hours}h; evidence: ${s.evidence.join(', ')})`),
    ...m.deliverablesEn.map((d) => `- ${d}`),
    '',
    '## 3. System Architecture',
    `- Core: ${proposal.blueprintTitleEn} — ${proposal.language}.`,
    '- Middleware: pure domain logic, deterministic rules and a WAL database.',
    '- Presentation: explicit interfaces and exportable reports with SSE audit events.',
    `- Entry point: ${proposal.structured['entryFile'] || 'README.md'}.`,
    '',
    '## 4. Delivery Milestones',
    '| Milestone | Share | Hours | Amount |',
    '|---|---:|---:|---:|',
    ...proposal.milestones.map((ms) => `| ${ms.nameEn} | ${ms.pct}% | ${ms.hours} | ${formatMoney(ms.amount, p.currency)} |`),
    '',
    '## 5. Security & Quality Guarantees',
    ...proposal.analysis.securityScopeEn.map((item) => `- ${item}`),
    '- Real operating-system tests with no fabricated pass counts.',
    '- Hash-chained audit ledger for every stage and change.',
    '- Local-first inference with fail-closed policy; zero cloud fallback.',
    '',
    '## 6. Payment Terms',
    ...proposal.paymentTermsEn.map((term, index) => `${index + 1}. ${term}`),
    '',
    `> Risk buffer: ${p.formattedRiskBuffer} · Subtotal before urgency: ${p.formattedSubtotal}.`,
    '',
  ].join('\n');
}

/**
 * Produces a deterministic, bilingual technical & commercial proposal.
 */
export function generateCommercialProposal(input: CommercialProposalInput): CommercialProposal {
  if (!COMMERCIAL_CURRENCIES.includes(input.currency)) {
    throw new CommercialProposalError('INVALID_INPUT', `unsupported currency: ${input.currency}`);
  }
  if (!COMMERCIAL_URGENCIES.includes(input.urgency)) {
    throw new CommercialProposalError('INVALID_INPUT', `unsupported urgency: ${input.urgency}`);
  }
  const clientName = boundedText(input.clientName, 'GENESIS-OMEGA Client', 120);
  const projectTitle = boundedText(input.projectTitle, 'Commercial Software Delivery', 160);
  const rawBrief = boundedText(input.rawBrief, '', 12_000);
  if (rawBrief.length < 10) {
    throw new CommercialProposalError('INVALID_INPUT', 'rawBrief must contain at least 10 characters');
  }

  const blueprint = getCommercialBlueprint(input.blueprintId);
  const haystack = [projectTitle, rawBrief, blueprint.titleEn, blueprint.titleAr, ...blueprint.tags].join('\n');
  const signals = detectSignals(haystack);
  const signalHours = signals.reduce((sum, signal) => sum + signal.hours, 0);
  const baseHours = blueprint.complexity * 28;
  const engineeringHours = baseHours + signalHours;

  const hardwareSignals = signals.filter((signal) => signal.category === 'hardware');
  const hardwareComplexity: ProposalAnalysis['hardwareComplexity'] =
    blueprint.includesHardware || hardwareSignals.length >= 2
      ? 'high'
      : hardwareSignals.length === 1 ? 'medium' : 'low';
  const hasSecurity = signals.some((signal) => signal.category === 'security');
  const hasAuth = signals.some((signal) => signal.id === 'MULTI_TENANT_AUTH');
  const hasOffline = signals.some((signal) => signal.id === 'OFFLINE_DELTA_SYNC');

  const securityScopeAr = [
    'حقن معياري واستعلامات SQLite مُعلَّمة بالمعاملات (لا سلسلة SQL مُجمَّعة).',
    'تحقق من المسارات ورفض جذور النظام والروابط الرمزية وتجاوز المجلدات.',
    'فحص الأسرار وتحليل التلوث الثابت قبل كل اعتماد.',
  ];
  const securityScopeEn = [
    'Parameterized SQLite statements and bound query values (no string concatenation).',
    'Canonical path guards rejecting system roots, drive-relative paths and symlink escapes.',
    'Secret scanning and static taint analysis before every promotion.',
  ];
  if (hasAuth) {
    securityScopeAr.push('مصفوفة صلاحيات RBAC وفشل مغلق عند أي محاولة تصعيد.');
    securityScopeEn.push('RBAC permission matrix with fail-closed escalation checks.');
  }
  if (hasOffline) {
    securityScopeAr.push('حل تعارضات حتمي ومؤشرات حذف (tombstones) مع صفحات مزامنة محدودة.');
    securityScopeEn.push('Deterministic conflict resolution with tombstones and bounded delta pages.');
  }
  if (hasSecurity) {
    securityScopeAr.push('خط أساس SHA-256 وماسح إنتروبيا وتقرير تدقيق JSON/HTML.');
    securityScopeEn.push('SHA-256 integrity baseline, entropy scanner and JSON/HTML audit report.');
  }

  const riskFactors: string[] = [];
  if (hardwareComplexity === 'high') riskFactors.push('HARDWARE_RE_COMPLEXITY');
  if (hardwareComplexity === 'medium') riskFactors.push('DEVICE_INTERFACE_VARIABILITY');
  if (hasSecurity) riskFactors.push('SECURITY_AUDIT_SCOPE');
  if (hasOffline) riskFactors.push('OFFLINE_CONFLICT_EDGE_CASES');
  if (input.urgency !== 'standard') riskFactors.push('ACCELERATED_DELIVERY');
  const riskBufferPct = Math.min(0.25, 0.1 + 0.03 * riskFactors.length);

  const hourlyRate = HOURLY_RATES[input.currency];
  const urgencyMultiplier = URGENCY_MULTIPLIERS[input.urgency];
  const subtotal = Math.round(engineeringHours * hourlyRate);
  const riskBufferAmount = Math.round(subtotal * riskBufferPct);
  const total = Math.round((subtotal + riskBufferAmount) * urgencyMultiplier);

  const milestoneShares = [20, 35, 30, 15];
  let allocated = 0;
  const milestones: ProposalMilestone[] = COMMERCIAL_PHASE_LABELS.map((phase, index) => {
    const pct = milestoneShares[index];
    const amount = index === milestoneShares.length - 1 ? total - allocated : Math.round((total * pct) / 100);
    allocated += amount;
    return {
      id: `M${index + 1}`,
      phase: phase.id,
      nameAr: phase.titleAr,
      nameEn: phase.titleEn,
      pct,
      hours: Math.round((engineeringHours * pct) / 100),
      amount,
      deliverablesAr: [phase.objectiveAr],
      deliverablesEn: [phase.objectiveEn],
    };
  });

  const terms = paymentTerms(input.urgency);
  const idDigest = crypto.createHash('sha256')
    .update([clientName, projectTitle, input.blueprintId, input.currency, input.urgency, rawBrief].join('\u0000'), 'utf8')
    .digest('hex')
    .slice(0, 18);

  const analysis: ProposalAnalysis = {
    signals,
    securityScopeAr,
    securityScopeEn,
    deliverablesAr: [
      `${blueprint.titleAr} — شيفرة مصدر قابلة للتشغيل واختبارات OS فعلية.`,
      'مانيفست مخطط قاعدة البيانات ووثائق تشغيل ثنائية اللغة.',
      'تقرير تدقيق قابل للتصدير وسجل تغييرات مُجزَّأ.',
    ],
    deliverablesEn: [
      `${blueprint.titleEn} — runnable source with real OS tests.`,
      'Database schema manifest and bilingual operating documentation.',
      'Exportable audit report and hash-chained change log.',
    ],
    hardwareComplexity,
    baseHours,
    signalHours,
    engineeringHours,
    riskFactors,
    riskBufferPct,
  };

  const pricing: ProposalPricing = {
    currency: input.currency,
    currencyNameAr: CURRENCY_NAMES[input.currency].ar,
    currencyNameEn: CURRENCY_NAMES[input.currency].en,
    hourlyRate,
    engineeringHours,
    urgency: input.urgency,
    urgencyMultiplier,
    subtotal,
    riskBufferPct,
    riskBufferAmount,
    total,
    formattedSubtotal: formatMoney(subtotal, input.currency),
    formattedRiskBuffer: formatMoney(riskBufferAmount, input.currency),
    formattedTotal: formatMoney(total, input.currency),
  };

  const base: Omit<CommercialProposal, 'markdownAr' | 'markdownEn' | 'markdown'> = {
    id: `PROP-${idDigest}`,
    generatedAt: new Date().toISOString(),
    clientName,
    projectTitle,
    blueprintId: blueprint.id,
    blueprintTitleAr: blueprint.titleAr,
    blueprintTitleEn: blueprint.titleEn,
    language: blueprint.language,
    currency: input.currency,
    urgency: input.urgency,
    analysis,
    milestones,
    pricing,
    paymentTermsAr: terms.ar,
    paymentTermsEn: terms.en,
    structured: {
      id: `PROP-${idDigest}`,
      clientName,
      projectTitle,
      blueprintId: blueprint.id,
      blueprint: {
        id: blueprint.id,
        titleAr: blueprint.titleAr,
        titleEn: blueprint.titleEn,
        language: blueprint.language,
        ecosystem: blueprint.ecosystem,
        entryFile: blueprint.entryFile,
        testCommand: blueprint.testCommand,
        fileCount: blueprint.fileCount,
      },
      currency: input.currency,
      urgency: input.urgency,
      requirements: signals,
      securityScope: { ar: securityScopeAr, en: securityScopeEn },
      hardwareComplexity,
      estimate: {
        baseHours,
        signalHours,
        engineeringHours,
        riskFactors,
        riskBufferPct,
        hourlyRate,
        urgencyMultiplier,
        subtotal,
        riskBufferAmount,
        total,
      },
      milestones,
      paymentTerms: { ar: terms.ar, en: terms.en },
    },
  };

  const markdownAr = buildMarkdownAr(base);
  const markdownEn = buildMarkdownEn(base);
  return {
    ...base,
    markdownAr,
    markdownEn,
    markdown: `${markdownAr}\n\n---\n\n${markdownEn}\n`,
  };
}
