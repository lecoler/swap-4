import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SOL_NATIVE_TOKEN_ID, USDC_MINT, USDT_MINT, WSOL_MINT } from '../../src/ecosystems/solana/domains/config';
import {
  fetchSolanaRiskSourceReports,
  fetchSolanaTokenRiskComparison,
  SOLANA_RISK_CHECK_DEFINITIONS,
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

const RISK_MINT = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';

describe('solana risk runtime', () => {
  beforeEach(() => {
    clearSolanaRiskCache();
  });

  it('maps RugCheck, GoPlus and JupShield successes into source reports without requesting the RugCheck fallback', async () => {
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
            [RISK_MINT]: {
              holder_count: 15,
              mintable: { status: '1' },
              freezable: { status: '0' },
            },
          },
        }));
      }
      if (url.includes('jup.ag')) {
        return new Response(JSON.stringify({
          warnings: {
            [RISK_MINT]: [
              { type: 'HAS_FREEZE_AUTHORITY', message: 'The token can be frozen.', severity: 'warning' },
              { type: 'NOT_SELLABLE', message: 'This token may not have a sell route.', severity: 'critical' },
              { type: 'LOW_LIQUIDITY', message: 'Liquidity is low.', severity: 'info' },
              { type: '12.5%_TRANSFER_FEES', message: 'Transfer fees apply.', severity: 'warning' },
            ],
          },
        }));
      }
      return new Response(JSON.stringify({
        data: {
          [RISK_MINT]: {
            risks: [{ name: 'Freeze authority', level: 'warn', value: 'enabled' }],
            holders: 20,
            transferFee: { current: 1, next: 2, nextBlock: 3, showNext: true },
          },
        },
      }));
    });

    const reports = await fetchSolanaRiskSourceReports(RISK_MINT, fetcher as unknown as typeof fetch);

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
    expect(reports[2]).toMatchObject({ source: 'jupshield', status: 'success' });
    expect(reports[2].risks).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'tradingFrozen', level: 'warn', value: 'yes', description: 'The token can be frozen.' }),
      expect.objectContaining({ key: 'notSellable', level: 'danger', value: 'yes', description: 'This token may not have a sell route.' }),
      expect.objectContaining({ key: 'lowLiquidity', level: 'warn', value: 'yes', description: 'Liquidity is low.' }),
      expect.objectContaining({ key: 'transferFeeExtension', level: 'warn', value: '12.5%', description: 'Transfer fees apply.' }),
    ]));
    expect(reports).toHaveLength(3);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls.some(([url]) => String(url).includes('/solana/security'))).toBe(false);
    expect(summarizeSolanaRiskSource(reports[0]).level).toBe('high');
    expect(summarizeSolanaRiskSource(reports[1]).level).toBe('medium');
    expect(summarizeSolanaRiskSource(reports[2]).level).toBe('high');
  });

  it('uses the same RugCheck report parser for the new backend fallback when direct access fails', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('rugcheck')) return new Response('nope', { status: 500 });
      if (url.includes('gopluslabs')) return new Response(JSON.stringify({ result: { [RISK_MINT]: {} } }));
      if (url.includes('jup.ag')) return new Response(JSON.stringify({ warnings: { [RISK_MINT]: [] } }));
      return new Response(JSON.stringify({
        risks: [{ name: 'Freeze authority', level: 'warn', value: 'enabled' }],
        totalHolders: 20,
        transferFee: { pct: 1 },
      }));
    }) as unknown as typeof fetch;

    const reports = await fetchSolanaRiskSourceReports(RISK_MINT, fetcher);

    expect(reports).toHaveLength(3);
    expect(reports[0]).toMatchObject({
      source: 'rugcheck',
      status: 'success',
      totalHolders: 20,
      transferFee: { current: 1, next: 1, nextBlock: 0, showNext: false },
    });
    expect(reports[0].risks).toContainEqual({
      key: 'tradingFrozen',
      level: 'warn',
      name: 'Trading frozen',
      value: 'enabled',
    });
    expect(reports[1]).toMatchObject({ source: 'goplus', status: 'success' });
    expect(reports[2]).toMatchObject({ source: 'jupshield', status: 'success', risks: [] });
    expect(fetcher).toHaveBeenCalledWith(`https://api.muskswap.ai/solana/security?address=${RISK_MINT}`);
    expect(summarizeSolanaRiskComparison({ mint: RISK_MINT, reports }).level).toBe('medium');
  });

  it('maps RugCheck full report fields from the public API shape into fixed checks', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('rugcheck')) {
        return new Response(JSON.stringify({
          token: {
            mintAuthority: 'MintAuthority1111111111111111111111111111',
            isInitialized: true,
            freezeAuthority: 'FreezeAuthority11111111111111111111111111',
          },
          token_extensions: {
            nonTransferable: true,
            transferFeeConfig: { authority: 'FeeAuthority111111111111111111111111111111', pct: 1.25 },
            permanentDelegate: { authority: 'Delegate111111111111111111111111111111111' },
          },
          tokenMeta: { mutable: true },
          risks: [
            {
              name: 'Creator history of rugged tokens',
              value: '',
              description: 'Creator has a history of rugging tokens.',
              score: 120000,
              level: 'danger',
            },
          ],
          score_normalised: 81,
          totalHolders: 123,
          transferFee: { pct: 1.25, authority: 'FeeAuthority111111111111111111111111111111' },
          rugged: false,
          detectedAt: new Date().toISOString(),
        }));
      }
      if (url.includes('gopluslabs')) return new Response(JSON.stringify({ result: { [RISK_MINT]: {} } }));
      return new Response(JSON.stringify({ data: { risks: [] } }));
    });

    const reports = await fetchSolanaRiskSourceReports(RISK_MINT, fetcher as unknown as typeof fetch);
    const rugcheck = reports[0];

    expect(rugcheck).toMatchObject({
      source: 'rugcheck',
      status: 'success',
      totalHolders: 123,
      transferFee: { current: 1.25, next: 1.25, nextBlock: 0, showNext: false },
      scoreNormalised: 81,
      rugged: false,
    });
    expect(rugcheck.risks).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'creationNormal', level: 'safe', name: 'Token creation status is normal', value: 'yes' }),
      expect.objectContaining({ key: 'tokenCanTransfer', level: 'warn', name: 'Token can transfer', value: 'no' }),
      expect.objectContaining({ key: 'tradingFrozen', level: 'warn', name: 'Trading frozen', value: 'yes' }),
      expect.objectContaining({ key: 'metadataMutable', level: 'warn', name: 'Token metadata can be changed', value: 'yes' }),
      expect.objectContaining({ key: 'mintFunction', level: 'warn', name: 'Mint function exists', value: 'yes' }),
      expect.objectContaining({ key: 'transferFeeExtension', level: 'warn', name: 'Transfer fee extension exists', value: 'yes' }),
      expect.objectContaining({ key: 'delegateExtension', level: 'warn', name: 'Delegate extension exists', value: 'yes' }),
      expect.objectContaining({ key: 'maliciousCreator', level: 'danger', name: 'Creator is malicious address', value: 'yes', description: 'Creator has a history of rugging tokens.' }),
    ]));
    expect(summarizeSolanaRiskSource(rugcheck).level).toBe('high');
  });

  it('keeps Solana fixed risk rows limited to RugCheck, GoPlus and JupShield backed checks', () => {
    const keys = SOLANA_RISK_CHECK_DEFINITIONS.map((definition) => definition.key);

    expect(keys).toEqual(expect.arrayContaining([
      'creationNormal',
      'tokenCanTransfer',
      'tradingFrozen',
      'mintFunction',
      'metadataMutable',
      'transferFeeExtension',
      'delegateExtension',
      'notVerified',
      'lowLiquidity',
      'notSellable',
      'lowOrganicActivity',
      'veryLowTradingActivity',
      'highSupplyConcentration',
      'highSingleOwnership',
      'suspiciousDevActivity',
      'suspiciousTopHolderActivity',
    ]));
    expect(keys).not.toContain('externalProgram');
    expect(keys).not.toContain('taxRateChangeable');
    expect(keys).not.toContain('taxAdjustable');
    expect(keys).not.toContain('interestMechanism');
    expect(keys).not.toContain('interestRateChangeable');
    expect(keys).not.toContain('feeAuthority');
    expect(keys).not.toContain('balanceMutable');
    expect(keys).not.toContain('externalProgramUpgradeable');
    expect(keys).not.toContain('revokeAuthority');
  });

  it('returns unknown RugCheck source when RugCheck and its fallback both fail', async () => {
    const fetcher = vi.fn(async () => new Response('nope', { status: 500 })) as unknown as typeof fetch;
    const comparison = await fetchSolanaTokenRiskComparison(RISK_MINT, fetcher);

    expect(comparison.reports.map((report) => report.status)).toEqual(['error', 'error', 'error']);
    expect(summarizeSolanaRiskComparison(comparison)).toEqual({ level: 'unknown', label: 'Unknown' });
  });

  it('skips native SOL sentinel without calling external risk APIs', async () => {
    const fetcher = vi.fn() as unknown as typeof fetch;
    await expect(fetchSolanaRiskSourceReports(SOL_NATIVE_TOKEN_ID, fetcher)).resolves.toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('skips common Solana tokens without calling external risk APIs', async () => {
    const fetcher = vi.fn() as unknown as typeof fetch;

    await expect(fetchSolanaRiskSourceReports(WSOL_MINT, fetcher)).resolves.toEqual([]);
    await expect(fetchSolanaRiskSourceReports(USDT_MINT, fetcher)).resolves.toEqual([]);
    await expect(fetchSolanaRiskSourceReports(USDC_MINT, fetcher)).resolves.toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('dedupes concurrent same-mint requests and expires cached values by TTL', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.includes('rugcheck')) return new Response(JSON.stringify({ risks: [] }));
      if (url.includes('gopluslabs')) return new Response(JSON.stringify({ result: { [RISK_MINT]: {} } }));
      if (url.includes('jup.ag')) return new Response(JSON.stringify({ warnings: { [RISK_MINT]: [] } }));
      return new Response(JSON.stringify({ data: { risks: [] } }));
    }) as unknown as typeof fetch;

    const [left, right] = await Promise.all([
      fetchSolanaTokenRiskComparisonCached(RISK_MINT, fetcher, 100),
      fetchSolanaTokenRiskComparisonCached(RISK_MINT, fetcher, 100),
    ]);
    expect(left).toBe(right);
    expect(fetcher).toHaveBeenCalledTimes(3);

    setCachedSolanaRiskComparison(RISK_MINT, left, 1_000);
    expect(getCachedSolanaRiskComparison(RISK_MINT, 1_000 + SOLANA_RISK_CACHE_TTL_MS - 1)).toBe(left);
    expect(getCachedSolanaRiskComparison(RISK_MINT, 1_000 + SOLANA_RISK_CACHE_TTL_MS + 1)).toBeUndefined();
  });

  it('maps empty, warn, danger and failed payloads to expected levels', () => {
    expect(summarizeSolanaRiskSource({ source: 'rugcheck', status: 'success', risks: [] }).level).toBe('low');
    expect(summarizeSolanaRiskSource({ source: 'rugcheck', status: 'success', risks: [{ level: 'warn', name: 'W', value: '1' }] }).level).toBe('medium');
    expect(summarizeSolanaRiskSource({ source: 'rugcheck', status: 'success', risks: [{ level: 'danger', name: 'D', value: '1' }] }).level).toBe('high');
    expect(summarizeSolanaRiskSource({ source: 'rugcheck', status: 'error', risks: [] }).level).toBe('unknown');
  });
});
