import { BlockList, isIPv4 } from 'node:net';
import { normalizeIp } from './normalize';

/**
 * Address family accepted by `net.BlockList`.
 */
type Family = 'ipv4' | 'ipv6';

/**
 * @param ip - Normalised IP.
 * @returns Its `net.BlockList` family.
 */
const familyOf = (ip: string): Family => (isIPv4(ip) ? 'ipv4' : 'ipv6');

/**
 * Matches client identifiers against a list of exact IPs, CIDR ranges and
 * plain keys (API keys, user ids…), backed by Node's native `net.BlockList`.
 *
 * Entries:
 * - `203.0.113.7`, `::1`: one address (IPv4-mapped IPv6 is normalised).
 * - `10.0.0.0/8`, `2001:db8::/32`: a CIDR range.
 * - anything else (`service:billing`): an exact key.
 *
 * @example
 * const trusted = new IpMatcher(['127.0.0.1', '10.0.0.0/8', '2001:db8::/32']);
 * trusted.matches('10.4.2.1'); // true
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class IpMatcher {
  private readonly list = new BlockList();
  private readonly keys = new Set<string>();
  private count = 0;

  /**
   * @param entries - Initial entries.
   * @throws {RangeError} On an empty entry or an invalid CIDR range.
   */
  constructor(entries: Iterable<string> = []) {
    for (const entry of entries) this.add(entry);
  }

  /** Number of entries added. */
  get size(): number {
    return this.count;
  }

  /**
   * Adds one entry.
   *
   * @param entry - IP, CIDR range or key.
   * @returns This matcher.
   * @throws {RangeError} On an empty entry or an invalid CIDR range.
   */
  add(entry: string): this {
    const value = typeof entry === 'string' ? entry.trim() : '';
    if (value.length === 0) throw new RangeError('Allowlist entries must be non-empty strings');
    const slash = value.lastIndexOf('/');
    const ip = normalizeIp(slash > 0 ? value.slice(0, slash) : value);
    if (slash > 0 && ip) {
      const family = familyOf(ip);
      const bits = Number(value.slice(slash + 1));
      if (!/^\d{1,3}$/.test(value.slice(slash + 1)) || bits > (family === 'ipv4' ? 32 : 128)) {
        throw new RangeError(`Invalid CIDR range: ${value}`);
      }
      this.list.addSubnet(ip, bits, family);
    } else if (ip) {
      this.list.addAddress(ip, familyOf(ip));
    } else {
      this.keys.add(value);
    }
    this.count++;
    return this;
  }

  /**
   * @param identifier - Client IP or key.
   * @returns Whether the identifier is covered by an entry.
   */
  matches(identifier: string): boolean {
    const ip = normalizeIp(identifier);
    if (ip && this.list.check(ip, familyOf(ip))) return true;
    return this.keys.has(identifier.trim());
  }
}
