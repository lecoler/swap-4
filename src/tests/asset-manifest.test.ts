import { describe, expect, it } from 'vitest';
import { getChainAsset, getTokenAsset, getWalletAsset } from '../assets/asset-manifest';

describe('asset manifest', () => {
  it('returns supported chain assets and fallback chain assets', () => {
    expect(getChainAsset(56).label).toBe('BNB Chain');
    expect(getChainAsset(999999).label).toBe('Unknown Chain');
  });

  it('returns token assets case-insensitively with fallback', () => {
    expect(getTokenAsset(56, '0x0000000000000000000000000000000000000000').label).toBe('BNB Chain');
    expect(getTokenAsset(56, '0x55D398326F99059FF775485246999027B3197955').label).toBe('USDT');
    expect(getTokenAsset(56, '0x0000000000000000000000000000000000000001', 'ABC').label).toBe('ABC');
  });

  it('returns wallet assets', () => {
    expect(getWalletAsset('metamask').label).toBe('MetaMask');
  });
});
