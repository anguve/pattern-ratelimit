import type { Decision } from '../core/types';
import { extractClientIp } from '../network/extract';
import type { HttpRequestLike, HttpResponseLike, NextFunction, RequestGuard } from './types';

export type { HttpRequestLike, HttpResponseLike, NextFunction, RequestGuard } from './types';

/**
 * Options for {@link createMiddleware}.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface MiddlewareOptions<Req extends HttpRequestLike, Res extends HttpResponseLike> {
  /** Reverse proxies you control in front of the app. Default `0` (use the socket IP). */
  trustedProxyCount?: number;
  /**
   * Report `METHOD /path` to enable navigation analysis. Default `true`.
   * Pass a function to normalise dynamic segments (e.g. `/users/:id`).
   */
  trackRoutes?: boolean | ((req: Req) => string | undefined);
  /**
   * Report the final status code of requests that were let through, enabling
   * scan detection (many distinct routes answered 404). Default `true`.
   * Costs one extra store write per request.
   */
  trackResponses?: boolean;
  /** Custom key (API key, user id…). Falls back to the client IP. */
  keyGenerator?: (req: Req) => string | undefined | Promise<string | undefined>;
  /** Send `RateLimit-*` headers. Default `true`. */
  standardHeaders?: boolean;
  /** HTTP status for blocked requests. Default `429`. */
  statusCode?: number;
  /** Custom block response; when given, the default JSON body is not sent. */
  onBlocked?: (req: Req, res: Res, decision: Decision) => void;
  /** Custom challenge handling (e.g. redirect to a CAPTCHA). Default: continue. */
  onChallenge?: (req: Req, res: Res, next: NextFunction, decision: Decision) => void;
  /** On store failure let traffic through (`true`, default) or forward the error. */
  failOpen?: boolean;
  /** Notified of internal errors (e.g. Redis down). */
  onError?: (error: unknown) => void;
}

/**
 * Creates a Connect/Express-compatible middleware around a guard (usually `BotGuard`).
 * Blocked clients get a generic `429` with `Retry-After`; the reason and score
 * are never revealed, so attackers cannot tune their bots against them.
 *
 * @param guard - The guard to use.
 * @param options - Middleware options.
 * @returns `(req, res, next) => Promise<void>`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function createMiddleware<
  Req extends HttpRequestLike = HttpRequestLike,
  Res extends HttpResponseLike = HttpResponseLike,
>(guard: RequestGuard, options: MiddlewareOptions<Req, Res> = {}) {
  const {
    trustedProxyCount = 0,
    trackRoutes = true,
    trackResponses = true,
    keyGenerator,
    standardHeaders = true,
    statusCode = 429,
    onBlocked,
    onChallenge,
    failOpen = true,
    onError,
  } = options;

  return async function patternRateLimit(req: Req, res: Res, next: NextFunction): Promise<void> {
    let decision: Decision;
    let identifier = 'unknown';
    let route: string | undefined;
    try {
      const custom = keyGenerator ? await keyGenerator(req) : undefined;
      identifier = custom ?? extractClientIp(req, trustedProxyCount) ?? 'unknown';
      route =
        typeof trackRoutes === 'function' ? trackRoutes(req) : trackRoutes ? defaultRoute(req) : undefined;
      decision = await guard.check(identifier, route === undefined ? {} : { route });
    } catch (error) {
      onError?.(error);
      if (failOpen) next();
      else next(error);
      return;
    }

    req.botGuard = decision;
    if (standardHeaders && !res.headersSent) {
      res.setHeader('RateLimit-Limit', decision.limit);
      res.setHeader('RateLimit-Remaining', decision.remaining);
      res.setHeader(
        'RateLimit-Reset',
        Math.max(0, Math.ceil((decision.resetAt - decision.timestamp) / 1000)),
      );
    }

    if (decision.action === 'block') {
      const retryAfter = Math.max(1, Math.ceil((decision.retryAfterMs ?? 0) / 1000));
      if (!res.headersSent) res.setHeader('Retry-After', retryAfter);
      if (onBlocked) {
        onBlocked(req, res, decision);
        return;
      }
      res.statusCode = statusCode;
      if (!res.headersSent) res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Too Many Requests', retryAfter }));
      return;
    }

    if (trackResponses && route !== undefined && guard.recordResponse && typeof res.on === 'function') {
      const finalRoute = route;
      const reporter = guard.recordResponse.bind(guard);
      res.on('finish', () => {
        reporter(identifier, finalRoute, res.statusCode).catch((error: unknown) => onError?.(error));
      });
    }

    if (decision.action === 'challenge' && onChallenge) {
      onChallenge(req, res, next, decision);
      return;
    }
    next();
  };
}

/** `METHOD /path` without query string or fragment, capped to 256 characters. */
function defaultRoute(req: HttpRequestLike): string | undefined {
  if (!req.url) return undefined;
  const path = req.url.split(/[?#]/, 1)[0] ?? '';
  return `${(req.method ?? 'GET').toUpperCase()} ${path}`.slice(0, 256);
}
