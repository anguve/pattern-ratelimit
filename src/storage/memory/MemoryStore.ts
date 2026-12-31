import type { ClientState } from '../../core/types';
import type { StateStore } from '../StateStore';

/** Options for {@link MemoryStore}. */
export interface MemoryStoreOptions {
  /** Max keys kept; the least recently used key is evicted first. Default `100_000`. */
  maxEntries?: number;
  /** Clock used for expiry (injectable for tests). Default `Date.now`. */
  now?: () => number;
}

/**
 * A cached state and its absolute expiry time (epoch ms).
 */
interface Entry {
  value: ClientState;
  expiresAt: number;
}

/**
 * In-process LRU store with TTL. Ideal for a single instance or for tests.
 * Memory is bounded by `maxEntries`, so an attacker rotating IPs cannot
 * exhaust the heap.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class MemoryStore implements StateStore {
  private readonly entries = new Map<string, Entry>();
  private readonly maxEntries: number;
  private readonly now: () => number;

  /**
   * @param options - Capacity and clock.
   * @throws {RangeError} When `maxEntries` is not a positive integer.
   *
   * @author Andres Gutierrez Velez
   * @since 30/12/2026
   * @contact sr.willardkraft@gmail.com
   */
  constructor(options: MemoryStoreOptions = {}) {
    this.maxEntries = options.maxEntries ?? 100_000;
    this.now = options.now ?? Date.now;
    if (!Number.isInteger(this.maxEntries) || this.maxEntries <= 0) {
      throw new RangeError('maxEntries must be a positive integer');
    }
  }

  /** Number of keys currently held (expired ones included until touched or pruned). */
  get size(): number {
    return this.entries.size;
  }

  /**
   * Returns a copy of the stored state and marks the key as recently used.
   *
   * @param key - Client key.
   * @returns The state or `undefined`.
   *
   * @author Andres Gutierrez Velez
   * @since 30/12/2026
   * @contact sr.willardkraft@gmail.com
   */
  get(key: string): Promise<ClientState | undefined> {
    const entry = this.entries.get(key);
    if (!entry) return Promise.resolve(undefined);
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return Promise.resolve(undefined);
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return Promise.resolve(structuredClone(entry.value));
  }

  /**
   * Stores a copy of the state, evicting the LRU key when full.
   *
   * @param key - Client key.
   * @param state - State to store.
   * @param ttlMs - Time to live in ms.
   *
   * @author Andres Gutierrez Velez
   * @since 30/12/2026
   * @contact sr.willardkraft@gmail.com
   */
  set(key: string, state: ClientState, ttlMs: number): Promise<void> {
    this.entries.delete(key);
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
    }
    this.entries.set(key, { value: structuredClone(state), expiresAt: this.now() + ttlMs });
    return Promise.resolve();
  }

  /**
   * Removes a key.
   *
   * @param key - Client key.
   *
   * @author Andres Gutierrez Velez
   * @since 30/12/2026
   * @contact sr.willardkraft@gmail.com
   */
  delete(key: string): Promise<void> {
    this.entries.delete(key);
    return Promise.resolve();
  }

  /**
   * Drops every expired key. Call it periodically if traffic is sparse.
   *
   * @returns Number of removed keys.
   *
   * @author Andres Gutierrez Velez
   * @since 30/12/2026
   * @contact sr.willardkraft@gmail.com
   */
  prune(): number {
    const now = this.now();
    let removed = 0;
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) {
        this.entries.delete(key);
        removed++;
      }
    }
    return removed;
  }

  /**
   * Removes every key.
   *
   * @author Andres Gutierrez Velez
   * @since 30/12/2026
   * @contact sr.willardkraft@gmail.com
   */
  clear(): void {
    this.entries.clear();
  }
}
