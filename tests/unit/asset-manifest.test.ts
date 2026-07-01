import { describe, expect, it } from 'vitest';
import { getChainAsset, getPoolAsset, getTokenAsset, getWalletAsset } from '../../src/ecosystems/evm/assets/asset-manifest';

describe('asset manifest', () => {
  it('returns supported chain assets and fallback chain assets', () => {
    expect(getChainAsset(56).label).toBe('BSC');
    expect(getChainAsset(999999).label).toBe('Unknown Chain');
  });

  it('returns token assets case-insensitively with fallback', () => {
    expect(getTokenAsset(56, '0x0000000000000000000000000000000000000000').label).toBe('BNB');
    expect(getTokenAsset(56, '0x55D398326F99059FF775485246999027B3197955').label).toBe('USDT');
    expect(getTokenAsset(1, '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48').label).toBe('USDC');
    expect(getTokenAsset(8453, '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913').label).toBe('USDC');
    expect(getTokenAsset(196, '0x74b7F16337b8972027F6196A17a631aC6dE26d22').label).toBe('USDC');
    expect(getTokenAsset(56, '0x0000000000000000000000000000000000000001', 'ABC').label).toBe('ABC');
  });

  it('returns wallet assets', () => {
    expect(getWalletAsset('metamask').label).toBe('MetaMask');
  });

  it('maps route labels to pool assets', () => {
    expect(getPoolAsset('PancakeSwap V3')?.label).toBe('PancakeSwap V3');
    expect(getPoolAsset('Uniswap V2')?.label).toBe('Uniswap V2');
    expect(getPoolAsset('FSTSwap')?.src).toBe('/assets/pools/fstswap.jpeg');
    expect(getPoolAsset('OpenFour')?.label).toBe('OpenFour');
    expect(getPoolAsset('Cubepeg')?.src).toBe('/assets/pools/Cubepeg.jpg');
    expect(getPoolAsset('Goplus Creator Incentives')?.src).toBe('/assets/pools/Goplus Creator Incentives.png');
    expect(getPoolAsset('Goplus SkillRoyalty')?.src).toBe('/assets/pools/Goplus SkillRoyalty.png');
    expect(getPoolAsset('Likwid Dex')?.src).toBe('/assets/pools/Likwid Dex.png');
    expect(getPoolAsset('FourMeme')?.src).toBe('/assets/pools/fourmemev2.jpeg');
    expect(getPoolAsset('Flap')?.src).toBe('/assets/pools/flap.png');
    expect(getPoolAsset('Unknown')).toBeUndefined();
  });
});
