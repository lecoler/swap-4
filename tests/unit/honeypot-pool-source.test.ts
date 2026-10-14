import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Address } from 'viem';
import { SourceHttp } from '../../src/shared/http/source-http';
import { createHoneypotPairsReader } from '../../src/ecosystems/evm/domains/token-security/honeypot-pairs-source';
import { createTokenSourceBridge } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/token-source-bridge';
import { honeypotPools } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/providers';
import { PoolSourceEngine } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/engine';
import type { PoolSourceEvent, SourceProfile } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const row = (name = 'Uniswap V2: T-WETH') => ({ ChainID: 1, Pair: { Address: a(10), Tokens: [a(2), a(1)], Name: name },
  Liquidity: 100, Reserves: [1e25, 1e24], Router: a(99) });
const signal = () => new AbortController().signal;
afterEach(() => vi.useRealTimers());

describe('Honeypot shared pool evidence', () => {
  it('shares risk/Worker HTTP, preserves observation age, and refreshes only the stricter expired consumer', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify([row()])));
    const read = createHoneypotPairsReader(new SourceHttp(fetcher));
    const [risk, worker] = await Promise.all([read(1, a(1), 300000, signal()), read(1, a(1), 30000, signal())]);
    expect(fetcher).toHaveBeenCalledOnce();expect(worker).toEqual(risk);
    await vi.advanceTimersByTimeAsync(30001);
    expect(await read(1, a(1), 300000, signal())).toEqual(risk);
    expect((await read(1, a(1), 30000, signal())).fetchedAt).toBeGreaterThan(risk.fetchedAt);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(honeypotPools(worker, a(1))).toEqual([{ id: a(10), protocol: 0, token0: a(1), token1: a(2),
      queriedTokens: [a(1)], sources: ['honeypot'], observations: [{ source: 'honeypot', metric: 'usd', value: '100', fetchedAt: risk.fetchedAt }] }]);
    expect(JSON.stringify(worker)).not.toContain('Reserves');expect(JSON.stringify(worker)).not.toContain(a(99));
  });
  it('isolates chains and rejects foreign pairs, malformed tokens and unknown protocols without trusting Router', async () => {
    const valid = row('PancakeSwap V3: T-WETH');
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify([
      valid, { ...row(), ChainID: 56 }, { ...row(), Pair: { ...row().Pair, Tokens: [a(3), a(4)] } },
      { ...row(), Pair: { ...row().Pair, Tokens: ['invalid', a(1)] } }, row('Aerodrome: T-V3'),
    ])));
    const read = createHoneypotPairsReader(new SourceHttp(fetcher));
    const result = await read(1, a(1), 30000, signal());
    expect(honeypotPools(result, a(1))).toHaveLength(1);
    expect(honeypotPools(result, a(1))[0].protocol).toBe(1);
    await expect(read(4663, a(1), 30000, signal())).rejects.toThrow('INVALID_HONEYPOT_REQUEST');
    expect(fetcher).toHaveBeenCalledOnce();
    await read(56, a(1), 30000, signal());expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('does not cache a malformed success body', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('{}')).mockResolvedValueOnce(new Response('[]'));
    const read = createHoneypotPairsReader(new SourceHttp(fetcher));
    await expect(read(1, a(1), 30000, signal())).rejects.toThrow('Invalid Honeypot pair response');
    expect((await read(1, a(1), 30000, signal())).pairs).toEqual([]);expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('Worker cancellation keeps a concurrent risk request alive and discards the late bridge reply', async () => {
    let finish!: (r: Response) => void, transport!: AbortSignal;
    const fetcher = vi.fn<typeof fetch>((_, init) => { transport = init!.signal!;return new Promise((resolve) => { finish = resolve; }); });
    const read = createHoneypotPairsReader(new SourceHttp(fetcher)), controller = new AbortController();
    const risk = read(1, a(1), 300000, signal());
    const worker = read(1, a(1), 30000, controller.signal);
    controller.abort();await expect(worker).rejects.toHaveProperty('name', 'AbortError');
    expect(transport.aborted).toBe(false);finish(new Response(JSON.stringify([row()])));
    expect((await risk).pairs).toHaveLength(1);expect(fetcher).toHaveBeenCalledOnce();
    const post = vi.fn(), bridge = createTokenSourceBridge(post), cancelled = new AbortController();
    const pending = bridge.honeypot(1, a(1), 30000, cancelled.signal);
    expect(post).toHaveBeenCalledWith({ kind: 'token-read', source: 'honeypot', id: 1, chainId: 1, token: a(1), maxAgeMs: 30000 });
    cancelled.abort();await expect(pending).rejects.toHaveProperty('name', 'AbortError');
    bridge.receive({ kind: 'token-result', id: 1, result: await risk });
  });
  it('returns other pools at full after Honeypot times out, and never queries it on unsupported chains', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>((url, init) => String(url).includes('honeypot')
      ? new Promise((_, reject) => init!.signal!.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))))
      : Promise.resolve(new Response(JSON.stringify([{ chainId: 'ethereum', pairAddress: a(12), labels: ['v2'], baseToken: { address: a(1) }, quoteToken: { address: a(2) } }]))));
    const engine = new PoolSourceEngine(new SourceHttp(fetcher));
    const profile: SourceProfile = { chainId: 1, common: [a(2)], hot: [], wrappedNative: a(2), managers: [],
      networks: { honeypot: '1', dexscreener: 'ethereum' }, revision: 'test', lightMs: 5000, timeoutMs: 5000, cacheMs: 30000 };
    const request = { chainId: 1, tokenIn: a(2), tokenOut: a(1) };
    const light = vi.fn(), full = vi.fn<(event: PoolSourceEvent) => void>();
    engine.subscribe({ ...request, type: 'light' }, profile, light);engine.subscribe({ ...request, type: 'full' }, profile, full);
    await vi.advanceTimersByTimeAsync(10);expect(light).toHaveBeenCalledOnce();expect(full).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);expect(full).toHaveBeenCalledOnce();
    expect(full.mock.calls[0][0].pools).toHaveLength(1);expect(full.mock.calls[0][0].sources.find((s) => s.source === 'honeypot')?.status).toBe('error');
    fetcher.mockClear();engine.subscribe({ ...request, chainId: 4663, type: 'full' }, { ...profile, chainId: 4663, networks: { honeypot: '4663' } }, vi.fn());
    await vi.advanceTimersByTimeAsync(10);expect(fetcher).not.toHaveBeenCalled();engine.dispose();
  });
});
