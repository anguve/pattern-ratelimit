/**
 * Example: protecting a plain `node:http` server (works the same with Express:
 * `app.use(createMiddleware(guard))`).
 *
 * Run with: `npm run start:example`, then `curl -i localhost:3000`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { BotGuard, MemoryStore, createMiddleware, loadConfigFile, type Decision } from '../src';

const port = Number(process.env['PORT'] ?? 3000);
const trustedProxyCount = Number(process.env['TRUSTED_PROXY_COUNT'] ?? 0);

// Optional: allowlisted IPs, exempt endpoints and limits from ratelimit.config.json
// (or $RATELIMIT_CONFIG). See ratelimit.config.example.json.
const configPath = process.env['RATELIMIT_CONFIG'] ?? 'ratelimit.config.json';
const config = existsSync(configPath) ? loadConfigFile(configPath) : undefined;

const guard = new BotGuard({
  store: new MemoryStore({ maxEntries: 50_000 }),
  rateLimit: { windowMs: 60_000, maxRequests: 60 },
  allowlist: ['127.0.0.2'],
  exemptRoutes: ['GET /health'],
  ...config?.guard,
  onDecision: (decision) => {
    if (decision.action !== 'allow') {
      console.warn(
        JSON.stringify({
          event: 'ratelimit',
          key: decision.key,
          action: decision.action,
          reason: decision.reason,
          score: decision.score,
        }),
      );
    }
  },
});

const protect = createMiddleware(guard, {
  trustedProxyCount,
  ...config?.middleware,
  onError: (error) => console.error('rate limiter unavailable', error),
});

const server = createServer((req, res) => {
  void protect(req, res, (error) => {
    if (error) {
      res.statusCode = 500;
      res.end('Internal Server Error');
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: true, decision: req.botGuard?.action }));
  });
});

declare module 'node:http' {
  interface IncomingMessage {
    botGuard?: Decision;
  }
}

server.listen(port, () => {
  console.log(`Listening on http://localhost:${port}`);
});
