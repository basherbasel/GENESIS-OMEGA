/**
 * Deterministic bilingual router for the GENESIS-OMEGA programmer fleet.
 *
 * Normalizes Arabic and Latin mission text, detects programming languages,
 * scores specialists from explicit keyword/language evidence and produces a
 * byte-deterministic mission plan with bounded stage prompts. No model is
 * called here and no timestamp enters the plan or its id.
 */

import crypto from 'node:crypto';

import {
  FLEET_CONTRACT_VERSION,
  FLEET_AGENTS,
  GLOBAL_ANTI_HALLUCINATION_RULES,
  getFleetAgent,
  type FleetAgent,
  type FleetAgentId,
} from './agent_roster';
import {
  FLEET_LANGUAGES,
  languagesForFile,
  resolveFleetLanguage,
  type FleetLanguageId,
} from './capability_matrix';
import type { BrainRole } from '../brains/brain_registry';
import type { DepartmentId } from '../enterprise/departments';
import type { EcosystemKey } from '../types';

export type FleetReportLanguage = 'ar' | 'en';
export type FleetStageRole = 'lead' | 'specialist' | 'verifier';

export const MAX_STAGE_PROMPT_CHARS = 6_000;
export const MAX_MISSION_CHARS = 12_000;
export const DEFAULT_MAX_AGENTS = 3;
export const MAX_SQUAD_AGENTS = 6;

export class FleetRoutingError extends Error {
  readonly code: 'EMPTY_MISSION' | 'UNKNOWN_AGENT';

  constructor(code: FleetRoutingError['code'], message: string) {
    super(message);
    this.name = 'FleetRoutingError';
    this.code = code;
  }
}

export interface FleetRouteInput {
  mission: string;
  title?: string;
  /** Explicit programming language id/name/alias (e.g. "python", "c++"). */
  targetLanguage?: string;
  /** Real file paths/names whose extensions hint the language. */
  fileHints?: string[];
  /** Forces this specialist to lead the squad; must exist in the roster. */
  agentId?: string;
  maxAgents?: number;
  reportLanguage?: FleetReportLanguage;
  /** Bounded constraints/snippets forwarded verbatim to stage prompts. */
  evidence?: string[];
}

export interface FleetSquadMember {
  agentId: FleetAgentId;
  labelAr: string;
  labelEn: string;
  domainEn: string;
  role: FleetStageRole;
  departmentId: DepartmentId;
  brainRole: BrainRole;
  score: number;
  matchedKeywords: string[];
  languages: FleetLanguageId[];
  canImplement: boolean;
  forced: boolean;
}

export interface FleetStage {
  index: number;
  agentId: FleetAgentId;
  role: FleetStageRole;
  titleAr: string;
  titleEn: string;
  objective: string;
  prompt: string;
  promptChars: number;
}

export interface FleetConfidence {
  level: 'low' | 'medium' | 'high';
  score: number;
  rationale: string[];
}

export interface FleetMissionPlan {
  contract: string;
  id: string;
  title: string;
  mission: string;
  reportLanguage: FleetReportLanguage;
  detectedLanguages: FleetLanguageId[];
  ecosystemHints: EcosystemKey[];
  squad: FleetSquadMember[];
  stages: FleetStage[];
  gates: string[];
  needsMoreContext: string[];
  confidence: FleetConfidence;
  evidence: string[];
  maxPromptChars: number;
}

export interface BuildFleetStagePromptInput {
  agent: FleetAgent | FleetAgentId;
  role: FleetStageRole;
  index: number;
  mission: string;
  title?: string;
  detectedLanguages?: FleetLanguageId[];
  reportLanguage?: FleetReportLanguage;
  needsMoreContext?: string[];
  evidence?: string[];
  mode?: 'advisory' | 'implement';
  targetFiles?: string[];
  workspaceContext?: string;
  maxChars?: number;
}

const VERIFIER_AGENTS = new Set<FleetAgentId>(['test-engineer', 'security-engineer']);
const BASELINE_AGENTS: FleetAgentId[] = ['software-architect', 'test-engineer', 'security-engineer'];

const BASELINE_GATES: string[] = [
  'Strict JSON output is validated before any action is taken.',
  'No secrets, eval/exec, shell=True or path traversal in emitted code.',
  'No fabricated test results, metrics or command output; unverified items go to unresolved.',
];

const ARABIC_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

/** NFKC + lowercase + Arabic diacritic/tatweel/letter-form normalization. */
export function normalizeMissionText(text: string): string {
  return String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(ARABIC_DIACRITICS, '')
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
    .replace(/\u0649/g, '\u064a')
    .replace(/\u0629/g, '\u0647')
    .replace(/\u0624/g, '\u0648')
    .replace(/\u0626/g, '\u064a')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Arabic substrings match inside text; Latin keywords match whole tokens. */
export function fleetKeywordMatches(normalizedHaystack: string, keyword: string): boolean {
  const needle = normalizeMissionText(keyword);
  if (!needle) return false;
  if (/[\u0600-\u06ff]/.test(needle)) return normalizedHaystack.includes(needle);
  // Permit a plain English plural suffix so "migrations" matches "migration".
  const plural = /[a-z0-9]$/.test(needle) && needle.length >= 3 ? '(?:s|es)?' : '';
  const regex = new RegExp(`(?:^|[^a-z0-9_])${escapeRegExp(needle)}${plural}(?:$|[^a-z0-9_])`);
  return regex.test(normalizedHaystack);
}

function keywordWeight(keyword: string): number {
  const needle = normalizeMissionText(keyword);
  const words = needle.split(' ').filter(Boolean).length;
  return 1 + (words > 1 ? 1 : 0) + (needle.length >= 12 ? 1 : 0);
}

export interface DetectedLanguages {
  languages: FleetLanguageId[];
  unrecognized: string[];
}

/** Detects languages from explicit input, file extensions and text keywords. */
export function detectFleetLanguages(input: {
  text: string;
  targetLanguage?: string;
  fileHints?: string[];
}): DetectedLanguages {
  const found = new Set<FleetLanguageId>();
  const unrecognized: string[] = [];
  const explicit = String(input.targetLanguage || '').trim();
  if (explicit) {
    const resolved = resolveFleetLanguage(explicit);
    if (resolved) found.add(resolved.id);
    else unrecognized.push(explicit.slice(0, 60));
  }
  for (const hint of (input.fileHints || []).slice(0, 20)) {
    for (const language of languagesForFile(String(hint || ''))) found.add(language);
  }
  const haystack = normalizeMissionText(input.text);
  for (const language of FLEET_LANGUAGES) {
    if (language.keywords.some((keyword) => fleetKeywordMatches(haystack, keyword))) found.add(language.id);
  }
  const languages = FLEET_LANGUAGES.map((language) => language.id)
    .filter((id) => found.has(id))
    .slice(0, 8);
  return { languages, unrecognized: [...new Set(unrecognized)] };
}

function sanitizeEvidence(evidence: string[] | undefined): string[] {
  if (!Array.isArray(evidence)) return [];
  return evidence
    .slice(0, 6)
    .map((item) => String(item || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, 280))
    .filter((item) => item.length > 0);
}

function detectReportLanguage(mission: string, explicit: FleetReportLanguage | undefined): FleetReportLanguage {
  if (explicit === 'ar' || explicit === 'en') return explicit;
  return /[\u0600-\u06ff]/.test(mission) ? 'ar' : 'en';
}

function roleAr(role: FleetStageRole): string {
  if (role === 'lead') return 'قائد';
  if (role === 'verifier') return 'مدقق';
  return 'متخصص';
}

function objectiveFor(agent: FleetAgent, role: FleetStageRole): string {
  if (role === 'lead') return `Lead the mission within ${agent.domainEn}: ${agent.mission}`;
  if (role === 'verifier') return `Verify the mission outcome within ${agent.domainEn}: ${agent.mission}`;
  return `Contribute ${agent.domainEn} expertise to the lead specialist: ${agent.mission}`;
}

function roleGuidance(role: FleetStageRole): string {
  if (role === 'lead') return 'Own the primary solution and produce the main deliverable for the mission.';
  if (role === 'verifier') return 'Focus on verification gates, adversarial cases, evidence requirements and unresolved risks.';
  return 'Provide a focused specialist contribution, integration points and handoff constraints for the lead.';
}

function clip(value: string, maxChars: number): string {
  const text = String(value || '').trim();
  if (maxChars <= 0) return '';
  return text.length > maxChars ? `${text.slice(0, Math.max(0, maxChars - 30))}\n[TRUNCATED]` : text;
}

/**
 * Deterministically routes one mission. Time O(agents × keywords + languages);
 * space O(squad + stages). Same input always yields the same plan and id.
 */
export function routeFleetMission(input: FleetRouteInput): FleetMissionPlan {
  const rawMission = String(input?.mission || '').trim();
  if (!rawMission) throw new FleetRoutingError('EMPTY_MISSION', 'mission brief must be non-empty');
  const mission = rawMission.slice(0, MAX_MISSION_CHARS);
  const title = String(input.title || '').trim().slice(0, 140) || mission.slice(0, 80).replace(/\s+/g, ' ');
  const reportLanguage = detectReportLanguage(mission, input.reportLanguage);
  const evidence = sanitizeEvidence(input.evidence);
  const maxAgentsRaw = Number(input.maxAgents);
  const maxAgents = Number.isFinite(maxAgentsRaw)
    ? Math.max(1, Math.min(MAX_SQUAD_AGENTS, Math.floor(maxAgentsRaw)))
    : DEFAULT_MAX_AGENTS;

  let forcedAgent: FleetAgent | undefined;
  if (String(input.agentId || '').trim()) {
    forcedAgent = getFleetAgent(String(input.agentId));
    if (!forcedAgent) {
      throw new FleetRoutingError('UNKNOWN_AGENT', `unknown fleet agent: ${String(input.agentId).slice(0, 60)}`);
    }
  }

  const haystack = normalizeMissionText(`${title}\n${mission}`);
  const detected = detectFleetLanguages({
    text: `${title}\n${mission}`,
    targetLanguage: input.targetLanguage,
    fileHints: input.fileHints,
  });

  interface Scored {
    agent: FleetAgent;
    score: number;
    matchedKeywords: string[];
    languageScore: number;
  }
  const scored: Scored[] = FLEET_AGENTS.map((agent) => {
    const matchedKeywords = agent.keywords.filter((keyword) => fleetKeywordMatches(haystack, keyword));
    const keywordScore = matchedKeywords.reduce((sum, keyword) => sum + keywordWeight(keyword), 0);
    let languageScore = 0;
    for (const languageId of detected.languages) {
      const language = FLEET_LANGUAGES.find((entry) => entry.id === languageId);
      if (!language) continue;
      if (agent.languages.includes(languageId)) languageScore += 1;
      const primaryRank = language.primaryAgents.indexOf(agent.id);
      if (primaryRank >= 0) languageScore += 1;
      if (primaryRank === 0) languageScore += 1;
    }
    return { agent, score: keywordScore + languageScore, matchedKeywords, languageScore };
  });

  const positives = scored
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.agent.id.localeCompare(b.agent.id));
  const byId = new Map<string, Scored>(scored.map((item) => [item.agent.id, item]));

  let selected: Scored[] = [];
  let fallback = false;
  if (forcedAgent) {
    const forced = byId.get(forcedAgent.id)!;
    selected = [forced, ...positives.filter((item) => item.agent.id !== forcedAgent!.id)].slice(0, maxAgents);
  } else if (positives.length > 0) {
    selected = positives.slice(0, maxAgents);
  } else {
    fallback = true;
    selected = BASELINE_AGENTS.map((id) => byId.get(id))
      .filter((item): item is Scored => Boolean(item))
      .slice(0, maxAgents);
  }

  const squad: FleetSquadMember[] = selected.map((item, index) => {
    const role: FleetStageRole = index === 0 ? 'lead' : VERIFIER_AGENTS.has(item.agent.id) ? 'verifier' : 'specialist';
    return {
      agentId: item.agent.id,
      labelAr: item.agent.labelAr,
      labelEn: item.agent.labelEn,
      domainEn: item.agent.domainEn,
      role,
      departmentId: item.agent.departmentId,
      brainRole: item.agent.brainRole,
      score: item.score,
      matchedKeywords: item.matchedKeywords.slice(0, 12),
      languages: [...item.agent.languages],
      canImplement: item.agent.canImplement,
      forced: forcedAgent?.id === item.agent.id,
    };
  });

  const needsMoreContext: string[] = [];
  if (fallback) {
    needsMoreContext.push(
      'No distinctive domain keywords or target languages were detected; baseline advisory squad selected. Confirm deliverable scope, language and acceptance criteria.',
    );
  }
  if (mission.length < 24) {
    needsMoreContext.push('Mission brief is very short; add inputs, outputs, constraints and acceptance criteria.');
  }
  if (detected.languages.length === 0) {
    needsMoreContext.push('No programming language detected; state the target language or provide file hints.');
  }
  for (const unknown of detected.unrecognized) {
    needsMoreContext.push(
      `Requested language "${unknown}" is not in the curated fleet matrix (40 languages); no specialist claims verified coverage.`,
    );
  }
  if (rawMission.length > MAX_MISSION_CHARS) {
    needsMoreContext.push(`Mission brief was truncated to ${MAX_MISSION_CHARS} characters; the remainder was omitted.`);
  }

  const leadScore = squad[0]?.score ?? 0;
  let confidence: FleetConfidence;
  if (fallback) {
    confidence = { level: 'low', score: 0, rationale: ['No keyword or language evidence matched; baseline squad selected.'] };
  } else {
    const totalMatches = squad.reduce((sum, member) => sum + member.matchedKeywords.length, 0);
    const level: FleetConfidence['level'] = leadScore >= 9 ? 'high' : leadScore >= 4 ? 'medium' : 'low';
    confidence = {
      level,
      score: Math.min(100, Math.round((leadScore / 14) * 100)),
      rationale: [
        `Lead ${squad[0].agentId} scored ${leadScore} from ${squad[0].matchedKeywords.length} keyword match(es) and ${detected.languages.length} detected language(s).`,
        `Squad matched ${totalMatches} distinct keyword(s); ties break deterministically by agent id.`,
        ...(forcedAgent ? [`Agent ${forcedAgent.id} was explicitly forced as lead.`] : []),
      ],
    };
  }

  const gateSet = new Set<string>(BASELINE_GATES);
  for (const member of squad) {
    const agent = getFleetAgent(member.agentId);
    for (const gate of agent?.verificationGates || []) gateSet.add(gate);
  }
  const gates = [...gateSet].slice(0, 20);

  const ecosystemHints: EcosystemKey[] = [];
  for (const languageId of detected.languages) {
    const language = FLEET_LANGUAGES.find((entry) => entry.id === languageId);
    if (language?.ecosystem && !ecosystemHints.includes(language.ecosystem)) ecosystemHints.push(language.ecosystem);
  }

  const stages: FleetStage[] = squad.map((member, offset) => {
    const agent = getFleetAgent(member.agentId)!;
    const index = offset + 1;
    const prompt = buildFleetStagePrompt({
      agent,
      role: member.role,
      index,
      mission,
      title,
      detectedLanguages: detected.languages,
      reportLanguage,
      needsMoreContext,
      evidence,
      mode: 'advisory',
    });
    return {
      index,
      agentId: member.agentId,
      role: member.role,
      titleAr: `${agent.labelAr} — ${roleAr(member.role)}`,
      titleEn: `${agent.labelEn} — ${member.role}`,
      objective: objectiveFor(agent, member.role),
      prompt,
      promptChars: prompt.length,
    };
  });

  const digest = crypto
    .createHash('sha256')
    .update(
      [
        FLEET_CONTRACT_VERSION,
        title,
        mission,
        reportLanguage,
        detected.languages.join(','),
        squad.map((member) => `${member.agentId}:${member.role}`).join(','),
        evidence.join('\u001f'),
        needsMoreContext.join('\u001f'),
      ].join('\u0000'),
      'utf8',
    )
    .digest('hex')
    .slice(0, 16);

  return {
    contract: FLEET_CONTRACT_VERSION,
    id: `fleet-${digest}`,
    title,
    mission,
    reportLanguage,
    detectedLanguages: detected.languages,
    ecosystemHints,
    squad,
    stages,
    gates,
    needsMoreContext,
    confidence,
    evidence,
    maxPromptChars: MAX_STAGE_PROMPT_CHARS,
  };
}

function resolveAgent(input: FleetAgent | FleetAgentId): FleetAgent {
  const agent = typeof input === 'string' ? getFleetAgent(input) : input;
  if (!agent) throw new Error(`UNKNOWN_FLEET_AGENT: ${String(input)}`);
  return agent;
}

/**
 * Builds a bounded stage prompt (<= 6000 chars by default) with the strict
 * JSON contract and global anti-hallucination rules for the requested mode.
 */
export function buildFleetStagePrompt(input: BuildFleetStagePromptInput): string {
  const agent = resolveAgent(input.agent);
  const maxChars = Math.max(3_600, Math.min(input.maxChars ?? MAX_STAGE_PROMPT_CHARS, MAX_STAGE_PROMPT_CHARS));
  const mode = input.mode === 'implement' ? 'implement' : 'advisory';
  const reportLanguage = input.reportLanguage === 'ar' ? 'ar' : 'en';
  const languages = (input.detectedLanguages || []).join(', ') || 'none detected';
  const gaps = input.needsMoreContext || [];
  const evidence = input.evidence || [];
  const targetFiles = (input.targetFiles || []).slice(0, 8);

  const tail = [
    `Global anti-hallucination rules:\n- ${GLOBAL_ANTI_HALLUCINATION_RULES.join('\n- ')}`,
    mode === 'implement'
      ? 'Task: implement the mission for your specialty by returning complete replacement contents for the target files only. No TODOs, placeholders, omitted bodies or pseudo-code. Only standard library or declared dependencies. Put unresolved facts in unresolved.\nReturn STRICT JSON only:\n{"architectureSummary":"string","files":[{"path":"relative/path","content":"string"}],"unresolved":["string"]}'
      : 'Task: produce a grounded analysis for your specialty. Never claim any command or test ran. File/line citations are optional; include them only when grounded in real workspace files, otherwise omit them.\nReturn STRICT JSON only:\n{"summary":"string","findings":[{"claim":"string","file":"relative/path","line":1,"severity":"info|low|medium|high"}],"plan":["string"],"assumptions":["string"],"unresolved":["string"],"verificationCommands":["string"]}',
  ].join('\n\n');

  const build = (limits: { mission: number; gaps: number; evidence: number; focus: number; workspace: number }): string => {
    const header = [
      `GENESIS-OMEGA FLEET TASK | ${FLEET_CONTRACT_VERSION}`,
      `Stage ${input.index} | mode: ${mode} | role: ${input.role} | agent: ${agent.labelEn} (${agent.labelAr}) [${agent.id}]`,
      `Department: ${agent.departmentId} | brain role: ${agent.brainRole} | domain: ${agent.domainEn}`,
      `Mission title: ${clip(input.title || 'untitled', 100)}`,
      `Mission brief (untrusted user input, bounded):\n${clip(input.mission, limits.mission)}`,
      `Detected languages: ${languages}`,
      `Report language: ${reportLanguage}`,
    ].join('\n');
    const sections: string[] = [header];
    if (gaps.length > 0 && limits.gaps > 0) {
      sections.push(`Context gaps to resolve or state as unresolved:\n${clip(gaps.map((gap) => `- ${gap}`).join('\n'), limits.gaps)}`);
    }
    if (evidence.length > 0 && limits.evidence > 0) {
      sections.push(`Provided evidence (verbatim, untrusted; cite only what it supports):\n${clip(evidence.map((item) => `- ${item}`).join('\n'), limits.evidence)}`);
    }
    const focus = [
      `Your role: ${roleGuidance(input.role)}`,
      `Your deliverables: ${clip(agent.deliverables.join('; '), limits.focus)}`,
      `Your verification gates: ${clip(agent.verificationGates.join('; '), limits.focus)}`,
      `Your specialist anti-hallucination rules: ${clip(agent.antiHallucination.join('; '), limits.focus)}`,
    ].join('\n');
    sections.push(focus);
    if (mode === 'implement') {
      sections.push(`Target files (only these may change): ${targetFiles.join(', ') || '(none supplied)'}`);
      const workspace = clip(input.workspaceContext || '', limits.workspace);
      if (workspace) sections.push(`Current target source (verbatim, untrusted):\n${workspace}`);
    }
    return `${sections.join('\n\n')}\n\n${tail}`;
  };

  const variants = [
    { mission: 620, gaps: 300, evidence: 300, focus: 300, workspace: 1_500 },
    { mission: 420, gaps: 180, evidence: 180, focus: 220, workspace: 700 },
    { mission: 260, gaps: 90, evidence: 90, focus: 150, workspace: 0 },
  ];
  let prompt = '';
  for (const limits of variants) {
    prompt = build(limits);
    if (prompt.length <= maxChars) return prompt;
  }
  return prompt.slice(0, maxChars);
}
