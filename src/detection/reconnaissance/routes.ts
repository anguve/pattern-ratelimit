import type { DetectionConfig } from '../../core/types';
import { wilsonLowerBound } from '../../math/statistics';
import { hashRoute } from '../../shared/hash';

/**
 * Route concentration of one client.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface RouteFocus {
  /** Share of the most requested (non-ignored) route, in `[0, 1]`. */
  topShare: number;
  /** Routes considered (ignored routes excluded). */
  considered: number;
  /** Hash of the route the client is fixated on, or `null`. */
  focusedRoute: string | null;
}

/**
 * Measures how concentrated a client's traffic is on a single route:
 * `topShare = max_r count(r) / Σ count`, ignoring health checks and similar.
 * The client is *fixated* on a route when it made at least
 * `routeSwarm.minRequests` requests and the Wilson lower bound of `topShare`
 * reaches `routeSwarm.minFocusBound` — so a human whose first 5 requests
 * happen to include 4 to a popular endpoint is not counted (4/5 ⇒ 0.38), while
 * a bot sending 5 out of 5 to `POST /login` is (5/5 ⇒ 0.57).
 *
 * @param routes - Hashed routes or paths (latest last).
 * @param config - Detector configuration.
 * @param ignored - Hashes never considered. Default: `routeFocus.ignoreRoutes`.
 * @returns The route focus.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function measureRouteFocus(
  routes: readonly string[],
  config: DetectionConfig,
  ignored: ReadonlySet<string> = new Set(config.routeFocus.ignoreRoutes.map(hashRoute)),
): RouteFocus {
  const counts = new Map<string, number>();
  let considered = 0;
  for (const route of routes) {
    if (ignored.has(route)) continue;
    considered++;
    counts.set(route, (counts.get(route) ?? 0) + 1);
  }
  let top: string | null = null;
  let topCount = 0;
  for (const [route, count] of counts) {
    if (count > topCount) {
      top = route;
      topCount = count;
    }
  }
  const topShare = considered === 0 ? 0 : topCount / considered;
  const fixated =
    considered >= config.routeSwarm.minRequests &&
    wilsonLowerBound(topCount, considered, config.scanning.z) >= config.routeSwarm.minFocusBound;
  return { topShare, considered, focusedRoute: fixated ? top : null };
}

/**
 * Not-found statistics of one client, measured on **distinct** routes so a
 * user hitting the same broken link repeatedly counts once.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface NotFoundStats {
  /** Distinct routes with a recorded response. */
  distinctRoutes: number;
  /** Distinct routes answered with a not-found status. */
  notFoundRoutes: number;
  /** `notFoundRoutes / distinctRoutes`. */
  ratio: number;
  /** Wilson lower bound of the ratio. */
  lowerBound: number;
}

/**
 * Computes {@link NotFoundStats} from `"<routeHash>:<status>"` entries.
 *
 * @param responses - Recorded responses.
 * @param config - Detector configuration.
 * @returns The statistics.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function measureNotFound(responses: readonly string[], config: DetectionConfig): NotFoundStats {
  const notFoundStatuses = new Set(config.scanning.notFoundStatuses);
  const all = new Set<string>();
  const missing = new Set<string>();
  for (const entry of responses) {
    const separator = entry.lastIndexOf(':');
    if (separator <= 0) continue;
    const route = entry.slice(0, separator);
    all.add(route);
    if (notFoundStatuses.has(Number(entry.slice(separator + 1)))) missing.add(route);
  }
  const distinctRoutes = all.size;
  const notFoundRoutes = missing.size;
  return {
    distinctRoutes,
    notFoundRoutes,
    ratio: distinctRoutes === 0 ? 0 : notFoundRoutes / distinctRoutes,
    lowerBound: wilsonLowerBound(notFoundRoutes, distinctRoutes, config.scanning.z),
  };
}
