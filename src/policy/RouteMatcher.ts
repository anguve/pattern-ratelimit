import { parseRoute } from '../detection/reconnaissance/methods';

/**
 * A compiled endpoint pattern.
 */
interface CompiledRoute {
  method: string | null;
  path: RegExp;
}

/**
 * Matches routes (`"METHOD /path"`) against endpoint patterns.
 *
 * Pattern syntax: `[METHOD ]<path>`
 * - Method: `GET`, `POST`… or `*`; omitted means any method.
 * - Path glob: `*` matches within one segment, `**` matches anything
 *   (several segments). `/static/**` matches `/static/css/site.css`.
 * - `re:<regex>` instead of a glob for a regular expression on the path.
 * - Query strings and fragments are ignored on both sides.
 *
 * @example
 * const exempt = new RouteMatcher(['GET /health', '/static/**', 'POST /webhooks/*']);
 * exempt.matches('GET /static/js/app.js'); // true
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class RouteMatcher {
  private readonly routes: CompiledRoute[];

  /**
   * @param patterns - Endpoint patterns.
   * @throws {RangeError} On an empty pattern, a path not starting with `/`, or an invalid regex.
   */
  constructor(patterns: Iterable<string> = []) {
    this.routes = [...patterns].map(compile);
  }

  /** Number of patterns. */
  get size(): number {
    return this.routes.length;
  }

  /**
   * @param route - Route of the request, e.g. `"GET /health?full=1"`.
   * @returns Whether a pattern matches.
   */
  matches(route: string): boolean {
    if (this.routes.length === 0) return false;
    const { method, path } = parseRoute(route.trim());
    const cleanPath = stripQuery(path);
    return this.routes.some(
      (candidate) =>
        (candidate.method === null || candidate.method === method) && candidate.path.test(cleanPath),
    );
  }
}

/**
 * Compiles `[METHOD ]<path>` into a method filter and a path regex.
 *
 * @param pattern - Endpoint pattern.
 * @returns The compiled pattern.
 * @throws {RangeError} On an empty pattern or an invalid method.
 */
function compile(pattern: string): CompiledRoute {
  const value = typeof pattern === 'string' ? pattern.trim() : '';
  if (value.length === 0) throw new RangeError('Route patterns must be non-empty strings');
  const space = value.search(/\s/);
  const hasMethod = space > 0 && !value.startsWith('/') && !value.startsWith('re:');
  const methodToken = hasMethod ? value.slice(0, space).toUpperCase() : '*';
  const pathToken = hasMethod ? value.slice(space).trim() : value;
  if (methodToken !== '*' && !/^[A-Z-]{1,16}$/.test(methodToken)) {
    throw new RangeError(`Invalid HTTP method in route pattern: ${value}`);
  }
  return { method: methodToken === '*' ? null : methodToken, path: compilePath(pathToken, value) };
}

/**
 * Compiles a path glob (`*`, `**`) or a `re:` regex.
 *
 * @param token - Path part of the pattern.
 * @param pattern - Whole pattern, for error messages.
 * @returns An anchored regular expression.
 * @throws {RangeError} When the path does not start with `/` or the regex is invalid.
 */
function compilePath(token: string, pattern: string): RegExp {
  if (token.startsWith('re:')) {
    try {
      return new RegExp(token.slice(3));
    } catch {
      throw new RangeError(`Invalid regular expression in route pattern: ${pattern}`);
    }
  }
  if (!token.startsWith('/')) throw new RangeError(`Route pattern paths must start with "/": ${pattern}`);
  const source = stripQuery(token)
    .split('**')
    .map((part) =>
      part
        .split('*')
        .map((literal) => literal.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
        .join('[^/]*'),
    )
    .join('.*');
  return new RegExp(`^${source}$`);
}

/**
 * @param path - Request path.
 * @returns The path without query string or fragment.
 */
function stripQuery(path: string): string {
  return path.split(/[?#]/, 1)[0] ?? '';
}
