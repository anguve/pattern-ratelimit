/**
 * Minimal driver-agnostic Redis contract used by {@link RedisStore}.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface RedisAdapter {
  /**
   * Reads a value.
   *
   * @param key - Redis key.
   * @returns The stored string, or `null`/`undefined` when missing.
   */
  get(key: string): Promise<string | null | undefined>;
  /**
   * Writes a value with an expiry.
   *
   * @param key - Redis key.
   * @param value - Serialised value.
   * @param ttlMs - Time to live in milliseconds.
   */
  set(key: string, value: string, ttlMs: number): Promise<void>;
  /**
   * Deletes a key.
   *
   * @param key - Redis key.
   */
  del(key: string): Promise<void>;
}

/**
 * Subset of an `ioredis` client used by {@link fromIoRedis}.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface IoRedisLike {
  /**
   * `GET key`.
   *
   * @param key - Redis key.
   * @returns The value or `null`.
   */
  get(key: string): Promise<string | null>;
  /**
   * `SET key value PX ttl`.
   *
   * @param key - Redis key.
   * @param value - Value.
   * @param mode - Always `'PX'` (milliseconds expiry).
   * @param ttlMs - Time to live in milliseconds.
   * @returns The driver reply.
   */
  set(key: string, value: string, mode: 'PX', ttlMs: number): Promise<unknown>;
  /**
   * `DEL key`.
   *
   * @param key - Redis key.
   * @returns The driver reply.
   */
  del(key: string): Promise<unknown>;
}

/**
 * Subset of a `redis` (node-redis v4+) client used by {@link fromNodeRedis}.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface NodeRedisLike {
  /**
   * `GET key`.
   *
   * @param key - Redis key.
   * @returns The value, or `null`/`undefined` when missing (non-strings are rejected).
   */
  get(key: string): Promise<string | null | undefined | object>;
  /**
   * `SET key value PX ttl`.
   *
   * @param key - Redis key.
   * @param value - Value.
   * @param options - `{ PX: ttlMs }`.
   * @returns The driver reply.
   */
  set(key: string, value: string, options: { PX: number }): Promise<unknown>;
  /**
   * `DEL key`.
   *
   * @param key - Redis key.
   * @returns The driver reply.
   */
  del(key: string): Promise<unknown>;
}

/**
 * Wraps an `ioredis` client.
 *
 * @param client - An `ioredis` instance (or cluster).
 * @returns A {@link RedisAdapter}.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function fromIoRedis(client: IoRedisLike): RedisAdapter {
  return {
    get: (key) => client.get(key),
    set: async (key, value, ttlMs) => {
      await client.set(key, value, 'PX', ttlMs);
    },
    del: async (key) => {
      await client.del(key);
    },
  };
}

/**
 * Wraps a `redis` (node-redis) client.
 *
 * @param client - A connected node-redis client.
 * @returns A {@link RedisAdapter}.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function fromNodeRedis(client: NodeRedisLike): RedisAdapter {
  return {
    get: async (key) => {
      const value = await client.get(key);
      return typeof value === 'string' ? value : null;
    },
    set: async (key, value, ttlMs) => {
      await client.set(key, value, { PX: ttlMs });
    },
    del: async (key) => {
      await client.del(key);
    },
  };
}
