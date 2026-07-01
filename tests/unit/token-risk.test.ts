import { afterEach, describe, expect, it, vi } from 'vitest';
import { GoPlusClient } from '../../src/ecosystems/evm/domains/risk/goplus';
import {
  buildRiskCacheKey,
  clearRiskCache,
  getCachedRisk,
  loadCachedRisk,
  RISK_CACHE_TTL_MS,
  setCachedRisk,
} from '../../src/ecosystems/evm/domains/risk/risk-cache';
import { summarizeTokenRisk } from '../../src/ecosystems/evm/domains/risk/token-risk';

describe('token risk summary', () => {
  afterEach(() => {
    clearRiskCache();
  });

  it('calls the GoPlus token security endpoint shape', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ result: {} }), { status: 200 }),
    );
    const client = new GoPlusClient('https://api.gopluslabs.io/api/v1', fetcher);

    await client.getTokenSecurity(56, '0x55d398326f99059ff775485246999027b3197955');

    expect(fetcher).toHaveBeenCalledWith(
      'https://api.gopluslabs.io/api/v1/token_security/56?contract_addresses=0x55d398326f99059ff775485246999027b3197955',
    );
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
});
