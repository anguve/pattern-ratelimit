import { IpMatcher } from '../network/IpMatcher';
import { RouteMatcher } from './RouteMatcher';

/**
 * Why a request skips every restriction.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export type Exemption = 'allowlisted' | 'exempt-route';

/**
 * Decides which requests bypass rate limiting and bot detection entirely
 * (Interface Segregation: `BotGuard` only needs this one question answered).
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface ExemptionPolicy {
  /**
   * @param identifier - Raw client IP or key.
   * @param key - Normalised client key (IPv6 grouped by subnet).
   * @param route - Route of the request, if known.
   * @returns The exemption, or `null` when the request must be checked.
   */
  exemption(identifier: string, key: string, route?: string): Exemption | null;
}

/**
 * Options of {@link ListExemptionPolicy}.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface ListExemptionPolicyOptions {
  /** IPs, CIDR ranges or keys that are never restricted. */
  allowlist?: Iterable<string>;
  /** Endpoint patterns that are never restricted (see {@link RouteMatcher}). */
  exemptRoutes?: Iterable<string>;
  /** Maps an identifier to its client key, so allowlisting an IPv6 address covers its subnet group. */
  resolveKey?: (identifier: string) => string;
}

/**
 * Default {@link ExemptionPolicy}: an allowlist of IPs / CIDR ranges / keys
 * and a list of exempt endpoint patterns.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class ListExemptionPolicy implements ExemptionPolicy {
  private readonly ips: IpMatcher;
  private readonly keys: Set<string>;
  private readonly routes: RouteMatcher;

  /**
   * @param options - Lists.
   * @throws {RangeError} On invalid entries.
   */
  constructor(options: ListExemptionPolicyOptions = {}) {
    const allowlist = [...(options.allowlist ?? [])];
    this.ips = new IpMatcher(allowlist);
    const resolveKey = options.resolveKey ?? ((identifier: string) => identifier.trim());
    this.keys = new Set(allowlist.filter((entry) => !entry.includes('/')).map(resolveKey));
    this.routes = new RouteMatcher(options.exemptRoutes ?? []);
  }

  /**
   * @param identifier - Raw client IP or key.
   * @param key - Normalised client key.
   * @param route - Route of the request, if known.
   * @returns The exemption, or `null`.
   */
  exemption(identifier: string, key: string, route?: string): Exemption | null {
    if (this.ips.matches(identifier) || this.keys.has(key)) return 'allowlisted';
    if (route !== undefined && this.routes.matches(route)) return 'exempt-route';
    return null;
  }
}
