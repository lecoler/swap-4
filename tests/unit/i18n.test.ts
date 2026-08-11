import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearLoadedLocaleMessagesForTests,
  getStoredLocale,
  resolveNavigatorLocale,
  setLocale,
  setLocaleMessagesForTests,
  t,
} from '../../src/shared/i18n';
import { isLocaleMessagesLoaded, loadLocaleMessages } from '../../src/shared/i18n/locale-loader';
import { loadEvmDeferredLocaleMessages } from '../../src/shared/i18n/evm-deferred-locale-loader';

function storedLocale(locale: string): string {
  return JSON.stringify({ schemaVersion: 2, appearance: { locale }, navigation: {}, swap: {}, ui: {}, chainSettings: {}, walletHints: {} });
}

describe('i18n', () => {
  beforeEach(() => {
    clearLoadedLocaleMessagesForTests();
  });

  it('falls back to en-US key-only mode for unknown stored locale', () => {
    const storage = { getItem: vi.fn(() => storedLocale('fr-FR')) };
    expect(getStoredLocale(storage, 'zh-CN')).toBe('en-US');
  });

  it('uses navigator language when locale is not cached', () => {
    const storage = { getItem: vi.fn(() => null) };
    expect(getStoredLocale(storage, 'zh-CN')).toBe('zh-CN');
    expect(getStoredLocale(storage, 'zh-TW')).toBe('zh-TW');
    expect(getStoredLocale(storage, 'ko-KR')).toBe('ko-KR');
    expect(getStoredLocale(storage, 'ja-JP')).toBe('ja-JP');
    expect(getStoredLocale(storage, 'en-US')).toBe('en-US');
  });

  it('uses key-only English mode when navigator language is unsupported', () => {
    const storage = { getItem: vi.fn(() => null) };
    expect(getStoredLocale(storage, 'fr-FR')).toBe('en-US');
    expect(getStoredLocale(storage, 'en-GB')).toBe('en-US');
    expect(resolveNavigatorLocale(null)).toBe('en-US');
  });

  it('keeps stored locale before navigator language', () => {
    const storage = { getItem: vi.fn(() => storedLocale('zh-TW')) };
    expect(getStoredLocale(storage, 'en-US')).toBe('zh-TW');
  });

  it('returns the English key before a locale pack is loaded', () => {
    setLocale('zh-CN', { setItem: vi.fn() });

    expect(t('Connect Wallet')).toBe('Connect Wallet');
    expect(t('Chain ID {{chainId}}', { chainId: 56 })).toBe('Chain ID 56');
  });

  it('uses loaded locale messages and falls back to English key for missing messages', () => {
    setLocaleMessagesForTests('zh-CN', {
      'Connect Wallet': '连接钱包',
    });
    setLocale('zh-CN', { setItem: vi.fn() });

    expect(t('Connect Wallet')).toBe('连接钱包');
    expect(t('Not translated yet')).toBe('Not translated yet');
  });

  it('does not load a locale pack for en-US', async () => {
    await loadLocaleMessages('en-US');

    expect(isLocaleMessagesLoaded('en-US')).toBe(true);
    expect(t('Connect Wallet', undefined, 'en-US')).toBe('Connect Wallet');
  });

  it('loads non-english locale messages on demand', async () => {
    await loadLocaleMessages('zh-CN');

    expect(isLocaleMessagesLoaded('zh-CN')).toBe(true);
    expect(t('Search name or contract address', undefined, 'zh-CN')).toBe('搜索名称或合约地址');
    expect(t('Copied', undefined, 'zh-CN')).toBe('已复制');
  });

  it('loads locale messages by module', async () => {
    await loadLocaleMessages('zh-CN', 'app');

    expect(isLocaleMessagesLoaded('zh-CN', 'app')).toBe(true);
    expect(isLocaleMessagesLoaded('zh-CN', 'evm')).toBe(false);
    expect(t('Please select', undefined, 'zh-CN')).toBe('请选择');
    expect(t('Preparing trade', undefined, 'zh-CN')).toBe('Preparing trade');

    await loadLocaleMessages('zh-CN', 'evm');
    expect(t('Preparing trade', undefined, 'zh-CN')).toBe('准备交易中');
    expect(t('The contract attempted to divide by zero (Panic {{code}}).', { code: '0x12' }, 'zh-CN'))
      .toContain('divide by zero');

    await loadEvmDeferredLocaleMessages('zh-CN');
    expect(t('The contract attempted to divide by zero (Panic {{code}}).', { code: '0x12' }, 'zh-CN'))
      .toContain('除以零');
  });

  it('stores locale', () => {
    const storage = { setItem: vi.fn() };
    setLocale('en-US', storage);
    expect(storage.setItem).toHaveBeenCalledWith('w.userPreferences.v2', expect.stringContaining('"locale":"en-US"'));
  });

  it('supports traditional chinese locale when loaded', async () => {
    await loadLocaleMessages('zh-TW');
    const storage = { getItem: vi.fn(() => storedLocale('zh-TW')) };

    expect(getStoredLocale(storage)).toBe('zh-TW');
    expect(t('Swap', undefined, 'zh-TW')).toBe('交易');
    expect(t('Swap', undefined, 'en-US')).toBe('Swap');
    expect(t('Confirm Swap', undefined, 'zh-TW')).toBe('確認交易');
  });

  it('loads Korean and Japanese locale modules on demand', async () => {
    await loadLocaleMessages('ko-KR');
    await loadLocaleMessages('ja-JP');

    expect(t('Connect Wallet', undefined, 'ko-KR')).toBe('지갑 연결');
    expect(t('Connect Wallet', undefined, 'ja-JP')).toBe('ウォレットを接続する');
    expect(t('Swap', undefined, 'ko-KR')).toBe('스왑');
    expect(t('Swap', undefined, 'ja-JP')).toBe('スワップ');
  });

  it('keeps simple V3 liquidity add copy translated when locale pack is loaded', async () => {
    await loadLocaleMessages('zh-CN');
    await loadLocaleMessages('zh-TW');

    for (const locale of ['zh-CN', 'zh-TW'] as const) {
      expect(t('Set Price Range', undefined, locale)).not.toBe('Set Price Range');
      expect(t('Custom percentage', undefined, locale)).not.toBe('Custom percentage');
      expect(t('Total deposit', undefined, locale)).not.toBe('Total deposit');
      expect(t('Enter Amount', undefined, locale)).not.toBe('Enter Amount');
      expect(t('Estimated use', undefined, locale)).not.toBe('Estimated use');
      expect(t('Switch quote denominator', undefined, locale)).not.toBe('Switch quote denominator');
      expect(t('Price Range', undefined, locale)).not.toBe('Price Range');
      expect(t('This V3 pool has not been created yet.', undefined, locale)).not.toBe('This V3 pool has not been created yet.');
    }
  });

  it('translates the transaction records experience in both chinese locales', async () => {
    await loadLocaleMessages('zh-CN', 'app');
    await loadLocaleMessages('zh-TW', 'app');

    for (const locale of ['zh-CN', 'zh-TW'] as const) {
      expect(t('Accumulated points', undefined, locale)).not.toBe('Accumulated points');
      expect(t('Current ranking', undefined, locale)).not.toBe('Current ranking');
      expect(t('Loading statistics', undefined, locale)).not.toBe('Loading statistics');
      expect(t("The system updates the previous day's points data at 1:30 AM Beijing Time.", undefined, locale))
        .not.toBe("The system updates the previous day's points data at 1:30 AM Beijing Time.");
      expect(t('Date Time', undefined, locale)).not.toBe('Date Time');
      expect(t('Amount', undefined, locale)).not.toBe('Amount');
      expect(t('Connect your wallet to view points and transaction records.', undefined, locale))
        .not.toBe('Connect your wallet to view points and transaction records.');
      expect(t('No transaction records', undefined, locale)).not.toBe('No transaction records');
      expect(t('Failed to load transaction records.', undefined, locale))
        .not.toBe('Failed to load transaction records.');
      expect(t('Failed to load points and ranking.', undefined, locale))
        .not.toBe('Failed to load points and ranking.');
      expect(t('Retry statistics', undefined, locale)).not.toBe('Retry statistics');
      expect(t('Retry transaction records', undefined, locale)).not.toBe('Retry transaction records');
      expect(t('Retry', undefined, locale)).not.toBe('Retry');
      expect(t('Transaction record pagination', undefined, locale)).not.toBe('Transaction record pagination');
      expect(t('Previous page', undefined, locale)).not.toBe('Previous page');
      expect(t('Next page', undefined, locale)).not.toBe('Next page');
      expect(t('Page {{page}} of {{maxPage}}', { page: 1, maxPage: 2 }, locale)).toMatch(/1.*2/);
    }
  });
});
