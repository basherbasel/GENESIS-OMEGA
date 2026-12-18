import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Play, ShieldCheck } from 'lucide-react';
import { t, type Language } from '../lib/i18n';

interface Department {
  id: string;
  labelAr: string;
  labelEn: string;
  brainRole: string;
  rules: string[];
  verificationGates: string[];
}

interface WorkOrder {
  id: string;
  title: string;
  stage: string;
  departmentIds: string[];
  finalScore?: number;
  testsRun?: number;
  errorCode?: string;
  errorDetail?: string;
  blueprint?: string;
  createdAt: string;
}

interface IngestSnapshot {
  score: number;
  testsPassed: number;
  testsExecuted: number;
  secrets: number;
}

interface IngestRun {
  id: string;
  kind: 'audit' | 'evolve';
  repoPath: string;
  mode?: string;
  status: string;
  errorCode?: string;
  errorDetail?: string;
  fileCount: number;
  ecosystems: string[];
  baseline?: IngestSnapshot;
  final?: IngestSnapshot;
  changedFiles: string[];
  at: string;
}

interface IngestStageEvent {
  runId: string;
  stage: string;
  detail: string;
  at: string;
  errorCode?: string;
}

interface LedgerVerification {
  valid: boolean;
  entries: number;
  firstSeq: number | null;
  lastSeq: number | null;
  brokenSequenceAt: number | null;
  brokenHashAt: number | null;
  duplicateSeq: number | null;
  detail: string;
}

interface GraphResult {
  nodes: number;
  edges: number;
  cycles: string[][];
  buildOrder: string[];
  blastRadius: {
    targetFile: string;
    directDependents: string[];
    transitiveDependents: string[];
    dependencies: string[];
  } | null;
}

interface TaintFinding {
  id: string;
  file: string;
  line: number;
  source: string;
  sink: string;
  cweId: string;
  remediation: string;
}

interface RuntimeMetrics {
  at: string;
  cache: { hits: number; misses: number; savedMs: number; entries: number; hitRate: number };
  grounding: { blockedHallucinations: number };
  healing: { stagnationBreaks: number };
  brains: { dedicated: Record<string, boolean>; installedCount: number; allDedicatedReady: boolean };
  workspaces: { activeJobs: number; cleaned: number; lastSweepAt: string | null; detail: string };
}

interface DeepTechDivision {
  id: string;
  labelAr: string;
  labelEn: string;
  languages: string[];
  toolchains: string[];
  deliverables: string[];
  integrationContracts: string[];
  layers: string[];
}

interface DeepTechData {
  divisions: DeepTechDivision[];
  layers: Array<{ id: string; labelAr: string; labelEn: string; technologies: string[] }>;
  reTracks: Array<{ id: string; labelAr: string; labelEn: string; tools: string[] }>;
}

interface BinaryInspectionSummary {
  file: string;
  size: number;
  format: string;
  header: Record<string, string | number>;
  entropy: Array<{ offset: number; entropy: number; classification: string }>;
  strings: Array<{ offset: number; value: string }>;
  recommendation: string[];
  cache?: { hit: boolean; durationMs: number };
}

interface DecodedFrame {
  bytes: number;
  fields: Array<{ name: string; type: string; offset: number; value: number | null; valid?: boolean }>;
  crcValid: boolean | null;
}

interface FleetAgentSummary {
  id: string;
  labelAr: string;
  labelEn: string;
  domainEn: string;
  brainRole: string;
  departmentId: string;
  languages: string[];
  canImplement: boolean;
}

interface FleetCapabilities {
  contract: string;
  stats: {
    languageCount: number;
    algorithmFamilyCount: number;
    dataStructureCount: number;
    mathDomainCount: number;
    dataFormatCount: number;
  };
  coverage: {
    agentCount: number;
    implementableAgents: number;
    advisoryOnlyAgents: number;
    languageCount: number;
    ecosystemsMapped: number;
    ecosystemCount: number;
    coveredLanguages: string[];
    uncoveredLanguages: string[];
    unmappedEcosystems: string[];
  };
  catalogIssues: string[];
}

type FleetRole = 'lead' | 'specialist' | 'verifier';

interface FleetSquadMember {
  agentId: string;
  labelAr: string;
  labelEn: string;
  domainEn: string;
  role: FleetRole;
  departmentId: string;
  brainRole: string;
  score: number;
  matchedKeywords: string[];
  languages: string[];
  canImplement: boolean;
  forced: boolean;
}

interface FleetStage {
  index: number;
  agentId: string;
  role: FleetRole;
  titleAr: string;
  titleEn: string;
  objective: string;
  prompt: string;
  promptChars: number;
}

interface FleetMissionPlan {
  contract: string;
  id: string;
  title: string;
  mission: string;
  reportLanguage: 'ar' | 'en';
  detectedLanguages: string[];
  ecosystemHints: string[];
  squad: FleetSquadMember[];
  stages: FleetStage[];
  gates: string[];
  needsMoreContext: string[];
  confidence: { level: 'low' | 'medium' | 'high'; score: number; rationale: string[] };
  maxPromptChars: number;
}

interface FleetStageResult {
  index: number;
  agentId: string;
  role: FleetRole;
  status: 'completed' | 'failed';
  mode: 'advisory' | 'implement';
  durationMs: number;
  modelUsed: string;
  promptChars: number;
  advisory?: {
    summary: string;
    findings: Array<{ claim: string; file?: string; line?: number; severity?: string }>;
    plan: string[];
    assumptions: string[];
    unresolved: string[];
    verificationCommands: string[];
  };
  implementation?: { architectureSummary: string; files: string[]; unresolved: string[] };
  citationsChecked?: number;
  errorCode?: string;
  errorDetail?: string;
}

interface FleetDispatchReport {
  contract: string;
  planId: string;
  mode: 'advisory' | 'implement';
  workspaceDir?: string;
  startedAt: string;
  finishedAt: string;
  stages: FleetStageResult[];
  filesWritten: string[];
  passed: boolean;
  verificationRan: boolean;
  errorCode?: string;
  errorDetail?: string;
}

interface CommercialBlueprintSummary {
  id: string;
  titleAr: string;
  titleEn: string;
  language: string;
}

type V6ProgressPhase =
  | 'routing'
  | 'local_generation'
  | 'security_syntax_gates'
  | 'deterministic_verification'
  | 'accept'
  | 'rollback';

interface V6LiveProgress {
  planId: string;
  blueprintId: string;
  ticketId: string;
  ticketIndex: number;
  ticketCount: number;
  phase: V6ProgressPhase;
  status: 'running' | 'completed' | 'failed';
  percent: number;
  agentId: string | null;
}

interface V6TicketReportSummary {
  ticketId: string;
  ticketIndex: number;
  ticketCount: number;
  agentId: string;
  phase: 'accept' | 'rollback';
  passed: boolean;
  accepted: boolean;
  rolledBack: boolean;
  verificationRan: boolean;
}

interface V6ReportSummary {
  kind: 'ticket' | 'batch';
  planId: string;
  blueprintId: string;
  passed: boolean;
  verificationRan: boolean;
  filesWritten: string[];
  ticketId?: string;
  ticketIndex?: number;
  ticketCount?: number;
  agentId?: string;
  phase?: 'accept' | 'rollback';
  accepted?: boolean;
  rolledBack?: boolean;
  totalTickets?: number;
  executedTickets?: number;
  acceptedTickets?: number;
  rolledBackTickets?: number;
  tickets?: V6TicketReportSummary[];
  errorCode?: string;
  errorDetail?: string;
}

function splitCommaList(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

const TERMINAL_INGEST_STAGES = new Set(['PROMOTED', 'FAILED_CLOSED', 'NO_CHANGES']);

interface EnterpriseViewProps {
  language: Language;
}

export const EnterpriseView: React.FC<EnterpriseViewProps> = ({ language }) => {
  const tr = (key: Parameters<typeof t>[1]) => t(language, key);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [orders, setOrders] = useState<WorkOrder[]>([]);
  const [title, setTitle] = useState('');
  const [problem, setProblem] = useState('');
  const [targetLang, setTargetLang] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [repoPath, setRepoPath] = useState('');
  const [mode, setMode] = useState<'harden-only' | 'develop-feature' | 'full-evolve'>('harden-only');
  const [goal, setGoal] = useState('');
  const [ingestBusy, setIngestBusy] = useState(false);
  const [runs, setRuns] = useState<IngestRun[]>([]);
  const [stages, setStages] = useState<IngestStageEvent[]>([]);
  const [graphTarget, setGraphTarget] = useState('');
  const [graphResult, setGraphResult] = useState<GraphResult | null>(null);
  const [taintFindings, setTaintFindings] = useState<TaintFinding[] | null>(null);
  const [ledger, setLedger] = useState<LedgerVerification | null>(null);
  const [v3Busy, setV3Busy] = useState(false);
  const [metrics, setMetrics] = useState<RuntimeMetrics | null>(null);
  const [deepTech, setDeepTech] = useState<DeepTechData | null>(null);
  const [binaryPath, setBinaryPath] = useState('');
  const [inspection, setInspection] = useState<BinaryInspectionSummary | null>(null);
  const [frameHex, setFrameHex] = useState('010300000002c40b');
  const [frameSchema, setFrameSchema] = useState('[{"name":"slave","type":"uint8"},{"name":"func","type":"uint8"},{"name":"start","type":"uint16be"},{"name":"count","type":"uint16be"},{"name":"crc","type":"crc16_modbus"}]');
  const [frameResult, setFrameResult] = useState<DecodedFrame | null>(null);
  const [v5Busy, setV5Busy] = useState(false);

  const [fleetAgents, setFleetAgents] = useState<FleetAgentSummary[]>([]);
  const [fleetCapabilities, setFleetCapabilities] = useState<FleetCapabilities | null>(null);
  const [fleetTitle, setFleetTitle] = useState('');
  const [fleetMission, setFleetMission] = useState('');
  const [fleetTargetLanguage, setFleetTargetLanguage] = useState('');
  const [fleetFileHints, setFleetFileHints] = useState('');
  const [fleetMaxAgents, setFleetMaxAgents] = useState(3);
  const [fleetPlan, setFleetPlan] = useState<FleetMissionPlan | null>(null);
  const [fleetMode, setFleetMode] = useState<'advisory' | 'implement'>('advisory');
  const [fleetWorkspace, setFleetWorkspace] = useState('');
  const [fleetTargetFiles, setFleetTargetFiles] = useState('');
  const [fleetMaxStages, setFleetMaxStages] = useState(1);
  const [fleetReport, setFleetReport] = useState<FleetDispatchReport | null>(null);
  const [fleetBusy, setFleetBusy] = useState(false);
  const [fleetDispatchBusy, setFleetDispatchBusy] = useState(false);
  const [fleetError, setFleetError] = useState<string | null>(null);

  const [v6Blueprints, setV6Blueprints] = useState<CommercialBlueprintSummary[]>([]);
  const [v6BlueprintId, setV6BlueprintId] = useState('web-saas-rbac');
  const [v6Brief, setV6Brief] = useState('');
  const [v6Workspace, setV6Workspace] = useState('');
  const [v6TicketId, setV6TicketId] = useState('');
  const [v6Busy, setV6Busy] = useState(false);
  const [v6Error, setV6Error] = useState<string | null>(null);
  const [v6Progress, setV6Progress] = useState<Record<string, V6LiveProgress>>({});
  const [v6Report, setV6Report] = useState<V6ReportSummary | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [depRes, orderRes, runRes, metricsRes, deepTechRes, fleetAgentsRes, fleetCapsRes, blueprintsRes] = await Promise.all([
        fetch('/api/enterprise/departments'),
        fetch('/api/enterprise/work-orders'),
        fetch('/api/enterprise/ingest/runs'),
        fetch('/api/runtime/metrics'),
        fetch('/api/enterprise/deep-tech'),
        fetch('/api/fleet/agents'),
        fetch('/api/fleet/capabilities'),
        fetch('/api/commercial/blueprints'),
      ]);
      if (depRes.ok) setDepartments(((await depRes.json()) as { departments: Department[] }).departments);
      if (orderRes.ok) setOrders(((await orderRes.json()) as { workOrders: WorkOrder[] }).workOrders);
      if (runRes.ok) setRuns(((await runRes.json()) as { runs: IngestRun[] }).runs);
      if (metricsRes.ok) setMetrics((await metricsRes.json()) as RuntimeMetrics);
      if (deepTechRes.ok) setDeepTech((await deepTechRes.json()) as DeepTechData);
      if (fleetAgentsRes.ok) setFleetAgents(((await fleetAgentsRes.json()) as { agents: FleetAgentSummary[] }).agents);
      if (fleetCapsRes.ok) setFleetCapabilities((await fleetCapsRes.json()) as FleetCapabilities);
      if (blueprintsRes.ok) {
        const bpData = (await blueprintsRes.json()) as { blueprints: CommercialBlueprintSummary[] };
        setV6Blueprints(bpData.blueprints);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'request failed');
    }
  }, []);

  useEffect(() => {
    void refresh();
    const source = new EventSource('/api/events');
    source.addEventListener('work_order', (message) => {
      try {
        const frame = JSON.parse((message as MessageEvent).data) as { payload?: Record<string, unknown> };
        const payload = frame.payload;
        if (payload && payload.type === 'v6.ticket_progress') {
          const row: V6LiveProgress = {
            planId: String(payload.planId || ''),
            blueprintId: String(payload.blueprintId || ''),
            ticketId: String(payload.ticketId || ''),
            ticketIndex: Number(payload.ticketIndex || 0),
            ticketCount: Number(payload.ticketCount || 1),
            phase: payload.phase as V6ProgressPhase,
            status: payload.status as V6LiveProgress['status'],
            percent: Number(payload.percent || 0),
            agentId: typeof payload.agentId === 'string' ? payload.agentId : null,
          };
          if (row.ticketId) {
            setV6Progress((previous) => ({ ...previous, [row.ticketId]: row }));
          }
          return;
        }
        if (payload && payload.type === 'v6.ticket_complete') {
          const ticketId = String(payload.ticketId || '');
          if (ticketId) {
            setV6Progress((previous) => {
              const existing = previous[ticketId];
              return {
                ...previous,
                [ticketId]: {
                  planId: existing?.planId || String(payload.planId || ''),
                  blueprintId: existing?.blueprintId || String(payload.blueprintId || ''),
                  ticketId,
                  ticketIndex: existing?.ticketIndex ?? Number(payload.ticketIndex || 0),
                  ticketCount: existing?.ticketCount ?? Number(payload.ticketCount || 1),
                  phase: payload.passed ? 'accept' : 'rollback',
                  status: payload.passed ? 'completed' : 'failed',
                  percent: 100,
                  agentId: existing?.agentId ?? null,
                },
              };
            });
          }
          return;
        }
        if (payload && (payload.type === 'v6.batch_complete' || payload.type === 'fleet.stage' || payload.type === 'fleet.complete')) {
          return;
        }
      } catch {
        // Ignore malformed SSE frames and fall back to normal refresh.
      }
      void refresh();
    });
    source.addEventListener('ingest', (message) => {
      try {
        const frame = JSON.parse((message as MessageEvent).data) as { payload?: IngestStageEvent };
        const stage = frame.payload;
        if (!stage?.stage) return;
        setStages((previous) => [stage, ...previous].slice(0, 20));
        if (TERMINAL_INGEST_STAGES.has(stage.stage)) void refresh();
      } catch {
        // A malformed frame must not break the stream.
      }
    });
    return () => source.close();
  }, [refresh]);

  const createOrder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (title.trim().length < 2 || problem.trim().length < 5) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/enterprise/work-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title.trim(), problemStatement: problem.trim(), targetLang: targetLang.trim() || undefined, run: true }),
      });
      const data = (await response.json()) as { workOrder?: WorkOrder; error?: string };
      if (!response.ok || !data.workOrder) throw new Error(data.error || 'create failed');
      setTitle('');
      setProblem('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'create failed');
    } finally {
      setBusy(false);
    }
  };

  const runOrder = async (id: string) => {
    setBusy(true);
    try {
      await fetch(`/api/enterprise/work-orders/${encodeURIComponent(id)}/run`, { method: 'POST' });
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const runIngest = async (kind: 'audit' | 'evolve') => {
    const pathValue = repoPath.trim();
    if (pathValue.length < 2) {
      setError(tr('ent.ingestPath'));
      return;
    }
    if (kind === 'evolve' && mode === 'develop-feature' && goal.trim().length < 3) {
      setError(tr('ent.ingestGoal'));
      return;
    }
    setIngestBusy(true);
    setError(null);
    try {
      const response = await fetch(kind === 'audit' ? '/api/enterprise/ingest' : '/api/enterprise/ingest/evolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: pathValue, mode, goal: goal.trim() || undefined }),
      });
      const data = (await response.json()) as {
        code?: string;
        error?: string;
        outcome?: { status: string; errorCode?: string; errorDetail?: string };
      };
      if (!response.ok) throw new Error(`${data.code ? `${data.code}: ` : ''}${data.error || 'ingest failed'}`);
      const outcome = data.outcome;
      if (outcome && outcome.status !== 'promoted' && outcome.status !== 'no_changes') {
        throw new Error(`${outcome.errorCode || outcome.status}${outcome.errorDetail ? `: ${outcome.errorDetail}` : ''}`);
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ingest failed');
    } finally {
      setIngestBusy(false);
    }
  };

  const analyzeGraph = async () => {
    const pathValue = repoPath.trim();
    if (pathValue.length < 2) {
      setError(tr('ent.ingestPath'));
      return;
    }
    setV3Busy(true);
    setError(null);
    try {
      const response = await fetch('/api/enterprise/graph', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: pathValue, targetFile: graphTarget.trim() || undefined }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(`${data.code ? `${data.code}: ` : ''}${data.error || 'graph failed'}`);
      setGraphResult(data as GraphResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'graph failed');
    } finally {
      setV3Busy(false);
    }
  };

  const scanTaint = async () => {
    const pathValue = repoPath.trim();
    if (pathValue.length < 2) {
      setError(tr('ent.ingestPath'));
      return;
    }
    setV3Busy(true);
    setError(null);
    try {
      const response = await fetch('/api/security/taint-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: pathValue }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(`${data.code ? `${data.code}: ` : ''}${data.error || 'taint scan failed'}`);
      setTaintFindings((data.findings || []) as TaintFinding[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'taint scan failed');
    } finally {
      setV3Busy(false);
    }
  };

  const verifyLedger = async () => {
    setV3Busy(true);
    setError(null);
    try {
      const response = await fetch('/api/security/ledger');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'ledger check failed');
      setLedger(data.verification as LedgerVerification);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ledger check failed');
    } finally {
      setV3Busy(false);
    }
  };

  const inspectBinaryFile = async () => {
    const pathValue = binaryPath.trim();
    if (pathValue.length < 2) {
      setError(tr('v5.lab.invalidPath'));
      return;
    }
    setV5Busy(true);
    setError(null);
    try {
      const response = await fetch('/api/re/inspect-binary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: pathValue }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(`${data.code ? `${data.code}: ` : ''}${data.error || 'inspection failed'}`);
      setInspection(data as BinaryInspectionSummary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'inspection failed');
    } finally {
      setV5Busy(false);
    }
  };

  const decodeFrame = async () => {
    setV5Busy(true);
    setError(null);
    try {
      const schema = JSON.parse(frameSchema) as unknown;
      const response = await fetch('/api/re/decode-frame', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hex: frameHex.trim(), schema }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(`${data.code ? `${data.code}: ` : ''}${data.error || 'decode failed'}`);
      setFrameResult(data as DecodedFrame);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'decode failed');
    } finally {
      setV5Busy(false);
    }
  };

  const roleLabel = (role: FleetRole): string =>
    role === 'lead' ? tr('fleet.roleLead') : role === 'verifier' ? tr('fleet.roleVerifier') : tr('fleet.roleSpecialist');

  const confidenceLabel = (level: FleetMissionPlan['confidence']['level']): string =>
    level === 'high' ? tr('fleet.confidenceHigh') : level === 'medium' ? tr('fleet.confidenceMedium') : tr('fleet.confidenceLow');

  const routeFleet = async (event: React.FormEvent) => {
    event.preventDefault();
    const missionValue = fleetMission.trim();
    if (!missionValue) {
      setFleetError(tr('fleet.emptyMission'));
      return;
    }
    setFleetBusy(true);
    setFleetError(null);
    try {
      const response = await fetch('/api/fleet/route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mission: missionValue,
          title: fleetTitle.trim() || undefined,
          targetLanguage: fleetTargetLanguage.trim() || undefined,
          fileHints: splitCommaList(fleetFileHints),
          maxAgents: fleetMaxAgents,
          reportLanguage: language,
        }),
      });
      const data = (await response.json()) as { plan?: FleetMissionPlan; code?: string; error?: string };
      if (!response.ok || !data.plan) {
        throw new Error(`${data.code ? `${data.code}: ` : ''}${data.error || 'route failed'}`);
      }
      setFleetPlan(data.plan);
      setFleetReport(null);
    } catch (err) {
      setFleetError(err instanceof Error ? err.message : 'route failed');
    } finally {
      setFleetBusy(false);
    }
  };

  const dispatchFleet = async () => {
    if (!fleetPlan) return;
    const workspace = fleetWorkspace.trim();
    if (fleetMode === 'implement' && workspace.length < 2) {
      setFleetError(tr('fleet.noWorkspace'));
      return;
    }
    const targets = splitCommaList(fleetTargetFiles);
    if (fleetMode === 'implement' && targets.length === 0) {
      setFleetError(tr('fleet.noTargets'));
      return;
    }
    setFleetDispatchBusy(true);
    setFleetError(null);
    try {
      const response = await fetch('/api/fleet/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plan: fleetPlan,
          mode: fleetMode,
          workspaceDir: workspace || undefined,
          targetFiles: fleetMode === 'implement' ? targets : undefined,
          maxStages: fleetMaxStages,
        }),
      });
      const data = (await response.json()) as { report?: FleetDispatchReport; code?: string; error?: string };
      if (!response.ok || !data.report) {
        throw new Error(`${data.code ? `${data.code}: ` : ''}${data.error || 'dispatch failed'}`);
      }
      setFleetReport(data.report);
    } catch (err) {
      setFleetError(err instanceof Error ? err.message : 'dispatch failed');
    } finally {
      setFleetDispatchBusy(false);
    }
  };

  const v6PhaseLabel = (phase: V6ProgressPhase): string => {
    switch (phase) {
      case 'routing':
        return tr('v6.phase.routing');
      case 'local_generation':
        return tr('v6.phase.local_generation');
      case 'security_syntax_gates':
        return tr('v6.phase.security_syntax_gates');
      case 'deterministic_verification':
        return tr('v6.phase.deterministic_verification');
      case 'accept':
        return tr('v6.phase.accept');
      case 'rollback':
        return tr('v6.phase.rollback');
    }
  };

  const executeV6 = async (modeKind: 'ticket' | 'batch') => {
    const workspace = v6Workspace.trim();
    if (workspace.length < 2) {
      setV6Error(tr('fleet.noWorkspace'));
      return;
    }
    setV6Busy(true);
    setV6Error(null);
    setV6Progress({});
    setV6Report(null);
    try {
      const endpoint = modeKind === 'ticket' ? '/api/v6/execute-ticket' : '/api/v6/execute-batch';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          blueprintId: v6BlueprintId,
          brief: v6Brief.trim() || undefined,
          targetLang: language,
          workspaceDir: workspace,
          ...(modeKind === 'ticket' ? { ticketId: v6TicketId.trim() || 'T1.1' } : {}),
        }),
      });
      const data = (await response.json()) as { report?: V6ReportSummary; code?: string; error?: string };
      if (!response.ok || !data.report) {
        throw new Error(`${data.code ? `${data.code}: ` : ''}${data.error || 'v6 execution failed'}`);
      }
      const finalRows: Record<string, V6LiveProgress> = {};
      const finalTickets: V6TicketReportSummary[] =
        data.report.kind === 'batch' && Array.isArray(data.report.tickets)
          ? data.report.tickets
          : data.report.ticketId
            ? [data.report as V6TicketReportSummary]
            : [];
      for (const ticket of finalTickets) {
        if (!ticket.ticketId) continue;
        finalRows[ticket.ticketId] = {
          planId: data.report.planId,
          blueprintId: data.report.blueprintId,
          ticketId: ticket.ticketId,
          ticketIndex: Number(ticket.ticketIndex || 0),
          ticketCount: Number(ticket.ticketCount || 1),
          phase: ticket.phase === 'rollback' ? 'rollback' : 'accept',
          status: ticket.passed ? 'completed' : 'failed',
          percent: 100,
          agentId: ticket.agentId || null,
        };
      }
      if (Object.keys(finalRows).length > 0) setV6Progress(finalRows);
      setV6Report(data.report);
    } catch (err) {
      setV6Error(err instanceof Error ? err.message : 'v6 execution failed');
    } finally {
      setV6Busy(false);
    }
  };

  return (
    <main dir={language === 'ar' ? 'rtl' : 'ltr'} className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 space-y-5">
      <header className="space-y-1">
        <h1 className="flex items-center gap-2 text-lg font-semibold text-slate-100">
          <Building2 className="h-5 w-5 text-cyan-400" aria-hidden="true" />
          {tr('ent.title')}
        </h1>
        <p className="text-xs text-slate-400">{tr('ent.subtitle')}</p>
      </header>

      {error && <p className="rounded border border-rose-700 bg-rose-950/40 px-3 py-2 text-xs text-rose-300">{error}</p>}

      <section
        aria-label={tr('v4.strip.title')}
        data-testid="enterprise-runtime-strip"
        className="rounded-lg border border-cyan-900 bg-cyan-950/20 px-3 py-2"
      >
        <h2 className="mb-1 text-xs font-semibold text-cyan-300">{tr('v4.strip.title')}</h2>
        {metrics ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-300">
            <span>{tr('v4.strip.cache')}: {Math.round(metrics.cache.hitRate * 100)}%</span>
            <span>{tr('v4.strip.saved')}: {metrics.cache.savedMs} ms</span>
            <span>{tr('v4.strip.blocked')}: {metrics.grounding.blockedHallucinations}</span>
            <span>{tr('v4.strip.stagnation')}: {metrics.healing.stagnationBreaks}</span>
            <span>{tr('v4.strip.brains')}: {metrics.brains.allDedicatedReady ? tr('v4.strip.ready') : tr('v4.strip.partial')} ({metrics.brains.installedCount})</span>
            <span>{tr('v4.strip.workspaces')}: {metrics.workspaces.cleaned}</span>
          </div>
        ) : (
          <p className="text-[11px] text-slate-500">{tr('v4.strip.none')}</p>
        )}
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
          <h2 className="mb-3 text-sm font-medium text-slate-200">{tr('ent.newOrder')}</h2>
          <form onSubmit={createOrder} className="space-y-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={tr('ent.titleField')}
              className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
            />
            <textarea
              value={problem}
              onChange={(e) => setProblem(e.target.value)}
              placeholder={tr('ent.problemField')}
              rows={4}
              className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
            />
            <input
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              placeholder={tr('ent.targetLang')}
              className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded bg-cyan-500 px-3 py-2 text-xs font-semibold text-slate-950 disabled:opacity-50"
            >
              {tr('ent.create')}
            </button>
          </form>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
          <h2 className="mb-3 text-sm font-medium text-slate-200">{tr('ent.departments')}</h2>
          <div className="space-y-2">
            {departments.map((dep) => (
              <div key={dep.id} className="rounded border border-slate-800 px-2 py-1.5 text-[11px]">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-200">{language === 'ar' ? dep.labelAr : dep.labelEn}</span>
                  <span className="font-mono text-cyan-400">{dep.brainRole}</span>
                </div>
                <div className="text-slate-500">{tr('ent.contracts')}: {dep.rules.slice(0, 2).join(' · ')}</div>
                <div className="text-slate-500">{tr('ent.gates')}: {dep.verificationGates.slice(0, 2).join(' · ')}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
        <h2 className="mb-3 text-sm font-medium text-slate-200">{tr('ent.workOrders')}</h2>
        {orders.length === 0 ? (
          <p className="text-xs text-slate-500">{tr('ent.noOrders')}</p>
        ) : (
          <div className="space-y-2">
            {orders.map((order) => (
              <div key={order.id} className="rounded border border-slate-800 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-slate-100">{order.title}</span>
                  <span className="flex items-center gap-2">
                    <span className="text-cyan-400">{tr('ent.stage')}: {order.stage}</span>
                    {order.stage === 'BACKLOG' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void runOrder(order.id)}
                        className="inline-flex items-center gap-1 rounded border border-cyan-700 px-2 py-1 text-[11px] text-cyan-200"
                      >
                        <Play className="h-3 w-3" aria-hidden="true" /> {tr('ent.run')}
                      </button>
                    )}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  {tr('ent.activeDeps')}: {order.departmentIds.join(', ')}
                  {order.finalScore !== undefined && ` · ${tr('ent.score')}: ${order.finalScore}`}
                  {order.testsRun !== undefined && ` · ${tr('ent.tests')}: ${order.testsRun}`}
                </div>
                {order.errorCode && (
                  <div className="mt-1 flex items-center gap-1 text-[11px] text-rose-400">
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                    {tr('ent.error')}: {order.errorCode} — {order.errorDetail}
                  </div>
                )}
                {order.blueprint && <p className="mt-1 text-[11px] text-slate-400">{order.blueprint.slice(0, 200)}</p>}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-lg border border-slate-800 bg-slate-950/60 p-4" aria-label={tr('ent.ingest')}>
        <h2 className="mb-1 text-sm font-medium text-slate-200">{tr('ent.ingest')}</h2>
        <p className="mb-3 text-[11px] text-slate-500">{tr('ent.ingestHint')}</p>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <input
              value={repoPath}
              onChange={(e) => setRepoPath(e.target.value)}
              placeholder={tr('ent.ingestPath')}
              className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
            />
            <div className="flex flex-wrap gap-2">
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as typeof mode)}
                aria-label={tr('ent.ingestMode')}
                className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
              >
                <option value="harden-only">{tr('ent.mode.harden')}</option>
                <option value="develop-feature">{tr('ent.mode.feature')}</option>
                <option value="full-evolve">{tr('ent.mode.full')}</option>
              </select>
              <button
                type="button"
                disabled={ingestBusy}
                onClick={() => void runIngest('audit')}
                className="rounded border border-cyan-700 px-3 py-1.5 text-xs text-cyan-200 disabled:opacity-50"
              >
                {tr('ent.ingestAudit')}
              </button>
              <button
                type="button"
                disabled={ingestBusy}
                onClick={() => void runIngest('evolve')}
                className="rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-50"
              >
                {tr('ent.ingestEvolve')}
              </button>
            </div>
            <input
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder={tr('ent.ingestGoal')}
              className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
            />
            <div>
              <h3 className="mb-1 text-[11px] font-medium text-slate-300">{tr('ent.ingestStages')}</h3>
              {stages.length === 0 ? (
                <p className="text-[11px] text-slate-500">{tr('ent.ingestNoStages')}</p>
              ) : (
                <div className="space-y-1">
                  {stages.map((stage) => (
                    <div
                      key={`${stage.runId}-${stage.at}-${stage.stage}`}
                      className={`rounded border px-2 py-1 font-mono text-[11px] ${
                        stage.stage === 'FAILED_CLOSED'
                          ? 'border-rose-800 bg-rose-950/40 text-rose-300'
                          : 'border-slate-800 text-slate-400'
                      }`}
                    >
                      {stage.stage} — {stage.detail}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div>
            <h3 className="mb-1 text-[11px] font-medium text-slate-300">{tr('ent.ingestRuns')}</h3>
            {runs.length === 0 ? (
              <p className="text-[11px] text-slate-500">{tr('ent.ingestNoRuns')}</p>
            ) : (
              <div className="space-y-2">
                {runs.map((run) => (
                  <div key={run.id} className="rounded border border-slate-800 px-3 py-2 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-cyan-400">{run.kind}{run.mode ? ` · ${run.mode}` : ''}</span>
                      <span className={run.status === 'failed_closed' ? 'text-rose-400' : 'text-emerald-400'}>
                        {tr('ent.ingestStatus')}: {run.status}
                      </span>
                    </div>
                    <div className="mt-1 break-all text-slate-500">{run.repoPath}</div>
                    <div className="mt-1 text-slate-400">
                      {tr('ent.score')}: {run.baseline?.score ?? '—'}
                      {run.final ? ` → ${run.final.score}` : ''}
                      {' · '}
                      {tr('ent.tests')}: {run.final?.testsPassed ?? run.baseline?.testsPassed ?? 0}/
                      {run.final?.testsExecuted ?? run.baseline?.testsExecuted ?? 0}
                      {run.changedFiles.length > 0 && ` · ${tr('ent.ingestChanged')}: ${run.changedFiles.length}`}
                    </div>
                    {run.errorCode && (
                      <div className="mt-1 text-rose-400">
                        {tr('ent.error')}: {run.errorCode} — {run.errorDetail}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-2" aria-label={tr('ent.graph.title')}>
          <h2 className="text-sm font-medium text-slate-200">{tr('ent.graph.title')}</h2>
          <p className="text-[11px] text-slate-500">{tr('ent.graph.hint')}</p>
          <input
            value={graphTarget}
            onChange={(event) => setGraphTarget(event.target.value)}
            placeholder={tr('ent.graph.target')}
            className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
          />
          <button
            type="button"
            disabled={v3Busy}
            onClick={() => void analyzeGraph()}
            className="rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-50"
          >
            {tr('ent.graph.analyze')}
          </button>
          {graphResult ? (
            <div className="space-y-1 text-[11px] text-slate-300" data-testid="enterprise-graph-result">
              <div>{tr('ent.graph.nodes')}: {graphResult.nodes} · {tr('ent.graph.edges')}: {graphResult.edges}</div>
              <div>{tr('ent.graph.cycles')}: {graphResult.cycles.length} · {tr('ent.graph.direct')}: {graphResult.blastRadius?.directDependents.length ?? 0} · {tr('ent.graph.transitive')}: {graphResult.blastRadius?.transitiveDependents.length ?? 0}</div>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">{tr('ent.graph.noResult')}</p>
          )}
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-2" aria-label={tr('ent.taint.title')}>
          <h2 className="text-sm font-medium text-slate-200">{tr('ent.taint.title')}</h2>
          <p className="text-[11px] text-slate-500">{tr('ent.taint.hint')}</p>
          <button
            type="button"
            disabled={v3Busy}
            onClick={() => void scanTaint()}
            className="rounded border border-cyan-700 px-3 py-1.5 text-xs text-cyan-200 disabled:opacity-50"
          >
            {tr('ent.taint.scan')}
          </button>
          <div className="max-h-40 space-y-1 overflow-y-auto" data-testid="enterprise-taint-findings">
            {taintFindings === null ? (
              <p className="text-[11px] text-slate-500">{tr('ent.taint.none')}</p>
            ) : taintFindings.length === 0 ? (
              <p className="text-[11px] text-emerald-400">{tr('ent.taint.none')}</p>
            ) : (
              taintFindings.slice(0, 12).map((finding) => (
                <div key={finding.id} className="rounded border border-rose-900 bg-rose-950/20 px-2 py-1 text-[10px] text-rose-300">
                  <span className="font-mono">{finding.cweId}</span> {finding.file}:{finding.line}
                  <div className="text-slate-400">{tr('ent.taint.remediation')}: {finding.remediation}</div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-2" aria-label={tr('ent.ledger.title')}>
          <h2 className="text-sm font-medium text-slate-200">{tr('ent.ledger.title')}</h2>
          <button
            type="button"
            disabled={v3Busy}
            onClick={() => void verifyLedger()}
            className="rounded border border-emerald-700 px-3 py-1.5 text-xs text-emerald-300 disabled:opacity-50"
          >
            {tr('ent.ledger.verify')}
          </button>
          {ledger ? (
            <div className="space-y-1 text-[11px] text-slate-300" data-testid="enterprise-ledger-result">
              <div className={ledger.valid ? 'text-emerald-400' : 'text-rose-400'}>
                {ledger.valid ? tr('ent.ledger.valid') : tr('ent.ledger.invalid')} · {tr('ent.ledger.entries')}: {ledger.entries}
              </div>
              <div>{tr('ent.ledger.seq')}: {ledger.firstSeq ?? '—'} → {ledger.lastSeq ?? '—'}</div>
              <div>{tr('ent.ledger.detail')}: {ledger.detail}</div>
              {ledger.brokenSequenceAt !== null && <div className="text-rose-400">{tr('ent.ledger.brokenSeq')} {ledger.brokenSequenceAt}</div>}
              {ledger.brokenHashAt !== null && <div className="text-rose-400">{tr('ent.ledger.brokenHash')} {ledger.brokenHashAt}</div>}
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">{tr('ent.graph.noResult')}</p>
          )}
        </div>
      </section>

      <section
        className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-3"
        aria-label={tr('v5.lab.title')}
        data-testid="enterprise-v5-lab"
      >
        <header className="space-y-1">
          <h2 className="text-sm font-semibold text-slate-100">{tr('v5.lab.title')}</h2>
          <p className="text-[11px] text-slate-500">{tr('v5.lab.hint')}</p>
        </header>

        <div className="grid gap-3 lg:grid-cols-3">
          <div className="space-y-1" data-testid="v5-divisions">
            <h3 className="text-[11px] font-medium text-cyan-300">{tr('v5.lab.divisions')}</h3>
            {deepTech?.divisions.map((division) => (
              <div key={division.id} className="rounded border border-slate-800 px-2 py-1 text-[11px] text-slate-300">
                {language === 'ar' ? division.labelAr : division.labelEn}
                <span className="ms-2 font-mono text-slate-500">{division.languages.join(' · ')}</span>
              </div>
            )) || <p className="text-[11px] text-slate-500">{tr('v5.lab.noResult')}</p>}
          </div>

          <div className="space-y-1" data-testid="v5-layers">
            <h3 className="text-[11px] font-medium text-cyan-300">{tr('v5.lab.layers')}</h3>
            {deepTech?.layers.map((layer, index) => (
              <div key={layer.id} className="rounded border border-slate-800 px-2 py-1 text-[11px] text-slate-300">
                L{index + 1}: {language === 'ar' ? layer.labelAr : layer.labelEn}
                <div className="font-mono text-[10px] text-slate-500">{layer.technologies.slice(0, 6).join(' · ')}</div>
              </div>
            )) || <p className="text-[11px] text-slate-500">{tr('v5.lab.noResult')}</p>}
            <h3 className="pt-2 text-[11px] font-medium text-cyan-300">{tr('v5.lab.reTracks')}</h3>
            <p className="font-mono text-[10px] text-slate-500">
              {deepTech?.reTracks.map((track) => (language === 'ar' ? track.labelAr : track.labelEn)).join(' · ') || '—'}
            </p>
          </div>

          <div className="space-y-2" data-testid="v5-inspector">
            <h3 className="text-[11px] font-medium text-cyan-300">{tr('v5.lab.inspector')}</h3>
            <input
              value={binaryPath}
              onChange={(event) => setBinaryPath(event.target.value)}
              placeholder={tr('v5.lab.path')}
              className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
            />
            <button
              type="button"
              disabled={v5Busy}
              onClick={() => void inspectBinaryFile()}
              className="rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-50"
            >
              {tr('v5.lab.inspect')}
            </button>
            {inspection ? (
              <div className="space-y-1 text-[11px] text-slate-300" data-testid="v5-inspection-result">
                <div>{tr('v5.lab.format')}: <span className="font-mono text-cyan-400">{inspection.format}</span></div>
                <div>{tr('v5.lab.entropy')}: {inspection.entropy.length} · {tr('v5.lab.strings')}: {inspection.strings.length}</div>
                <div>{inspection.cache?.hit ? tr('v5.lab.cacheHit') : tr('v5.lab.cacheMiss')}</div>
                <div className="text-slate-500">{tr('v5.lab.recommendation')}: {inspection.recommendation[0]}</div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">{tr('v5.lab.noResult')}</p>
            )}
          </div>
        </div>

        <div className="grid gap-2 lg:grid-cols-3" data-testid="v5-frame-decoder">
          <input
            value={frameHex}
            onChange={(event) => setFrameHex(event.target.value)}
            placeholder={tr('v5.lab.frameHex')}
            className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
          />
          <input
            value={frameSchema}
            onChange={(event) => setFrameSchema(event.target.value)}
            placeholder={tr('v5.lab.frameSchema')}
            className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-100"
          />
          <button
            type="button"
            disabled={v5Busy}
            onClick={() => void decodeFrame()}
            className="rounded border border-emerald-700 px-3 py-1.5 text-xs text-emerald-300 disabled:opacity-50"
          >
            {tr('v5.lab.decode')}
          </button>
        </div>
        {frameResult && (
          <div className="rounded border border-slate-800 px-2 py-1.5 text-[11px] text-slate-300" data-testid="v5-frame-result">
            {tr('v5.lab.frameResult')}: {frameResult.bytes} bytes · {tr('v5.lab.crc')}: {String(frameResult.crcValid)}
          </div>
        )}
      </section>

      <section
        className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-4"
        aria-label={tr('fleet.title')}
        data-testid="enterprise-fleet"
      >
        <header className="space-y-1">
          <h2 className="text-sm font-semibold text-slate-100">{tr('fleet.title')}</h2>
          <p className="text-[11px] text-slate-500">{tr('fleet.hint')}</p>
        </header>

        {fleetError && (
          <p className="rounded border border-rose-700 bg-rose-950/40 px-3 py-2 text-xs text-rose-300" data-testid="fleet-error">
            {fleetError}
          </p>
        )}

        <div className="grid gap-3 lg:grid-cols-3">
          <div className="space-y-2" data-testid="fleet-capabilities">
            <h3 className="text-[11px] font-medium text-cyan-300">{tr('fleet.capabilities')}</h3>
            {fleetCapabilities ? (
              <div className="space-y-1 rounded border border-slate-800 px-2 py-1.5 text-[11px] text-slate-300">
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  <span>{tr('fleet.languages')}: {fleetCapabilities.stats.languageCount}</span>
                  <span>{tr('fleet.algorithms')}: {fleetCapabilities.stats.algorithmFamilyCount}</span>
                  <span>{tr('fleet.dataStructures')}: {fleetCapabilities.stats.dataStructureCount}</span>
                  <span>{tr('fleet.mathDomains')}: {fleetCapabilities.stats.mathDomainCount}</span>
                  <span>{tr('fleet.dataFormats')}: {fleetCapabilities.stats.dataFormatCount}</span>
                </div>
                <div className="text-slate-400">
                  {tr('fleet.coverage')}: {fleetCapabilities.coverage.coveredLanguages.length}/{fleetCapabilities.coverage.languageCount}
                  {' · '}
                  {fleetCapabilities.coverage.implementableAgents}/{fleetCapabilities.coverage.agentCount} {tr('fleet.implementable')}
                  {' · '}
                  {fleetCapabilities.coverage.ecosystemsMapped}/{fleetCapabilities.coverage.ecosystemCount}
                </div>
                <div className={fleetCapabilities.catalogIssues.length === 0 ? 'text-emerald-400' : 'text-rose-400'}>
                  {fleetCapabilities.catalogIssues.length === 0
                    ? tr('fleet.catalogOk')
                    : `${tr('fleet.catalogIssues')}: ${fleetCapabilities.catalogIssues.length}`}
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500">{tr('v4.strip.none')}</p>
            )}
          </div>

          <div className="space-y-1 lg:col-span-2" data-testid="fleet-agent-list">
            <h3 className="text-[11px] font-medium text-cyan-300">
              {tr('fleet.agents')} ({fleetAgents.length})
            </h3>
            <div className="max-h-56 space-y-1 overflow-y-auto">
              {fleetAgents.map((agent) => (
                <div
                  key={agent.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 px-2 py-1 text-[11px]"
                >
                  <span className="text-slate-200">
                    {language === 'ar' ? agent.labelAr : agent.labelEn}
                    <span className="ms-2 font-mono text-slate-500">{agent.id}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-1 text-[10px]">
                    <span className="rounded border border-slate-700 px-1 text-slate-400">{agent.brainRole}</span>
                    <span
                      className={`rounded border px-1 ${
                        agent.canImplement ? 'border-emerald-800 text-emerald-300' : 'border-amber-800 text-amber-300'
                      }`}
                    >
                      {agent.canImplement ? tr('fleet.implementable') : tr('fleet.advisoryOnly')}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <form onSubmit={routeFleet} className="space-y-2" data-testid="fleet-route-form">
          <h3 className="text-[11px] font-medium text-cyan-300">{tr('fleet.plan')}</h3>
          <div className="grid gap-2 lg:grid-cols-3">
            <input
              value={fleetTitle}
              onChange={(event) => setFleetTitle(event.target.value)}
              placeholder={tr('fleet.titleField')}
              aria-label={tr('fleet.titleField')}
              data-testid="fleet-title-input"
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
            />
            <input
              value={fleetTargetLanguage}
              onChange={(event) => setFleetTargetLanguage(event.target.value)}
              placeholder={tr('fleet.targetLanguage')}
              aria-label={tr('fleet.targetLanguage')}
              data-testid="fleet-target-language"
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
            />
            <input
              value={fleetFileHints}
              onChange={(event) => setFleetFileHints(event.target.value)}
              placeholder={tr('fleet.fileHints')}
              aria-label={tr('fleet.fileHints')}
              data-testid="fleet-file-hints"
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
            />
          </div>
          <textarea
            value={fleetMission}
            onChange={(event) => setFleetMission(event.target.value)}
            placeholder={tr('fleet.missionPlaceholder')}
            aria-label={tr('fleet.mission')}
            data-testid="fleet-mission-input"
            rows={3}
            className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
          />
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex items-center gap-2 text-[11px] text-slate-400">
              {tr('fleet.maxAgents')}
              <select
                value={fleetMaxAgents}
                onChange={(event) => setFleetMaxAgents(Number(event.target.value))}
                aria-label={tr('fleet.maxAgents')}
                data-testid="fleet-max-agents"
                className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              disabled={fleetBusy}
              data-testid="fleet-route-button"
              className="rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-50"
            >
              {fleetBusy ? tr('fleet.routing') : tr('fleet.route')}
            </button>
          </div>
        </form>

        {fleetPlan ? (
          <div className="space-y-2 rounded border border-slate-800 px-3 py-2 text-[11px] text-slate-300" data-testid="fleet-plan">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-slate-100">{fleetPlan.title}</span>
              <span className="font-mono text-cyan-400">{fleetPlan.id}</span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-400">
              <span>
                {tr('fleet.lead')}: {language === 'ar' ? fleetPlan.squad[0]?.labelAr : fleetPlan.squad[0]?.labelEn}
              </span>
              <span>
                {tr('fleet.confidence')}: {confidenceLabel(fleetPlan.confidence.level)} ({fleetPlan.confidence.score})
              </span>
              <span>
                {tr('fleet.detectedLangs')}:{' '}
                {fleetPlan.detectedLanguages.length > 0 ? fleetPlan.detectedLanguages.join(', ') : tr('fleet.noneDetected')}
              </span>
              <span>
                {tr('fleet.reportLanguage')}: {fleetPlan.reportLanguage}
              </span>
            </div>
            <div>
              <h4 className="font-medium text-slate-300">{tr('fleet.squad')}</h4>
              <div className="mt-1 space-y-1">
                {fleetPlan.squad.map((member) => (
                  <div key={member.agentId} className="rounded border border-slate-800 px-2 py-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-slate-200">{language === 'ar' ? member.labelAr : member.labelEn}</span>
                      <span className="text-slate-500">
                        {roleLabel(member.role)} · {tr('fleet.score')}: {member.score} · {member.brainRole}
                        {member.forced ? ' · forced' : ''}
                      </span>
                    </div>
                    {member.matchedKeywords.length > 0 && (
                      <div className="text-[10px] text-slate-500">{member.matchedKeywords.join(', ')}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h4 className="font-medium text-slate-300">
                {tr('fleet.stages')} ({fleetPlan.stages.length})
              </h4>
              <div className="mt-1 space-y-1">
                {fleetPlan.stages.map((stage) => (
                  <div
                    key={stage.index}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 px-2 py-1"
                  >
                    <span>{language === 'ar' ? stage.titleAr : stage.titleEn}</span>
                    <span className="font-mono text-slate-500">
                      {tr('fleet.promptChars')}: {stage.promptChars}/{fleetPlan.maxPromptChars}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            {fleetPlan.needsMoreContext.length > 0 && (
              <div className="rounded border border-amber-900 bg-amber-950/20 px-2 py-1 text-amber-300">
                <span className="font-medium">{tr('fleet.needsContext')}:</span>
                <ul className="mt-1 list-disc ps-4">
                  {fleetPlan.needsMoreContext.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <p className="text-[11px] text-slate-500" data-testid="fleet-plan-empty">
            {tr('fleet.noPlan')}
          </p>
        )}

        <div className="space-y-2 rounded border border-slate-800 px-3 py-2" data-testid="fleet-dispatch">
          <h3 className="text-[11px] font-medium text-cyan-300">{tr('fleet.dispatch')}</h3>
          <p className="text-[11px] text-slate-500">{tr('fleet.dispatchHint')}</p>
          <div className="grid gap-2 lg:grid-cols-2">
            <label className="flex items-center gap-2 text-[11px] text-slate-400">
              {tr('fleet.mode')}
              <select
                value={fleetMode}
                onChange={(event) => setFleetMode(event.target.value as 'advisory' | 'implement')}
                aria-label={tr('fleet.mode')}
                data-testid="fleet-mode-select"
                className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
              >
                <option value="advisory">{tr('fleet.modeAdvisory')}</option>
                <option value="implement">{tr('fleet.modeImplement')}</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-[11px] text-slate-400">
              {tr('fleet.maxStages')}
              <select
                value={fleetMaxStages}
                onChange={(event) => setFleetMaxStages(Number(event.target.value))}
                aria-label={tr('fleet.maxStages')}
                data-testid="fleet-max-stages"
                className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
          </div>
          <input
            value={fleetWorkspace}
            onChange={(event) => setFleetWorkspace(event.target.value)}
            placeholder={tr('fleet.workspace')}
            aria-label={tr('fleet.workspace')}
            data-testid="fleet-workspace"
            className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
          />
          <input
            value={fleetTargetFiles}
            onChange={(event) => setFleetTargetFiles(event.target.value)}
            placeholder={tr('fleet.targetFiles')}
            aria-label={tr('fleet.targetFiles')}
            data-testid="fleet-target-files"
            className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
          />
          <button
            type="button"
            disabled={fleetDispatchBusy || !fleetPlan}
            onClick={() => void dispatchFleet()}
            data-testid="fleet-dispatch-button"
            className="rounded bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-50"
          >
            {fleetDispatchBusy ? tr('fleet.dispatching') : tr('fleet.dispatchBtn')}
          </button>

          {fleetReport ? (
            <div className="space-y-1 rounded border border-slate-800 px-2 py-1.5 text-[11px] text-slate-300" data-testid="fleet-report">
              <div className={fleetReport.passed ? 'text-emerald-400' : 'text-rose-400'}>
                {fleetReport.passed ? tr('fleet.passed') : tr('fleet.failed')} · {fleetReport.mode} · {fleetReport.planId}
              </div>
              <div>
                {tr('fleet.filesWritten')}: {fleetReport.filesWritten.length > 0 ? fleetReport.filesWritten.join(', ') : '—'}
              </div>
              <div>
                {tr('fleet.verification')}: {tr('fleet.verificationNotRun')}
              </div>
              {fleetReport.errorCode && (
                <div className="text-rose-400">
                  {tr('fleet.errorCode')}: {fleetReport.errorCode} — {fleetReport.errorDetail}
                </div>
              )}
              <div className="space-y-1">
                {fleetReport.stages.map((stage) => (
                  <div key={`${stage.index}-${stage.agentId}`} className="rounded border border-slate-800 px-2 py-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        #{stage.index} {stage.agentId} · {roleLabel(stage.role)}
                      </span>
                      <span className={stage.status === 'completed' ? 'text-emerald-400' : 'text-rose-400'}>
                        {stage.status === 'completed' ? tr('fleet.passed') : tr('fleet.failed')}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {tr('fleet.model')}: {stage.modelUsed || '—'} · {tr('fleet.duration')}: {stage.durationMs} ·{' '}
                      {tr('fleet.citations')}: {stage.citationsChecked ?? 0}
                    </div>
                    {stage.errorCode && (
                      <div className="text-rose-400">
                        {tr('fleet.errorCode')}: {stage.errorCode} — {stage.errorDetail}
                      </div>
                    )}
                    {stage.advisory && (
                      <div className="mt-1 space-y-1">
                        <div>
                          <span className="text-slate-400">{tr('fleet.summary')}:</span> {stage.advisory.summary}
                        </div>
                        <div>
                          <span className="text-slate-400">{tr('fleet.findings')}:</span>{' '}
                          {stage.advisory.findings.length === 0
                            ? tr('fleet.noFindings')
                            : stage.advisory.findings
                                .map(
                                  (finding) =>
                                    `${finding.claim}${finding.file ? ` (${finding.file}${finding.line ? `:${finding.line}` : ''})` : ''}`,
                                )
                                .join(' · ')}
                        </div>
                        {stage.advisory.unresolved.length > 0 && (
                          <div>
                            <span className="text-slate-400">{tr('fleet.unresolved')}:</span>{' '}
                            {stage.advisory.unresolved.join(' · ')}
                          </div>
                        )}
                      </div>
                    )}
                    {stage.implementation && (
                      <div className="mt-1 space-y-1">
                        <div>
                          <span className="text-slate-400">{tr('fleet.summary')}:</span>{' '}
                          {stage.implementation.architectureSummary}
                        </div>
                        {stage.implementation.unresolved.length > 0 && (
                          <div>
                            <span className="text-slate-400">{tr('fleet.unresolved')}:</span>{' '}
                            {stage.implementation.unresolved.join(' · ')}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500" data-testid="fleet-report-empty">
              {tr('fleet.noReport')}
            </p>
          )}
        </div>

        <div data-testid="enterprise-v6">
          <div className="space-y-2 rounded border border-slate-800 px-3 py-2" data-testid="v6-pipeline-panel">
          <h3 className="text-[11px] font-medium text-cyan-300">{tr('v6.title')}</h3>
          <p className="text-[11px] text-slate-500">{tr('v6.hint')}</p>
          {v6Error && (
            <p className="rounded border border-rose-700 bg-rose-950/40 px-3 py-2 text-xs text-rose-300" data-testid="v6-error">
              {v6Error}
            </p>
          )}
          <div className="grid gap-2 lg:grid-cols-3">
            <select
              value={v6BlueprintId}
              onChange={(event) => setV6BlueprintId(event.target.value)}
              aria-label={tr('v6.blueprint')}
              data-testid="v6-blueprint-select"
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
            >
              {v6Blueprints.length > 0 ? (
                v6Blueprints.map((bp) => (
                  <option key={bp.id} value={bp.id}>
                    {language === 'ar' ? bp.titleAr : bp.titleEn} ({bp.id})
                  </option>
                ))
              ) : (
                <option value="web-saas-rbac">web-saas-rbac</option>
              )}
            </select>
            <input
              value={v6Workspace}
              onChange={(event) => setV6Workspace(event.target.value)}
              placeholder={tr('v6.workspace')}
              aria-label={tr('v6.workspace')}
              data-testid="v6-workspace-input"
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
            />
            <input
              value={v6TicketId}
              onChange={(event) => setV6TicketId(event.target.value)}
              placeholder={tr('v6.ticketId')}
              aria-label={tr('v6.ticketId')}
              data-testid="v6-ticket-input"
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
            />
          </div>
          <input
            value={v6Brief}
            onChange={(event) => setV6Brief(event.target.value)}
            placeholder={tr('v6.briefPlaceholder')}
            aria-label={tr('v6.brief')}
            data-testid="v6-brief-input"
            className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={v6Busy}
              onClick={() => void executeV6('ticket')}
              data-testid="v6-execute-ticket-button"
              className="rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-50"
            >
              {v6Busy ? tr('v6.executing') : tr('v6.executeTicket')}
            </button>
            <button
              type="button"
              disabled={v6Busy}
              onClick={() => void executeV6('batch')}
              data-testid="v6-execute-batch-button"
              className="rounded bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-50"
            >
              {v6Busy ? tr('v6.executing') : tr('v6.executeBatch')}
            </button>
          </div>

          {Object.keys(v6Progress).length > 0 && (
            <div className="space-y-2 rounded border border-slate-800 px-2 py-2 text-[11px]" data-testid="v6-progress">
              <h4 className="text-[11px] font-medium text-cyan-300">{tr('v6.progress')}</h4>
              {Object.values(v6Progress)
                .sort((a, b) => a.ticketIndex - b.ticketIndex)
                .map((row) => (
                  <div key={row.ticketId} className="space-y-1" data-testid={`v6-progress-row-${row.ticketId}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-slate-300">
                      <span>
                        {tr('v6.ticketLabel')} {row.ticketId} · {v6PhaseLabel(row.phase)} ({row.ticketIndex + 1}/{row.ticketCount})
                      </span>
                      <span className="font-mono text-cyan-400">
                        {row.percent}%{row.agentId ? ` · ${row.agentId}` : ''}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded bg-slate-800" data-testid="v6-progress-bar">
                      <div
                        className={`h-full transition-all duration-200 ${
                          row.status === 'failed'
                            ? 'bg-rose-500'
                            : row.phase === 'accept'
                              ? 'bg-emerald-500'
                              : 'bg-cyan-500'
                        }`}
                        style={{ width: `${Math.max(0, Math.min(100, row.percent))}%` }}
                      />
                    </div>
                  </div>
                ))}
            </div>
          )}

          {v6Report ? (
            <div className="space-y-1 rounded border border-slate-800 px-2 py-1.5 text-[11px] text-slate-300" data-testid="v6-report">
              <div className={v6Report.passed ? 'text-emerald-400' : 'text-rose-400'}>
                {v6Report.passed ? tr('fleet.passed') : tr('fleet.failed')} ·{' '}
                {v6Report.accepted ? tr('v6.accepted') : v6Report.rolledBack ? tr('v6.rolledBack') : v6Report.kind} ·{' '}
                {tr('v6.verificationRan')}={String(v6Report.verificationRan)}
              </div>
              {v6Report.kind === 'batch' && (
                <div>
                  {tr('v6.batchSummary')}: {v6Report.acceptedTickets ?? 0}/{v6Report.totalTickets ?? 0} {tr('v6.accepted')}
                </div>
              )}
              <div>
                {tr('fleet.filesWritten')}: {v6Report.filesWritten.length > 0 ? v6Report.filesWritten.join(', ') : '—'}
              </div>
              {v6Report.errorCode && (
                <div className="text-rose-400">
                  {tr('fleet.errorCode')}: {v6Report.errorCode} — {v6Report.errorDetail}
                </div>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-slate-500" data-testid="v6-report-empty">
              {tr('v6.noReport')}
            </p>
          )}
        </div>
        </div>
      </section>
    </main>
  );
};
