import type { RedisAdapter } from '../../storage/redis/RedisAdapter';
import {
  pruneClients,
  type FingerprintRegistry,
  type FingerprintRegistryOptions,
} from './FingerprintRegistry';

/**
 * Redis fingerprint registry, so a botnet spread over several app instances
 * is still seen as one. Stores a small JSON map per fingerprint with a TTL.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class RedisFingerprintRegistry implements FingerprintRegistry {
  private readonly adapter: RedisAdapter;
  private readonly prefix: string;
  private readonly windowMs: number;
  private readonly maxClients: number;

  /**
   * @param options - Redis adapter, key prefix (default `"prl:fp:"`), window and limits.
   *
   * @author Andres Gutierrez Velez
   * @since 30/12/2026
   * @contact sr.willardkraft@gmail.com
   */
  constructor(options: FingerprintRegistryOptions & { adapter: RedisAdapter; prefix?: string }) {
    this.adapter = options.adapter;
    this.prefix = options.prefix ?? 'prl:fp:';
    this.windowMs = options.windowMs ?? 3_600_000;
    this.maxClients = options.maxClientsPerFingerprint ?? 1000;
  }

  /**
   * {@inheritDoc FingerprintRegistry.record}
   *
   * @author Andres Gutierrez Velez
   * @since 30/12/2026
   * @contact sr.willardkraft@gmail.com
   */
  async record(fingerprint: string, clientKey: string, now: number): Promise<number> {
    const key = `${this.prefix}${fingerprint}`;
    const clients = new Map<string, number>();
    const raw = await this.adapter.get(key);
    if (typeof raw === 'string') {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (const entry of parsed.slice(-this.maxClients)) {
            if (Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'number') {
              clients.set(entry[0], entry[1]);
            }
          }
        }
      } catch {
        // Corrupt value: start over.
      }
    }
    clients.delete(clientKey);
    clients.set(clientKey, now);
    pruneClients(clients, now, this.windowMs, this.maxClients);
    await this.adapter.set(key, JSON.stringify([...clients]), this.windowMs);
    return clients.size;
  }
}
