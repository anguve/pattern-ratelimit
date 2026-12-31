import { normalizeIp } from './normalize';

/** Minimal request shape needed to find the client IP. */
export interface IpSource {
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string | undefined } | null;
}

/**
 * Extracts the client IP from a request.
 *
 * `X-Forwarded-For` is only honoured when you declare how many reverse proxies
 * you control (`trustedProxyCount`). The client is then the entry located
 * `trustedProxyCount` positions from the right — entries further left are
 * attacker-controlled and are never trusted.
 *
 * @param request - Incoming request.
 * @param trustedProxyCount - Number of trusted proxies in front of the app (default `0`).
 * @returns The normalised client IP, or `undefined`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function extractClientIp(request: IpSource, trustedProxyCount = 0): string | undefined {
  if (trustedProxyCount > 0) {
    const header = request.headers['x-forwarded-for'];
    const raw = Array.isArray(header) ? header.join(',') : header;
    if (raw) {
      const hops = raw
        .split(',')
        .map((hop) => hop.trim())
        .filter((hop) => hop.length > 0);
      const index = Math.max(0, hops.length - trustedProxyCount);
      const candidate = normalizeIp(hops[index]);
      if (candidate) return candidate;
    }
  }
  return normalizeIp(request.socket?.remoteAddress);
}
