import { describe, expect, it } from 'vitest';
import { getChainAsset, getWalletAsset } from '../../src/ecosystems/evm/assets/asset-manifest';
import { getPoolAsset } from '../../src/ecosystems/evm/assets/pool-asset-manifest';
import { getTokenAsset } from '../../src/ecosystems/evm/assets/token-asset-manifest';
import { installEvmChainProfilesForTest } from '../../src/ecosystems/evm/config/chain-feature-profiles';
import { loadEvmChainRegistration } from '../../src/ecosystems/evm/config/chain-registry';
import { BSC_UNIFIED_HOT_TOKENS } from '../../src/ecosystems/evm/domains/unified/chains/bsc/hot-tokens';

async function installTokenProfile(chainId: number): Promise<void> {
  const registration = await loadEvmChainRegistration(chainId);
  const tokens = await registration.loaders.tokens();
  installEvmChainProfilesForTest(registration, { tokens });
}

describe('asset manifest', () => {
  it('returns supported chain assets and fallback chain assets', () => {
    expect(getChainAsset(56).label).toBe('BSC');
    expect(getChainAsset(8453)).toEqual({ label: 'Base', src: '/assets/chains/base.webp' });
    expect(getChainAsset(1)).toEqual({ label: 'Ethereum', src: '/assets/shared/ethereum.png' });
    expect(getChainAsset(42161)).toEqual({
      label: 'Arbitrum One',
      src: '/assets/chains/arbitrum.svg',
    });
    expect(getChainAsset(860621)).toEqual({
      label: 'PGP',
      src: '/assets/chains/pga.webp',
    });
    expect(getChainAsset(196)).toEqual({
      label: 'X Layer',
      src: '/assets/chains/xlayer.webp',
    });
    expect(getChainAsset(4663)).toEqual({
      label: 'Robinhood',
      src: '/assets/chains/robinhood.webp',
    });
    expect(getChainAsset(999999).label).toBe('Unknown Chain');
  });

  it('returns chain-scoped token assets case-insensitively with fallback', async () => {
    await Promise.all([56, 8453, 1, 42161, 860621, 196, 4663].map(installTokenProfile));
    expect(getTokenAsset(56, '0x0000000000000000000000000000000000000000').label).toBe('BNB');
    expect(getTokenAsset(56, '0x55D398326F99059FF775485246999027B3197955').label).toBe('USDT');
    expect(getTokenAsset(56, '0x55D398326F99059FF775485246999027B3197955').src).toBe('/assets/shared/usdt.png');
    expect(getTokenAsset(56, '0x2170Ed0880ac9A755fd29B2688956BD959F933F8').src).toBe('/assets/shared/ethereum.png');
    expect(getTokenAsset(56, '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d').src).toBe('/assets/tokens/56/usd1.jpg');
    expect(getTokenAsset(56, '0xc9882def23bc42d53895b8361d0b1edc7570bc6a').src).toBe('/assets/tokens/56/fist.webp');
    expect(getTokenAsset(56, '0x0000000000000000000000000000000000000001', 'ABC').label).toBe('ABC');
    expect(getTokenAsset(8453, '0x0000000000000000000000000000000000000000')).toEqual({
      label: 'ETH',
      src: '/assets/shared/ethereum.png',
    });
    expect(getTokenAsset(8453, '0x4200000000000000000000000000000000000006').src).toBe('/assets/shared/ethereum.png');
    expect(getTokenAsset(8453, '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913').src).toBe('/assets/shared/usdc.webp');
    expect(getTokenAsset(8453, '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42').src).toBe('/assets/tokens/8453/eurc.png');
    expect(getTokenAsset(1, '0x0000000000000000000000000000000000000000')).toEqual({
      label: 'ETH',
      src: '/assets/shared/ethereum.png',
    });
    expect(getTokenAsset(1, '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2').src).toBe('/assets/shared/weth.png');
    expect(getTokenAsset(1, '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48').src).toBe('/assets/shared/usdc.webp');
    expect(getTokenAsset(1, '0xdAC17F958D2ee523a2206206994597C13D831ec7').src).toBe('/assets/shared/usdt.png');
    expect(getTokenAsset(1, '0x6B175474E89094C44Da98b954EedeAC495271d0F').src).toBe('/assets/shared/dai.webp');
    expect(getTokenAsset(42161, '0x0000000000000000000000000000000000000000')).toEqual({
      label: 'ETH',
      src: '/assets/shared/ethereum.png',
    });
    expect(getTokenAsset(42161, '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1').src)
      .toBe('/assets/shared/weth.png');
    expect(getTokenAsset(42161, '0xaf88d065e77c8cC2239327C5EDb3A432268e5831').src)
      .toBe('/assets/shared/usdc.webp');
    expect(getTokenAsset(42161, '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9')).toEqual({
      label: 'USD₮0',
      src: '/assets/shared/usdt0.svg',
    });
    expect(getTokenAsset(42161, '0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1').src)
      .toBe('/assets/shared/dai.webp');
    expect(getTokenAsset(860621, '0x0000000000000000000000000000000000000000')).toEqual({
      label: 'PGA',
      src: '/assets/chains/pga.webp',
    });
    expect(getTokenAsset(860621, '0x1369a5f999618607bB0bb92892Ef69e2233F88f8').src)
      .toBe('/assets/chains/pga.webp');
    expect(getTokenAsset(860621, '0x800E5c441b84a3E809E2ec922BeEE9f32f954B11').src)
      .toBe('/assets/tokens/860621/fist.webp');
    expect(getTokenAsset(860621, '0xF9BF836FEd97a9c9Bfe4D4c28316b9400C59Cc6B').src)
      .toBe('/assets/tokens/860621/btcd.webp');
    expect(getTokenAsset(196, '0x0000000000000000000000000000000000000000')).toEqual({
      label: 'OKB',
      src: '/assets/native/xlayer.png',
    });
    expect(getTokenAsset(196, '0xe538905cf8410324e03A5A23C1c177a474D59b2b').src)
      .toBe('/assets/native/xlayer.png');
    expect(getTokenAsset(196, '0x74b7F16337b8972027F6196A17a631aC6dE26d22').src)
      .toBe('/assets/shared/usdc.webp');
    expect(getTokenAsset(196, '0x5A77f1443D16ee5761d310e38b62f77f726bC71c').src)
      .toBe('/assets/shared/weth.png');
    expect(getTokenAsset(196, '0x1E4a5963aBFD975d8c9021ce480b42188849D41d')).toEqual({
      label: 'USDT',
      src: '/assets/shared/usdt.png',
    });
    expect(getTokenAsset(196, '0x779Ded0c9e1022225f8E0630b35a9b54bE713736')).toEqual({
      label: 'USD₮0',
      src: '/assets/shared/usdt0.svg',
    });
    expect(getTokenAsset(4663, '0x0000000000000000000000000000000000000000')).toEqual({
      label: 'ETH',
      src: '/assets/shared/ethereum.png',
    });
    expect(getTokenAsset(4663, '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73').src)
      .toBe('/assets/shared/ethereum.png');
    expect(getTokenAsset(4663, '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168').src)
      .toBe('/assets/tokens/4663/usdg.webp');
  });

  it('maps every BSC hot token to its permanent local avatar', async () => {
    await installTokenProfile(56);
    const expectedPaths: Record<string, string> = {
      '1Piece': '/assets/tokens/56/1piece.webp',
      FIST: '/assets/tokens/56/fist.webp',
      SPCXB: '/assets/tokens/56/spcxb.webp',
      SPYB: '/assets/tokens/56/spyb.webp',
      SKHYB: '/assets/tokens/56/skhyb.webp',
      XAUt: '/assets/tokens/56/xaut.webp',
      QQQB: '/assets/tokens/56/qqqb.webp',
      NVDAB: '/assets/tokens/56/nvdab.webp',
      AAPLB: '/assets/tokens/56/aaplb.webp',
      TSLAB: '/assets/tokens/56/tslab.webp',
      UUSD: '/assets/tokens/56/uusd.png',
      MSFTB: '/assets/tokens/56/msftb.webp',
      HOODB: '/assets/tokens/56/hoodb.webp',
      BABAB: '/assets/tokens/56/babab.webp',
      GMEB: '/assets/tokens/56/gmeb.webp',
      BTCB: '/assets/tokens/56/btcb.webp',
      DJTB: '/assets/tokens/56/djtb.webp',
      MSTRB: '/assets/tokens/56/mstrb.webp',
      GOOGLB: '/assets/tokens/56/googlb.webp',
      NFLXB: '/assets/tokens/56/nflxb.webp',
      BNCB: '/assets/tokens/56/bncb.webp',
    };

    for (const token of BSC_UNIFIED_HOT_TOKENS) {
      expect(getTokenAsset(56, token.address).src).toBe(expectedPaths[token.symbol]);
    }
  });

  it('returns wallet assets', () => {
    expect(getWalletAsset('metamask').label).toBe('MetaMask');
  });

  it('maps route labels to pool assets', () => {
    expect(getPoolAsset('PancakeSwap V3')?.label).toBe('PancakeSwap V3');
    expect(getPoolAsset('Uniswap V2')?.label).toBe('Uniswap V2');
    expect(getPoolAsset('V2')?.src).toBe('/assets/pools/pancakev2.webp');
    expect(getPoolAsset('FSTSwap')?.src).toBe('/assets/pools/fstswap.webp');
    expect(getPoolAsset('OpenFour')?.label).toBe('OpenFour');
    expect(getPoolAsset('Cubepeg')?.src).toBe('/assets/pools/cubepeg.webp');
    expect(getPoolAsset('Goplus Creator Incentives')?.src).toBe('/assets/pools/goplus-creator-incentives.webp');
    expect(getPoolAsset('Goplus SkillRoyalty')?.src).toBe('/assets/pools/goplus-skill-royalty.webp');
    expect(getPoolAsset('Likwid Dex')?.src).toBe('/assets/pools/likwid-dex.webp');
    expect(getPoolAsset('FourMeme')?.src).toBe('/assets/pools/fourmemev2.webp');
    expect(getPoolAsset('Flap')?.src).toBe('/assets/pools/flap.png');
    expect(getPoolAsset('Cheese')?.src).toBe('/assets/pools/cheesepad.webp');
    expect(getPoolAsset('PGPSwap V2')?.src).toBe('/assets/pools/pgpswap.webp');
    expect(getPoolAsset('PotatoSwap V2')?.src).toBe('/assets/pools/potatoswap.webp');
    expect(getPoolAsset('DYORSwap V2')?.src).toBe('/assets/pools/dyorswap.webp');
    expect(getPoolAsset('XLS V2')?.src).toBe('/assets/pools/xls.webp');
    expect(getPoolAsset('OKIE V2')?.src).toBe('/assets/pools/okiev2.webp');
    expect(getPoolAsset('QuickSwap Algebra V3')?.src).toBe('/assets/pools/quickswap.webp');
    expect(getPoolAsset('Unknown')).toBeUndefined();
  });
});
