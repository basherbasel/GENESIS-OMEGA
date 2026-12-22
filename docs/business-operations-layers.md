# Business & Operations Layers

GENESIS-OMEGA generates and verifies software. These four layers turn it into an
operating software agency: a request can be received, scoped, priced, built,
handed over with a signed release pack, invoiced, and supported afterwards.

All four layers sit **above** the existing engines and are strictly additive:

- `src/lib/ai_pipeline.ts` is never modified or imported for side effects.
- `memory_guard`, `core_laws` and `os_sandbox` are never weakened; the layers
  only consume their evidence.
- Every layer is fail-closed: an invalid, incomplete or contradictory input
  throws a typed error instead of returning partial data.

| # | Layer | Module | Test |
|---|---|---|---|
| 1 | Intake, scoping & pricing | `src/lib/intake/intake_engine.ts` | `src/lib/intake/intake_engine.test.ts` |
| 2 | Release pack & QA sign-off | `src/lib/release/release_packager.ts` | `src/lib/release/release_packager.test.ts` |
| 3 | Change requests, billing & IP | `src/lib/billing/ledger_store.ts`, `src/lib/billing/billing_ledger.ts` | `src/lib/billing/billing_ledger.test.ts` |
| 4 | Support, SLA & CI closure | `src/lib/support/support_desk.ts`, `src/lib/support/ci_closure.ts`, `src/lib/support/pre_delivery.ts` | `src/lib/support/*.test.ts` |
| 1–4 | Persistent record store | `src/lib/agency_store.ts` → `data/agency-{intake,release,support}.json` | `src/lib/agency_store.test.ts`, `intake_store.test.ts`, `release_store.test.ts`, `support_store.test.ts` |
| 1–4 | HTTP operator surface | `src/lib/agency_routes.ts` (mounted by `server.ts`) | `src/lib/agency_routes.test.ts` |
| 1–4 | Operator panel | `src/components/AgencyView.tsx` (tab `agency` in `TopNav`) | `e2e/studio.spec.ts` (agency test) |

---

## 1. Intake & Proposal Engine

`runIntake(request)` converts a raw client brief into four artefacts in one
deterministic pass:

1. **Scope document** (`genesis-omega/intake-scope/v1`) — in-scope requirements
   and deliverables, derived out-of-scope exclusions, assumptions, acceptance
   criteria and risk factors.
2. **v6-ready ticket plan** — `decomposeCommercialMission()` output re-validated
   against the v6 ceilings (`V6_TICKET_BOUNDS`): ≤3 files per ticket, ≤6,000
   prompt characters, ≤64 tickets, safe relative paths only, backward-only
   dependency edges.
3. **Commercial draft** — reuses `generateCommercialProposal()` for pricing,
   payment terms and the bilingual proposal.
4. **Delivery schedule** — milestone windows in weeks plus amounts that add up
   exactly to the quoted total.

Exports: `intakeToJson(result)` and `intakeToMarkdown(result)`.

Rejected with `IntakeError`:

| Code | Trigger |
|---|---|
| `EMPTY_REQUEST` | missing client/title, blank or `< 40` character brief |
| `CONTRADICTORY_REQUEST` | scope item both included and excluded; mutually exclusive requirements in the brief (offline vs cloud-only, on-prem vs SaaS-only, open-source-only vs proprietary); deadline before start; deadline shorter than the estimate; budget below the estimate |
| `INVALID_INPUT` | malformed dates, currency, urgency, budget |
| `UNKNOWN_BLUEPRINT` | blueprint id not in the catalogue |
| `PLAN_OUT_OF_BOUNDS` | a produced ticket violates a v6 ceiling |

```ts
import { runIntake, intakeToMarkdown, intakeToJson } from './src/lib/intake/intake_engine';

const result = runIntake({
  clientName: 'Northwind Trading',
  projectTitle: 'Warehouse portal',
  rawBrief: '...at least 40 characters of real requirements...',
  blueprintId: 'web-saas-rbac',
  currency: 'USD',
  urgency: 'standard',
  startDate: '2026-01-05',
  deliveryDeadline: '2026-06-01',
  budgetCap: 25_000,
});
```

---

## 2. Client Release Packager

`buildReleasePack(input)` assembles the client handover:

- non-technical executive summary (Arabic + English),
- verification report: `unit_tests`, `build`, `secret_scan`, `sandbox_isolation`
  (+ optional gates such as `e2e`), with the recorded test totals,
- changelog, bilingual local run steps,
- rollback plan (strategy, steps, snapshot reference, `verified`),
- risk register and declared limitations.

`evaluateReleaseGate(pack)` is the fail-closed gate. `readyForDelivery` is false
when any of these is present:

- `MISSING_REQUIRED_GATE:<id>`, `GATE_FAILED:<id>`, `GATE_SKIPPED:<id>` or
  `CRITICAL_GATE_WARNING:<id>` for a required gate,
- `NO_TESTS_RECORDED`, `NO_PASSING_TESTS`, `TESTS_FAILED:<n>`,
- `ROLLBACK_UNVERIFIED`,
- `CRITICAL_RISK:<id>`.

`recordSignOff(pack, { decision: 'approved', ... })` throws `SIGNOFF_BLOCKED`
while the gate is red, and `ALREADY_SIGNED` on a second decision. A pack counts
as deliverable (`isDeliverable`) only when the gate is green **and** a human
approved it.

---

## 3. Change Requests & Billing Ledger

`src/lib/billing/ledger_store.ts` holds the validated records
(`LedgerState`: clients, projects, change requests, invoices, counters) with

- `parseLedgerState(raw)` — fail-closed parser for untrusted documents,
- `createFileLedgerStore(path)` — absolute-path JSON store with atomic writes,
- `createMemoryLedgerStore(seed?)` — in-memory store for tests and dry runs.

`src/lib/billing/billing_ledger.ts` provides the operations:

- `registerClient`, `registerProject`, `advanceProject` (guarded stage machine;
  `delivered` requires the delivered commit),
- `raiseChangeRequest`, `linkChangeRequestTickets`, `decideChangeRequest`,
  `markChangeRequestDelivered` — a change request can only be **accepted** when
  it maps onto at least one ticket inside the signed contract
  (`contractTicketIds`); anything else throws `OUT_OF_CONTRACT` and the request
  is rejected instead of absorbed,
- `createInvoice`, `setInvoiceStatus` (`draft → sent → paid`, `sent ⇄ disputed`;
  `paid` is terminal, nothing skips `sent`),
- `exportInvoicesCsv` (escaped CSV with line items) and `exportLedgerMarkdown`,
- `assertClientFilesSeparation` — throws `IP_VIOLATION` if a system
  template/blueprint path appears in a client delivery,
- `buildIpClauseMarkdown` — the assignment vs licence-only clause.

---

## 4. Operations, Support & CI Closure

**Support desk** (`support_desk.ts`): `openSupportTicket` requires the release
version *and* the delivered commit (7..40 hex), stamps an SLA deadline from
`SUPPORT_SLA_HOURS` (sev1 4h … sev4 168h), and `transitionSupportTicket`
enforces the lifecycle `open → investigating → fixed → verified → closed` with a
resolution required to close. `slaBreached`, `supportMetrics`,
`ticketsForCommit`, `supportDeskToJson`, `supportDeskToMarkdown`.

**CI closure** (`ci_closure.ts`): `evaluateCiClosure` decides whether the
`verify-macos-sandbox` loop is closed for commits at or after `346cf00`:

- the baseline must be in the examined history,
- `verify` and `verify-macos-sandbox` must both have their **newest** run at or
  after the baseline reporting `success`,
- any run commit outside the history is a blocker,
- `docs/sandbox-threat-model.md` must contain `<!-- read-gap: documented -->`
  **and** mention `346cf00` (`READ_GAP_MARKER` + `CI_BASELINE_COMMIT`),
  otherwise the read gap is reported as undocumented.

`ciClosureToMarkdown(report)` prints the operator checklist.

Operator command — reads the real `git rev-list` history and the real threat
model document, then combines them with a JSON export of the CI runs:

```bash
npm run ci:closure                                            # checklist, exits 1 while open
npm run ci:closure -- --runs data/ci-runs.json --md data/exports/ci-closure.md
```

`data/ci-runs.json` is an array of
`{ "job": "verify" | "verify-macos-sandbox", "commit": "346cf00", "conclusion": "success" | "failure" | "cancelled" | "skipped", "runId": "..." }`
entries exported from GitHub Actions.

**Pre-delivery gate** (`pre_delivery.ts` + `scripts/pre_delivery_check.ts`):

```bash
npm run pre-delivery                                   # all four stages
npm run pre-delivery -- --json data/exports/pre-delivery.json --md data/exports/pre-delivery.md
npm run pre-delivery -- --only check,secrets --fail-fast
```

Stages: `check` (lint + unit tests + secret scan + doctor), `build`, `e2e`,
`secrets`. Readiness requires every core stage to have **run and passed**;
deselecting one records `STAGE_NOT_RUN` and the command exits 1.

---

## 5. HTTP operator surface

`registerAgencyRoutes(app, deps)` in `src/lib/agency_routes.ts` is mounted from
`server.ts` immediately before the `/api` 404 handler, so every route inherits
the session guard and the rate limiter already installed for `/api`. `deps` is
`{ ledgerPath, audit?, projectRoot?, dataDir? }`; `dataDir` defaults to the
directory holding `ledgerPath`, `audit` is `recordAudit`, so each mutation lands
in the hash-chained audit ledger. The unit/integration tests boot an ephemeral
`express().listen(0)` and drive the routes over real HTTP — including a second
server started over the same data directory to prove the records survive a
restart.

| Method | Route | Layer | Notes |
|---|---|---|---|
| POST | `/api/agency/intake` | 1 | 201 `{ intake, markdown }` persisted to `data/agency-intake.json`; 400 `EMPTY_REQUEST`, 422 `CONTRADICTORY_REQUEST`, 400 `UNKNOWN_BLUEPRINT`, 409 `DUPLICATE_ID` |
| GET | `/api/agency/intake` · `/intake/:id` | 1 | stored documents; 404 for an unknown id, 500 `CORRUPT_STORE` |
| POST | `/api/agency/release/pack` | 2 | 201 `{ pack }` with `gateReport.readyForDelivery`; 200 when the identical build is replayed, 409 when a *different* build claims the same title/version/commit |
| GET | `/api/agency/release/packs` · `/packs/:id` | 2 | stored packs |
| POST | `/api/agency/release/signoff` | 2 | accepts `packId` or the pack itself; 422 `SIGNOFF_BLOCKED` / `ALREADY_SIGNED`, 404 `NOT_FOUND` |
| GET | `/api/agency/ledger` · `/api/agency/ledger.md` | 3 | full state + Markdown render from `data/agency-ledger.json` |
| POST | `/api/agency/clients` · `/projects` | 3 | 201 on success, 400 `DUPLICATE_ID` / `NOT_FOUND` |
| POST | `/api/agency/projects/:id/advance` | 3 | 422 `INVALID_TRANSITION`, 404 `NOT_FOUND` |
| POST | `/api/agency/change-requests` · `/:id/link` · `/:id/decide` | 3 | 422 `OUT_OF_CONTRACT` when a ticket is outside `contractTicketIds` |
| POST | `/api/agency/invoices` · `/invoices/:id/status` | 3 | `draft → sent → paid`, 422 on a skipped stage |
| GET | `/api/agency/invoices/export.csv` | 3 | `text/csv` attachment for accounting |
| POST | `/api/agency/ip-check` | 3 | 422 `IP_VIOLATION`, optional `clauseMarkdown` |
| POST/GET | `/api/agency/support/tickets` · `/tickets/:id/transition` | 4 | 201 on open; 404 `NOT_FOUND`, 422 `INVALID_TRANSITION`, `?commit=` filter; persisted to `data/agency-support.json` |
| POST | `/api/agency/ci-closure` | 4 | reads `git rev-list` and `docs/sandbox-threat-model.md` unless the body supplies them; returns `{ report, markdown }` |

Status mapping is deliberate and fail-closed: malformed input → **400**, an
unknown record → **404**, a conflicting content-derived id (a second intake for
the same request, a different pack for an already stored release identity) →
**409**, a well-formed request that can never be satisfied
(contradiction, out-of-contract work, blocked sign-off, illegal transition, IP
leak) → **422**, a corrupted store or ledger or missing repo artefact → **500**,
and any unrecognised exception collapses to a generic **500** that never echoes
internals. Nothing in this module imports `src/lib/ai_pipeline.ts`.

---

## 6. Persistence & the operator panel

`createAgencyCollectionStore({ filePath, contract, parseRecord })` in
`src/lib/agency_store.ts` is the shared disk store for layers 1, 2 and 4:

- the document shape is `{ contract, records }`; a missing file reads as an
  empty collection **without** creating anything,
- every read re-validates every record through the layer's parser (scope
  stamps, gate report, derived SLA deadline …), so a hand-edited field that
  contradicts its own derivation fails closed as `CORRUPT_STORE`,
- writes are atomic (`.tmp` then `rename`) and re-validate the record being
  written; `DUPLICATE_ID` and `NOT_FOUND` propagate as typed errors.

Files: `data/agency-intake.json`, `data/agency-release.json`,
`data/agency-support.json`; the billing ledger keeps its own
`data/agency-ledger.json`. `npm run dev` reuses this `data/` directory, so a
record written through the API is still there after a restart.

`src/components/AgencyView.tsx` is the bilingual operator panel (tab
**الوكالة** / **Agency** in `TopNav`, four tabs `intake` / `release` /
`billing` / `support`). It only ever displays what the API returns — no number
is computed in the browser — and it offers the real mutations: submit an
intake brief, approve/reject a release pack, open a ticket and transition its
lifecycle, plus the billing summary and the `ledger.md` link.

The end-to-end test in `e2e/studio.spec.ts` walks the panel in Arabic, creates
an intake, an externally POSTed green pack and a support ticket under a unique
`E2E-AGENCY-<ts>` marker, signs off, switches to English, and in `finally`
strips every marked record from `data/agency-*.json` (deleting files that end up
empty), asserting afterwards that no marker remains — `data/` is left exactly as
it was found.

---

```
runIntake ──▶ v6_pipeline (plan.tickets) ──▶ buildReleasePack ──▶ recordSignOff
                  │                                  │
                  ▼                                  ▼
        registerProject(contractTicketIds)   createInvoice / advanceProject
                  │                                  │
                  ▼                                  ▼
        raiseChangeRequest ── link ── decide   openSupportTicket (deliveredCommit)
                                                       │
                                                       ▼
                                          evaluateCiClosure + npm run pre-delivery
```

Run the layers' tests as part of the normal gate — the directories are
registered in the `test` script of `package.json`:

```bash
npm run lint && npm test      # includes 82 agency-layer cases (61 in the four
                              # directories + agency_store 7 + agency_flow 1
                              # + agency_routes 13)
npm run test:e2e              # 18 browser tests, incl. the agency panel
```
