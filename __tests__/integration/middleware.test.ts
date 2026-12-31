import { BotGuard } from '../../src';
import { createMiddleware, type HttpRequestLike, type HttpResponseLike } from '../../src';

function createRequest(
  remoteAddress = '192.0.2.50',
  headers: HttpRequestLike['headers'] = {},
): HttpRequestLike {
  return { headers, socket: { remoteAddress } };
}

function createResponse(headersSent = false) {
  const headers: Record<string, string | number> = {};
  const res: HttpResponseLike & { headers: typeof headers; body?: string } = {
    statusCode: 200,
    headers,
    headersSent,
    setHeader: (name, value) => {
      headers[name] = value;
    },
    end(body) {
      this.body = body;
    },
  };
  return res;
}

describe('createMiddleware', () => {
  it('passes allowed requests through with standard headers and the decision attached', async () => {
    const guard = new BotGuard({ rateLimit: { maxRequests: 10 } });
    const middleware = createMiddleware(guard);
    const req = createRequest();
    const res = createResponse();
    const next = jest.fn();
    await middleware(req, res, next);
    expect(next).toHaveBeenCalledWith();
    expect(req.botGuard?.action).toBe('allow');
    expect(res.headers['RateLimit-Limit']).toBe(10);
    expect(res.headers['RateLimit-Remaining']).toBe(9);
    expect(res.headers['RateLimit-Reset']).toEqual(expect.any(Number));
  });

  it('responds 429 with Retry-After and a generic body when blocked', async () => {
    const guard = new BotGuard({ rateLimit: { maxRequests: 1 }, detection: { enabled: false } });
    const middleware = createMiddleware(guard);
    await middleware(createRequest(), createResponse(), jest.fn());
    const res = createResponse();
    const next = jest.fn();
    await middleware(createRequest(), res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(429);
    expect(res.headers['Retry-After']).toBe(60);
    expect(JSON.parse(res.body!)).toEqual({ error: 'Too Many Requests', retryAfter: 60 });
    expect(res.body).not.toContain('rate-limit');
  });

  it('supports custom keys, status codes, block handlers and no headers', async () => {
    const guard = new BotGuard({ rateLimit: { maxRequests: 1 }, detection: { enabled: false } });
    const onBlocked = jest.fn();
    const middleware = createMiddleware(guard, {
      keyGenerator: (req) => req.headers['x-api-key'] as string,
      standardHeaders: false,
      statusCode: 503,
      onBlocked,
    });
    const req = createRequest('192.0.2.1', { 'x-api-key': 'abc' });
    await middleware(req, createResponse(), jest.fn());
    const res = createResponse();
    await middleware(createRequest('192.0.2.2', { 'x-api-key': 'abc' }), res, jest.fn());
    expect(onBlocked).toHaveBeenCalledWith(expect.anything(), res, expect.objectContaining({ key: 'abc' }));
    expect(res.headers['RateLimit-Limit']).toBeUndefined();
    expect(res.statusCode).toBe(200);
  });

  it('does not write headers once they were sent', async () => {
    const guard = new BotGuard({ rateLimit: { maxRequests: 1 }, detection: { enabled: false } });
    const middleware = createMiddleware(guard);
    await middleware(createRequest(), createResponse(true), jest.fn());
    const res = createResponse(true);
    await middleware(createRequest(), res, jest.fn());
    expect(res.headers).toEqual({});
    expect(res.statusCode).toBe(429);
  });

  it('honours X-Forwarded-For only with trusted proxies', async () => {
    const guard = new BotGuard();
    const check = jest.spyOn(guard, 'check');
    const req = createRequest('10.0.0.1', { 'x-forwarded-for': '203.0.113.1' });
    await createMiddleware(guard, { trustedProxyCount: 1 })(req, createResponse(), jest.fn());
    await createMiddleware(guard)(req, createResponse(), jest.fn());
    await createMiddleware(guard)({ headers: {} }, createResponse(), jest.fn());
    expect(check.mock.calls).toEqual([
      ['203.0.113.1', {}],
      ['10.0.0.1', {}],
      ['unknown', {}],
    ]);
  });

  it('delegates challenges when a handler is provided, otherwise continues', async () => {
    const guard = new BotGuard();
    jest.spyOn(guard, 'check').mockResolvedValue({
      action: 'challenge',
      reason: 'suspicious-pattern',
      key: 'k',
      score: 0.7,
      limit: 10,
      remaining: 5,
      resetAt: 0,
      timestamp: 1000,
    });
    const onChallenge = jest.fn();
    const next = jest.fn();
    await createMiddleware(guard, { onChallenge })(createRequest(), createResponse(), next);
    expect(onChallenge).toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    const res = createResponse();
    await createMiddleware(guard)(createRequest(), res, next);
    expect(next).toHaveBeenCalledWith();
    expect(res.headers['RateLimit-Reset']).toBe(0);
  });

  it('defaults Retry-After to at least one second', async () => {
    const guard = new BotGuard();
    jest.spyOn(guard, 'check').mockResolvedValue({
      action: 'block',
      reason: 'blocked',
      key: 'k',
      score: 0,
      limit: 10,
      remaining: 0,
      resetAt: 0,
      timestamp: 0,
    });
    const res = createResponse();
    await createMiddleware(guard)(createRequest(), res, jest.fn());
    expect(res.headers['Retry-After']).toBe(1);
  });

  it('fails open by default and closed on demand', async () => {
    const error = new Error('redis down');
    const guard = new BotGuard();
    jest.spyOn(guard, 'check').mockRejectedValue(error);
    const onError = jest.fn();

    const openNext = jest.fn();
    await createMiddleware(guard, { onError })(createRequest(), createResponse(), openNext);
    expect(openNext).toHaveBeenCalledWith();
    expect(onError).toHaveBeenCalledWith(error);

    const closedNext = jest.fn();
    await createMiddleware(guard, { failOpen: false })(createRequest(), createResponse(), closedNext);
    expect(closedNext).toHaveBeenCalledWith(error);
  });
});
