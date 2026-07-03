import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SOL_NATIVE_TOKEN_ID, USDT_MINT } from '../../src/ecosystems/solana/domains/config';
import {
  fetchSolanaRiskSourceReports,
  fetchSolanaTokenRiskComparison,
  summarizeSolanaRiskComparison,
  summarizeSolanaRiskSource,
} from '../../src/ecosystems/solana/domains/risk';
import {
  clearSolanaRiskCache,
  fetchSolanaTokenRiskComparisonCached,
  getCachedSolanaRiskComparison,
  setCachedSolanaRiskComparison,
  SOLANA_RISK_CACHE_TTL_MS,
} from '../../src/ecosystems/solana/domains/risk-cache';

describe('solana risk runtime', () => {
  beforeEach(() => {
    clearSolanaRiskCache();
  });

  it('maps RugCheck, GoPlus and tokenSolanaSecurity2 successes into source reports', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('rugcheck')) {
        return new Response(JSON.stringify({
          risks: [{ name: 'Mint authority', level: 'danger', value: 'enabled' }],
          totalHolders: 10,
        }));
      }
      if (url.includes('gopluslabs')) {
        return new Response(JSON.stringify({
          result: {
            [USDT_MINT]: {
              holder_count: 15,
              mintable: { status: '1' },
              freezable: { status: '0' },
            },
          },
        }));
      }
      return new Response(JSON.stringify({
        data: {
          [USDT_MINT]: {
            risks: [{ name: 'Freeze authority', level: 'warn', value: 'enabled' }],
            holders: 20,
            transferFee: { current: 1, next: 2, nextBlock: 3, showNext: true },
          },
        },
      }));
    }) as unknown as typeof fetch;

    const reports = await fetchSolanaRiskSourceReports(USDT_MINT, fetcher);

    expect(reports[0]).toMatchObject({ source: 'rugcheck', status: 'success', totalHolders: 10 });
    expect(reports[1]).toMatchObject({
      source: 'goplus',
      status: 'success',
      totalHolders: 15,
    });
    expect(reports[1].risks).toContainEqual({
      key: 'mintFunction',
      level: 'warn',
      name: 'Mint function exists',
      value: 'yes',
    });
    expect(reports[1].risks).toContainEqual({
      key: 'tradingFrozen',
      level: 'safe',
      name: 'Trading frozen',
      value: 'no',
    });
    expect(reports[2]).toMatchObject({
      source: 'tokenSolanaSecurity2',
      status: 'success',
      totalHolders: 20,
      transferFee: { current: 1, next: 2, nextBlock: 3, showNext: true },
    });
    expect(summarizeSolanaRiskSource(reports[0]).level).toBe('high');
    expect(summarizeSolanaRiskSource(reports[1]).level).toBe('medium');
    expect(summarizeSolanaRiskSource(reports[2]).level).toBe('medium');
  });

  it('keeps the successful source when the other source fails', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('rugcheck')) return new Response('nope', { status: 500 });
      if (url.includes('gopluslabs')) return new Response(JSON.stringify({ result: { [USDT_MINT]: {} } }));
      return new Response(JSON.stringify({ data: { risks: [] } }));
    }) as unknown as typeof fetch;

    const reports = await fetchSolanaRiskSourceReports(USDT_MINT, fetcher);

    expect(reports.map((report) => report.status)).toEqual(['error', 'success', 'success']);
    expect(summarizeSolanaRiskComparison({ mint: USDT_MINT, reports }).level).toBe('low');
  });

  it('returns unknown combined summary when both sources fail', async () => {
    const fetcher = vi.fn(async () => new Response('nope', { status: 500 })) as unknown as typeof fetch;
    const comparison = await fetchSolanaTokenRiskComparison(USDT_MINT, fetcher);

    expect(comparison.reports.map((report) => report.status)).toEqual(['error', 'error', 'error']);
    expect(summarizeSolanaRiskComparison(comparison)).toEqual({ level: 'unknown', label: 'Unknown' });
  });

  it('skips native SOL sentinel without calling external risk APIs', async () => {
    const fetcher = vi.fn() as unknown as typeof fetch;
    await expect(fetchSolanaRiskSourceReports(SOL_NATIVE_TOKEN_ID, fetcher)).resolves.toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('dedupes concurrent same-mint requests and expires cached values by TTL', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('rugcheck')) return new Response(JSON.stringify({ risks: [] }));
      if (url.includes('gopluslabs')) return new Response(JSON.stringify({ result: { [USDT_MINT]: {} } }));
      return new Response(JSON.stringify({ data: { risks: [] } }));
    }) as unknown as typeof fetch;

    const [left, right] = await Promise.all([
      fetchSolanaTokenRiskComparisonCached(USDT_MINT, fetcher, 100),
      fetchSolanaTokenRiskComparisonCached(USDT_MINT, fetcher, 100),
    ]);
    expect(left).toBe(right);
    expect(fetcher).toHaveBeenCalledTimes(3);

    setCachedSolanaRiskComparison(USDT_MINT, left, 1_000);
    expect(getCachedSolanaRiskComparison(USDT_MINT, 1_000 + SOLANA_RISK_CACHE_TTL_MS - 1)).toBe(left);
    expect(getCachedSolanaRiskComparison(USDT_MINT, 1_000 + SOLANA_RISK_CACHE_TTL_MS + 1)).toBeUndefined();
  });

  it('maps empty, warn, danger and failed payloads to expected levels', () => {
    expect(summarizeSolanaRiskSource({ source: 'rugcheck', status: 'success', risks: [] }).level).toBe('low');
    expect(summarizeSolanaRiskSource({ source: 'rugcheck', status: 'success', risks: [{ level: 'warn', name: 'W', value: '1' }] }).level).toBe('medium');
    expect(summarizeSolanaRiskSource({ source: 'rugcheck', status: 'success', risks: [{ level: 'danger', name: 'D', value: '1' }] }).level).toBe('high');
    expect(summarizeSolanaRiskSource({ source: 'rugcheck', status: 'error', risks: [] }).level).toBe('unknown');
  });
});
