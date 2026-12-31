/**
 * 32-bit FNV-1a hash of a route, encoded in base 36. Routes are stored hashed
 * so per-client memory stays tiny (≈ 7 bytes per route) and raw paths, which
 * may contain personal data, are never persisted.
 *
 * @param route - Route such as `"GET /login"`.
 * @returns A short, stable hash.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function hashRoute(route: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < route.length; i++) {
    hash ^= route.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}
