import { afterEach, expect, it, vi } from 'vitest';

const fixtures = vi.hoisted(() => ({ rpc: '0x1234', backendFailure: false, requests: [] }));
vi.mock('viem', () => ({ encodeFunctionData: () => fixtures.rpc }));
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/layered-types.ts', () => ({ parseCandidates: JSON.parse }));
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/client.ts', () => ({ AggregatorClient: class {
  deployment = { contracts: { LayeredPathQuoter: '0x123' } };
  async call() {
    await window.fetch('https://rpc.invalid', { body: JSON.stringify({ method: 'eth_call', params: [{ to: '0x123', data: fixtures.rpc }] }) });
    return { status: 0, evaluationComplete: true, nextGroup: 1n, probes: 2n,
      fullChecks: 1n, failures: 0n, cacheHits: 0n, groups: [{ valid: true, error: '0x', path: [0n] }] };
  }
  search() { return this.call('0x123', [], 'quote', [{ groups: [{}], legs: [{}, {}] }, '', '', 0, false, 0, '0x']); }
  requote() { return this.call(); }
} }));
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/quote-source.ts', async () => {
  const { AggregatorClient } = await import('../../src/ecosystems/evm/domains/swap-aggregator/client.ts');
  return { AggregatorQuoteSource: class {
    async quote(context, options) {
      const response = await window.fetch('https://backend.invalid/v2/candidates', { body: JSON.stringify({ version: 1,
        requestId: 'test', chainId: 56, tokenIn: '0xaaa', tokenOut: '0xbbb', amount: '50000000', exactOutput: false,
        tokenDecimals: { '0xaaa': 6, '0xbbb': 18 } }) });
      await response.text();
      options.beforeSearch?.();await new AggregatorClient().search({ kind: 'layered', groups: [{}] });
      const result = { inputAmount: '50000000', outputAmount: '123000000000000000000', raw: { evaluationComplete: true } };
      options.onProgress?.(result);document.getElementById('swap-receive-amount').value = '123';return result;
    }
  } };
});

const originalFetch = window.fetch;
afterEach(() => {
  window[Symbol.for('musk-quote-audit')]?.();window.fetch = originalFetch;
  vi.restoreAllMocks();fixtures.backendFailure = false;fixtures.requests.length = 0;document.body.replaceChildren();
});

it('observes a complete quote without adding requests or changing results, and restores all wrappers', async () => {
  vi.resetModules();
  history.replaceState({}, '', '/bsc?i=0xaaa&o=0xbbb');
  document.body.innerHTML = '<input id="swap-pay-amount"><input id="swap-receive-amount">';
  const events = [
    { type: 'candidates', groups: [{ id: 'r1', revision: 'v1', group: { roots: [0], nodes: [{ next: [1, 2] }, { next: [] }, { next: [] }] } }] },
    { type: 'end', complete: true },
  ];
  const stubFetch = vi.fn(async url => {
    fixtures.requests.push(url);
    return new Response(url.includes('backend.invalid') ? events.map(JSON.stringify).join('\n') + '\n' : '{}');
  });
  window.fetch = stubFetch;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  const { AggregatorClient } = await import('../../src/ecosystems/evm/domains/swap-aggregator/client.ts');
  const { AggregatorQuoteSource } = await import('../../src/ecosystems/evm/domains/swap-aggregator/quote-source.ts');
  const originalCall = AggregatorClient.prototype.call, originalQuote = AggregatorQuoteSource.prototype.quote;
  await import('../../scripts/performance/browser-quote-audit.mjs');
  const pay = document.getElementById('swap-pay-amount');pay.value = '50';pay.dispatchEvent(new Event('input', { bubbles: true }));
  const context = { chainId: 56, inputToken: { address: '0xaaa', decimals: 6 },
    outputToken: { address: '0xbbb', decimals: 18 }, quoteSide: 'exactIn', payAmount: '50.00' };
  const result = await new AggregatorQuoteSource().quote(context, {});
  expect(result.outputAmount).toBe('123000000000000000000');
  // Only waits for the local cloned response reader and one DOM frame; fetch is entirely stubbed.
  await vi.waitFor(() => {
    [...document.querySelectorAll('#quote-audit-panel button')].find(b => b.textContent === '更新测量报告').click();
    const record = JSON.parse(document.getElementById('quote-audit-report').textContent).runs[0];
    expect(record).toMatchObject({ status: 'complete', finished: true, backendRequests: 1, backendPaths: '2',
      layeredCalls: 1, layeredHttp: 1, layeredStages: 1, gasContinuations: 0, eoTargetFromRawQuote: '123' });
  });
  expect(fixtures.requests).toEqual(['https://backend.invalid/v2/candidates', 'https://rpc.invalid']);
  expect(document.getElementById('quote-audit-report').textContent).not.toContain('.invalid');
  window[Symbol.for('musk-quote-audit')]();
  expect(window.fetch).toBe(stubFetch);expect(AggregatorClient.prototype.call).toBe(originalCall);
  expect(AggregatorQuoteSource.prototype.quote).toBe(originalQuote);
});
