import type { ClientState } from '../../core/types';
import { isClientState } from '../clientState';
import type { StateStore } from '../StateStore';
import type { RedisAdapter } from './RedisAdapter';

/** Options for {@link RedisStore}. */
export interface RedisStoreOptions {
  /** Driver adapter (see {@link fromIoRedis} / {@link fromNodeRedis}). */
  adapter: RedisAdapter;
  /** Key prefix, so the limiter never collides with other data. Default `"prl:"`. */
  prefix?: string;
  /** Payloads larger than this (bytes) are discarded. Default `256 KiB`. */
  maxPayloadBytes?: number;
}

/**
 * Redis-backed store, so every instance of a horizontally scaled service sees
 * the same history for a client. State is stored as JSON with a `PX` TTL and
 * validated on read — corrupt or tampered values are ignored.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class RedisStore implements StateStore {
  private readonly adapter: RedisAdapter;
  private readonly prefix: string;
  private readonly maxPayloadBytes: number;

  /**
   * @param options - Adapter and key prefix.
   *
   * @author Andres Gutierrez Velez
   * @since 30/12/2026
   * @contact sr.willardkraft@gmail.com
   */
  constructor(options: RedisStoreOptions) {
    this.adapter = options.adapter;
    this.prefix = options.prefix ?? 'prl:';
    this.maxPayloadBytes = options.maxPayloadBytes ?? 262_144;
  }

  private key(key: string): string {
    return `${this.prefix}${key}`;
  }

  /**
   * Reads and validates the state of a key.
   *
   * @param key - Client key.
   * @returns The state, or `undefined` when missing, oversized or invalid.
   *
   * @author Andres Gutierrez Velez
   * @since 30/12/2026
   * @contact sr.willardkraft@gmail.com
   */
  async get(key: string): Promise<ClientState | undefined> {
    const raw = await this.adapter.get(this.key(key));
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > this.maxPayloadBytes) {
      return undefined;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      return isClientState(parsed) ? parsed : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Writes the state with a millisecond TTL (rounded up, minimum 1 ms).
   *
   * @param key - Client key.
   * @param state - State to persist.
   * @param ttlMs - Time to live in ms.
   *
   * @author Andres Gutierrez Velez
   * @since 30/12/2026
   * @contact sr.willardkraft@gmail.com
   */
  async set(key: string, state: ClientState, ttlMs: number): Promise<void> {
    await this.adapter.set(this.key(key), JSON.stringify(state), Math.max(1, Math.ceil(ttlMs)));
  }

  /**
   * Deletes the state of a key.
   *
   * @param key - Client key.
   *
   * @author Andres Gutierrez Velez
   * @since 30/12/2026
   * @contact sr.willardkraft@gmail.com
   */
  async delete(key: string): Promise<void> {
    await this.adapter.del(this.key(key));
  }
}
