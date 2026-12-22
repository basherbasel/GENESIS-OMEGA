/**
 * Optional single-user session guard for the HTTP API, extracted from
 * `server.ts` so the contract can be tested over a real socket.
 *
 * Contract (unchanged from the inline original):
 *   - Auth is OFF unless `OMEGA_API_KEY` is set; an empty key fails open so
 *     the local-first workshop keeps working without credentials.
 *   - When ON, every `/api/*` and `/sandbox/*` request needs the HttpOnly,
 *     SameSite=Strict session cookie issued by POST /api/auth/login; only
 *     `/api/auth/status` and `/api/auth/login` stay public (logout is
 *     deliberately protected so nobody can rotate the owner's session).
 *   - Every key/token comparison is constant-time (`timingSafeEqualStrings`),
 *     and login attempts are throttled per client before comparison.
 *   - The raw key never leaves the server: it is exchanged for a random
 *     in-memory token, and no response or log line contains it.
 */

import type { NextFunction, Request, Response } from 'express';

import {
  buildSessionCookie,
  createLoginThrottle,
  newSessionToken,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  timingSafeEqualStrings,
} from './auth';

export interface ApiAuthDeps {
  /** Raw shared key (env provider). Empty/whitespace disables enforcement. */
  getApiKey: () => string;
}

export interface ApiAuth {
  /** Whether a key is configured and enforcement is active. */
  required: () => boolean;
  /** Cookie-based session check against the current in-memory token. */
  isAuthenticated: (cookieHeader: string | undefined) => boolean;
  middleware: (req: Request, res: Response, next: NextFunction) => void;
  statusHandler: (req: Request, res: Response) => void;
  loginHandler: (req: Request, res: Response) => void;
  logoutHandler: (req: Request, res: Response) => void;
}

const PUBLIC_AUTH_PATHS = new Set(['/api/auth/status', '/api/auth/login']);

export function createApiAuth(deps: ApiAuthDeps): ApiAuth {
  let sessionToken = newSessionToken();
  const throttle = createLoginThrottle();

  const required = () => Boolean((deps.getApiKey() || '').trim());

  const isAuthenticated = (cookieHeader: string | undefined): boolean => {
    const cookieToken = parseCookieHeader(cookieHeader, SESSION_COOKIE_NAME);
    return Boolean(cookieToken && timingSafeEqualStrings(cookieToken, sessionToken));
  };

  const middleware = (req: Request, res: Response, next: NextFunction): void => {
    if (!required() || PUBLIC_AUTH_PATHS.has(req.path)) {
      next();
      return;
    }
    if (!req.path.startsWith('/api/') && !req.path.startsWith('/sandbox/')) {
      next();
      return;
    }
    if (isAuthenticated(req.headers.cookie)) {
      next();
      return;
    }
    res.status(401).json({ error: 'غير مصرح: يلزم تسجيل الدخول أولاً.', authRequired: true });
  };

  const statusHandler = (req: Request, res: Response): void => {
    const reqd = required();
    res.json({ authRequired: reqd, authenticated: !reqd || isAuthenticated(req.headers.cookie) });
  };

  const loginHandler = (req: Request, res: Response): void => {
    const expected = (deps.getApiKey() || '').trim();
    if (!expected) {
      res.json({ ok: true, authRequired: false });
      return;
    }
    const clientKey = String(req.body?.apiKey || '');
    const clientId = req.ip || 'unknown';
    if (throttle.isBlocked(clientId)) {
      res.status(429).json({ error: 'محاولات دخول كثيرة؛ حاول مرة أخرى لاحقاً.' });
      return;
    }
    if (!timingSafeEqualStrings(clientKey, expected)) {
      throttle.recordFailure(clientId);
      res.status(401).json({ error: 'مفتاح الدخول غير صحيح.' });
      return;
    }
    throttle.clear(clientId);
    res.setHeader(
      'Set-Cookie',
      buildSessionCookie(sessionToken, {
        secure: req.secure || process.env.OMEGA_COOKIE_SECURE === '1',
      }),
    );
    res.json({ ok: true, authRequired: true });
  };

  const logoutHandler = (_req: Request, res: Response): void => {
    sessionToken = newSessionToken();
    res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
    res.json({ ok: true });
  };

  return { required, isAuthenticated, middleware, statusHandler, loginHandler, logoutHandler };
}
