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
        number: '66148468',
        hex: '0x3f15874',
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

  it('keeps Algebra outside the V2 evidence list and records only reviewed RouteFi venues', () => {
    expect(evidence.v2Dexes.some((dex) => dex.key.includes('quick'))).toBe(false);
    expect(evidence.routeFi.potatoVenueKey).toMatch(/^0x[0-9a-f]{64}$/);
    expect(evidence.routeFi.quickswapVenueKey).toMatch(/^0x[0-9a-f]{64}$/);
    expect(evidence.routeFi.algebraDirectSample).toMatchObject({
      protocolType: 6,
      tokenIn: evidence.contracts.usdc.address,
      tokenOut: evidence.contracts.weth.address,
      fee: 1836,
      poolHops: 1,
    });
    expect(evidence.routeFi.algebraDirectSample.adapterData).toMatch(
      /^0x[0-9a-f]{256}$/,
    );
  });
});
