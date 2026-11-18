import { afterEach, expect, it, vi } from 'vitest';
import { createScanAssist } from '../../src/ecosystems/evm/domains/limit-orders/scan-assist/assist';
import { createQuoter } from '../../src/ecosystems/evm/domains/limit-orders/scan-assist/quote';

vi.mock('../../src/ecosystems/evm/domains/limit-orders/scan-assist/quote', () => ({ createQuoter: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('leases and reports anonymously, keeps the revision and stops before another polling round', async () => {
  const id = 'a'.repeat(32);
  const task = { taskId: id, revision: 4, chainId: 56, tokenIn: '0x' + '1'.repeat(40), tokenOut: '0x' + '2'.repeat(40),
    probeAmountIn: '11', triggerAmountOut: '21', scanIntervalMs: 10000, expiresAt: Date.now() + 30000 };
  const quote = vi.fn().mockResolvedValue({ amountOut: '22' });
  vi.mocked(createQuoter).mockReturnValue(quote);
  const http = vi.fn(async (path: string, init: RequestInit) => {
    expect(init.credentials).toBe('omit');
    expect(new Headers(init.headers).has('Authorization')).toBe(false);
    if (path.endsWith('/config')) return Response.json({ chainId: 56 });
    if (path.endsWith('/tasks')) return Response.json({ tasks: [task] });
    if (path.endsWith('/reports')) {
      expect(JSON.parse(init.body as string)).toEqual({ taskId: id, revision: 4, round: 0, outcome: 'CANDIDATE', observedAmountOut: '22' });
      return Response.json({ received: true }, { status: 202 });
    }
    throw Error(path);
  });
  vi.stubGlobal('fetch', http);
  vi.stubGlobal('navigator', { onLine: true, locks: { request: (_name: string, _options: unknown, run: (lock: object) => Promise<void>) => run({}) } });
  const worker = createScanAssist();
  try {
    worker.start();
    await vi.waitFor(() => expect(http.mock.calls.map(([url]) => url)).toContain('/api/v1/scan/reports'));
    expect(quote).toHaveBeenCalledTimes(1);
  } finally { worker.stop(); }
});
