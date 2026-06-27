import { describe, expect, it, vi } from 'vitest';
import { getStoredLocale, resolveNavigatorLocale, setLocale, t } from '../../src/shared/i18n';

describe('i18n', () => {
  it('falls back to en-US for unknown stored locale', () => {
    const storage = { getItem: vi.fn(() => 'fr-FR') };
    expect(getStoredLocale(storage, 'zh-CN')).toBe('en-US');
  });

  it('uses navigator language when locale is not cached', () => {
    const storage = { getItem: vi.fn(() => null) };
    expect(getStoredLocale(storage, 'zh-CN')).toBe('zh-CN');
    expect(getStoredLocale(storage, 'zh-TW')).toBe('zh-TW');
    expect(getStoredLocale(storage, 'en-US')).toBe('en-US');
  });

  it('falls back to en-US when navigator language is unsupported', () => {
    const storage = { getItem: vi.fn(() => null) };
    expect(getStoredLocale(storage, 'ja-JP')).toBe('en-US');
    expect(getStoredLocale(storage, 'en-GB')).toBe('en-US');
    expect(resolveNavigatorLocale(null)).toBe('en-US');
  });

  it('keeps stored locale before navigator language', () => {
    const storage = { getItem: vi.fn(() => 'zh-TW') };
    expect(getStoredLocale(storage, 'en-US')).toBe('zh-TW');
  });

  it('translates keys and interpolates params', () => {
    expect(t('header.connectWallet', undefined, 'en-US')).toBe('Connect Wallet');
    expect(t('network.chainId', { chainId: 56 }, 'zh-CN')).toBe('Chain ID 56');
    expect(t('tokenSelector.search', undefined, 'zh-CN')).toBe('搜索名称或合约地址');
    expect(t('tokenSelector.search', undefined, 'zh-TW')).toBe('搜尋名稱或合約地址');
    expect(t('tokenSelector.importToken', undefined, 'en-US')).toBe('Import Token');
    expect(t('common.copied', undefined, 'zh-CN')).toBe('已复制');
    expect(t('common.copied', undefined, 'zh-TW')).toBe('已複製');
    expect(t('common.copied', undefined, 'en-US')).toBe('Copied');
    expect(t('swap.openfourNotMatched', undefined, 'zh-CN')).not.toBe('swap.openfourNotMatched');
    expect(t('swap.openfourExactOutSellUnsupported', undefined, 'zh-TW')).not.toBe('swap.openfourExactOutSellUnsupported');
    expect(t('swap.openfourTradingUnavailable', undefined, 'en-US')).not.toBe('swap.openfourTradingUnavailable');
  });

  it('stores locale', () => {
    const storage = { setItem: vi.fn() };
    setLocale('en-US', storage);
    expect(storage.setItem).toHaveBeenCalledWith('w.locale', 'en-US');
  });

  it('supports traditional chinese locale', () => {
    const storage = { getItem: vi.fn(() => 'zh-TW') };
    expect(getStoredLocale(storage)).toBe('zh-TW');
    expect(t('header.localeShort', undefined, 'zh-CN')).toBe('简');
    expect(t('header.localeShort', undefined, 'zh-TW')).toBe('繁');
    expect(t('header.localeShort', undefined, 'en-US')).toBe('EN');
    expect(t('swap.submit', undefined, 'zh-CN')).toBe('交易');
    expect(t('swap.submit', undefined, 'en-US')).toBe('Swap');
    expect(t('swap.submitReady', undefined, 'zh-TW')).toBe('確認交易');
  });

  it('includes simple V3 liquidity add copy in all locales', () => {
    for (const locale of ['zh-CN', 'zh-TW', 'en-US'] as const) {
      expect(t('liquidity.simpleRangeTitle', undefined, locale)).not.toBe('liquidity.simpleRangeTitle');
      expect(t('liquidity.rangeCustomPercent', undefined, locale)).not.toBe('liquidity.rangeCustomPercent');
      expect(t('liquidity.rangeCustomPercentInput', undefined, locale)).not.toBe('liquidity.rangeCustomPercentInput');
      expect(t('liquidity.totalBudgetUsd', undefined, locale)).not.toBe('liquidity.totalBudgetUsd');
      expect(t('liquidity.amountSectionTitle', undefined, locale)).not.toBe('liquidity.amountSectionTitle');
      expect(t('liquidity.estimatedTokenSplit', undefined, locale)).not.toBe('liquidity.estimatedTokenSplit');
      expect(t('liquidity.toggleQuoteDenominator', undefined, locale)).not.toBe('liquidity.toggleQuoteDenominator');
      expect(t('liquidity.priceRangeSubtitle', undefined, locale)).not.toBe('liquidity.priceRangeSubtitle');
      expect(t('liquidity.v3PoolMissingShort', undefined, locale)).not.toBe('liquidity.v3PoolMissingShort');
    }
  });
});
