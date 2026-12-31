import type { Decision } from '../core/types';
import type { IpSource } from '../network/extract';

/**
 * Request shape accepted by the middleware (Express, Connect, Fastify raw, `node:http`).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface HttpRequestLike extends IpSource {
  /** HTTP method, used for navigation analysis. */
  method?: string | undefined;
  /** Request URL (path + query); only the path is used. */
  url?: string | undefined;
  /** Decision attached by the middleware for downstream handlers. */
  botGuard?: Decision;
}

/**
 * Response shape accepted by the middleware.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface HttpResponseLike {
  /** HTTP status code to send (or that was sent). */
  statusCode: number;
  /**
   * Sets a response header.
   *
   * @param name - Header name.
   * @param value - Header value.
   * @returns Anything (ignored).
   */
  setHeader(name: string, value: string | number): unknown;
  /**
   * Finishes the response.
   *
   * @param body - Optional body.
   * @returns Anything (ignored).
   */
  end(body?: string): unknown;
  /** Whether headers were already sent (then the middleware does not set any). */
  headersSent?: boolean;
  /** Node's `res.on('finish', …)`, used to report the final status code. */
  on?(event: 'finish', listener: () => void): unknown;
}

/** Continuation callback (Express `next`). */
export type NextFunction = (error?: unknown) => void;

/**
 * Minimal contract the middleware needs (Dependency Inversion: the HTTP layer
 * depends on this abstraction, not on the concrete `BotGuard`).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface RequestGuard {
  /**
   * Registers a request and decides what to do with it.
   *
   * @param identifier - Client IP or key.
   * @param context - Optional request context (route).
   * @returns The decision.
   */
  check(identifier: string, context?: { route?: string }): Promise<Decision>;
  /** Optional: receives the final status of requests that were let through. */
  recordResponse?(identifier: string, route: string, status: number): Promise<void>;
}
