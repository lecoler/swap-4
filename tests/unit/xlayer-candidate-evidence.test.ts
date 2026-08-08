import { getAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import evidence from '../../scripts/fixtures/xlayer-mainnet-evidence.json';

describe('X Layer candidate evidence fixture', () => {
  it('freezes Chain ID and an immutable evidence block', () => {
    expect(evidence).toMatchObject({
      schemaVersion: 1,
      chainId: 196,
      chainIdHex: '0xc4',
      fixedBlock: {
        number: '67430000',
        hex: '0x404e670',
      },
    });
    expect(evidence.fixedBlock.hash).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it('keeps every contract address complete and checksummed', () => {
    for (const contract of Object.values(evidence.contracts)) {
      expect(contract.address).toHaveLength(42);
      expect(getAddress(contract.address)).toBe(contract.address);
      expect(contract.runtimeBytes).toBeGreaterThan(0);
      expect(contract.runtimeHash).toMatch(/^0x[0-9a-f]{64}$/);
    }
    expect(evidence.tokens).toMatchObject({
      usdt: { name: 'Tether USD', symbol: 'USDT', decimals: 6 },
      usdt0: { name: 'USD₮0', symbol: 'USD₮0', decimals: 6 },
    });
    expect(evidence.contracts.usdt0.proxy).toMatchObject({
      kind: 'eip1967',
      implementationRuntimeBytes: 17861,
    });
    expect(getAddress(evidence.contracts.usdt0.proxy.implementationAddress)).toBe(
      evidence.contracts.usdt0.proxy.implementationAddress,
    );
    expect(getAddress(evidence.contracts.usdt0.proxy.adminAddress)).toBe(
      evidence.contracts.usdt0.proxy.adminAddress,
    );
    expect(evidence.contracts.usdt0.proxy.implementationRuntimeHash).toMatch(
      /^0x[0-9a-f]{64}$/,
    );
  });

  it('freezes five Router02-compatible V2 venues and their onchain fee math', () => {
    expect(evidence.v2Dexes.map((dex) => [dex.key, dex.swapFeeBps])).toEqual([
      ['uniswap-v2', 30],
      ['potatoswap-v2', 25],
      ['dyorswap-v2', 30],
      ['xls-v2', 25],
      ['okie-v2', 25],
    ]);
    for (const dex of evidence.v2Dexes) {
      expect(getAddress(dex.pair)).toBe(dex.pair);
      expect(getAddress(dex.pairToken0)).toBe(dex.pairToken0);
      expect(getAddress(dex.pairToken1)).toBe(dex.pairToken1);
      expect(dex.sourceUrl).toMatch(/^https:\/\/www\.oklink\.com\/x-layer\/evm\/address\//);
    }
  });

  it('freezes the official Uniswap V3 deployment and active fee tiers', () => {
    expect(evidence.sources.uniswapV3).toBe(
      'https://developers.uniswap.org/docs/protocols/v3/deployments/v3-xlayer-deployments',
    );
    expect(evidence.uniswapV3).toMatchObject({
      factoryContract: 'uniswapV3Factory',
      routerContract: 'uniswapV3Router',
      quoterContract: 'uniswapV3Quoter',
      positionManagerContract: 'uniswapV3PositionManager',
      wrappedNativeContract: 'wokb',
      feeTiers: [
        { fee: 100, label: '0.01%', tickSpacing: 1 },
        { fee: 500, label: '0.05%', tickSpacing: 10 },
        { fee: 3000, label: '0.3%', tickSpacing: 60 },
        { fee: 10000, label: '1%', tickSpacing: 200 },
      ],
      poolSample: {
        poolContract: 'uniswapV3Pool',
        token0Contract: 'usdt0',
        token1Contract: 'wokb',
        fee: 500,
        tickSpacing: 10,
      },
    });
    expect(evidence.contracts.uniswapV3PositionManager.address).toBe(
      '0x315e413A11AB0df498eF83873012430ca36638Ae',
    );
  });

  it('keeps concentrated-liquidity venues outside V2 and records reviewed RouteFi routes', () => {
    expect(evidence.v2Dexes.some((dex) => dex.key.includes('quick'))).toBe(false);
    expect(evidence.routeFi.potatoVenueKey).toMatch(/^0x[0-9a-f]{64}$/);
    expect(evidence.routeFi.quickswapVenueKey).toMatch(/^0x[0-9a-f]{64}$/);
    expect(evidence.routeFi.uniswapV3VenueKey).toMatch(/^0x[0-9a-f]{64}$/);
    expect(evidence.routeFi.algebraDirectSample).toMatchObject({
      protocolType: 6,
      tokenIn: evidence.contracts.usdc.address,
      tokenOut: evidence.contracts.weth.address,
      fee: 1899,
      poolHops: 1,
    });
    expect(evidence.routeFi.algebraDirectSample.adapterData).toMatch(
      /^0x[0-9a-f]{256}$/,
    );
    expect(evidence.routeFi.uniswapV3DirectSample).toMatchObject({
      protocolType: 1,
      adapter: evidence.contracts.uniswapV3Adapter.address,
      tokenIn: evidence.contracts.usdt0.address,
      tokenOut: evidence.contracts.wokb.address,
      pool: evidence.contracts.uniswapV3Pool.address,
      fee: 500,
      poolHops: 1,
    });
    expect(evidence.routeFi.uniswapV3DirectSample.adapterData).toMatch(
      /^0x[0-9a-f]{256}$/,
    );
  });
});
