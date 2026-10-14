import { afterEach, describe, expect, it, vi } from 'vitest';
import { SourceHttp } from '../../src/shared/http/source-http';
import { parseRetryAfter } from '../../src/shared/http/source-transport';
import { marketSourceOptions } from '../../src/shared/http/market-source-options';
import { createGeckoKlineClient } from '../../src/shared/market/gecko-kline-client';
import { KLINE_WINDOWS } from '../../src/shared/market/kline';

const token = '0x1111111111111111111111111111111111111111';
const dex = `https://api.dexscreener.com/token-pairs/v1/robinhood/${token}`;
const otherDex = (last: string) => `${dex.slice(0, -1)}${last}`;
const gecko = `https://api.geckoterminal.com/api/v2/networks/robinhood/tokens/${token}/pools?page=1`;
const signal = () => new AbortController().signal;
const read = (http: SourceHttp, url = dex, abort = signal(), ttl = 0) => http.response(url, {}, abort, ttl, undefined, marketSourceOptions(url));
afterEach(() => { vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks(); });

describe('public market transport', () => {
  it.each([
    ...['robinhood', 'bsc', 'xlayer', 'new-chain_2'].map((network) => `https://api.dexscreener.com/token-pairs/v1/${network}/${token}`),
    'https://api.dexscreener.com/token-pairs/v1/solana/So11111111111111111111111111111111111111112',
    `https://api.dexscreener.com/token-pairs/v1/sui/0x${'1'.repeat(64)}`,
    'https://api.geckoterminal.com/api/v2/networks/new-chain_2/tokens/opaque.asset:token_~123-ABC/pools?page=1',
    'https://api.geckoterminal.com/api/v2/networks/new-chain_2/pools/opaque.asset:pool_~123-ABC/ohlcv/hour?token=base&aggregate=4&limit=100&currency=usd',
  ])('falls back without a chain allowlist or EVM-only address restriction (%s)', async (url) => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('network')).mockResolvedValueOnce(new Response('[]'));
    expect((await read(new SourceHttp(fetcher), url)).text).toBe('[]');
    const upstream = new URL(url), provider = upstream.hostname === 'api.dexscreener.com' ? 'dexscreener' : 'geckoterminal';
    expect(fetcher.mock.calls.map(([input]) => input)).toEqual([url, `https://api.muskswap.club/market/${provider}${upstream.pathname}${upstream.search}`]);
  });
  it('uses the successful direct response without extra probes or a proxy request', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('[]'));
    expect((await read(new SourceHttp(fetcher))).text).toBe('[]');
    expect(fetcher).toHaveBeenCalledOnce();expect(fetcher.mock.calls[0][0]).toBe(dex);
  });
  it('falls back once, preserves cache age, remembers each source separately and retests after five minutes', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('network')).mockImplementation(async () => new Response('[]'));
    const http = new SourceHttp(fetcher), now = Date.now();
    const value = await read(http, dex, signal(), 30000);
    expect(value.at).toBe(now - 5000);expect(fetcher.mock.calls[1][0]).toBe(marketSourceOptions(dex).proxyUrl);
    expect(await read(http, dex, signal(), 30000)).toEqual(value);expect(fetcher).toHaveBeenCalledTimes(2);
    await read(http, dex);expect(fetcher.mock.calls[2][0]).toBe(marketSourceOptions(dex).proxyUrl);
    await read(http, gecko);expect(fetcher.mock.calls[3][0]).toBe(gecko);
    await vi.advanceTimersByTimeAsync(300001);
    await read(http);expect(fetcher.mock.calls[4][0]).toBe(dex);
  });
  it('does not remember an alternative when both routes fail', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('offline')).mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(new Response('[]'));
    const http = new SourceHttp(fetcher);
    await expect(read(http)).rejects.toThrow('offline');
    await vi.advanceTimersByTimeAsync(15001);await read(http);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([dex, marketSourceOptions(dex).proxyUrl, dex]);
  });
  it('reserves time for the proxy after a direct timeout and works without modern AbortSignal helpers', async () => {
    vi.useFakeTimers();vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => { throw new Error('unsupported'); });
    const fetcher = vi.fn<typeof fetch>().mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    })).mockResolvedValueOnce(new Response('[]'));
    const result = read(new SourceHttp(fetcher, 5000));
    await vi.advanceTimersByTimeAsync(1999);expect(fetcher).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(2);expect((await result).text).toBe('[]');expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('does not route HTTP 429, server errors or request errors through the proxy', async () => {
    for (const status of [400, 403, 404, 429, 500, 502, 503]) {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('', { status }));
      await expect(read(new SourceHttp(fetcher, 5000))).rejects.toMatchObject({ status });
      expect(fetcher).toHaveBeenCalledOnce();
    }
  });
  it('honors a short Retry-After, merges consumers and retries exactly once on the same route', async () => {
    vi.useFakeTimers();vi.spyOn(Math, 'random').mockReturnValue(0);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '1' } }))
      .mockResolvedValueOnce(new Response('[]'));
    const http = new SourceHttp(fetcher), first = read(http), second = read(http);
    await vi.advanceTimersByTimeAsync(999);expect(fetcher).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(52);expect(await first).toEqual(await second);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([dex, dex]);
  });
  it('uses dates, respects the total deadline and stops after a second 429', async () => {
    vi.useFakeTimers();vi.spyOn(Math, 'random').mockReturnValue(0);
    const now = Date.now();
    expect(parseRetryAfter(new Date(now + 60000).toUTCString(), now)).toBeGreaterThan(59000);
    expect(parseRetryAfter('0')).toBe(0);expect(parseRetryAfter(null)).toBeUndefined();expect(parseRetryAfter('bad')).toBeUndefined();
    expect(parseRetryAfter('-1')).toBeUndefined();expect(parseRetryAfter('1.5')).toBeUndefined();
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => new Response('', { status: 429, headers: { 'Retry-After': '1' } }));
    const result = expect(read(new SourceHttp(fetcher, 5000))).rejects.toMatchObject({ status: 429 });
    await vi.advanceTimersByTimeAsync(1051);await result;expect(fetcher).toHaveBeenCalledTimes(2);
    const long = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 429, headers: { 'Retry-After': '60' } }));
    await expect(read(new SourceHttp(long, 5000))).rejects.toMatchObject({ status: 429 });
    await vi.advanceTimersByTimeAsync(60001);expect(long).toHaveBeenCalledOnce();
  });
  it('cancels a pending retry when the last consumer leaves', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => new Response('', { status: 429, headers: { 'Retry-After': '1' } }));
    const controller = new AbortController(), http = new SourceHttp(fetcher);
    const result = expect(read(http, dex, controller.signal)).rejects.toHaveProperty('name', 'AbortError');
    await vi.advanceTimersByTimeAsync(1);controller.abort();await result;
    await vi.advanceTimersByTimeAsync(3000);expect(fetcher).toHaveBeenCalledOnce();
  });
  it('coalesces recovery across different requests and respects a later extended Retry-After', async () => {
    vi.useFakeTimers();vi.spyOn(Math, 'random').mockReturnValue(0);
    let release!: (response: Response) => void;
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '1' } }))
      .mockImplementationOnce(() => new Promise((resolve) => { release = resolve; })).mockResolvedValueOnce(new Response('[]'));
    const http = new SourceHttp(fetcher), first = read(http);
    const second = expect(read(http, otherDex('2'))).rejects.toHaveProperty('status', 429);
    await vi.advanceTimersByTimeAsync(500);release(new Response('', { status: 429, headers: { 'Retry-After': '2' } }));await second;
    await vi.advanceTimersByTimeAsync(1999);expect(fetcher).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2);await first;expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it('does not fallback on consumer cancellation, and does not abort the remaining consumer', async () => {
    let finish!: (r: Response) => void;
    const fetcher = vi.fn<typeof fetch>().mockImplementation((_url, init) => new Promise((resolve, reject) => {
      finish = resolve;init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    const http = new SourceHttp(fetcher), one = new AbortController(), two = new AbortController();
    const first = expect(read(http, dex, one.signal)).rejects.toHaveProperty('name', 'AbortError');
    const second = read(http, dex, two.signal);one.abort();await first;
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(false);
    finish(new Response('[]'));await second;expect(fetcher).toHaveBeenCalledOnce();
    const cancelled = expect(read(http, gecko, two.signal)).rejects.toHaveProperty('name', 'AbortError');
    two.abort();await cancelled;expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('keeps a concurrently successful direct path preferred over a late fallback', async () => {
    vi.useFakeTimers();
    let resolveProxy!: (r: Response) => void;
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      if (url === dex) throw new TypeError('network');
      if (String(url).includes('muskswap')) return new Promise((resolve) => { resolveProxy = resolve; });
      return new Response('[]');
    });
    const http = new SourceHttp(fetcher), first = read(http);
    // A different direct request already in flight establishes connectivity.
    const other = read(http, otherDex('2'));
    await other;resolveProxy(new Response('[]'));await first;
    await vi.advanceTimersByTimeAsync(15001);
    await read(http, otherDex('3'));
    expect(fetcher.mock.calls[fetcher.mock.calls.length - 1]?.[0]).toBe(otherDex('3'));
  });
  it('uses the same fallback and retry behavior for K-line calls, preserving UI errors', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('network')).mockResolvedValueOnce(new Response(JSON.stringify({
      data: { attributes: { ohlcv_list: [[1, 2, 3, 1, 2]] } },
    }))).mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '60' } }));
    vi.stubGlobal('fetch', fetcher);const client = createGeckoKlineClient();
    expect(await client.fetchCandles('bsc', token, KLINE_WINDOWS[0])).toHaveLength(1);
    expect(String(fetcher.mock.calls[1][0])).toContain('/market/geckoterminal/api/v2/');
    await expect(client.fetchCandles('bsc', token, KLINE_WINDOWS[1])).rejects.toThrow('GECKOTERMINAL_RATE_LIMITED');
    await expect(client.fetchCandles('bsc', token, KLINE_WINDOWS[1])).rejects.toThrow('GECKOTERMINAL_RATE_LIMITED');
    expect(fetcher).toHaveBeenCalledTimes(3);client.reset();
  });
  it('never attaches our proxy to custom or credential-bearing upstream URLs', () => {
    for (const url of ['https://elsewhere.test/api/v2/networks/a/tokens/b/pools',
      `https://api.dexscreener.com/token-pairs/v1/bad%40network/${token}`,
      `https://api.dexscreener.com/token-pairs/v1/bsc/${token}/extra`,
      `https://api.dexscreener.com/token-pairs/v1/bsc/${token}?url=http://localhost`,
      'https://api.dexscreener.com/token-pairs/v1/bsc/token%2Fextra',
      'https://api.geckoterminal.com/api/v2/networks/new-chain/tokens/a/pools/extra',
      'https://user:password@api.dexscreener.com/token-pairs/v1/robinhood/a', 'https://api.geckoterminal.com/api/v2/networks']) {
      expect(marketSourceOptions(url).proxyUrl).toBeUndefined();
    }
  });
});
