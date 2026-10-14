import { afterEach, describe, expect, it, vi } from 'vitest';
import { GoPlusClient } from '../../src/ecosystems/evm/domains/risk/goplus';
import { HoneypotClient } from '../../src/ecosystems/evm/domains/risk/honeypot';
import {
  buildHoneypotRiskCacheKey,
  clearHoneypotRiskCache,
  getCachedHoneypotRisk,
  HONEYPOT_RISK_CACHE_TTL_MS,
  loadCachedHoneypotRisk,
  setCachedHoneypotRisk,
} from '../../src/ecosystems/evm/domains/risk/honeypot-cache';
import {
  buildRiskCacheKey,
  clearRiskCache,
  getCachedRisk,
  loadCachedRisk,
  RISK_CACHE_TTL_MS,
  setCachedRisk,
} from '../../src/ecosystems/evm/domains/risk/risk-cache';
import {
  summarizeHoneypotRiskSource,
  summarizeTokenRisk,
  summarizeTokenRiskSources,
} from '../../src/ecosystems/evm/domains/risk/token-risk';

describe('token risk summary', () => {
  afterEach(() => {
    clearRiskCache();
    clearHoneypotRiskCache();
  });

  it('calls the GoPlus token security endpoint shape', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ code: 1, result: {} }), { status: 200 }),
    );
    const client = new GoPlusClient('https://api.gopluslabs.io/api/v1', fetcher);

    await client.getTokenSecurity(56, '0x55d398326f99059ff775485246999027b3197955');

    expect(fetcher).toHaveBeenCalledWith(
      'https://api.gopluslabs.io/api/v1/token_security/56?contract_addresses=0x55d398326f99059ff775485246999027b3197955',
      expect.objectContaining({ credentials: 'omit', signal: expect.any(AbortSignal) }),
    );
  });

  it('resolves the highest-liquidity Honeypot pair before checking the token', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify([
        {
          ChainID: 56,
          Pair: { Address: '0x7f51bbf34156ba802deb0e38b7671dc4fa32041d' },
          Liquidity: 4_576_887,
        },
        {
          ChainID: 56,
          Pair: { Address: '0xf65d3c3f99e431da5dbae7948c0dd1905c268121' },
          Liquidity: 10,
        },
      ]), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ summary: { risk: 'low', riskLevel: 1 } }), { status: 200 }),
      );
    const client = new HoneypotClient('https://api.honeypot.is', fetcher);

    await client.getTokenSecurity(56, '0x3d4f0513e8a29669b960f9dbca61861548a9a760');

    expect(fetcher).toHaveBeenNthCalledWith(
      1,
      'https://api.honeypot.is/v1/GetPairs?address=0x3d4f0513e8a29669b960f9dbca61861548a9a760&chainID=56',
      expect.objectContaining({ credentials: 'omit', signal: expect.any(AbortSignal) }),
    );
    expect(fetcher).toHaveBeenNthCalledWith(
      2,
      'https://api.honeypot.is/v2/IsHoneypot?address=0x3d4f0513e8a29669b960f9dbca61861548a9a760&pair=0x7f51bbf34156ba802deb0e38b7671dc4fa32041d&chainID=56',
    );
  });

  it('forces Honeypot liquidity simulation when no pair is available', async () => {
    const payload = {
      summary: { risk: 'low', riskLevel: 1 },
      simulationSuccess: true,
      honeypotResult: { isHoneypot: false },
      simulationResult: { buyTax: 0, sellTax: 0 },
    };
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(payload), { status: 200 }));
    const client = new HoneypotClient('https://api.honeypot.is/v2', fetcher);

    await expect(
      client.getTokenSecurity(56, '0x02bcc4c181b83a8c0a342bc003389cbecb4bc54d'),
    ).resolves.toEqual(payload);
    expect(fetcher).toHaveBeenNthCalledWith(
      1,
      'https://api.honeypot.is/v1/GetPairs?address=0x02bcc4c181b83a8c0a342bc003389cbecb4bc54d&chainID=56',
      expect.objectContaining({ credentials: 'omit', signal: expect.any(AbortSignal) }),
    );
    expect(fetcher).toHaveBeenNthCalledWith(
      2,
      'https://api.honeypot.is/v2/IsHoneypot?address=0x02bcc4c181b83a8c0a342bc003389cbecb4bc54d&forceSimulateLiquidity=true&chainID=56',
    );
  });

  it('does not force liquidity simulation when Honeypot pair discovery fails', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Pair service unavailable' }), { status: 503 }),
    );
    const client = new HoneypotClient('https://api.honeypot.is', fetcher);

    await expect(
      client.getTokenSecurity(56, '0x02bcc4c181b83a8c0a342bc003389cbecb4bc54d'),
    ).rejects.toThrow('HTTP_503');
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('does not force liquidity simulation for a malformed Honeypot pair response', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ pairs: [] }), { status: 200 }),
    );
    const client = new HoneypotClient('https://api.honeypot.is', fetcher);

    await expect(
      client.getTokenSecurity(56, '0x02bcc4c181b83a8c0a342bc003389cbecb4bc54d'),
    ).rejects.toThrow('Invalid Honeypot pair response');
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('returns unknown when third-party risk data is missing', () => {
    expect(summarizeTokenRisk(null).severity).toBe('unknown');
  });

  it('marks honeypot as critical', () => {
    const summary = summarizeTokenRisk({ is_honeypot: '1', buy_tax: '0.05', sell_tax: '0.1' });

    expect(summary.severity).toBe('critical');
    expect(summary.flags).toContain('疑似貔貅盘');
    expect(summary.buyTax).toBe('0.05');
  });

  it('marks multiple medium flags as high', () => {
    const summary = summarizeTokenRisk({ is_proxy: '1', is_mintable: '1' });

    expect(summary.severity).toBe('high');
  });

  it('keeps normalized risk details for dialog rendering', () => {
    const summary = summarizeTokenRisk({
      buy_tax: '0.03',
      sell_tax: '0.04',
      is_honeypot: '0',
      is_open_source: '1',
      external_call: '1',
    });

    expect(summary.buyTax).toBe('0.03');
    expect(summary.sellTax).toBe('0.04');
    expect(summary.raw?.external_call).toBe('1');
    expect(summary.items.find((item) => item.key === 'external_call')).toMatchObject({
      value: 'yes',
      status: 'warning',
    });
    expect(summary.items.find((item) => item.key === 'is_open_source')).toMatchObject({
      value: 'yes',
      status: 'safe',
    });
  });

  it('displays GoPlus cannot flags as positive capabilities without changing risk status', () => {
    const safe = summarizeTokenRisk({ cannot_buy: '0', cannot_sell_all: '0' });
    const restricted = summarizeTokenRisk({ cannot_buy: '1', cannot_sell_all: '1' });

    expect(safe.items.find((item) => item.key === 'cannot_buy')).toMatchObject({
      value: 'yes',
      status: 'safe',
    });
    expect(safe.items.find((item) => item.key === 'cannot_sell_all')).toMatchObject({
      value: 'yes',
      status: 'safe',
    });
    expect(restricted.items.find((item) => item.key === 'cannot_buy')).toMatchObject({
      value: 'no',
      status: 'danger',
    });
    expect(restricted.items.find((item) => item.key === 'cannot_sell_all')).toMatchObject({
      value: 'no',
      status: 'warning',
    });
  });

  it('normalizes Honeypot source risk details', () => {
    const summary = summarizeTokenRiskSources([
      summarizeHoneypotRiskSource({
        token: { totalHolders: 123 },
        summary: { risk: 'honeypot', riskLevel: 100 },
        simulationSuccess: true,
        honeypotResult: { isHoneypot: true, honeypotReason: 'TRANSFER_FROM_FAILED' },
        simulationResult: { buyTax: 5, sellTax: 80, transferTax: 1 },
        holderAnalysis: { failed: '2', highTaxWallets: '1', siphoned: '0' },
        contractCode: { openSource: false, rootOpenSource: true, isProxy: true, hasProxyCalls: true },
      }),
    ]);

    expect(summary.severity).toBe('critical');
    expect(summary.flags[0]).toContain('TRANSFER_FROM_FAILED');
    expect(summary.sources?.[0]).toMatchObject({
      id: 'honeypot',
      buyTax: '5',
      sellTax: '80',
      totalHolders: '123',
      taxFormat: 'percent',
    });
    expect(summary.sources?.[0].items.find((item) => item.key === 'transferTax')).toMatchObject({
      value: '1%',
      status: 'warning',
    });
  });

  it('reuses cached token risk within the ttl', () => {
    const key = buildRiskCacheKey(56, '0x55d398326f99059ff775485246999027b3197955');
    const payload = { is_honeypot: '0', trust_list: '1' };

    setCachedRisk(key, payload, 1000);

    expect(getCachedRisk(key, 1000 + RISK_CACHE_TTL_MS - 1)).toEqual(payload);
    expect(getCachedRisk(key, 1000 + RISK_CACHE_TTL_MS + 1)).toBeUndefined();
  });

  it('shares in-flight token risk requests by cache key', async () => {
    const key = buildRiskCacheKey(56, '0x02bcc4c181b83a8c0a342bc003389cbecb4bc54d');
    const loader = vi.fn(async () => ({ is_honeypot: '0', trust_list: '1' }));

    const [first, second] = await Promise.all([
      loadCachedRisk(key, loader),
      loadCachedRisk(key, loader),
    ]);

    expect(loader).toHaveBeenCalledOnce();
    expect(first).toEqual({ is_honeypot: '0', trust_list: '1' });
    expect(second).toEqual(first);
    expect(getCachedRisk(key)).toEqual(first);
  });

  it('reuses cached Honeypot risk within the ttl and shares in-flight requests', async () => {
    const key = buildHoneypotRiskCacheKey(56, '0x02bcc4c181b83a8c0a342bc003389cbecb4bc54d');
    const payload = { summary: { risk: 'low', riskLevel: 1 }, honeypotResult: { isHoneypot: false } };
    const loader = vi.fn(async () => payload);

    setCachedHoneypotRisk(key, payload, 1000);

    expect(getCachedHoneypotRisk(key, 1000 + HONEYPOT_RISK_CACHE_TTL_MS - 1)).toEqual(payload);
    expect(getCachedHoneypotRisk(key, 1000 + HONEYPOT_RISK_CACHE_TTL_MS + 1)).toBeUndefined();

    const [first, second] = await Promise.all([
      loadCachedHoneypotRisk(key, loader),
      loadCachedHoneypotRisk(key, loader),
    ]);

    expect(loader).toHaveBeenCalledOnce();
    expect(first).toEqual(payload);
    expect(second).toEqual(first);
  });
});
