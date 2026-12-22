import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ClipboardList, FileCheck2, LifeBuoy, Receipt, RefreshCw } from 'lucide-react';

import { t, type Language, type TranslationKey } from '../lib/i18n';
import type { IntakeResult } from '../lib/intake/intake_engine';
import type { ReleasePack } from '../lib/release/release_packager';
import type { LedgerState } from '../lib/billing/ledger_store';
import type { CiClosureReport } from '../lib/support/ci_closure';
import {
  SUPPORT_TRANSITIONS,
  type SupportSeverity,
  type SupportStatus,
  type SupportTicket,
} from '../lib/support/support_desk';

/**
 * Operator panel for the four business layers.
 *
 * Every figure shown here comes from `/api/agency/*`, which reads the JSON
 * documents on disk: nothing is computed client-side and nothing is invented
 * when a list is empty — the empty state says so instead.
 */

type AgencyTab = 'intake' | 'release' | 'billing' | 'support';

const SEVERITIES: SupportSeverity[] = ['sev1', 'sev2', 'sev3', 'sev4'];
const CURRENCIES = ['EGP', 'USD', 'SAR'];
const URGENCIES = ['standard', 'accelerated', 'critical'];
const STATUSES: SupportStatus[] = ['open', 'investigating', 'fixed', 'verified', 'closed', 'rejected'];

interface BlueprintOption {
  id: string;
  titleAr: string;
  titleEn: string;
}

interface AgencyViewProps {
  language: Language;
}

async function errorFrom(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error || fallback;
  } catch {
    return fallback;
  }
}

const inputClass =
  'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none';
const labelClass = 'block text-xs font-medium text-slate-300 mb-1.5';

export const AgencyView: React.FC<AgencyViewProps> = ({ language }) => {
  const tr = (key: TranslationKey, vars?: Record<string, string | number>) => t(language, key, vars);

  const [tab, setTab] = useState<AgencyTab>('intake');
  const [intakes, setIntakes] = useState<IntakeResult[]>([]);
  const [packs, setPacks] = useState<ReleasePack[]>([]);
  const [ledger, setLedger] = useState<LedgerState | null>(null);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [blueprints, setBlueprints] = useState<BlueprintOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /**
   * One AbortController for the panel's lifetime: every request it issues is
   * cancelled on unmount, so a slow response can never write state afterwards.
   */
  const [session] = useState(() => new AbortController());
  /** Monotonic load id: a slower earlier response never clobbers a newer one. */
  const loadSeq = useRef(0);

  const refresh = useCallback(async () => {
    const seq = ++loadSeq.current;
    const { signal } = session;
    try {
      const [intakeRes, packRes, ledgerRes, ticketRes] = await Promise.all([
        fetch('/api/agency/intake', { signal }),
        fetch('/api/agency/release/packs', { signal }),
        fetch('/api/agency/ledger', { signal }),
        fetch('/api/agency/support/tickets', { signal }),
      ]);
      if (seq !== loadSeq.current) return; // superseded: drop the stale payload
      if (!intakeRes.ok || !packRes.ok || !ledgerRes.ok || !ticketRes.ok) {
        throw new Error(t(language, 'agency.loadError'));
      }
      setIntakes(((await intakeRes.json()) as { intakes: IntakeResult[] }).intakes);
      setPacks(((await packRes.json()) as { packs: ReleasePack[] }).packs);
      setLedger(((await ledgerRes.json()) as { state: LedgerState }).state);
      setTickets(((await ticketRes.json()) as { tickets: SupportTicket[] }).tickets);
      setError(null);
    } catch (err) {
      // An aborted load is expected (unmount / superseded), not an error.
      if (seq !== loadSeq.current || (err instanceof Error && err.name === 'AbortError')) return;
      setError(err instanceof Error ? err.message : t(language, 'agency.loadError'));
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [language, session]);

  // Cancel every in-flight request when the panel unmounts.
  useEffect(() => () => session.abort(), [session]);

  useEffect(() => {
    void refresh();
    // Best-effort blueprint list for the intake select; the server rejects an
    // unknown id anyway, so a failure degrades to a plain text input.
    void (async () => {
      try {
        const res = await fetch('/api/commercial/blueprints', { signal: session.signal });
        if (!res.ok) return;
        const body = (await res.json()) as { blueprints?: BlueprintOption[] };
        if (Array.isArray(body.blueprints)) setBlueprints(body.blueprints);
      } catch {
        /* aborted or unreachable: keep the text input fallback */
      }
    })();
  }, [refresh, session]);

  /* ------------------------------------------------------------- intake */

  const [clientName, setClientName] = useState('');
  const [projectTitle, setProjectTitle] = useState('');
  const [brief, setBrief] = useState('');
  const [blueprintId, setBlueprintId] = useState('web-saas-rbac');
  const [currency, setCurrency] = useState('USD');
  const [urgency, setUrgency] = useState('standard');
  const [intakeBusy, setIntakeBusy] = useState(false);
  const [intakeResult, setIntakeResult] = useState<IntakeResult | null>(null);

  const handleIntake = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientName.trim() || !projectTitle.trim() || brief.trim().length < 40) {
      setError(tr('agency.intake.needFields'));
      return;
    }
    setIntakeBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/agency/intake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientName: clientName.trim(),
          projectTitle: projectTitle.trim(),
          rawBrief: brief.trim(),
          blueprintId,
          currency,
          urgency,
        }),
      });
      const body = (await res.json()) as { intake?: IntakeResult; error?: string };
      if (!res.ok || !body.intake) throw new Error(body.error || tr('agency.intake.error'));
      setIntakeResult(body.intake);
      setNotice(tr('agency.intake.created', { id: body.intake.id }));
      setBrief('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : tr('agency.intake.error'));
    } finally {
      setIntakeBusy(false);
    }
  };

  /* ----------------------------------------------------------- release */

  const [approver, setApprover] = useState<Record<string, string>>({});
  const [signBusy, setSignBusy] = useState(false);

  const handleSignOff = async (pack: ReleasePack, decision: 'approved' | 'rejected') => {
    const approvedBy = (approver[pack.id] || '').trim();
    if (!approvedBy) {
      setError(tr('agency.release.needName'));
      return;
    }
    setSignBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/agency/release/signoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ packId: pack.id, decision, approvedBy }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error || tr('agency.release.error'));
      setNotice(`${pack.projectTitle} ${pack.version}: ${tr(decision === 'approved' ? 'agency.release.signed' : 'agency.release.reject')}`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : tr('agency.release.error'));
    } finally {
      setSignBusy(false);
    }
  };

  /* ------------------------------------------------------------ support */

  const [ticketProject, setTicketProject] = useState('');
  const [ticketVersion, setTicketVersion] = useState('');
  const [ticketCommit, setTicketCommit] = useState('');
  const [ticketSeverity, setTicketSeverity] = useState<SupportSeverity>('sev3');
  const [ticketDescription, setTicketDescription] = useState('');
  const [ticketBusy, setTicketBusy] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [resolutions, setResolutions] = useState<Record<string, string>>({});

  const handleOpenTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketProject.trim() || !ticketVersion.trim() || !ticketCommit.trim() || ticketDescription.trim().length < 20) {
      setError(tr('agency.support.needFields'));
      return;
    }
    setTicketBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/agency/support/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: ticketProject.trim(),
          releasedVersion: ticketVersion.trim(),
          deliveredCommit: ticketCommit.trim(),
          severity: ticketSeverity,
          description: ticketDescription.trim(),
        }),
      });
      const body = (await res.json()) as { ticket?: SupportTicket; error?: string };
      if (!res.ok || !body.ticket) throw new Error(body.error || tr('agency.support.error'));
      setNotice(`${body.ticket.id} · ${tr(`agency.support.status.${body.ticket.status}` as TranslationKey)}`);
      setTicketDescription('');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : tr('agency.support.error'));
    } finally {
      setTicketBusy(false);
    }
  };

  const handleTransition = async (ticket: SupportTicket, next: SupportStatus) => {
    const note = (notes[ticket.id] || '').trim();
    const resolution = (resolutions[ticket.id] || '').trim();
    if (note.length < 5) {
      setError(tr('agency.support.needNote'));
      return;
    }
    if ((next === 'closed' || next === 'rejected') && resolution.length < 10) {
      setError(tr('agency.support.needResolution'));
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/agency/support/tickets/${ticket.id}/transition`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: next, note, ...(resolution ? { resolution } : {}) }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error || tr('agency.support.error'));
      setNotes((prev) => ({ ...prev, [ticket.id]: '' }));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : tr('agency.support.error'));
    }
  };

  /* ---------------------------------------------------------- ci closure */

  const [ciReport, setCiReport] = useState<CiClosureReport | null>(null);
  const [ciBusy, setCiBusy] = useState(false);

  const handleEvaluateCi = async () => {
    setCiBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/agency/ci-closure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const body = (await res.json()) as { report?: CiClosureReport; error?: string };
      if (!res.ok || !body.report) throw new Error(body.error || tr('agency.support.ciError'));
      setCiReport(body.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : tr('agency.support.ciError'));
    } finally {
      setCiBusy(false);
    }
  };

  /* -------------------------------------------------------------- render */

  const tabs: Array<{ id: AgencyTab; key: TranslationKey; icon: typeof ClipboardList }> = [
    { id: 'intake', key: 'agency.tab.intake', icon: ClipboardList },
    { id: 'release', key: 'agency.tab.release', icon: FileCheck2 },
    { id: 'billing', key: 'agency.tab.billing', icon: Receipt },
    { id: 'support', key: 'agency.tab.support', icon: LifeBuoy },
  ];

  const invoiceTotal = (invoice: LedgerState['invoices'][number]): string =>
    `${invoice.total} ${invoice.currency}`;

  return (
    <main
      dir={language === 'ar' ? 'rtl' : 'ltr'}
      data-testid="agency-panel"
      className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 space-y-5"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold text-slate-100">
            <Receipt className="h-5 w-5 text-cyan-400" aria-hidden="true" />
            {tr('agency.title')}
          </h1>
          <p className="mt-1 text-xs text-slate-400">{tr('agency.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-cyan-400 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {tr('agency.refresh')}
        </button>
      </header>

      <nav className="flex flex-wrap gap-2" aria-label={tr('agency.title')}>
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`agency-tab-${item.id}`}
              aria-selected={active}
              onClick={() => {
                setTab(item.id);
                setError(null);
                setNotice(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-cyan-500 text-slate-950'
                  : 'border border-slate-700 bg-slate-950 text-slate-300 hover:text-slate-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {tr(item.key)}
            </button>
          );
        })}
      </nav>

      {error && (
        <p data-testid="agency-error" className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-300">
          {error}
        </p>
      )}
      {notice && (
        <p data-testid="agency-notice" className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300">
          {notice}
        </p>
      )}

      {loading ? (
        <p className="text-xs text-slate-500">{tr('agency.loading')}</p>
      ) : tab === 'intake' ? (
        <section className="grid grid-cols-1 gap-5 lg:grid-cols-12" aria-label={tr('agency.tab.intake')}>
          <form onSubmit={(e) => void handleIntake(e)} className="lg:col-span-4 h-fit rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">{tr('agency.intake.submit')}</h2>

            <div>
              <label htmlFor="agency-client" className={labelClass}>{tr('agency.intake.clientName')}</label>
              <input id="agency-client" data-testid="agency-intake-client" type="text" value={clientName}
                onChange={(e) => setClientName(e.target.value)} className={inputClass} />
            </div>

            <div>
              <label htmlFor="agency-title" className={labelClass}>{tr('agency.intake.projectTitle')}</label>
              <input id="agency-title" data-testid="agency-intake-title" type="text" value={projectTitle}
                onChange={(e) => setProjectTitle(e.target.value)} className={inputClass} />
            </div>

            <div>
              <label htmlFor="agency-brief" className={labelClass}>{tr('agency.intake.brief')}</label>
              <textarea id="agency-brief" data-testid="agency-intake-brief" rows={6} value={brief}
                onChange={(e) => setBrief(e.target.value)} placeholder={tr('agency.intake.briefPlaceholder')}
                className={inputClass} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="agency-blueprint" className={labelClass}>{tr('agency.intake.blueprint')}</label>
                {blueprints.length > 0 ? (
                  <select id="agency-blueprint" data-testid="agency-intake-blueprint" value={blueprintId}
                    onChange={(e) => setBlueprintId(e.target.value)} className={inputClass}>
                    {blueprints.map((bp) => (
                      <option key={bp.id} value={bp.id}>{language === 'ar' ? bp.titleAr : bp.titleEn}</option>
                    ))}
                  </select>
                ) : (
                  <input id="agency-blueprint" data-testid="agency-intake-blueprint" type="text" value={blueprintId}
                    onChange={(e) => setBlueprintId(e.target.value)} className={inputClass} />
                )}
              </div>
              <div>
                <label htmlFor="agency-currency" className={labelClass}>{tr('agency.intake.currency')}</label>
                <select id="agency-currency" data-testid="agency-intake-currency" value={currency}
                  onChange={(e) => setCurrency(e.target.value)} className={inputClass}>
                  {CURRENCIES.map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="agency-urgency" className={labelClass}>{tr('agency.intake.urgency')}</label>
              <select id="agency-urgency" data-testid="agency-intake-urgency" value={urgency}
                onChange={(e) => setUrgency(e.target.value)} className={inputClass}>
                {URGENCIES.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </div>

            <button type="submit" data-testid="agency-intake-submit" disabled={intakeBusy}
              className="w-full rounded-lg bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-white disabled:opacity-50 cursor-pointer">
              {intakeBusy ? tr('agency.intake.submitting') : tr('agency.intake.submit')}
            </button>

            {intakeResult && (
              <div data-testid="agency-intake-result" className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-300 space-y-1">
                <div className="font-mono text-[11px] text-cyan-300">{intakeResult.id}</div>
                <div>{tr('agency.intake.tickets', { n: intakeResult.plan.plan.tickets.length })}</div>
                <div>{tr('agency.intake.milestones', { n: intakeResult.schedule.milestones.length })}</div>
                <div>
                  {tr('agency.intake.total')}: {intakeResult.proposal.pricing.formattedTotal}
                </div>
              </div>
            )}
          </form>

          <div className="lg:col-span-8 space-y-3">
            <h2 className="text-sm font-medium text-slate-200">{tr('agency.intake.listTitle')}</h2>
            {intakes.length === 0 ? (
              <p className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center text-xs text-slate-500">
                {tr('agency.empty')}
              </p>
            ) : (
              <ul data-testid="agency-intake-list" className="space-y-2">
                {intakes.map((item) => (
                  <li key={item.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-100">{item.projectTitle}</span>
                      <span className="text-xs text-cyan-300">{item.proposal.pricing.formattedTotal}</span>
                    </div>
                    <div className="mt-1 text-xs text-slate-400">{item.clientName}</div>
                    <div className="mt-1 flex flex-wrap gap-3 font-mono text-[11px] text-slate-500">
                      <span>{item.id}</span>
                      <span>{item.blueprintId}</span>
                      <span>{tr('agency.intake.tickets', { n: item.plan.plan.tickets.length })}</span>
                      <span>{item.createdAt.slice(0, 10)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ) : tab === 'release' ? (
        <section aria-label={tr('agency.tab.release')} className="space-y-3">
          <h2 className="text-sm font-medium text-slate-200">{tr('agency.release.listTitle')}</h2>
          {packs.length === 0 ? (
            <p className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center text-xs text-slate-500">
              {tr('agency.empty')}
            </p>
          ) : (
            <ul data-testid="agency-release-list" className="space-y-3">
              {packs.map((pack) => (
                <li key={pack.id} data-testid="agency-pack-card"
                  className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-sm font-semibold text-slate-100">{pack.projectTitle}</span>
                      <span className="ml-2 font-mono text-[11px] text-slate-400">
                        {tr('agency.release.version')} {pack.version} · {tr('agency.release.commit')} {pack.commit}
                      </span>
                    </div>
                    <div className="flex gap-2 text-[11px]">
                      <span className={`rounded px-2 py-1 ${pack.gateReport.readyForDelivery ? 'bg-emerald-950/60 text-emerald-300' : 'bg-rose-950/60 text-rose-300'}`}>
                        {pack.gateReport.readyForDelivery ? tr('agency.release.ready') : tr('agency.release.blocked')}
                      </span>
                      <span className={`rounded px-2 py-1 ${pack.signOff ? 'bg-cyan-950/60 text-cyan-300' : 'bg-slate-800 text-slate-400'}`}>
                        {pack.signOff ? tr('agency.release.signed') : tr('agency.release.unsigned')}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-slate-400">
                    {language === 'ar' ? pack.executiveSummaryAr : pack.executiveSummaryEn}
                  </p>

                  {pack.gateReport.blockers.length > 0 && (
                    <div className="text-[11px] text-rose-300">
                      <span className="font-semibold">{tr('agency.release.blockers')}:</span>{' '}
                      {pack.gateReport.blockers.join(' · ')}
                    </div>
                  )}

                  {pack.signOff ? (
                    <div data-testid="agency-pack-signed" className="text-[11px] text-slate-400">
                      {tr('agency.release.signed')}: {pack.signOff.approvedBy}
                      {pack.signOff.role ? ` · ${pack.signOff.role}` : ''} · {pack.signOff.at.slice(0, 16).replace('T', ' ')}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-end gap-2">
                      <div>
                        <label htmlFor={`agency-approver-${pack.id}`} className={labelClass}>
                          {tr('agency.release.signAs')}
                        </label>
                        <input id={`agency-approver-${pack.id}`} data-testid="agency-signoff-name" type="text"
                          value={approver[pack.id] || ''} onChange={(e) => setApprover((prev) => ({ ...prev, [pack.id]: e.target.value }))}
                          placeholder={tr('agency.release.signPlaceholder')} className={`${inputClass} w-56`} />
                      </div>
                      <button type="button" data-testid="agency-sign-approve" disabled={signBusy}
                        onClick={() => void handleSignOff(pack, 'approved')}
                        className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 cursor-pointer">
                        {tr('agency.release.approve')}
                      </button>
                      <button type="button" data-testid="agency-sign-reject" disabled={signBusy}
                        onClick={() => void handleSignOff(pack, 'rejected')}
                        className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-300 hover:border-rose-400 disabled:opacity-50 cursor-pointer">
                        {tr('agency.release.reject')}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : tab === 'billing' ? (
        <section aria-label={tr('agency.tab.billing')} className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              { key: 'agency.billing.clients' as TranslationKey, value: ledger?.clients.length ?? 0 },
              { key: 'agency.billing.projects' as TranslationKey, value: ledger?.projects.length ?? 0 },
              { key: 'agency.billing.changeRequests' as TranslationKey, value: ledger?.changeRequests.length ?? 0 },
              { key: 'agency.billing.invoices' as TranslationKey, value: ledger?.invoices.length ?? 0 },
            ].map((stat) => (
              <div key={stat.key} className="rounded-lg border border-slate-800 bg-slate-900/60 px-4 py-3">
                <div className="text-[11px] text-slate-400">{tr(stat.key)}</div>
                <div className="mt-1 text-xl font-semibold text-cyan-300" style={{ fontFamily: 'var(--font-display)' }}>
                  {stat.value}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-sm font-medium text-slate-200">{tr('agency.billing.invoices')}</h2>
              <a href="/api/agency/ledger.md" target="_blank" rel="noreferrer"
                className="text-xs font-semibold text-cyan-400 hover:text-cyan-300">
                {tr('agency.billing.openLedger')}
              </a>
            </div>
            {!ledger || ledger.invoices.length === 0 ? (
              <p data-testid="agency-billing-empty" className="text-xs text-slate-500">{tr('agency.empty')}</p>
            ) : (
              <table data-testid="agency-invoice-table" className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-500">
                    <th className="py-1 font-medium">{tr('agency.billing.invoiceNumber')}</th>
                    <th className="py-1 font-medium">{tr('agency.billing.invoiceProject')}</th>
                    <th className="py-1 font-medium">{tr('agency.billing.invoiceDue')}</th>
                    <th className="py-1 font-medium">{tr('agency.billing.invoiceTotal')}</th>
                    <th className="py-1 font-medium">{tr('agency.billing.invoiceStatus')}</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.invoices.map((invoice) => (
                    <tr key={invoice.id} className="border-t border-slate-800 text-slate-300">
                      <td className="py-1.5 font-mono">{invoice.number}</td>
                      <td className="py-1.5">{invoice.projectId}</td>
                      <td className="py-1.5 font-mono">{invoice.dueDate}</td>
                      <td className="py-1.5">{invoiceTotal(invoice)}</td>
                      <td className="py-1.5">{invoice.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      ) : (
        <section aria-label={tr('agency.tab.support')} className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <form onSubmit={(e) => void handleOpenTicket(e)}
            className="lg:col-span-4 h-fit rounded-xl border border-slate-800 bg-slate-900/70 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">{tr('agency.support.submit')}</h2>

            <div>
              <label htmlFor="agency-ticket-project" className={labelClass}>{tr('agency.support.projectId')}</label>
              <input id="agency-ticket-project" data-testid="agency-ticket-project" type="text" value={ticketProject}
                onChange={(e) => setTicketProject(e.target.value)} className={inputClass} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="agency-ticket-version" className={labelClass}>{tr('agency.support.version')}</label>
                <input id="agency-ticket-version" data-testid="agency-ticket-version" type="text" value={ticketVersion}
                  onChange={(e) => setTicketVersion(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label htmlFor="agency-ticket-commit" className={labelClass}>{tr('agency.support.commit')}</label>
                <input id="agency-ticket-commit" data-testid="agency-ticket-commit" type="text" dir="ltr" value={ticketCommit}
                  onChange={(e) => setTicketCommit(e.target.value)} className={inputClass} />
              </div>
            </div>
            <div>
              <label htmlFor="agency-ticket-severity" className={labelClass}>{tr('agency.support.severity')}</label>
              <select id="agency-ticket-severity" data-testid="agency-ticket-severity" value={ticketSeverity}
                onChange={(e) => setTicketSeverity(e.target.value as SupportSeverity)} className={inputClass}>
                {SEVERITIES.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="agency-ticket-description" className={labelClass}>{tr('agency.support.description')}</label>
              <textarea id="agency-ticket-description" data-testid="agency-ticket-description" rows={4}
                value={ticketDescription} onChange={(e) => setTicketDescription(e.target.value)} className={inputClass} />
            </div>

            <button type="submit" data-testid="agency-ticket-submit" disabled={ticketBusy}
              className="w-full rounded-lg bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-white disabled:opacity-50 cursor-pointer">
              {ticketBusy ? tr('agency.support.submitting') : tr('agency.support.submit')}
            </button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            <h2 className="text-sm font-medium text-slate-200">{tr('agency.support.listTitle')}</h2>
            {tickets.length === 0 ? (
              <p className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center text-xs text-slate-500">
                {tr('agency.empty')}
              </p>
            ) : (
              <ul data-testid="agency-ticket-list" className="space-y-3">
                {tickets.map((ticket) => {
                  const nextStatuses = SUPPORT_TRANSITIONS[ticket.status];
                  return (
                    <li key={ticket.id} data-testid="agency-ticket-card"
                      className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-cyan-300">{ticket.id}</span>
                        <span className="flex gap-2 text-[11px]">
                          <span className="rounded bg-slate-800 px-2 py-1 text-slate-300">
                            {tr(`agency.support.status.${ticket.status}` as TranslationKey)}
                          </span>
                          <span className={`rounded px-2 py-1 ${ticket.severity === 'sev1' || ticket.severity === 'sev2' ? 'bg-rose-950/60 text-rose-300' : 'bg-amber-950/60 text-amber-300'}`}>
                            {ticket.severity}
                          </span>
                        </span>
                      </div>

                      <p className="text-xs text-slate-300">{ticket.description}</p>
                      <div className="flex flex-wrap gap-3 font-mono text-[11px] text-slate-500">
                        <span>{ticket.projectId}</span>
                        <span>{ticket.releasedVersion}</span>
                        <span>{ticket.deliveredCommit}</span>
                        <span>{tr('agency.support.sla')}: {ticket.slaDueAt.slice(0, 16).replace('T', ' ')}</span>
                      </div>

                      {ticket.resolution && (
                        <p className="text-[11px] text-emerald-300">{tr('agency.support.resolution')}: {ticket.resolution}</p>
                      )}

                      {nextStatuses.length > 0 && (
                        <div className="flex flex-wrap items-end gap-2 border-t border-slate-800 pt-3">
                          <div className="grow">
                            <label htmlFor={`agency-note-${ticket.id}`} className={labelClass}>
                              {tr('agency.support.note')}
                            </label>
                            <input id={`agency-note-${ticket.id}`} data-testid="agency-ticket-note" type="text"
                              value={notes[ticket.id] || ''} onChange={(e) => setNotes((prev) => ({ ...prev, [ticket.id]: e.target.value }))}
                              placeholder={tr('agency.support.notePlaceholder')} className={inputClass} />
                          </div>
                          {(nextStatuses.includes('closed') || nextStatuses.includes('rejected')) && (
                            <div className="grow">
                              <label htmlFor={`agency-resolution-${ticket.id}`} className={labelClass}>
                                {tr('agency.support.resolution')}
                              </label>
                              <input id={`agency-resolution-${ticket.id}`} data-testid="agency-ticket-resolution" type="text"
                                value={resolutions[ticket.id] || ''}
                                onChange={(e) => setResolutions((prev) => ({ ...prev, [ticket.id]: e.target.value }))}
                                placeholder={tr('agency.support.resolutionPlaceholder')} className={inputClass} />
                            </div>
                          )}
                          <div className="flex flex-wrap gap-2">
                            {nextStatuses.map((next) => (
                              <button key={next} type="button" data-testid={`agency-transition-${next}`}
                                onClick={() => void handleTransition(ticket, next)}
                                className="rounded-lg border border-slate-700 px-3 py-2 text-[11px] font-semibold text-slate-200 hover:border-cyan-400 cursor-pointer">
                                {tr(`agency.support.status.${next}` as TranslationKey)}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-medium text-slate-200">{tr('agency.support.ciTitle')}</h2>
                <button type="button" data-testid="agency-ci-evaluate" disabled={ciBusy}
                  onClick={() => void handleEvaluateCi()}
                  className="rounded-lg bg-cyan-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 cursor-pointer">
                  {tr('agency.support.ciEvaluate')}
                </button>
              </div>
              {!ciReport ? (
                <p data-testid="agency-ci-empty" className="text-xs text-slate-500">{tr('agency.support.ciIdle')}</p>
              ) : (
                <div data-testid="agency-ci-report" className="space-y-2 text-xs">
                  <p className={ciReport.closed ? 'text-emerald-300' : 'text-amber-300'}>
                    {ciReport.closed ? tr('agency.support.ciClosed') : tr('agency.support.ciOpen')}
                  </p>
                  {ciReport.blockers.length > 0 && (
                    <ul className="space-y-1 text-slate-400">
                      {ciReport.blockers.map((blocker) => (
                        <li key={blocker} className="font-mono text-[11px]">{blocker}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </main>
  );
};
