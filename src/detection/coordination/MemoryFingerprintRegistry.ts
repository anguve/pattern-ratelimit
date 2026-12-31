import {
  pruneClients,
  type FingerprintRegistry,
  type FingerprintRegistryOptions,
} from './FingerprintRegistry';

/**
 * In-process fingerprint registry (bounded).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class MemoryFingerprintRegistry implements FingerprintRegistry {
  private readonly fingerprints = new Map<string, Map<string, number>>();
  private readonly windowMs: number;
  private readonly maxClients: number;
  private readonly maxFingerprints: number;

  /**
   * @param options - Window and limits; `maxFingerprints` defaults to `10_000`.
   *
   * @author Andres Gutierrez Velez
   * @since 30/12/2026
   * @contact sr.willardkraft@gmail.com
   */
  constructor(options: FingerprintRegistryOptions & { maxFingerprints?: number } = {}) {
    this.windowMs = options.windowMs ?? 3_600_000;
    this.maxClients = options.maxClientsPerFingerprint ?? 1000;
    this.maxFingerprints = options.maxFingerprints ?? 10_000;
  }

  /**
   * {@inheritDoc FingerprintRegistry.record}
   *
   * @author Andres Gutierrez Velez
   * @since 30/12/2026
   * @contact sr.willardkraft@gmail.com
   */
  record(fingerprint: string, clientKey: string, now: number): Promise<number> {
    let clients = this.fingerprints.get(fingerprint);
    if (clients) {
      this.fingerprints.delete(fingerprint);
    } else {
      clients = new Map();
      while (this.fingerprints.size >= this.maxFingerprints) {
        const oldest = this.fingerprints.keys().next();
        if (oldest.done) break;
        this.fingerprints.delete(oldest.value);
      }
    }
    this.fingerprints.set(fingerprint, clients);
    clients.delete(clientKey);
    clients.set(clientKey, now);
    pruneClients(clients, now, this.windowMs, this.maxClients);
    return Promise.resolve(clients.size);
  }
}
