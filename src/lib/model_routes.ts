/**
 * Local model catalog HTTP surface (Ollama):
 *   GET  /api/models        catalog + installed flags + recommended routing
 *   POST /api/models/probe  re-detect the installed models
 *   POST /api/models/pull   explicit opt-in download of one curated tag
 *
 * Extracted from `server.ts`; the probe/pull operations are injected so tests
 * can drive success and rejection paths without touching the real runtime.
 * Nothing here pulls a model implicitly — pull only runs when a route asks.
 */

import type { Express, Request, Response } from 'express';

import { findLocalModel, LOCAL_CODING_MODELS } from './local_models';
import { pullOllamaModel, type OllamaStatus } from './ollama_client';
import { resolveAsymmetricRouting } from './routing';
import type { GovernorStats } from './types';

export interface ModelRouteDeps {
  getLocalModelStatus: () => OllamaStatus;
  refreshLocalModelStatus: () => Promise<OllamaStatus>;
  getGovernorStats: () => GovernorStats;
  /**
   * Injectable download step so tests can prove success and rejection paths
   * without ever reaching the real Ollama pull endpoint. Defaults to
   * `pullOllamaModel`, which itself fails closed unless OMEGA_ALLOW_MODEL_PULL=1.
   */
  pullModel?: (id: string) => Promise<{ ok: boolean; error?: string }>;
}

export function registerModelRoutes(app: Express, deps: ModelRouteDeps): void {
  app.get('/api/models', (_req: Request, res: Response) => {
    const localModelStatus = deps.getLocalModelStatus();
    res.json({
      runtime: 'ollama',
      status: localModelStatus,
      catalog: LOCAL_CODING_MODELS.map((m) => ({
        ...m,
        installed: localModelStatus.models.includes(m.id),
      })),
      recommended: resolveAsymmetricRouting(deps.getGovernorStats()),
    });
  });

  app.post('/api/models/probe', async (_req: Request, res: Response) => {
    res.json(await deps.refreshLocalModelStatus());
  });

  app.post('/api/models/pull', async (req: Request, res: Response) => {
    const id = String(req.body?.id || '').trim();
    const model = findLocalModel(id);
    if (!model) {
      res.status(400).json({ error: 'نموذج غير معروف في الكتالوج.', available: LOCAL_CODING_MODELS.map((m) => m.id) });
      return;
    }
    const pull = deps.pullModel ?? pullOllamaModel;
    const result = await pull(model.id);
    if (!result.ok) {
      res.status(400).json({ error: result.error || 'تعذر تنزيل النموذج.' });
      return;
    }
    await deps.refreshLocalModelStatus();
    res.json({ pulled: model.id, status: deps.getLocalModelStatus() });
  });
}
