import { decodeFunctionData } from 'viem';
import { describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/config/chains';
import { getLiquidityDexConfig } from '../../src/features/liquidity/config/dex-config';
import { V2LiquidityAdapter } from '../../src/features/liquidity/adapters/v2/v2-adapter-base';
import { v2RouterAbi } from '../../src/features/liquidity/adapters/v2/v2-abis';
import type { Token } from '../../src/domains/routefi/types';

const account = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const pair = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};
const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };

function createAdapter(readContract: ReturnType<typeof vi.fn>) {
  const config = getLiquidityDexConfig(56, 'pancake-v2');
  if (!config) throw new Error('missing config');
  return new V2LiquidityAdapter({
    config,
    client: { readContract: readContract as never },
    now: () => 1_700_000_000_000,
  });
}

function createReadContractMock(overrides: Record<string, unknown> = {}) {
  return vi.fn(async ({ functionName }: { functionName: string }) => {
    if (functionName in overrides) return overrides[functionName];
    if (functionName === 'getPair') return pair;
    if (functionName === 'token0') return '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';
    if (functionName === 'token1') return usdt.address;
    if (functionName === 'getReserves') return [1000n, 2000n, 0];
    if (functionName === 'totalSupply') return 100n;
    if (functionName === 'balanceOf') return 10n;
    throw new Error(`unexpected read ${functionName}`);
  });
}

describe('V2LiquidityAdapter', () => {
  it('returns missing when factory has no pair', async () => {
    const readContract = createReadContractMock({ getPair: ZERO_ADDRESS });
    const adapter = createAdapter(readContract);

    await expect(adapter.getPool({ chainId: 56, dexType: 'pancake-v2', tokenA: bnb, tokenB: usdt })).resolves.toEqual({
      status: 'missing',
    });
  });

  it('reads LP balance and calculates withdrawable share', async () => {
    const adapter = createAdapter(createReadContractMock());

    const position = await adapter.getUserPosition({
      chainId: 56,
      dexType: 'pancake-v2',
      tokenA: bnb,
      tokenB: usdt,
      account,
    });

    expect(position).toMatchObject({
      hasPosition: true,
      pairAddress: pair,
      lpBalance: '10',
      totalSupply: '100',
      shareBps: 1000,
      withdrawable0: '100',
      withdrawable1: '200',
    });
  });

  it('builds official router addLiquidityETH tx when native token is selected', async () => {
    const adapter = createAdapter(createReadContractMock());

    const tx = await adapter.buildAddLiquidityTx({
      chainId: 56,
      dexType: 'pancake-v2',
      tokenA: bnb,
      tokenB: usdt,
      account,
      amountA: '1',
      amountB: '300',
      slippageBps: 100,
    });
    const decoded = decodeFunctionData({ abi: v2RouterAbi, data: tx.data });

    expect(tx.to).toBe(getLiquidityDexConfig(56, 'pancake-v2')?.router);
    expect(tx.value).toBe(1000000000000000000n);
    expect(decoded.functionName).toBe('addLiquidityETH');
    expect(String(decoded.args?.[0]).toLowerCase()).toBe(usdt.address);
  });

  it('builds official router removeLiquidityETH tx with selected share', async () => {
    const adapter = createAdapter(createReadContractMock());

    const tx = await adapter.buildRemoveLiquidityTx({
      chainId: 56,
      dexType: 'pancake-v2',
      tokenA: bnb,
      tokenB: usdt,
      account,
      percentBps: 5000,
      slippageBps: 100,
    });
    const decoded = decodeFunctionData({ abi: v2RouterAbi, data: tx.data });

    expect(decoded.functionName).toBe('removeLiquidityETH');
    expect(String(decoded.args?.[0]).toLowerCase()).toBe(usdt.address);
    expect(decoded.args?.[1]).toBe(5n);
    expect(decoded.args?.[2]).toBe(99n);
    expect(decoded.args?.[3]).toBe(49n);
  });
});
