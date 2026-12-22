import { GoogleGenAI } from '@google/genai';

/**
 * Single source of truth for the cloud (Gemini) fallback path.
 *
 * Governance: local-first is the primary path (DECISIONS.md §1). The cloud
 * path stays disabled by default and only activates under explicit
 * configuration — `GEMINI_API_KEY` present AND `OMEGA_GEMINI_FALLBACK=1` —
 * so a merely-present key can never silently start billing or exfiltrating
 * context. `src/lib/ai_pipeline.ts` is frozen and reads the key directly, so
 * every call site in `server.ts` gates through this module before reaching it.
 *
 * Egress rule: every HTTP response that carries cloud-generated content is
 * tagged with `GEMINI_FALLBACK_SOURCE` so operators and tests can tell cloud
 * output apart from deterministic/local output without inspecting internals.
 *
 * Safety: no function here ever returns, logs or throws key material; the
 * disabled path is a fail-closed 503 body with a stable machine code.
 */

/** Consistent tag applied to every cloud egress response. */
export const GEMINI_FALLBACK_SOURCE = 'gemini-fallback' as const;

export type GeminiFallbackReason = 'ready' | 'missing-key' | 'opt-in-required';

export interface GeminiFallbackStatus {
  /** GEMINI_API_KEY is present (informational; not sufficient to enable). */
  configured: boolean;
  /** Cloud calls are allowed: key present AND explicit opt-in flag set. */
  enabled: boolean;
  reason: GeminiFallbackReason;
}

export function geminiFallbackStatus(env: NodeJS.ProcessEnv = process.env): GeminiFallbackStatus {
  const configured = Boolean((env.GEMINI_API_KEY || '').trim());
  if (!configured) return { configured: false, enabled: false, reason: 'missing-key' };
  const optedIn = (env.OMEGA_GEMINI_FALLBACK || '').trim() === '1';
  return { configured: true, enabled: optedIn, reason: optedIn ? 'ready' : 'opt-in-required' };
}

export function isGeminiFallbackEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return geminiFallbackStatus(env).enabled;
}

/**
 * Build the Gemini client only when the fallback is explicitly enabled.
 * Returns `null` (never throws) when disabled, so callers degrade to local.
 */
export function createGeminiClient(env: NodeJS.ProcessEnv = process.env): GoogleGenAI | null {
  if (!isGeminiFallbackEnabled(env)) return null;
  const apiKey = (env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

/** Tag attached to cloud-generated response payloads. */
export function cloudEgressTag(): { source: typeof GEMINI_FALLBACK_SOURCE } {
  return { source: GEMINI_FALLBACK_SOURCE };
}

/**
 * Fail-closed 503 body when a cloud-only capability is requested while the
 * fallback is disabled. The message never embeds the key or its length.
 */
export function geminiFallbackDisabledBody(env: NodeJS.ProcessEnv = process.env): {
  code: 'GEMINI_FALLBACK_DISABLED';
  error: string;
  reason: GeminiFallbackReason;
} {
  const status = geminiFallbackStatus(env);
  const error =
    status.reason === 'missing-key'
      ? 'مسار Gemini السحابي معطّل: GEMINI_API_KEY غير مضبوط؛ النماذج المحلية هي المسار الافتراضي.'
      : 'مسار Gemini السحابي معطّل افتراضياً؛ فعّله صراحةً بإضافة OMEGA_GEMINI_FALLBACK=1 إلى .env.';
  return { code: 'GEMINI_FALLBACK_DISABLED', error, reason: status.reason };
}

/**
 * Redact the API key from any message headed for a log line or an HTTP error
 * body, so a provider error can never echo the credential back to a client.
 */
export function safeGeminiError(err: unknown, env: NodeJS.ProcessEnv = process.env): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const key = (env.GEMINI_API_KEY || '').trim();
  if (key && raw.includes(key)) return raw.split(key).join('[REDACTED]');
  return raw;
}
