import { beforeEach, describe, expect, it, vi } from 'vitest';

const runtimeMocks = vi.hoisted(() => ({
  getTokenRanking: vi.fn(),
  selectVisibleTokenRankings: vi.fn(() => []),
}));

vi.mock('../../src/shared/static-data/config', () => ({
  getStaticDataBaseUrl: () => '/testResources',
}));

vi.mock('../../src/shared/static-data/client', () => ({
  getDefaultStaticDataClient: () => ({
    getTokenRanking: runtimeMocks.getTokenRanking,
  }),
}));

vi.mock('../../src/shared/static-data/selectors', () => ({
  selectVisibleTokenRankings: runtimeMocks.selectVisibleTokenRankings,
}));

describe('token ranking runtime', () => {
  beforeEach(() => {
    runtimeMocks.getTokenRanking.mockReset().mockResolvedValue({
      data: {
        schemaVersion: 1,
        chainId: 56,
        version: 'test',
        updatedAt: '2026-07-27T00:00:00Z',
        items: [],
      },
      source: 'fresh',
    });
    runtimeMocks.selectVisibleTokenRankings.mockClear();
  });

  it('forwards payload refresh intent without requesting a new manifest', async () => {
    const { loadActiveTokenRankings } = await import('../../src/shared/static-data/token-ranking-runtime');
    const signal = new AbortController().signal;

    await loadActiveTokenRankings({
      chainId: 56,
      visibleTokenAddresses: new Set(),
      signal,
      refreshPayload: true,
    });

    expect(runtimeMocks.getTokenRanking).toHaveBeenCalledWith(56, {
      signal,
      revalidate: true,
      refreshPayload: true,
    });
  });

  it('reports a failed revalidation instead of presenting stale fallback data as a successful refresh', async () => {
    runtimeMocks.getTokenRanking.mockResolvedValue({ data: { items: [] }, source: 'stale' });
    const { loadActiveTokenRankings } = await import('../../src/shared/static-data/token-ranking-runtime');
    await expect(loadActiveTokenRankings({ chainId: 56, visibleTokenAddresses: new Set() })).rejects.toThrow('unavailable');
  });
});
