import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildQuoteCacheKey,
  clearQuoteCache,
  getCachedPreview,
  getCachedPreviewExpiresAt,
  getCachedPreviewSoftExpiresAt,
  getQuoteCacheSoftTtlMs,
  getQuoteCacheTtlMs,
  setCachedPreview,
} from '../../src/ecosystems/evm/features/swap/quote/quote-cache';
import type { PreviewQuote, PreviewRequest } from '../../src/ecosystems/evm/domains/routefi/types';

const baseRequest: PreviewRequest = {
  chainId: 56,
  tokenIn: '0x0000000000000000000000000000000000000000',
  tokenOut: '0x55d398326f99059ff775485246999027b3197955',
  amountIn: '1000000000000000000',
  quoteSide: 'EXACT_INPUT',
  slippageBps: 50,
  feeMode: 'FROM_INPUT',
  feeConfigVersion: '8',
};

const preview: PreviewQuote = {
  previewQuoteId: 'pq_1',
  quoteSide: 'EXACT_INPUT',
  expectedAmountOut: '300000000000000000000',
  amountOutMin: '297000000000000000000',
};

describe('quote cache', () => {
  beforeEach(() => {
    clearQuoteCache();
  });

  it('keeps cached previews executable after the soft refresh boundary', () => {
    const key = buildQuoteCacheKey(baseRequest);

    setCachedPreview(baseRequest.chainId, key, preview, 1000);

    expect(getCachedPreview(key, 1000 + getQuoteCacheSoftTtlMs(baseRequest.chainId))).toEqual(preview);
    expect(getCachedPreview(key, 1000 + getQuoteCacheTtlMs(baseRequest.chainId) - 1)).toEqual(preview);
  });

  it('expires cached previews only at the hard ttl', () => {
    const key = buildQuoteCacheKey(baseRequest);

    setCachedPreview(baseRequest.chainId, key, preview, 1000);

    expect(getCachedPreview(key, 1000 + getQuoteCacheTtlMs(baseRequest.chainId))).toBeUndefined();
  });

  it('exposes separate soft refresh and hard button-readiness boundaries', () => {
    const key = buildQuoteCacheKey(baseRequest);
    setCachedPreview(baseRequest.chainId, key, preview, 1000);
    expect(getCachedPreviewSoftExpiresAt(key, 1001)).toBe(1000 + getQuoteCacheSoftTtlMs(baseRequest.chainId));
    expect(getCachedPreviewSoftExpiresAt(key, 1000 + getQuoteCacheSoftTtlMs(baseRequest.chainId))).toBe(
      1000 + getQuoteCacheSoftTtlMs(baseRequest.chainId),
    );
    expect(getCachedPreviewExpiresAt(key, 1001)).toBe(1000 + getQuoteCacheTtlMs(baseRequest.chainId));
    expect(getCachedPreviewExpiresAt(key, 1000 + getQuoteCacheTtlMs(baseRequest.chainId))).toBeUndefined();
  });

  it('derives both boundaries from the selected chain refresh interval', () => {
    expect(getQuoteCacheSoftTtlMs(56)).toBe(3_000);
    expect(getQuoteCacheSoftTtlMs(8453)).toBe(13_332);
    expect(getQuoteCacheSoftTtlMs(1)).toBe(80_000);
    expect(getQuoteCacheSoftTtlMs(42161)).toBe(2_000);
    expect(getQuoteCacheSoftTtlMs(196)).toBe(6_666);

    expect(getQuoteCacheTtlMs(56)).toBe(12_000);
    expect(getQuoteCacheTtlMs(8453)).toBe(53_328);
    expect(getQuoteCacheTtlMs(1)).toBe(320_000);
    expect(getQuoteCacheTtlMs(42161)).toBe(8_000);
    expect(getQuoteCacheTtlMs(196)).toBe(26_664);
  });

  it('uses amount, side, token, slippage, fee mode, fee version, and internal intent in the cache key', () => {
    const key = buildQuoteCacheKey(baseRequest);
    const changedAmount = buildQuoteCacheKey({ ...baseRequest, amountIn: '2' });
    const changedSide = buildQuoteCacheKey({
      ...baseRequest,
      amountIn: undefined,
      amountOut: '300000000000000000000',
      quoteSide: 'EXACT_OUTPUT',
    });
    const changedToken = buildQuoteCacheKey({
      ...baseRequest,
      tokenOut: '0x1111111111111111111111111111111111111111',
    });
    const changedSlippage = buildQuoteCacheKey({ ...baseRequest, slippageBps: 100 });
    const changedFeeMode = buildQuoteCacheKey({ ...baseRequest, feeMode: 'FROM_OUTPUT' });
    const changedFeeVersion = buildQuoteCacheKey({ ...baseRequest, feeConfigVersion: '9' });
    const changedChain = buildQuoteCacheKey({ ...baseRequest, chainId: 196 });
    const changedInternalIntent = buildQuoteCacheKey({ ...baseRequest, internalIntentKey: 'native-buy-revision-1' });

    expect(new Set([
      key,
      changedAmount,
      changedSide,
      changedToken,
      changedSlippage,
      changedFeeMode,
      changedFeeVersion,
      changedChain,
      changedInternalIntent,
    ]).size).toBe(9);
  });

  it('binds compensated Exact Output tax and market slippage to the executable cache key', () => {
    const exactOutput = {
      ...baseRequest,
      amountIn: undefined,
      amountOut: '300000000000000000000',
      quoteSide: 'EXACT_OUTPUT' as const,
    };
    const nativeKey = buildQuoteCacheKey(exactOutput);
    const compensatedKey = buildQuoteCacheKey({
      ...exactOutput,
      slippageBps: 100,
      exactOutTaxBps: 280,
    });

    expect(compensatedKey).not.toBe(nativeKey);
    expect(buildQuoteCacheKey({ ...exactOutput, slippageBps: 100, exactOutTaxBps: 300 }))
      .not.toBe(compensatedKey);
    expect(buildQuoteCacheKey({ ...exactOutput, slippageBps: 75, exactOutTaxBps: 280 }))
      .not.toBe(compensatedKey);
  });
});
