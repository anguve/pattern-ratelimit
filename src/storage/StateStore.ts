import type { ClientState } from '../core/types';

/**
 * Persistence contract. Implementations must be safe to call concurrently;
 * `BotGuard` already serialises calls per key inside one process.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface StateStore {
  /** Returns the stored state or `undefined` when missing/expired. */
  get(key: string): Promise<ClientState | undefined>;
  /** Stores the state for `ttlMs` milliseconds. */
  set(key: string, state: ClientState, ttlMs: number): Promise<void>;
  /** Removes the state. */
  delete(key: string): Promise<void>;
}
