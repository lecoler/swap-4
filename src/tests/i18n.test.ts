import { describe, expect, it, vi } from 'vitest';
import { getStoredLocale, nextLocale, setLocale, t } from '../i18n';

describe('i18n', () => {
  it('falls back to zh-CN for unknown stored locale', () => {
    const storage = { getItem: vi.fn(() => 'fr-FR') };
    expect(getStoredLocale(storage)).toBe('zh-CN');
  });

  it('translates keys and interpolates params', () => {
    expect(t('header.connectWallet', undefined, 'en-US')).toBe('Connect Wallet');
    expect(t('network.chainId', { chainId: 56 }, 'zh-CN')).toBe('Chain ID 56');
    expect(t('tokenSelector.search', undefined, 'zh-CN')).toBe('搜索名称或合约地址');
    expect(t('tokenSelector.importToken', undefined, 'en-US')).toBe('Import Token');
  });

  it('stores locale and toggles locale', () => {
    const storage = { setItem: vi.fn() };
    setLocale('en-US', storage);
    expect(storage.setItem).toHaveBeenCalledWith('momoswap.locale', 'en-US');
    expect(nextLocale('zh-CN')).toBe('en-US');
    expect(nextLocale('en-US')).toBe('zh-CN');
  });
});
