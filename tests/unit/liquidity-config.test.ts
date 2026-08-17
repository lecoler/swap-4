import { describe, expect, it } from 'vitest';
import {
  assertLiquidityDexConfig,
  getEnabledLiquidityDexConfigs,
  getLiquidityDexConfigs,
  shouldEstimateLiquidityContractGas,
} from '../../src/ecosystems/evm/features/liquidity/config/dex-config';

const EVM_LIQUIDITY_CHAIN_IDS = [56, 8453, 1, 42161, 860621, 196, 4663] as const;
const LIQUIDITY_DEX_CONFIGS = EVM_LIQUIDITY_CHAIN_IDS.flatMap((chainId) =>
  getLiquidityDexConfigs(chainId));

describe('liquidity dex config', () => {
  it('requires contract gas estimation on every supported EVM liquidity profile', () => {
    EVM_LIQUIDITY_CHAIN_IDS.forEach((chainId) => {
      expect(shouldEstimateLiquidityContractGas(chainId), `chain ${chainId}`).toBe(true);
    });
  });

  it('keeps source metadata for every config', () => {
    expect(LIQUIDITY_DEX_CONFIGS.length).toBeGreaterThan(0);
    LIQUIDITY_DEX_CONFIGS.forEach((config) => {
      expect(config.sourceUrl).toMatch(/^https:\/\//);
      expect(config.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(() => assertLiquidityDexConfig(config)).not.toThrow();
    });
  });

  it('exposes only retained V2/V3 liquidity configs', () => {
    const bscConfigs = getLiquidityDexConfigs(56);
    expect(bscConfigs.map((config) => config.dexType)).toEqual([
      'pancake-v2',
      'pancake-v3',
      'fstswap-v2',
      'uniswap-v2',
      'uniswap-v3',
    ]);

    expect(getEnabledLiquidityDexConfigs(56).map((config) => config.dexType)).toEqual([
      'pancake-v2',
      'pancake-v3',
      'fstswap-v2',
      'uniswap-v2',
      'uniswap-v3',
    ]);
    expect(getEnabledLiquidityDexConfigs(1).map((config) => config.dexType)).toEqual([
      'uniswap-v2',
      'uniswap-v3',
    ]);
    expect(getEnabledLiquidityDexConfigs(8453).map((config) => config.dexType)).toEqual([
      'uniswap-v2',
      'uniswap-v3',
    ]);
    expect(getEnabledLiquidityDexConfigs(42161).map((config) => config.dexType)).toEqual([
      'uniswap-v2',
      'uniswap-v3',
    ]);
    expect(getEnabledLiquidityDexConfigs(860621).map((config) => config.dexType)).toEqual([
      'pgpswap-v2',
    ]);
    expect(getEnabledLiquidityDexConfigs(196).map((config) => config.dexType)).toEqual([
      'uniswap-v2',
      'uniswap-v3',
      'potatoswap-v2',
      'dyorswap-v2',
      'xls-v2',
      'okie-v2',
    ]);
  });

  it('exposes the verified V2 integrations and official Uniswap V3 on X Layer', () => {
    const configs = getLiquidityDexConfigs(196);

    expect(configs).toHaveLength(6);
    expect(configs).toEqual([
      expect.objectContaining({ chainId: 196, dexType: 'uniswap-v2', enabled: true, swapFeeBps: 30 }),
      expect.objectContaining({
        chainId: 196,
        dexType: 'uniswap-v3',
        enabled: true,
        factory: '0x4B2ab38DBF28D31D467aA8993f6c2585981D6804',
        positionManager: '0x315e413A11AB0df498eF83873012430ca36638Ae',
        wrappedNative: '0xe538905cf8410324e03A5A23C1c177a474D59b2b',
        feeTiers: [
          { fee: 100, label: '0.01%', tickSpacing: 1 },
          { fee: 500, label: '0.05%', tickSpacing: 10 },
          { fee: 3000, label: '0.3%', tickSpacing: 60 },
          { fee: 10000, label: '1%', tickSpacing: 200 },
        ],
      }),
      expect.objectContaining({ chainId: 196, dexType: 'potatoswap-v2', enabled: true, swapFeeBps: 25 }),
      expect.objectContaining({ chainId: 196, dexType: 'dyorswap-v2', enabled: true, swapFeeBps: 30 }),
      expect.objectContaining({ chainId: 196, dexType: 'xls-v2', enabled: true, swapFeeBps: 25 }),
      expect.objectContaining({ chainId: 196, dexType: 'okie-v2', enabled: true, swapFeeBps: 25 }),
    ]);
    expect(configs.some((config) => config.dexType.includes('algebra'))).toBe(false);
  });

  it('exposes only verified PGPSwap V2 on PGP', () => {
    expect(getLiquidityDexConfigs(860621)).toEqual([
      expect.objectContaining({
        chainId: 860621,
        dexType: 'pgpswap-v2',
        enabled: true,
        factory: '0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681',
        router: '0x3F67bDFB5003723e70bf18C7F6239814a2437bA8',
        wrappedNative: '0x1369a5f999618607bB0bb92892Ef69e2233F88f8',
        swapFeeBps: 30,
      }),
    ]);
  });

  it('exposes only official Uniswap V2/V3 deployments on Base', () => {
    const [uniswapV2, uniswapV3] = getLiquidityDexConfigs(8453);

    expect(uniswapV2).toMatchObject({
      dexType: 'uniswap-v2',
      enabled: true,
      factory: '0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6',
      router: '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24',
      wrappedNative: '0x4200000000000000000000000000000000000006',
    });
    expect(uniswapV3).toMatchObject({
      dexType: 'uniswap-v3',
      enabled: true,
      factory: '0x33128a8fC17869897dcE68Ed026d694621f6FDfD',
      positionManager: '0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1',
      wrappedNative: '0x4200000000000000000000000000000000000006',
      feeTiers: [
        { fee: 3000, label: '0.3%', tickSpacing: 60 },
        { fee: 500, label: '0.05%', tickSpacing: 10 },
        { fee: 100, label: '0.01%', tickSpacing: 1 },
        { fee: 10000, label: '1%', tickSpacing: 200 },
      ],
    });
  });

  it('exposes only official Uniswap V2/V3 deployments on Ethereum', () => {
    const [uniswapV2, uniswapV3] = getLiquidityDexConfigs(1);

    expect(uniswapV2).toMatchObject({
      dexType: 'uniswap-v2',
      enabled: true,
      factory: '0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f',
      router: '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D',
      wrappedNative: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    });
    expect(uniswapV3).toMatchObject({
      dexType: 'uniswap-v3',
      enabled: true,
      factory: '0x1F98431c8aD98523631AE4a59f267346ea31F984',
      positionManager: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88',
      wrappedNative: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    });
  });

  it('exposes only official Uniswap V2/V3 deployments on Arbitrum', () => {
    const [uniswapV2, uniswapV3] = getLiquidityDexConfigs(42161);

    expect(uniswapV2).toMatchObject({
      dexType: 'uniswap-v2',
      enabled: true,
      factory: '0xf1D7CC64Fb4452F05c498126312eBE29f30Fbcf9',
      router: '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24',
      wrappedNative: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
    });
    expect(uniswapV3).toMatchObject({
      dexType: 'uniswap-v3',
      enabled: true,
      factory: '0x1F98431c8aD98523631AE4a59f267346ea31F984',
      positionManager: '0xC36442b4a4522E871399CD717aBDD847Ab11FE88',
      wrappedNative: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
      feeTiers: [
        { fee: 3000, label: '0.3%', tickSpacing: 60 },
        { fee: 500, label: '0.05%', tickSpacing: 10 },
        { fee: 100, label: '0.01%', tickSpacing: 1 },
        { fee: 10000, label: '1%', tickSpacing: 200 },
      ],
    });
  });

  it('exposes official Uniswap V2/V3 deployments on BNB Chain', () => {
    const bscUniswapV2 = getLiquidityDexConfigs(56).find((config) => config.dexType === 'uniswap-v2');
    const bscUniswapV3 = getLiquidityDexConfigs(56).find((config) => config.dexType === 'uniswap-v3');

    expect(bscUniswapV2).toMatchObject({
      enabled: true,
      factory: '0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6',
      router: '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24',
      wrappedNative: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    });
    expect(bscUniswapV3).toMatchObject({
      enabled: true,
      factory: '0xdB1d10011AD0Ff90774D0C6Bb92e5C5c8b4461F7',
      positionManager: '0x7b8A01B39D58278b5DE7e48c8449c9f4F5170613',
      wrappedNative: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    });
    expect(bscUniswapV3?.feeTiers?.some((tier) => tier.fee === 3000 && tier.tickSpacing === 60)).toBe(true);
  });

  it('enables the onchain-verified fee-on-transfer-safe native removal on every V2 router', () => {
    const v2Configs = LIQUIDITY_DEX_CONFIGS.filter((config) => config.dexType.endsWith('-v2'));

    expect(v2Configs.map((config) => `${config.chainId}:${config.dexType}`)).toEqual([
      '56:pancake-v2',
      '56:fstswap-v2',
      '56:uniswap-v2',
      '8453:uniswap-v2',
      '1:uniswap-v2',
      '42161:uniswap-v2',
      '860621:pgpswap-v2',
      '196:uniswap-v2',
      '196:potatoswap-v2',
      '196:dyorswap-v2',
      '196:xls-v2',
      '196:okie-v2',
      '4663:uniswap-v2',
    ]);
    expect(v2Configs.every((config) => config.supportsFeeOnTransferNativeRemoval === true)).toBe(true);
  });

  it('exposes FSTSwap V2 deployment on BNB Chain', () => {
    const fstswapV2 = getLiquidityDexConfigs(56).find((config) => config.dexType === 'fstswap-v2');

    expect(fstswapV2).toMatchObject({
      enabled: true,
      label: 'FST',
      factory: '0x9A272d734c5a0d7d84E0a892e891a553e8066dce',
      router: '0x1B6C9c20693afDE803B27F8782156c0f892ABC2d',
      wrappedNative: '0x0efb5FD2402A0967B92551d6AF54De148504A115',
    });
  });

  it('does not retain V4 or Pancake Infinity liquidity configs', () => {
    expect(LIQUIDITY_DEX_CONFIGS.some((config) => config.dexType.endsWith('-v4'))).toBe(false);
    expect(LIQUIDITY_DEX_CONFIGS.some((config) => config.label.includes('Infinity'))).toBe(false);
  });
});
