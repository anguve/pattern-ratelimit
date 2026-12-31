import {
  createEmptyState,
  extractFeatures,
  hashRoute,
  HistoryRecorder,
  measureNotFound,
  measureRouteFocus,
  NotFoundSignal,
  PatternAnalyzer,
  PatternProbeClassifier,
  ProbingSignal,
  resolveDetectionConfig,
  RouteFocusSignal,
  RouteSwarmSignal,
  wilsonLowerBound,
} from '../../../src';

const config = resolveDetectionConfig();
const routes = (...names: string[]) => names.map(hashRoute);
const repeat = (route: string, n: number) => Array.from({ length: n }, () => hashRoute(route));

describe('wilsonLowerBound', () => {
  it('is conservative for small samples and converges to the ratio', () => {
    expect(wilsonLowerBound(0, 0)).toBe(0);
    expect(wilsonLowerBound(1, 1)).toBeCloseTo(0.2065, 3);
    expect(wilsonLowerBound(10, 10)).toBeCloseTo(0.7225, 3);
    expect(wilsonLowerBound(500, 1000)).toBeCloseTo(0.469, 2);
    expect(wilsonLowerBound(0, 50)).toBe(0);
  });
});

describe('PatternProbeClassifier', () => {
  const classifier = new PatternProbeClassifier();

  it.each([
    'GET /.env',
    'GET /.git/config',
    'GET /api/../../etc/passwd',
    'GET /%2e%2e/%2e%2e/etc/passwd',
    'GET /wp-admin/setup-config.php',
    'POST /xmlrpc.php',
    'GET /phpmyadmin/',
    'GET /index.php?x=1',
    'GET /backup.zip',
    'GET /db.sql',
    'GET /actuator/env',
    'GET /cgi-bin/luci',
    'GET /vendor/phpunit/src/Util/PHP/eval-stdin.php',
    'GET /.aws/credentials',
  ])('flags %s', (route) => {
    expect(classifier.isProbe(route)).toBe(true);
  });

  it.each([
    'GET /',
    'GET /login',
    'POST /api/orders',
    'GET /products/42',
    'GET /reports/annual-2026.zip',
    'GET /environment',
    'GET /blog/how-to-configure-git',
    'GET /%E0%A4%A',
  ])('ignores %s', (route) => {
    expect(classifier.isProbe(route)).toBe(false);
  });

  it('accepts custom patterns, including global ones', () => {
    const custom = new PatternProbeClassifier([/\/secret/g]);
    expect(custom.isProbe('GET /secret')).toBe(true);
    expect(custom.isProbe('GET /secret')).toBe(true);
    expect(custom.isProbe('GET /.env')).toBe(false);
  });
});

describe('measureRouteFocus', () => {
  it('measures the top share and ignores health checks', () => {
    const focus = measureRouteFocus(
      [...repeat('POST /login', 9), ...routes('GET /home'), ...repeat('GET /health', 30)],
      config,
    );
    expect(focus.considered).toBe(10);
    expect(focus.topShare).toBeCloseTo(0.9);
    expect(focus.focusedRoute).toBe(hashRoute('POST /login'));
  });

  it('is not fixated with varied or few routes', () => {
    expect(
      measureRouteFocus(routes('GET /a', 'GET /b', 'GET /c', 'GET /d', 'GET /e'), config).focusedRoute,
    ).toBeNull();
    expect(measureRouteFocus(repeat('POST /login', 3), config).focusedRoute).toBeNull();
    expect(measureRouteFocus([], config)).toEqual({ topShare: 0, considered: 0, focusedRoute: null });
  });
});

describe('measureNotFound', () => {
  it('counts distinct routes and ignores malformed entries', () => {
    const [a, b, c] = routes('GET /a', 'GET /b', 'GET /c');
    const stats = measureNotFound([`${a}:404`, `${a}:404`, `${b}:200`, `${c}:410`, 'broken', ':404'], config);
    expect(stats.distinctRoutes).toBe(3);
    expect(stats.notFoundRoutes).toBe(2);
    expect(stats.ratio).toBeCloseTo(2 / 3);
    expect(stats.lowerBound).toBeGreaterThan(0);
    expect(measureNotFound([], config).lowerBound).toBe(0);
  });
});

describe('reconnaissance detectors', () => {
  const featuresOf = (input: Parameters<typeof extractFeatures>[0]) => extractFeatures(input, config);
  const base = { timestamps: [1, 2], activeHours: [0] };

  it('RouteFocusSignal needs minRoutes and scales the top share', () => {
    const detector = new RouteFocusSignal();
    expect(detector.evaluate(featuresOf({ ...base, routes: repeat('POST /login', 10) }), config).score).toBe(
      0,
    );
    expect(detector.evaluate(featuresOf({ ...base, routes: repeat('POST /login', 30) }), config).score).toBe(
      1,
    );
    const mixed = [...repeat('POST /login', 18), ...repeat('GET /home', 2)];
    expect(detector.evaluate(featuresOf({ ...base, routes: mixed }), config).score).toBeCloseTo(0.5);
  });

  it('RouteSwarmSignal needs a fixated client shared by others', () => {
    const detector = new RouteSwarmSignal();
    const fixated = { ...base, routes: repeat('POST /login', 6) };
    expect(detector.evaluate(featuresOf(fixated), config).score).toBe(0);
    expect(detector.evaluate(featuresOf({ ...fixated, routeSwarmClients: 10 }), config).score).toBe(1);
    expect(detector.evaluate(featuresOf({ ...fixated, routeSwarmClients: 4 }), config).score).toBeCloseTo(
      1 / 3,
    );
    const varied = { ...base, routes: routes('GET /a', 'GET /b', 'GET /c', 'GET /d', 'GET /e') };
    expect(detector.evaluate(featuresOf({ ...varied, routeSwarmClients: 10 }), config).score).toBe(0);
  });

  it('NotFoundSignal maps the Wilson bound between the human and scanner rates', () => {
    const detector = new NotFoundSignal();
    const scan = routes(...Array.from({ length: 10 }, (_, i) => `GET /x${i}`)).map((r) => `${r}:404`);
    expect(detector.evaluate(featuresOf({ ...base, responses: scan }), config).score).toBe(1);
    expect(detector.evaluate(featuresOf({ ...base, responses: scan.slice(0, 1) }), config).score).toBeCloseTo(
      (wilsonLowerBound(1, 1) - 0.15) / 0.35,
    );
    const human = routes(...Array.from({ length: 20 }, (_, i) => `GET /p${i}`)).map(
      (r, i) => `${r}:${i < 2 ? 404 : 200}`,
    );
    expect(detector.evaluate(featuresOf({ ...base, responses: human }), config).score).toBe(0);
  });

  it('ProbingSignal grows as 1 − base^n', () => {
    const detector = new ProbingSignal();
    expect(detector.evaluate(featuresOf(base), config).score).toBe(0);
    expect(detector.evaluate(featuresOf({ ...base, probeHits: 1 }), config).score).toBeCloseTo(0.65);
    expect(detector.evaluate(featuresOf({ ...base, probeHits: 3 }), config).score).toBeCloseTo(1 - 0.35 ** 3);
  });

  it('immediate detectors score before the statistical minimum history', () => {
    const analyzer = new PatternAnalyzer(config);
    const analysis = analyzer.analyze({ timestamps: [1000], activeHours: [0], probeHits: 3 });
    expect(analysis.confidence).toBe(0);
    expect(analysis.signals.regularity).toBe(0);
    expect(analysis.score).toBeGreaterThan(config.blockThreshold);
  });

  it('a purely statistical analyzer still returns empty for short histories', () => {
    const analyzer = new PatternAnalyzer(config, { detectors: [new RouteFocusSignal()] });
    expect(analyzer.analyze({ timestamps: [1], activeHours: [0], probeHits: 9 }).score).toBe(0);
  });
});

describe('HistoryRecorder reconnaissance', () => {
  it('counts probes and keeps a bounded response history', () => {
    const recorder = new HistoryRecorder(resolveDetectionConfig({ navigation: { historySize: 3 } }));
    const state = createEmptyState(0);
    recorder.record(state, 1000, 'GET /.env');
    recorder.record(state, 2000, 'GET /home');
    recorder.record(state, 3000);
    expect(state.probeHits).toBe(1);
    for (let i = 0; i < 5; i++) recorder.recordResponse(state, `GET /x${i}`, 404.7);
    expect(state.responses).toHaveLength(3);
    expect(state.responses?.[2]).toBe(`${hashRoute('GET /x4')}:404`);
  });

  it('initialises missing collections on legacy states', () => {
    const recorder = new HistoryRecorder(config, { isProbe: () => true });
    const legacy = createEmptyState(0);
    delete legacy.routes;
    delete legacy.responses;
    delete legacy.probeHits;
    recorder.record(legacy, 1000, 'GET /');
    recorder.recordResponse(legacy, 'GET /', 200);
    expect(legacy).toMatchObject({
      probeHits: 1,
      routes: [hashRoute('GET /')],
      responses: [`${hashRoute('GET /')}:200`],
    });
  });
});
