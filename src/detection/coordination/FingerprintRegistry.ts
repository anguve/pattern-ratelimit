/**
 * Counts how many distinct clients exhibited a fingerprint recently.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface FingerprintRegistry {
  /**
   * Records that `clientKey` showed `fingerprint` at `now`.
   *
   * @returns Distinct clients (including this one) seen within the window.
   */
  record(fingerprint: string, clientKey: string, now: number): Promise<number>;
}

/** Options shared by the registries. */
export interface FingerprintRegistryOptions {
  /** How long a sighting counts. Default 1 hour. */
  windowMs?: number;
  /** Max clients remembered per fingerprint. Default `1000`. */
  maxClientsPerFingerprint?: number;
}

/**
 * Removes clients not seen within `windowMs` and, if still above `max`,
 * the oldest ones (maps keep insertion order, so the first entries are the oldest).
 *
 * @param clients - Client key → last seen (epoch ms); mutated.
 * @param now - Current epoch ms.
 * @param windowMs - Memory window.
 * @param max - Maximum clients to keep.
 */
export function pruneClients(clients: Map<string, number>, now: number, windowMs: number, max: number): void {
  for (const [client, seen] of clients) if (now - seen > windowMs) clients.delete(client);
  while (clients.size > max) {
    const oldest = clients.keys().next();
    if (oldest.done) break;
    clients.delete(oldest.value);
  }
}
