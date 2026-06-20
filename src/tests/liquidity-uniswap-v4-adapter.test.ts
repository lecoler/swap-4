import { decodeFunctionData } from 'viem';
import { describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../config/chains';
import { UniswapV4Adapter } from '../liquidity/adapters/v4/uniswap-v4-adapter';
import { decodeUniswapV4PlannerPayload } from '../liquidity/adapters/v4/uniswap-v4-position-planner';
import { uniswapV4PositionManagerAbi } from '../liquidity/adapters/v4/v4-abis';
import { getLiquidityDexConfig } from '../liquidity/config/dex-config';
import { getUniswapV4PoolId } from '../liquidity/math/pool-key';
import { Q96 } from '../liquidity/math/ticks';
import type { Token } from '../routefi/types';

const eth: Token = { chainId: 1, address: ZERO_ADDRESS, symbol: 'ETH', decimals: 18 };
const usdc: Token = {
  chainId: 1,
  address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  symbol: 'USDC',
  decimals: 6,
};
const owner = '0x1111111111111111111111111111111111111111' as const;

const uniswapPoolKey = {
  currency0: ZERO_ADDRESS,
  currency1: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as const,
  fee: 500,
  tickSpacing: 10,
  hooks: ZERO_ADDRESS,
};

function createAdapter(readContract: ReturnType<typeof vi.fn>, multicall?: ReturnType<typeof vi.fn>) {
  const config = getLiquidityDexConfig(1, 'uniswap-v4');
  if (!config) throw new Error('missing config');
  return new UniswapV4Adapter({
    config,
    client: { readContract: readContract as never, multicall: multicall as never },
    now: () => 1_000_000,
  });
}

describe('UniswapV4Adapter', () => {
  it('queries a pool by official StateView and Uniswap V4 PoolId', async () => {
    const config = getLiquidityDexConfig(1, 'uniswap-v4');
    const poolId = getUniswapV4PoolId({
      currencyA: ZERO_ADDRESS,
      currencyB: usdc.address,
      fee: 500,
      tickSpacing: 10,
    });
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'getSlot0') return [Q96, 0, 0, 500] as const;
      if (functionName === 'getLiquidity') return 999n;
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract);

    const result = await adapter.getPool({
      chainId: 1,
      dexType: 'uniswap-v4',
      tokenA: eth,
      tokenB: usdc,
      fee: 500,
    });

    expect(readContract).toHaveBeenCalledWith(
      expect.objectContaining({
        address: config!.stateView,
        functionName: 'getSlot0',
        args: [poolId],
      }),
    );
    expect(result).toMatchObject({
      status: 'exists',
      poolId,
      token0: ZERO_ADDRESS,
      token1: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
      totalSupply: '999',
      sqrtPriceX96: Q96.toString(),
      currentTick: 0,
    });
  });

  it('returns missing when StateView reverts or pool is not initialized', async () => {
    const adapter = createAdapter(vi.fn(async () => {
      throw new Error('Pool not initialized');
    }));

    await expect(
      adapter.getPool({
        chainId: 1,
        dexType: 'uniswap-v4',
        tokenA: eth,
        tokenB: usdc,
        fee: 500,
      }),
    ).resolves.toMatchObject({ status: 'missing' });
  });

  it('builds an official Uniswap V4 initializePool transaction', async () => {
    const adapter = createAdapter(vi.fn());
    const config = getLiquidityDexConfig(1, 'uniswap-v4')!;

    const tx = await adapter.buildInitializePoolTx!({
      chainId: 1,
      dexType: 'uniswap-v4',
      tokenA: eth,
      tokenB: usdc,
      fee: 500,
      account: owner,
      initialSqrtPriceX96: Q96.toString(),
    });
    const decoded = decodeFunctionData({
      abi: uniswapV4PositionManagerAbi,
      data: tx.data,
    });

    expect(tx.to).toBe(config.positionManager);
    expect(tx.value).toBe(0n);
    expect(decoded.functionName).toBe('initializePool');
    expect(decoded.args[1]).toBe(Q96);
    expect(decoded.args[0]).toMatchObject({
      currency0: ZERO_ADDRESS,
      currency1: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
      fee: 500,
      tickSpacing: 10,
      hooks: ZERO_ADDRESS,
    });
  });

  it('builds a Uniswap V4 mint-position modifyLiquidities transaction', async () => {
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'getSlot0') return [Q96, 0, 0, 500] as const;
      if (functionName === 'getLiquidity') return 999n;
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract);
    const config = getLiquidityDexConfig(1, 'uniswap-v4')!;

    const tx = await adapter.buildAddLiquidityTx({
      chainId: 1,
      dexType: 'uniswap-v4',
      tokenA: eth,
      tokenB: usdc,
      fee: 500,
      account: owner,
      amountA: '1',
      amountB: '3000',
      slippageBps: 50,
    });
    const decoded = decodeFunctionData({
      abi: uniswapV4PositionManagerAbi,
      data: tx.data,
    });
    const [actions, params] = decodeUniswapV4PlannerPayload(decoded.args[0] as `0x${string}`);

    expect(tx.to).toBe(config.positionManager);
    expect(tx.value).toBe(1_000_000_000_000_000_000n);
    expect(decoded.functionName).toBe('modifyLiquidities');
    expect(decoded.args[1]).toBe(2_200n);
    expect(actions).toBe('0x021212');
    expect(params).toHaveLength(3);
  });

  it('reads a manual Uniswap V4 position id and matches it against the selected pool', async () => {
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'ownerOf') return owner;
      if (functionName === 'getPoolAndPositionInfo') return [uniswapPoolKey, 0n] as const;
      if (functionName === 'getPositionLiquidity') return 1000n;
      if (functionName === 'getSlot0') return [Q96, 0, 0, 500] as const;
      if (functionName === 'getLiquidity') return 10000n;
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract);

    await expect(
      adapter.getUserPosition({
        chainId: 1,
        dexType: 'uniswap-v4',
        tokenA: eth,
        tokenB: usdc,
        fee: 500,
        account: owner,
        positionId: '77',
      }),
    ).resolves.toMatchObject({
      hasPosition: true,
      positionIds: ['77'],
      lpBalance: '1000',
      shareBps: 1000,
    });
  });

  it('auto discovers Uniswap V4 positions by scanning owner NFTs', async () => {
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'nextTokenId') return 3n;
      if (functionName === 'ownerOf') return owner;
      if (functionName === 'getPoolAndPositionInfo') return [uniswapPoolKey, 0n] as const;
      if (functionName === 'getPositionLiquidity') return 1000n;
      if (functionName === 'getSlot0') return [Q96, 0, 0, 500] as const;
      if (functionName === 'getLiquidity') return 10000n;
      throw new Error(`unexpected read ${functionName}`);
    });
    const multicall = vi.fn(async () => [
      { result: owner },
      { result: '0x2222222222222222222222222222222222222222' },
    ]);
    const adapter = createAdapter(readContract, multicall);

    await expect(
      adapter.getUserPosition({
        chainId: 1,
        dexType: 'uniswap-v4',
        tokenA: eth,
        tokenB: usdc,
        fee: 500,
        account: owner,
      }),
    ).resolves.toMatchObject({
      hasPosition: true,
      positionIds: ['1'],
      lpBalance: '1000',
      shareBps: 1000,
    });
    expect(multicall).toHaveBeenCalledWith(expect.objectContaining({ allowFailure: true }));
  });

  it('builds Uniswap V4 decrease-liquidity and collect-fees payloads', async () => {
    const adapter = createAdapter(vi.fn());

    const removeTx = await adapter.buildRemoveLiquidityTx({
      chainId: 1,
      dexType: 'uniswap-v4',
      tokenA: eth,
      tokenB: usdc,
      fee: 500,
      account: owner,
      positionId: '77',
      liquidityRaw: '1000',
      percentBps: 5000,
      slippageBps: 50,
    });
    const removeDecoded = decodeFunctionData({ abi: uniswapV4PositionManagerAbi, data: removeTx.data });
    const [removeActions, removeParams] = decodeUniswapV4PlannerPayload(removeDecoded.args[0] as `0x${string}`);

    const collectTx = await adapter.buildCollectFeesTx!({
      chainId: 1,
      dexType: 'uniswap-v4',
      tokenA: eth,
      tokenB: usdc,
      fee: 500,
      account: owner,
      positionId: '77',
    });
    const collectDecoded = decodeFunctionData({ abi: uniswapV4PositionManagerAbi, data: collectTx.data });
    const [collectActions, collectParams] = decodeUniswapV4PlannerPayload(collectDecoded.args[0] as `0x${string}`);

    expect(removeActions).toBe('0x0111');
    expect(removeParams).toHaveLength(2);
    expect(collectActions).toBe('0x0011');
    expect(collectParams).toHaveLength(2);
  });

  it('only builds a Uniswap V4 burn-position payload for empty positions', async () => {
    const readContract = vi.fn(async () => 0n);
    const adapter = createAdapter(readContract);

    const tx = await adapter.buildBurnPositionTx!({
      chainId: 1,
      dexType: 'uniswap-v4',
      tokenA: eth,
      tokenB: usdc,
      fee: 500,
      account: owner,
      positionId: '77',
    });
    const decoded = decodeFunctionData({ abi: uniswapV4PositionManagerAbi, data: tx.data });
    const [actions] = decodeUniswapV4PlannerPayload(decoded.args[0] as `0x${string}`);

    expect(actions).toBe('0x0311');

    const nonEmptyAdapter = createAdapter(vi.fn(async () => 1n));
    await expect(
      nonEmptyAdapter.buildBurnPositionTx!({
        chainId: 1,
        dexType: 'uniswap-v4',
        tokenA: eth,
        tokenB: usdc,
        fee: 500,
        account: owner,
        positionId: '77',
      }),
    ).rejects.toThrow('position must be empty before burn');
  });

  it('rejects add liquidity when the Uniswap V4 pool is not initialized', async () => {
    const adapter = createAdapter(vi.fn(async () => {
      throw new Error('Pool not initialized');
    }));

    await expect(
      adapter.buildAddLiquidityTx({
        chainId: 1,
        dexType: 'uniswap-v4',
        tokenA: eth,
        tokenB: usdc,
        fee: 500,
        account: '0x1111111111111111111111111111111111111111',
        amountA: '1',
        amountB: '3000',
        slippageBps: 50,
      }),
    ).rejects.toThrow('pool must be initialized before adding liquidity');
  });
});
