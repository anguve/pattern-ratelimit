import { createEmptyState, hashRoute, HistoryRecorder, resolveDetectionConfig } from '../../../src';

describe('HistoryRecorder', () => {
  const recorder = new HistoryRecorder(
    resolveDetectionConfig({ historySize: 5, minSamples: 2, navigation: { historySize: 3 } }),
  );

  it('keeps bounded, sorted timestamps and hashed routes', () => {
    const state = createEmptyState(0);
    for (const t of [10, 30, 20, 40, 50, 60]) recorder.record(state, t, `GET /p${t}`);
    expect(state.timestamps).toEqual([20, 30, 40, 50, 60]);
    expect(state.routes).toEqual(['GET /p40', 'GET /p50', 'GET /p60'].map(hashRoute));
    expect(state.sessions).toEqual([{ start: 10, end: 60, count: 6 }]);
  });

  it('creates missing optional collections of legacy states', () => {
    const legacy = createEmptyState(0);
    delete legacy.sessions;
    delete legacy.routes;
    recorder.record(legacy, 5);
    expect(legacy.sessions).toHaveLength(1);
    expect(legacy.routes).toBeUndefined();
  });
});
