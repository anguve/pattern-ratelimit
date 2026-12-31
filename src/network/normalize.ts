import { isIPv4, isIPv6 } from 'node:net';

/**
 * Expands a valid IPv6 address to its 8 lowercase, zero-padded hextets.
 * Embedded IPv4 tails (`::ffff:1.2.3.4`) are converted to hextets.
 *
 * @param address - A valid IPv6 address without zone id.
 * @returns The 8 hextets.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function expandIPv6(address: string): string[] {
  let value = address.toLowerCase();
  const lastColon = value.lastIndexOf(':');
  const tail = value.slice(lastColon + 1);
  if (tail.includes('.')) {
    const [a = 0, b = 0, c = 0, d = 0] = tail.split('.').map(Number);
    const high = ((a << 8) | b).toString(16);
    const low = ((c << 8) | d).toString(16);
    value = `${value.slice(0, lastColon + 1)}${high}:${low}`;
  }

  let parts: string[];
  if (value.includes('::')) {
    const [head = '', rest = ''] = value.split('::');
    const headParts = head ? head.split(':') : [];
    const tailParts = rest ? rest.split(':') : [];
    const zeros = new Array<string>(8 - headParts.length - tailParts.length).fill('0');
    parts = [...headParts, ...zeros, ...tailParts];
  } else {
    parts = value.split(':');
  }
  return parts.map((part) => part.padStart(4, '0'));
}

/**
 * Normalises a raw IP string: trims it, strips brackets, ports and zone ids,
 * unwraps IPv4-mapped IPv6 and expands IPv6 to a canonical form, so the same
 * client can never get two different keys.
 *
 * @param raw - Raw address (`"1.2.3.4"`, `"1.2.3.4:5678"`, `"[::1]:80"`, `"::ffff:1.2.3.4"`…).
 * @returns The canonical address, or `undefined` if it is not an IP.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function normalizeIp(raw: string | undefined | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let value = raw.trim();
  if (value.length === 0 || value.length > 64) return undefined;

  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    if (end === -1) return undefined;
    value = value.slice(1, end);
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d{1,5}$/.test(value)) {
    value = value.slice(0, value.lastIndexOf(':'));
  }

  const zone = value.indexOf('%');
  if (zone !== -1) value = value.slice(0, zone);
  value = value.toLowerCase();

  if (isIPv4(value)) return value;
  if (!isIPv6(value)) return undefined;

  const hextets = expandIPv6(value);
  const isMapped = hextets.slice(0, 5).every((h) => h === '0000') && hextets[5] === 'ffff';
  if (isMapped) {
    const high = parseInt(hextets[6] ?? '0', 16);
    const low = parseInt(hextets[7] ?? '0', 16);
    return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
  }
  return hextets.join(':');
}
