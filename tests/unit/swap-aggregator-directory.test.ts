import { describe, expect, it, vi } from 'vitest';
import type { Address } from 'viem';
import { computeV4PoolId, orderedTokens } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { V4PoolDirectory, parseFilteredDirectoryPage } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-directory';

const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const a = addr(1), b = addr(2), c = addr(3), manager = addr(99), blockHash = `0x${'11'.repeat(32)}`;
const config = { chainId: 4663, endpoint: 'https://directory.example/v1/chains/4663/v4/pools', pageSize: 2, cacheMs: 30_000, timeoutMs: 1000 };
const makePool = (x: Address, y: Address) => {
  const [currency0, currency1] = orderedTokens(x, y), key = { currency0, currency1, fee: 3000, tickSpacing: 60, hooks: addr(0) };
  return { ...key, poolId: computeV4PoolId(key), poolManager: manager, initializedBlock: 90, initializedBlockHash: blockHash };
};
const ab = makePool(a, b), ac = makePool(a, c), bc = makePool(b, c);
function page(overrides: Record<string, unknown> = {}) {
  return { schemaVersion: 4, status: 'READY', chainId: 4663, tokens: [a, b], coverageStatus: 'COMPLETE',
    finalizedBlock: 100, finalizedBlockHash: blockHash, datasetRevision: 1, pools: [ab], nextCursor: null, ...overrides };
}
const response = (body: unknown, status = 200, headers?: Record<string, string>) => new Response(JSON.stringify(body), { status, headers });

describe('V4 raw pool directory', () => {
  it('keeps the legacy filtered-page validation used by directory comparison tools', () => {
    const body = { ...page(), schemaVersion: 5, tokens: [a], counterpartTokens: [b],
      finalizedBlock: '9007199254740993', datasetRevision: '9007199254740994' };
    expect(parseFilteredDirectoryPage(JSON.stringify(body), 4663, [a], [b], 1000).snapshot.finalizedBlock).toBe(9007199254740993n);
    expect(() => parseFilteredDirectoryPage(JSON.stringify({ ...body, counterpartTokens: [c] }), 4663, [a], [b], 1000)).toThrow();
  });
  it('uses the configured 1000-row page size on every page without truncating the directory', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(response(page({ nextCursor: 'next', pools: [ab] })))
      .mockResolvedValueOnce(response(page({ pools: [ac] })));
    const directory = new V4PoolDirectory({ ...config, pageSize: 1000 }, request);
    expect((await directory.loadTokens([a, b])).map((pool) => pool.poolId)).toEqual([ab.poolId, ac.poolId]);
    expect(request.mock.calls).toHaveLength(2);
    expect(request.mock.calls.every(([url]) => new URL(String(url)).searchParams.get('pageSize') === '1000')).toBe(true);
  });
  it('shares an unfinished token directory across concurrent, reordered and subset requests', async () => {
    let finish!: (value: Response) => void;
    const request = vi.fn<typeof fetch>().mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const directory = new V4PoolDirectory(config, request);
    const first = directory.loadTokens([a, b]);
    const second = directory.loadTokens([b, a]);
    const subset = directory.loadTokens([a]);
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    finish(response(page({ pools: [ab, bc] })));
    expect((await first).map((p) => p.poolId)).toEqual([ab.poolId, bc.poolId]);
    expect((await second).map((p) => p.poolId)).toEqual([ab.poolId, bc.poolId]);
    expect((await subset).map((p) => p.poolId)).toEqual([ab.poolId]);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('reuses an in-flight page after the previous amount quote is cancelled', async () => {
    let finish!: (value: Response) => void;
    const request = vi.fn<typeof fetch>().mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const directory = new V4PoolDirectory(config, request);
    const controller = new AbortController();
    const previous = expect(directory.loadTokens([a, b], { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    controller.abort();
    const latest = directory.loadTokens([a, b]);
    finish(response(page()));
    await previous;
    expect((await latest).map((p) => p.poolId)).toEqual([ab.poolId]);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('requests only new tokens when concurrent batches overlap', async () => {
    let finish!: (value: Response) => void;
    const request = vi.fn<typeof fetch>().mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce(response(page({ tokens: [c], pools: [ac, bc] })));
    const directory = new V4PoolDirectory(config, request);
    const first = directory.loadTokens([a, b]);
    const second = directory.loadTokens([b, c]);
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    expect(request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([{ tokens: [a, b] }, { tokens: [c] }]);
    finish(response(page()));
    await first;
    expect(new Set((await second).map((p) => p.poolId))).toEqual(new Set([ab.poolId, ac.poolId, bc.poolId]));
  });
  it('continues shared pagination for the current caller after an older caller becomes stale', async () => {
    let finish!: (value: Response) => void;
    let current = true;
    const request = vi.fn<typeof fetch>().mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce(response(page({ pools: [bc] })));
    const directory = new V4PoolDirectory(config, request);
    const previous = expect(directory.loadTokens([a, b], { current: () => current })).rejects.toMatchObject({ name: 'AbortError' });
    const latest = directory.loadTokens([b]);
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    current = false;
    finish(response(page({ nextCursor: 'more' })));
    await previous;
    expect((await latest).map((p) => p.poolId)).toEqual([ab.poolId, bc.poolId]);
    expect(request).toHaveBeenCalledTimes(2);
    expect(new URL(String(request.mock.calls[1][0])).searchParams.get('cursor')).toBe('more');
    expect(request.mock.calls[1][1]?.body).toBe(request.mock.calls[0][1]?.body);
  });
  it('retains a completed dispatched page as metadata after cancellation, without reviving the quote', async () => {
    let finish!: (value: Response) => void;
    const request = vi.fn<typeof fetch>().mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const directory = new V4PoolDirectory(config, request);
    const controller = new AbortController();
    const previous = expect(directory.loadTokens([a, b], { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    controller.abort(); await previous;
    finish(response(page()));
    await vi.waitFor(() => expect(directory.cached(a)).toHaveLength(1));
    expect((await directory.loadTokens([a])).map((p) => p.poolId)).toEqual([ab.poolId]);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('clears failed in-flight reads so a later request can retry', async () => {
    const request = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(response(page()));
    const directory = new V4PoolDirectory(config, request);
    const failures = await Promise.allSettled([directory.loadTokens([a, b]), directory.loadTokens([b])]);
    expect(failures.every((r) => r.status === 'rejected' && r.reason.code === 'NETWORK')).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    expect(await directory.loadTokens([a, b])).toHaveLength(1);
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('queries one real token, deduplicates input and only requests missing cache entries', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(response(page({ tokens: [a], pools: [ab, ac] })))
      .mockResolvedValueOnce(response(page({ tokens: [b], pools: [ab, bc] })));
    const directory = new V4PoolDirectory(config, request);
    await directory.loadTokens([a, a.toUpperCase().replace('0X', '0x') as Address]);
    expect((await directory.loadTokens([a, b])).map((p) => p.poolId)).toEqual([ab.poolId, ac.poolId, bc.poolId]);
    expect(request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([{ tokens: [a] }, { tokens: [b] }]);
    expect(request.mock.calls[0][1]).toMatchObject({ method: 'POST', credentials: 'omit' });
    expect(directory.cached(c)).toBeUndefined();
  });
  it('accepts native ETH and caches a complete empty result without a placeholder', async () => {
    const request = vi.fn<typeof fetch>().mockImplementation(async () => response(page({ tokens: [addr(0)], pools: [] })));
    const directory = new V4PoolDirectory(config, request);
    expect(await directory.loadTokens([addr(0)])).toEqual([]);
    expect(await directory.loadTokens([addr(0)])).toEqual([]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({ tokens: [addr(0)] });
  });
  it('supports 32 tokens and rejects empty, invalid or oversized requests without fetching', async () => {
    const tokens = Array.from({ length: 32 }, (_, i) => addr(i + 1));
    const request = vi.fn<typeof fetch>().mockResolvedValue(response(page({ tokens, pools: [] })));
    const directory = new V4PoolDirectory(config, request);
    expect(await directory.loadTokens(tokens)).toEqual([]);
    await expect(directory.loadTokens([])).rejects.toThrow('INVALID_TOKENS');
    await expect(directory.loadTokens([...tokens, addr(33)])).rejects.toThrow('INVALID_TOKENS');
    await expect(directory.loadTokens(['0x111' as Address])).rejects.toThrow('INVALID_TOKENS');
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('merges union pages, deduplicates pools and caches complete token directories', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(response(page({ pools: [ab, ac], nextCursor: 'a+/=&' })))
      .mockResolvedValueOnce(response(page({ pools: [ab, bc] })));
    const directory = new V4PoolDirectory(config, request);
    const result = await directory.loadTokens([a.toUpperCase().replace('0X', '0x') as Address, b]);
    expect(result.map((p) => p.poolId)).toEqual([ab.poolId, ac.poolId, bc.poolId]);
    expect(directory.cached(a)?.map((p) => p.poolId)).toEqual([ab.poolId, ac.poolId]);
    expect(directory.cached(c)).toBeUndefined();
    expect(directory.cached(b)?.map((p) => p.poolId)).toEqual([ab.poolId, bc.poolId]);
    expect(new URL(request.mock.calls[1][0] as string).searchParams.get('cursor')).toBe('a+/=&');
    expect(request.mock.calls[0][1]?.body).toBe(request.mock.calls[1][1]?.body);
    expect(JSON.parse(request.mock.calls[0][1]?.body as string)).toEqual({ tokens: [a, b] });
    expect((await directory.loadTokens([b, a])).map((p) => p.poolId)).toEqual([ab.poolId, bc.poolId, ac.poolId]);
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('preserves unsafe JSON integers before parsing them as bigint', async () => {
    const text = JSON.stringify(page({ finalizedBlock: '9007199254740993', datasetRevision: '9007199254740995',
      pools: [{ ...ab, initializedBlock: '9007199254740993' }] }))
      .replace(/"(900719925474099[35])"/g, '$1');
    const directory = new V4PoolDirectory(config, vi.fn<typeof fetch>().mockResolvedValue(new Response(text)));
    expect((await directory.loadTokens([a, b]))[0].initializedBlock).toBe(9007199254740993n);
  });
  it('discards an interrupted snapshot and restarts the entire token batch once', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(response(page({ nextCursor: 'old' })))
      .mockResolvedValueOnce(response({ error: { code: 'V4_DIRECTORY_SNAPSHOT_CHANGED' } }, 409))
      .mockResolvedValueOnce(response(page({ datasetRevision: 2, pools: [ac, bc] })));
    const directory = new V4PoolDirectory(config, request);
    const result = await directory.loadTokens([a, b]);
    expect(result.map((p) => p.poolId)).toEqual([ac.poolId, bc.poolId]);
    expect(new URL(request.mock.calls[2][0] as string).searchParams.has('cursor')).toBe(false);
  });
  it('detects snapshot changes differing only beyond Number precision', async () => {
    const raw = (n: string, cursor: string | null) => new Response(JSON.stringify(page({ datasetRevision: n, nextCursor: cursor })).replace(`"${n}"`, n));
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(raw('9007199254740992', 'x'))
      .mockResolvedValueOnce(raw('9007199254740993', null)).mockResolvedValueOnce(raw('9007199254740992', 'x'))
      .mockResolvedValueOnce(raw('9007199254740993', null));
    const directory = new V4PoolDirectory(config, request);
    await expect(directory.loadTokens([a, b])).rejects.toThrow('SNAPSHOT_CHANGED');
    expect(directory.cached(a)).toBeUndefined();
  });
  it.each([
    page({ schemaVersion: 2 }), page({ schemaVersion: 3 }), page({ chainId: 1 }), page({ tokens: [a, c] }), page({ coverageStatus: 'PARTIAL' }),
    page({ tokens: [b, a] }), page({ tokens: [a, a] }), page({ tokens: [a] }), page({ tokens: undefined }),
    page({ pools: [ab, ac, bc] }), page({ pools: [{ ...ab, fee: 1_000_001 }] }), page({ pools: [{ ...ab, tickSpacing: 0 }] }),
    page({ pools: [ab, { ...ab, initializedBlockHash: `0x${'22'.repeat(32)}` }] }),
    page({ pools: [{ ...ab, poolId: `0x${'ff'.repeat(32)}` }] }), page({ pools: [makePool(c, addr(4))] }),
    page({ pools: [{ ...ab, initializedBlock: 101 }] }), page({ pools: undefined }),
  ])('rejects malformed identity, coverage or pool data without caching it', async (body) => {
    const directory = new V4PoolDirectory(config, vi.fn<typeof fetch>().mockResolvedValue(response(body)));
    await expect(directory.loadTokens([a, b])).rejects.toThrow('INVALID_RESPONSE');
    expect(directory.cached(a)).toBeUndefined();
  });
  it('checks token order on every page before committing any cache', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(response(page({ nextCursor: 'more' })))
      .mockResolvedValueOnce(response(page({ tokens: [b, a], pools: [ac] })));
    const directory = new V4PoolDirectory(config, request);
    await expect(directory.loadTokens([a, b])).rejects.toThrow('INVALID_RESPONSE');
    expect(directory.cached(a)).toBeUndefined(); expect(directory.cached(b)).toBeUndefined();
  });
  it.each(['WARMING', 'UNAVAILABLE', 'DATABASE_UNAVAILABLE'])('keeps %s distinct from an empty directory', async (status) => {
    const directory = new V4PoolDirectory(config, vi.fn<typeof fetch>().mockResolvedValue(response({ schemaVersion: 4, status })));
    await expect(directory.loadTokens([a, b])).rejects.toThrow(status);
    expect(directory.cached(a)).toBeUndefined();
  });
  it('accepts a complete empty directory, but rejects repeated cursors and HTML', async () => {
    const empty = new V4PoolDirectory(config, vi.fn<typeof fetch>().mockResolvedValue(response(page({ pools: [] }))));
    expect(await empty.loadTokens([a, b])).toEqual([]);
    const repeated = new V4PoolDirectory(config, vi.fn<typeof fetch>().mockImplementation(async () => response(page({ nextCursor: 'same' }))));
    await expect(repeated.loadTokens([a, b])).rejects.toThrow('INVALID_RESPONSE');
    const html = new V4PoolDirectory(config, vi.fn<typeof fetch>().mockResolvedValue(new Response('<html>ngrok</html>')));
    await expect(html.loadTokens([a, b])).rejects.toThrow('INVALID_RESPONSE');
  });
  it('honours rate limit cooldown without immediate retry', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(response({}, 429, { 'Retry-After': '60' }));
    const directory = new V4PoolDirectory(config, request);
    await expect(directory.loadTokens([a, b])).rejects.toThrow('RATE_LIMITED');
    await expect(directory.loadTokens([a, b])).rejects.toThrow('RATE_LIMITED');
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('stops stale pagination and never commits its partial cache', async () => {
    let current = true;
    const request = vi.fn<typeof fetch>().mockImplementation(async () => { current = false; return response(page({ nextCursor: 'more' })); });
    const directory = new V4PoolDirectory(config, request);
    await expect(directory.loadTokens([a, b], { current: () => current })).rejects.toMatchObject({ name: 'AbortError' });
    expect(request).toHaveBeenCalledTimes(1); expect(directory.cached(a)).toBeUndefined();
  });
  it('keeps network failures and timeouts distinct from user cancellation', async () => {
    const network = new V4PoolDirectory(config, vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(network.loadTokens([a, b])).rejects.toThrow('NETWORK');
    const hanging = vi.fn<typeof fetch>().mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    }));
    vi.useFakeTimers();
    try {
      const timed = new V4PoolDirectory(config, hanging);
      const timeout = expect(timed.loadTokens([a, b])).rejects.toThrow('TIMEOUT');
      await vi.advanceTimersByTimeAsync(config.timeoutMs); await timeout;
      expect(timed.cached(a)).toBeUndefined();
      const controller = new AbortController();
      const cancelled = expect(timed.loadTokens([a, b], { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
      controller.abort(); await cancelled;
    } finally { vi.useRealTimers(); }
  });
  it('isolates chains and expires only identity caches without persisting mutable depth', async () => {
    const request = vi.fn<typeof fetch>().mockImplementation(async () => response(page()));
    const directory = new V4PoolDirectory(config, request);
    await directory.loadTokens([a, b]);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + config.cacheMs + 1);
    try { await directory.loadTokens([a, b]); expect(request).toHaveBeenCalledTimes(2); } finally { clock.mockRestore(); }
    const other = new V4PoolDirectory({ ...config, chainId: 1, endpoint: 'https://directory.example/v1/chains/1/v4/pools' }, request);
    await expect(other.loadTokens([a, b])).rejects.toThrow('INVALID_RESPONSE');
  });
});
