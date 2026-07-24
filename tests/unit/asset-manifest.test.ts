import { describe, expect, it } from 'vitest';
import { getChainAsset, getPoolAsset, getTokenAsset, getWalletAsset } from '../../src/ecosystems/evm/assets/asset-manifest';

describe('asset manifest', () => {
  it('returns supported chain assets and fallback chain assets', () => {
    expect(getChainAsset(56).label).toBe('BSC');
    expect(getChainAsset(8453)).toEqual({ label: 'Base', src: '/assets/chains/base.png' });
    expect(getChainAsset(1)).toEqual({ label: 'Ethereum', src: '/assets/chains/ethereum.png' });
    expect(getChainAsset(42161)).toEqual({
      label: 'Arbitrum One',
      src: '/assets/chains/arbitrum.svg',
    });
    expect(getChainAsset(999999).label).toBe('Unknown Chain');
  });

  it('returns token assets case-insensitively with fallback', () => {
    expect(getTokenAsset(56, '0x0000000000000000000000000000000000000000').label).toBe('BNB');
    expect(getTokenAsset(56, '0x55D398326F99059FF775485246999027B3197955').label).toBe('USDT');
    expect(getTokenAsset(56, '0x55D398326F99059FF775485246999027B3197955').src).toBe('/assets/tokens/56/usdt.png');
    expect(getTokenAsset(56, '0x2170Ed0880ac9A755fd29B2688956BD959F933F8').src).toBe('/assets/native/ethereum.png');
    expect(getTokenAsset(56, '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d').src).toBe('/assets/tokens/56/usd1.jpg');
    expect(getTokenAsset(56, '0xc9882def23bc42d53895b8361d0b1edc7570bc6a').src).toBe('/assets/tokens/56/fist.png');
    expect(getTokenAsset(56, '0x0000000000000000000000000000000000000001', 'ABC').label).toBe('ABC');
    expect(getTokenAsset(8453, '0x0000000000000000000000000000000000000000')).toEqual({
      label: 'ETH',
      src: '/assets/native/base.png',
    });
    expect(getTokenAsset(8453, '0x4200000000000000000000000000000000000006').src).toBe('/assets/tokens/8453/weth.png');
    expect(getTokenAsset(8453, '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913').src).toBe('/assets/tokens/8453/usdc.png');
    expect(getTokenAsset(8453, '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42').src).toBe('/assets/tokens/8453/eurc.png');
    expect(getTokenAsset(1, '0x0000000000000000000000000000000000000000')).toEqual({
      label: 'ETH',
      src: '/assets/native/ethereum.png',
    });
    expect(getTokenAsset(1, '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2').src).toBe('/assets/tokens/1/weth.png');
    expect(getTokenAsset(1, '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48').src).toBe('/assets/tokens/1/usdc.png');
    expect(getTokenAsset(1, '0xdAC17F958D2ee523a2206206994597C13D831ec7').src).toBe('/assets/tokens/1/usdt.png');
    expect(getTokenAsset(1, '0x6B175474E89094C44Da98b954EedeAC495271d0F').src).toBe('/assets/tokens/1/dai.png');
    expect(getTokenAsset(42161, '0x0000000000000000000000000000000000000000')).toEqual({
      label: 'ETH',
      src: '/assets/native/ethereum.png',
    });
    expect(getTokenAsset(42161, '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1').src)
      .toBe('/assets/tokens/42161/weth.png');
    expect(getTokenAsset(42161, '0xaf88d065e77c8cC2239327C5EDb3A432268e5831').src)
      .toBe('/assets/tokens/42161/usdc.png');
    expect(getTokenAsset(42161, '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9')).toEqual({
      label: 'USD₮0',
      src: '/assets/tokens/42161/usdt0.svg',
    });
    expect(getTokenAsset(42161, '0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1').src)
      .toBe('/assets/tokens/42161/dai.png');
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
