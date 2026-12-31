import { isIPv4 } from 'node:net';
import { expandIPv6, normalizeIp } from './normalize';

/**
 * Masks an IPv6 address to a prefix: attackers usually get a whole `/64` and
 * rotate addresses inside it, so keying on the subnet defeats that rotation.
 *
 * @param address - A valid IPv6 address.
 * @param prefixBits - Prefix length in `[0, 128]`.
 * @returns The masked address followed by `/prefix` (no suffix for `/128`).
 * @throws {RangeError} When `prefixBits` is out of range.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function maskIPv6(address: string, prefixBits: number): string {
  if (!Number.isInteger(prefixBits) || prefixBits < 0 || prefixBits > 128) {
    throw new RangeError('prefixBits must be an integer within [0, 128]');
  }
  const hextets = expandIPv6(address);
  if (prefixBits === 128) return hextets.join(':');
  const value = hextets.reduce((acc, hextet) => (acc << 16n) | BigInt(parseInt(hextet, 16)), 0n);
  const all = (1n << 128n) - 1n;
  const mask = prefixBits === 0 ? 0n : (all << BigInt(128 - prefixBits)) & all;
  const masked = value & mask;
  const out: string[] = [];
  for (let i = 7; i >= 0; i--) {
    out.push(((masked >> BigInt(i * 16)) & 0xffffn).toString(16).padStart(4, '0'));
  }
  return `${out.join(':')}/${prefixBits}`;
}

/**
 * Builds the storage key for an identifier. Valid IPs are normalised (IPv6
 * is grouped by subnet); anything else (API key, user id…) is used verbatim,
 * truncated to 256 characters.
 *
 * @param identifier - IP address or custom key.
 * @param ipv6SubnetBits - IPv6 prefix used for grouping (default `64`).
 * @returns The key, `"unknown"` for empty input.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function toClientKey(identifier: string | undefined | null, ipv6SubnetBits = 64): string {
  const ip = normalizeIp(identifier);
  if (ip) return isIPv4(ip) ? ip : maskIPv6(ip, ipv6SubnetBits);
  const trimmed = (identifier ?? '').trim();
  return trimmed.length === 0 ? 'unknown' : trimmed.slice(0, 256);
}
