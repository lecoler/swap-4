import { afterEach, describe, expect, it, vi } from 'vitest';
import { SourceHttp } from '../../src/shared/http/source-http';
import { createGoPlusReader } from '../../src/ecosystems/evm/domains/token-security/goplus-source';
import { createTokenSourceBridge } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/token-source-bridge';

const token = '0x1111111111111111111111111111111111111111';
const signal = () => new AbortController().signal;
afterEach(() => { vi.useRealTimers();vi.restoreAllMocks(); });
describe('source recovery without polling', () => {
  it('isolates proxy upstream failures and HTTP 429 cooldown across source scopes', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('', { status: 502 }))
      .mockResolvedValueOnce(new Response('graph')).mockResolvedValueOnce(new Response('', { status: 429, headers: { 'retry-after': '60' } }))
      .mockResolvedValueOnce(new Response('other graph'));
    const http = new SourceHttp(fetcher);
    await expect(http.response('https://proxy.test/transit', {}, signal(), 0, 'transit')).rejects.toThrow('502');
    expect((await http.response('https://proxy.test/graph/v2', {}, signal(), 0, 'v2')).text).toBe('graph');
    await expect(http.response('https://proxy.test/graph/v3', {}, signal(), 0, 'v3')).rejects.toThrow('429');
    await expect(http.response('https://proxy.test/graph/v3', {}, signal(), 0, 'v3')).rejects.toThrow('RATE_LIMITED');
    expect((await http.response('https://proxy.test/graph/v4', {}, signal(), 0, 'v4')).text).toBe('other graph');
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
  it('backs off network and server failures across keys and permits one recovery request', async () => {
    vi.useFakeTimers();
    let complete!: (r: Response) => void;
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }));
    const http = new SourceHttp(fetcher);
    await expect(http.read('https://source.test/a', {}, signal(), 0)).rejects.toThrow('offline');
    await expect(http.read('https://source.test/b', {}, signal(), 0)).rejects.toThrow('COOLDOWN');
    await vi.advanceTimersByTimeAsync(15001);
    await expect(http.read('https://source.test/b', {}, signal(), 0)).rejects.toThrow('503');
    await vi.advanceTimersByTimeAsync(15001);
    await expect(http.read('https://source.test/c', {}, signal(), 0)).rejects.toThrow('COOLDOWN');
    await vi.advanceTimersByTimeAsync(15001);
    const recovery = http.read('https://source.test/c', {}, signal(), 0);
    await expect(http.read('https://source.test/d', {}, signal(), 0)).rejects.toThrow('COOLDOWN');
    complete(new Response('recovered'));expect(await recovery).toBe('recovered');
    fetcher.mockResolvedValueOnce(new Response('ok'));
    expect(await http.read('https://source.test/d', {}, signal(), 0)).toBe('ok');
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
  it('counts its timeout as a failure but never a consumer cancellation', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>((_, init) => new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('cancel', 'AbortError')))));
    const http = new SourceHttp(fetcher, 100), controller = new AbortController();
    const cancelled = http.read('https://source.test/a', {}, controller.signal, 0);
    controller.abort();await expect(cancelled).rejects.toHaveProperty('name', 'AbortError');
    const timeout = expect(http.read('https://source.test/b', {}, signal(), 0)).rejects.toThrow('SOURCE_TIMEOUT');
    await vi.advanceTimersByTimeAsync(101);await timeout;
    await expect(http.read('https://source.test/c', {}, signal(), 0)).rejects.toThrow('COOLDOWN');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('does not disable a host when only one token request is missing', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('', { status: 404 })).mockResolvedValueOnce(new Response('[]'));
    const http = new SourceHttp(fetcher);
    await expect(http.read('https://source.test/missing', {}, signal(), 0)).rejects.toThrow('404');
    expect(await http.read('https://source.test/present', {}, signal(), 0)).toBe('[]');
  });
});
describe('shared GoPlus data and worker boundary', () => {
  it('shares concurrent consumers and preserves timestamps with independent freshness requirements', async () => {
    vi.useFakeTimers();
    const payload = { buy_tax: '0.01', dex: [{ liquidity_type: 'UniV2', pair: token }] };
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ code: 1, result: { [token]: payload } })));
    const read = createGoPlusReader(new SourceHttp(fetcher));
    const [risk, pools] = await Promise.all([read(4663, token, 300000, signal()), read(4663, token, 30000, signal())]);
    expect(risk).toEqual(pools);expect(fetcher).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(30001);
    expect(await read(4663, token, 300000, signal())).toEqual(risk);
    expect((await read(4663, token, 30000, signal())).fetchedAt).toBeGreaterThan(risk.fetchedAt);
    await read(56, token, 300000, signal());expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it('worker cancellation releases only its own consumer and ignores a late reply', async () => {
    const post = vi.fn(), bridge = createTokenSourceBridge(post), controller = new AbortController();
    const one = bridge.goPlus(4663, token, 30000, controller.signal);
    const two = bridge.goPlus(4663, token, 30000, signal());
    controller.abort();await expect(one).rejects.toHaveProperty('name', 'AbortError');
    expect(post).toHaveBeenCalledWith({ kind: 'token-cancel', id: 1 });
    bridge.receive({ kind: 'token-result', id: 1, result: { payload: {}, fetchedAt: 1 } });
    bridge.receive({ kind: 'token-result', id: 2, result: { payload: {}, fetchedAt: 2 } });
    expect(await two).toEqual({ payload: {}, fetchedAt: 2 });
  });
});
