/**
 * Paths that legitimate users of a typical API never request but vulnerability
 * scanners always do. Matched case-insensitively against `"METHOD /path"`.
 * Extend or replace them via `detection.scanning.probePatterns` (for example,
 * drop the `.php` rule if your application really serves PHP).
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export const DEFAULT_PROBE_PATTERNS: readonly RegExp[] = Object.freeze([
  // Secrets and VCS metadata
  /\/\.(?:env|git|svn|hg|bzr|aws|ssh|docker|npmrc|htpasswd|htaccess|ds_store)(?:[/.?]|$)/i,
  /\/(?:id_rsa|id_dsa|id_ecdsa|id_ed25519)(?:\.pub)?(?:[?]|$)/i,
  /\/(?:config|settings|database|db|wp-config|configuration|localsettings)\.(?:php|ini|inc|bak|old)(?:[?]|$)/i,
  // CMS / admin panels that are not part of the app
  /\/(?:wp-admin|wp-login|wp-content|wp-includes|xmlrpc\.php|wordpress)(?:[/.?]|$)/i,
  /\/(?:phpmyadmin|pma|myadmin|adminer|mysqladmin|sqladmin|dbadmin)(?:[/.?]|$)/i,
  /\/(?:cgi-bin|fckeditor|ckeditor\/filemanager|elfinder|vendor\/phpunit)(?:[/?]|$)/i,
  // Server and framework internals
  /\/(?:server-status|server-info|actuator|jmx-console|manager\/html|solr\/admin|_profiler|telescope)(?:[/?]|$)/i,
  /\/(?:boaform|hnap1|setup\.cgi|goform|eval-stdin\.php)(?:[/.?]|$)/i,
  // Script extensions in a non-PHP/ASP backend (remove this rule if you serve them)
  /\.(?:php\d?|asp|aspx|jsp|cgi|pl)(?:[?]|$)/i,
  // Backups and dumps (generic archives such as report.zip are NOT matched)
  /\.(?:bak|backup|old|orig|swp|sql|sqlite|dump)(?:[?]|$)/i,
  /\/(?:backup|backups|dump|db|database|site|www|htdocs|wwwroot)\.(?:zip|tar|tgz|gz|rar|7z)(?:[?]|$)/i,
  // Path traversal and system files
  /(?:\.\.\/|\.\.%2f|%2e%2e(?:%2f|\/)|\.\.\\)/i,
  /\/(?:etc\/passwd|etc\/shadow|proc\/self|win\.ini|boot\.ini)/i,
]);

/**
 * Classifies a raw route before it is hashed (Single Responsibility: the
 * recorder stores, the classifier decides).
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface RouteClassifier {
  /** `true` when the route is a vulnerability probe. */
  isProbe(route: string): boolean;
}

/**
 * Regular-expression based {@link RouteClassifier}.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export class PatternProbeClassifier implements RouteClassifier {
  /**
   * Creates a classifier.
   *
   * @param patterns - Probe patterns. Default: {@link DEFAULT_PROBE_PATTERNS}.
   */
  constructor(private readonly patterns: readonly RegExp[] = DEFAULT_PROBE_PATTERNS) {}

  /**
   * @param route - Raw route, e.g. `"GET /.env"`. Percent-encoding is decoded once.
   * @returns Whether any pattern matches.
   */
  isProbe(route: string): boolean {
    let decoded = route;
    try {
      decoded = decodeURIComponent(route);
    } catch {
      // Malformed encoding: test the raw value only.
    }
    return this.patterns.some((pattern) => {
      pattern.lastIndex = 0;
      const raw = pattern.test(route);
      pattern.lastIndex = 0;
      return raw || pattern.test(decoded);
    });
  }
}
