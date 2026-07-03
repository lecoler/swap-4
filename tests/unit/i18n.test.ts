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

describe('i18n', () => {
  beforeEach(() => {
    clearLoadedLocaleMessagesForTests();
  });

  it('falls back to en-US key-only mode for unknown stored locale', () => {
    const storage = { getItem: vi.fn(() => 'fr-FR') };
    expect(getStoredLocale(storage, 'zh-CN')).toBe('en-US');
  });

  it('uses navigator language when locale is not cached', () => {
    const storage = { getItem: vi.fn(() => null) };
    expect(getStoredLocale(storage, 'zh-CN')).toBe('zh-CN');
    expect(getStoredLocale(storage, 'zh-TW')).toBe('zh-TW');
    expect(getStoredLocale(storage, 'en-US')).toBe('en-US');
  });

  it('uses key-only English mode when navigator language is unsupported', () => {
    const storage = { getItem: vi.fn(() => null) };
    expect(getStoredLocale(storage, 'ja-JP')).toBe('en-US');
    expect(getStoredLocale(storage, 'en-GB')).toBe('en-US');
    expect(resolveNavigatorLocale(null)).toBe('en-US');
  });

  it('keeps stored locale before navigator language', () => {
    const storage = { getItem: vi.fn(() => 'zh-TW') };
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
    expect(t('Approve and Swap', undefined, 'zh-CN')).toBe('Approve and Swap');

    await loadLocaleMessages('zh-CN', 'evm');
    expect(t('Approve and Swap', undefined, 'zh-CN')).toBe('授权并交易');
  });

  it('stores locale', () => {
    const storage = { setItem: vi.fn() };
    setLocale('en-US', storage);
    expect(storage.setItem).toHaveBeenCalledWith('w.locale', 'en-US');
  });

  it('supports traditional chinese locale when loaded', async () => {
    await loadLocaleMessages('zh-TW');
    const storage = { getItem: vi.fn(() => 'zh-TW') };

    expect(getStoredLocale(storage)).toBe('zh-TW');
    expect(t('Swap', undefined, 'zh-TW')).toBe('交易');
    expect(t('Swap', undefined, 'en-US')).toBe('Swap');
    expect(t('Confirm Swap', undefined, 'zh-TW')).toBe('確認交易');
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
});
