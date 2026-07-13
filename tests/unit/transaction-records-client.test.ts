import { describe, expect, it, vi } from 'vitest';
import {
  createTransactionRecordsClient,
  getDefaultTransactionRecordsClient,
  TRANSACTION_RECORDS_PAGE_SIZE,
} from '../../src/shared/transaction-records/client';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function validRow() {
  return {
    hash: '0xabc',
    time: '2026-07-13 12:00:00',
    outSymbol: 'USDT',
    outQuantity: '12.5',
    inSymbol: 'BNB',
    inQuantity: '0.02',
  };
}

describe('transaction records client', () => {
  it('requests statistics from the legacy host with encoded parameters and forwards the abort signal', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      code: 200,
      data: { ranking: { quantity: '42.5', rank: '7' } },
    }));
    const client = createTransactionRecordsClient({ fetcher });
    const controller = new AbortController();

    await expect(client.getStatistics({
      chainId: 56,
      address: '0xabc+def?x=1&next=/wallet',
      signal: controller.signal,
    })).resolves.toEqual({ quantity: '42.5', rank: '7' });

    expect(fetcher).toHaveBeenCalledTimes(1);
    const [input, init] = fetcher.mock.calls[0]!;
    const url = new URL(String(input));
    expect(url.origin).toBe('https://swapdata.muskcloud.club');
    expect(url.pathname).toBe('/swap/getAddressStatistics');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      chainId: '56',
      address: '0xabc+def?x=1&next=/wallet',
      type: 'all',
    });
    expect(String(input)).toContain('address=0xabc%2Bdef%3Fx%3D1%26next%3D%2Fwallet');
    expect(init).toEqual({ method: 'GET', signal: controller.signal });
  });

  it('requests a page with the fixed legacy page size and normalizes numeric quantities', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      code: 200,
      total: 11,
      rows: [{
        ...validRow(),
        outQuantity: 12.5,
        inQuantity: 0,
      }],
    }));
    const client = createTransactionRecordsClient({
      baseUrl: 'https://records.example/base/',
      fetcher,
    });

    await expect(client.getPage({
      chainId: -1,
      address: 'wallet/address',
      page: 2,
    })).resolves.toEqual({
      total: 11,
      rows: [{
        ...validRow(),
        outQuantity: '12.5',
        inQuantity: '0',
      }],
    });

    expect(TRANSACTION_RECORDS_PAGE_SIZE).toBe(10);
    const [input, init] = fetcher.mock.calls[0]!;
    const url = new URL(String(input));
    expect(url.origin).toBe('https://records.example');
    expect(url.pathname).toBe('/swap/getAddressSwapData');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      chainId: '-1',
      address: 'wallet/address',
      type: 'all',
      pageNum: '2',
      pageSize: '10',
    });
    expect(init).toEqual({ method: 'GET', signal: undefined });
  });

  it('normalizes finite numeric statistics to strings', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      code: 200,
      data: { ranking: { quantity: 123.5, rank: 8 } },
    }));

    await expect(createTransactionRecordsClient({ fetcher }).getStatistics({
      chainId: 56,
      address: '0xabc',
    })).resolves.toEqual({ quantity: '123.5', rank: '8' });
  });

  it.each([
    ['numeric hash', { hash: 123 }],
    ['numeric time', { time: 456.5 }],
    ['numeric output symbol', { outSymbol: 789 }],
    ['numeric input symbol', { inSymbol: 0 }],
  ])('rejects a record row with %s', async (_label, patch) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      code: 200,
      total: 1,
      rows: [{ ...validRow(), ...patch }],
    }));

    await expect(createTransactionRecordsClient({ fetcher }).getPage({
      chainId: 56,
      address: '0xabc',
      page: 1,
    })).rejects.toThrow();
  });

  it.each([
    ['an HTTP error', new Response('unavailable', { status: 503 })],
    ['invalid JSON', new Response('{', { status: 200 })],
    ['a non-object JSON body', jsonResponse(null)],
    ['a business error', jsonResponse({ code: 500, msg: 'failed' })],
    ['a string business code', jsonResponse({ code: '200', data: { ranking: { quantity: '1', rank: '2' } } })],
    ['missing data.ranking', jsonResponse({ code: 200, data: {} })],
  ])('rejects statistics responses with %s', async (_label, response) => {
    const client = createTransactionRecordsClient({
      fetcher: vi.fn<typeof fetch>().mockResolvedValue(response),
    });

    await expect(client.getStatistics({ chainId: 56, address: '0xabc' })).rejects.toThrow();
  });

  it.each([
    ['msg', { msg: 'legacy quota exceeded' }, 'legacy quota exceeded'],
    ['error', { error: 'legacy service unavailable' }, 'legacy service unavailable'],
    ['string error when msg is not a string', { msg: 123, error: 'fallback error' }, 'fallback error'],
    ['non-empty error when msg is blank', { msg: '   ', error: 'fallback error' }, 'fallback error'],
  ])('includes a safe string %s in business error diagnostics', async (_label, detail, expected) => {
    const client = createTransactionRecordsClient({
      fetcher: vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ code: 500, ...detail })),
    });

    await expect(client.getStatistics({ chainId: 56, address: '0xabc' }))
      .rejects.toThrow(`Transaction records request failed: ${expected}`);
  });

  it.each([
    ['empty quantity', { quantity: '', rank: '1' }],
    ['non-finite quantity', { quantity: Number.NaN, rank: '1' }],
    ['infinite rank', { quantity: '1', rank: Number.POSITIVE_INFINITY }],
    ['unsupported rank type', { quantity: '1', rank: true }],
  ])('rejects statistics with %s', async (_label, ranking) => {
    const client = createTransactionRecordsClient({
      fetcher: vi.fn<typeof fetch>().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ code: 200, data: { ranking } }),
      } as Response),
    });

    await expect(client.getStatistics({ chainId: 56, address: '0xabc' })).rejects.toThrow();
  });

  it.each([
    ['a negative total', -1],
    ['an infinite total', Number.POSITIVE_INFINITY],
    ['a NaN total', Number.NaN],
    ['a string total', '1'],
    ['a fractional total', 1.5],
    ['an unsafe integer total', Number.MAX_SAFE_INTEGER + 1],
  ])('rejects a list response with %s', async (_label, total) => {
    const client = createTransactionRecordsClient({
      fetcher: vi.fn<typeof fetch>().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ code: 200, total, rows: [] }),
      } as Response),
    });

    await expect(client.getPage({ chainId: 56, address: '0xabc', page: 1 })).rejects.toThrow();
  });

  it('rejects a list response whose rows value is not an array', async () => {
    const client = createTransactionRecordsClient({
      fetcher: vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ code: 200, total: 1, rows: {} })),
    });

    await expect(client.getPage({ chainId: 56, address: '0xabc', page: 1 })).rejects.toThrow();
  });

  it.each(['hash', 'time', 'outSymbol', 'outQuantity', 'inSymbol', 'inQuantity'] as const)(
    'rejects a list row missing %s',
    async (field) => {
      const row: Partial<ReturnType<typeof validRow>> = validRow();
      delete row[field];
      const client = createTransactionRecordsClient({
        fetcher: vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ code: 200, total: 1, rows: [row] })),
      });

      await expect(client.getPage({ chainId: 56, address: '0xabc', page: 1 })).rejects.toThrow();
    },
  );

  it.each([
    ['empty hash', { hash: '' }],
    ['empty time', { time: '' }],
    ['empty output symbol', { outSymbol: '' }],
    ['empty input symbol', { inSymbol: '   ' }],
    ['empty output quantity', { outQuantity: '' }],
    ['NaN input quantity', { inQuantity: Number.NaN }],
    ['infinite output quantity', { outQuantity: Number.NEGATIVE_INFINITY }],
    ['NaN hash', { hash: Number.NaN }],
    ['infinite time', { time: Number.POSITIVE_INFINITY }],
    ['NaN output symbol', { outSymbol: Number.NaN }],
    ['infinite input symbol', { inSymbol: Number.NEGATIVE_INFINITY }],
  ])('rejects a list row with %s', async (_label, patch) => {
    const client = createTransactionRecordsClient({
      fetcher: vi.fn<typeof fetch>().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ code: 200, total: 1, rows: [{ ...validRow(), ...patch }] }),
      } as Response),
    });

    await expect(client.getPage({ chainId: 56, address: '0xabc', page: 1 })).rejects.toThrow();
  });

  it('lazily reuses the default client', () => {
    expect(getDefaultTransactionRecordsClient()).toBe(getDefaultTransactionRecordsClient());
  });
});
