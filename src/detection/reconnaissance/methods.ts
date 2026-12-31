import type { DetectionConfig } from '../../core/types';
import { hashRoute } from '../../shared/hash';

/** Label stored for method tokens that are not valid HTTP method names. */
export const INVALID_METHOD = 'INVALID';

/**
 * A route split into its HTTP method and path.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface ParsedRoute {
  /** Upper-cased method, `INVALID` when malformed, or `''` when the route has none. */
  method: string;
  /** Path part (everything after the first space, or the whole route). */
  path: string;
}

/**
 * Splits `"METHOD /path"` into method and path. Method names must be 1–16
 * letters or hyphens (RFC 9110 tokens used in practice); anything else is
 * reported as {@link INVALID_METHOD}, which is itself a fuzzing signal.
 *
 * @param route - Route as given to `check`, e.g. `"post /login"`.
 * @returns The parsed route.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function parseRoute(route: string): ParsedRoute {
  const space = route.indexOf(' ');
  if (space <= 0) return { method: '', path: route };
  const method = route.slice(0, space).toUpperCase();
  return {
    method: /^[A-Z-]{1,16}$/.test(method) ? method : INVALID_METHOD,
    path: route.slice(space + 1),
  };
}

/**
 * Method usage of one client.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface MethodStats {
  /** Requests whose method is not in `methods.standard` (TRACE, PROPFIND, FOO…). */
  unusualRequests: number;
  /** Paths requested with at least `methods.minMethodsPerPath` active methods. */
  enumeratedPaths: number;
  /** Most active methods seen on a single path. */
  maxMethodsPerPath: number;
}

/**
 * Computes {@link MethodStats} from `"<pathHash>:<METHOD>"` entries.
 * `methods.passive` (HEAD and OPTIONS: browsers send them on their own for
 * prefetching and CORS pre-flight) never count toward enumeration.
 *
 * @param entries - Recorded method entries.
 * @param config - Detector configuration.
 * @returns The statistics.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function measureMethods(entries: readonly string[], config: DetectionConfig): MethodStats {
  const standard = new Set(config.methods.standard);
  const passive = new Set(config.methods.passive);
  const perPath = new Map<string, Set<string>>();
  let unusualRequests = 0;
  for (const entry of entries) {
    const separator = entry.lastIndexOf(':');
    if (separator <= 0) continue;
    const method = entry.slice(separator + 1);
    if (method === '') continue;
    if (!standard.has(method)) unusualRequests++;
    if (passive.has(method)) continue;
    const path = entry.slice(0, separator);
    let methods = perPath.get(path);
    if (!methods) perPath.set(path, (methods = new Set()));
    methods.add(method);
  }
  let enumeratedPaths = 0;
  let maxMethodsPerPath = 0;
  for (const methods of perPath.values()) {
    maxMethodsPerPath = Math.max(maxMethodsPerPath, methods.size);
    if (methods.size >= config.methods.minMethodsPerPath) enumeratedPaths++;
  }
  return { unusualRequests, enumeratedPaths, maxMethodsPerPath };
}

/**
 * Path-only tokens of `"<pathHash>:<METHOD>"` entries, so the same request
 * made with different methods (`POST /login`, `PUT /login`…) is one token.
 *
 * @param entries - Recorded method entries.
 * @returns Path hashes in order.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function pathTokens(entries: readonly string[]): string[] {
  return entries.map((entry) => {
    const separator = entry.lastIndexOf(':');
    return separator <= 0 ? entry : entry.slice(0, separator);
  });
}

/**
 * Path hashes of `routeFocus.ignoreRoutes`, for path-level analysis.
 *
 * @param config - Detector configuration.
 * @returns Set of ignored path hashes.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function ignoredPaths(config: DetectionConfig): Set<string> {
  return new Set(config.routeFocus.ignoreRoutes.map((route) => hashRoute(parseRoute(route).path)));
}
