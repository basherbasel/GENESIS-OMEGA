/**
 * System status HTTP surface — GET /api/status.
 *
 * Extracted from `server.ts` so the payload contract is testable in isolation.
 * Every figure comes from the injected runtime deps (store totals, governor,
 * Ollama probe, Piper engine); the module-level singletons it imports
 * (`resolveAsymmetricRouting`, the model catalog, the ecosystem catalog) are
 * read-only data shared with the rest of the server.
 *
 * Contract rules honoured here (unchanged):
 *   - `geminiConfigured` reports key presence, while `geminiFallback.enabled`
 *     reports whether the cloud path may actually run (see gemini_fallback.ts);
 *   - `capabilities` describe what will really execute, so a configured-but-
 *     disabled key never claims a cloud capability;
 *   - the response shape is additive-only: no field was removed or renamed.
 */

import type { Express, Request, Response } from 'express';

import { ECOSYSTEM_CATALOG } from './ecosystems';
import { geminiModel } from './gemini_models';
import { geminiFallbackStatus } from './gemini_fallback';
import { LOCAL_CODING_MODELS } from './local_models';
import type { OllamaStatus } from './ollama_client';
import { AVAILABLE_MODELS, resolveAsymmetricRouting } from './routing';
import type { GovernorStats, NeuralTtsStatus } from './types';

export interface StatusTotals {
  projects: number;
  verified: number;
  vaultRules: number;
  activeWatches: number;
}

export interface StatusRouteDeps {
  getGovernorStats: () => GovernorStats;
  getLocalModelStatus: () => OllamaStatus;
  getPiperStatus: () => NeuralTtsStatus;
  /** Resolved offline STT config, or null when no engine is installed. */
  getOfflineSttConfig: () => { engine: string } | null | undefined;
  /** Live totals read from the persisted store. */
  getTotals: () => StatusTotals;
  isLocalFirst: () => boolean;
}

export function registerStatusRoutes(app: Express, deps: StatusRouteDeps): void {
  app.get('/api/status', (_req: Request, res: Response) => {
    const governor = deps.getGovernorStats();
    const fallbackStatus = geminiFallbackStatus();
    // Capabilities report what will actually run: the cloud model only counts
    // when the fallback is explicitly enabled, not merely configured.
    const hasGemini = fallbackStatus.enabled;
    const piperStatus = deps.getPiperStatus();
    const localModelStatus = deps.getLocalModelStatus();
    const offlineSttConfig = deps.getOfflineSttConfig();
    const availableModels = AVAILABLE_MODELS.map((m) => ({
      ...m,
      installed: localModelStatus.models.includes(m.id),
    }));
    res.json({
      governor,
      activeRouting: resolveAsymmetricRouting(governor),
      availableModels,
      ecosystemsCount: Object.keys(ECOSYSTEM_CATALOG).length,
      geminiConfigured: fallbackStatus.configured,
      geminiFallback: { enabled: fallbackStatus.enabled, reason: fallbackStatus.reason },
      localModels: {
        online: localModelStatus.online,
        baseUrl: localModelStatus.baseUrl,
        version: localModelStatus.version,
        installedCount: localModelStatus.models.length,
        catalogCount: LOCAL_CODING_MODELS.length,
        checkedAt: localModelStatus.checkedAt,
        installed: localModelStatus.models,
        recommended: resolveAsymmetricRouting(governor),
        localFirst: deps.isLocalFirst(),
      },
      piper_tts: piperStatus,
      voice: {
        offline_stt_ready: Boolean(offlineSttConfig),
        offline_stt_engine: offlineSttConfig?.engine || null,
        bilingual_tts: Boolean(piperStatus.bilingual_ready),
        piper: piperStatus,
      },
      capabilities: {
        ttsModel: piperStatus.offline_neural_ready
          ? 'piper-offline-neural'
          : hasGemini
            ? geminiModel('tts')
            : 'web-speech-fallback',
        cognitiveModel: hasGemini ? geminiModel('flash') : 'deterministic-nlu',
        transcribeModel: offlineSttConfig ? offlineSttConfig.engine : 'browser-speech-api',
        sbomSpec: 'CycloneDX 1.5',
        autonomousHealer: 'diagnose-patch-verify-accept',
      },
      totals: deps.getTotals(),
    });
  });
}
