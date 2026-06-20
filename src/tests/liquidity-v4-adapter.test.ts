import { decodeFunctionData } from 'viem';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../config/chains';
import { PancakeInfinityAdapter } from '../liquidity/adapters/v4/pancake-infinity-adapter';
import { getPancakeBinTokenId } from '../liquidity/adapters/v4/pancake-bin-position-api';
import { infinityBinPositionManagerAbi, infinityClPoolManagerAbi, infinityPositionManagerAbi } from '../liquidity/adapters/v4/v4-abis';
import { decodeInfinityPlannerPayload } from '../liquidity/adapters/v4/v4-position-planner';
import { getLiquidityDexConfig } from '../liquidity/config/dex-config';
import { encodeV4PoolKey, getPancakeInfinityPoolId } from '../liquidity/math/pool-key';
import { getSqrtRatioAtTick } from '../liquidity/math/ticks';
import type { Token } from '../routefi/types';

const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};

function createAdapter(readContract: ReturnType<typeof vi.fn>, now = () => Date.now(), multicall?: ReturnType<typeof vi.fn>) {
  const config = getLiquidityDexConfig(56, 'pancake-v4');
  if (!config) throw new Error('missing config');
  return new PancakeInfinityAdapter({
    config,
    client: { readContract: readContract as never, multicall: multicall as never },
    now,
  });
}

describe('PancakeInfinityAdapter', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('queries a CL pool by official CLPoolManager and Pancake Infinity PoolId', async () => {
    const config = getLiquidityDexConfig(56, 'pancake-v4');
    const poolId = getPancakeInfinityPoolId({
      currencyA: ZERO_ADDRESS,
      currencyB: usdt.address,
      poolManager: config!.pancakeInfinity!.clPoolManager,
      fee: 335,
      parameters: { kind: 'CL', tickSpacing: 10 },
    });
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'getSlot0') return [1n, 0, 0, 335] as const;
      if (functionName === 'getLiquidity') return 12345n;
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract);

    const result = await adapter.getPool({
      chainId: 56,
      dexType: 'pancake-v4',
      tokenA: bnb,
      tokenB: usdt,
      fee: 335,
    });

    expect(readContract).toHaveBeenCalledWith(
      expect.objectContaining({
        address: config!.pancakeInfinity!.clPoolManager,
        functionName: 'getSlot0',
        args: [poolId],
      }),
    );
    expect(result).toMatchObject({
      status: 'exists',
      poolId,
      token0: ZERO_ADDRESS,
      token1: '0x55d398326f99059fF775485246999027B3197955',
      totalSupply: '12345',
      sqrtPriceX96: '1',
      currentTick: 0,
    });
  });

  it('returns missing when the Infinity pool is not initialized', async () => {
    const adapter = createAdapter(vi.fn(async () => {
      throw new Error('Pool not initialized');
    }));

    await expect(
      adapter.getPool({
        chainId: 56,
        dexType: 'pancake-v4',
        tokenA: bnb,
        tokenB: usdt,
        fee: 335,
      }),
    ).resolves.toMatchObject({ status: 'missing' });
  });

  it('queries a Bin pool by official BinPoolManager and active bin reserves', async () => {
    const config = getLiquidityDexConfig(56, 'pancake-v4');
    const poolId = getPancakeInfinityPoolId({
      currencyA: ZERO_ADDRESS,
      currencyB: usdt.address,
      poolManager: config!.pancakeInfinity!.binPoolManager,
      fee: 335,
      parameters: { kind: 'Bin', binStep: 10 },
    });
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'getSlot0') return [8388608, 0, 335] as const;
      if (functionName === 'getBin') return [100n, 200n] as const;
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract);

    const result = await adapter.getPool({
      chainId: 56,
      dexType: 'pancake-v4',
      tokenA: bnb,
      tokenB: usdt,
      fee: 335,
      poolKind: 'Bin',
    });

    expect(readContract).toHaveBeenCalledWith(
      expect.objectContaining({
        address: config!.pancakeInfinity!.binPoolManager,
        functionName: 'getBin',
        args: [poolId, 8388608],
      }),
    );
    expect(result).toMatchObject({
      status: 'exists',
      poolId,
      reserve0: '100',
      reserve1: '200',
      activeId: 8388608,
    });
  });

  it('reads Bin positions by explicit token ids and balanceOfBatch', async () => {
    const account = '0x1111111111111111111111111111111111111111';
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'positions') return [ZERO_ADDRESS, usdt.address, 335, 8388608] as const;
      if (functionName === 'balanceOfBatch') return [1000n, 3000n] as const;
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract);

    const position = await adapter.getUserPosition({
      chainId: 56,
      dexType: 'pancake-v4',
      tokenA: bnb,
      tokenB: usdt,
      fee: 335,
      poolKind: 'Bin',
      account,
      binIds: ['8388607', '8388608'],
    });

    expect(readContract).toHaveBeenCalledWith(
      expect.objectContaining({
        functionName: 'balanceOfBatch',
        args: [[account, account], [8_388_607n, 8_388_608n]],
      }),
    );
    expect(position).toMatchObject({
      hasPosition: true,
      positionIds: ['8388607', '8388608'],
      lpBalance: '4000',
      binIds: ['8388607', '8388608'],
      binAmounts: ['1000', '3000'],
    });
  });

  it('reads a CL position by manual NFT position id', async () => {
    const config = getLiquidityDexConfig(56, 'pancake-v4');
    const account = '0x1111111111111111111111111111111111111111';
    const poolKey = encodeV4PoolKey({
      currencyA: ZERO_ADDRESS,
      currencyB: usdt.address,
      poolManager: config!.pancakeInfinity!.clPoolManager,
      fee: 335,
      parameters: { kind: 'CL', tickSpacing: 10 },
    });
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'ownerOf') return account;
      if (functionName === 'positions') return [poolKey, -100, 100, 4321n, 0n, 0n, ZERO_ADDRESS] as const;
      if (functionName === 'getSlot0') return [1n, 0, 0, 335] as const;
      if (functionName === 'getLiquidity') return 10000n;
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract);

    const position = await adapter.getUserPosition({
      chainId: 56,
      dexType: 'pancake-v4',
      tokenA: bnb,
      tokenB: usdt,
      fee: 335,
      poolKind: 'CL',
      account,
      positionId: '123',
    });

    expect(readContract).toHaveBeenCalledWith(
      expect.objectContaining({
        address: config!.pancakeInfinity!.clPositionManager,
        functionName: 'positions',
        args: [123n],
      }),
    );
    expect(position).toMatchObject({
      hasPosition: true,
      positionIds: ['123'],
      lpBalance: '4321',
      token0: ZERO_ADDRESS,
      token1: '0x55d398326f99059fF775485246999027B3197955',
      totalSupply: '10000',
      shareBps: 4321,
    });
  });

  it('auto discovers CL positions by scanning owner NFTs', async () => {
    const config = getLiquidityDexConfig(56, 'pancake-v4');
    const account = '0x1111111111111111111111111111111111111111';
    const poolKey = encodeV4PoolKey({
      currencyA: ZERO_ADDRESS,
      currencyB: usdt.address,
      poolManager: config!.pancakeInfinity!.clPoolManager,
      fee: 335,
      parameters: { kind: 'CL', tickSpacing: 10 },
    });
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'nextTokenId') return 3n;
      if (functionName === 'ownerOf') return account;
      if (functionName === 'positions') return [poolKey, -100, 100, 4321n, 0n, 0n, ZERO_ADDRESS] as const;
      if (functionName === 'getSlot0') return [1n, 0, 0, 335] as const;
      if (functionName === 'getLiquidity') return 10000n;
      throw new Error(`unexpected read ${functionName}`);
    });
    const multicall = vi.fn(async () => [
      { result: account },
      { result: '0x2222222222222222222222222222222222222222' },
    ]);
    const adapter = createAdapter(readContract, () => Date.now(), multicall);

    const position = await adapter.getUserPosition({
      chainId: 56,
      dexType: 'pancake-v4',
      tokenA: bnb,
      tokenB: usdt,
      fee: 335,
      poolKind: 'CL',
      account,
    });

    expect(multicall).toHaveBeenCalledWith(expect.objectContaining({ allowFailure: true }));
    expect(position).toMatchObject({
      hasPosition: true,
      positionIds: ['1'],
      lpBalance: '4321',
    });
  });

  it('auto discovers Bin positions from Pancake explorer and validates balances on chain', async () => {
    const config = getLiquidityDexConfig(56, 'pancake-v4');
    const account = '0x1111111111111111111111111111111111111111';
    const poolId = getPancakeInfinityPoolId({
      currencyA: ZERO_ADDRESS,
      currencyB: usdt.address,
      poolManager: config!.pancakeInfinity!.binPoolManager,
      fee: 335,
      parameters: { kind: 'Bin', binStep: 10 },
    });
    const expectedTokenId = getPancakeBinTokenId(poolId, 8_388_608);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({
        rows: [{ poolId, reserveOfBins: [{ binId: 8_388_608, userSharesOfBin: '42' }] }],
        pageInfo: { hasNextPage: false, endCursor: null },
      }))),
    );
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'positions') return [ZERO_ADDRESS, usdt.address, 335, 8_388_608] as const;
      if (functionName === 'balanceOfBatch') return [42n] as const;
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract);

    const position = await adapter.getUserPosition({
      chainId: 56,
      dexType: 'pancake-v4',
      tokenA: bnb,
      tokenB: usdt,
      fee: 335,
      poolKind: 'Bin',
      account,
    });

    expect(position).toMatchObject({
      hasPosition: true,
      positionIds: [expectedTokenId],
      binIds: [expectedTokenId],
      binAmounts: ['42'],
      lpBalance: '42',
    });
  });

  it('builds a CL initialize-pool tx through official CLPoolManager', async () => {
    const config = getLiquidityDexConfig(56, 'pancake-v4');
    const adapter = createAdapter(vi.fn());

    const tx = await adapter.buildInitializePoolTx({
      chainId: 56,
      dexType: 'pancake-v4',
      tokenA: bnb,
      tokenB: usdt,
      fee: 335,
      poolKind: 'CL',
      account: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      initialSqrtPriceX96: getSqrtRatioAtTick(0).toString(),
    });
    const decoded = decodeFunctionData({ abi: infinityClPoolManagerAbi, data: tx.data });

    expect(tx.to).toBe(config!.pancakeInfinity!.clPoolManager);
    expect(decoded.functionName).toBe('initialize');
    expect(decoded.args[1]).toBe(getSqrtRatioAtTick(0));
  });

  it('builds a Bin initialize-pool tx through official BinFungiblePositionManager', async () => {
    const config = getLiquidityDexConfig(56, 'pancake-v4');
    const adapter = createAdapter(vi.fn());

    const tx = await adapter.buildInitializePoolTx({
      chainId: 56,
      dexType: 'pancake-v4',
      tokenA: bnb,
      tokenB: usdt,
      fee: 335,
      poolKind: 'Bin',
      account: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      activeId: 8388608,
    });
    const decoded = decodeFunctionData({ abi: infinityBinPositionManagerAbi, data: tx.data });

    expect(tx.to).toBe(config!.pancakeInfinity!.binPositionManager);
    expect(decoded).toMatchObject({
      functionName: 'initialize',
      args: [expect.anything(), 8388608, '0x'],
    });
  });

  it('builds a CL add-liquidity tx through official CLPositionManager modifyLiquidities', async () => {
    const config = getLiquidityDexConfig(56, 'pancake-v4');
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'getSlot0') return [getSqrtRatioAtTick(0), 0, 0, 335] as const;
      if (functionName === 'getLiquidity') return 12345n;
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract, () => 1_700_000_000_000);

    const tx = await adapter.buildAddLiquidityTx({
      chainId: 56,
      dexType: 'pancake-v4',
      tokenA: bnb,
      tokenB: usdt,
      fee: 335,
      poolKind: 'CL',
      account: '0x1111111111111111111111111111111111111111',
      amountA: '1',
      amountB: '600',
      slippageBps: 50,
      tickLower: -100,
      tickUpper: 100,
    });

    const decoded = decodeFunctionData({
      abi: infinityPositionManagerAbi,
      data: tx.data,
    });
    const [actions] = decodeInfinityPlannerPayload(decoded.args[0] as `0x${string}`);

    expect(tx).toMatchObject({
      to: config!.pancakeInfinity!.clPositionManager,
      value: 1_000_000_000_000_000_000n,
      description: `${config!.label} CL mint liquidity`,
    });
    expect(decoded.functionName).toBe('modifyLiquidities');
    expect(decoded.args[1]).toBe(1_700_001_200n);
    expect(actions).toBe('0x021212');
  });

  it('builds a Bin add-liquidity tx through official BinFungiblePositionManager', async () => {
    const config = getLiquidityDexConfig(56, 'pancake-v4');
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === 'getSlot0') return [8388608, 0, 335] as const;
      if (functionName === 'getBin') return [100n, 200n] as const;
      throw new Error(`unexpected read ${functionName}`);
    });
    const adapter = createAdapter(readContract, () => 1_700_000_000_000);

    const tx = await adapter.buildAddLiquidityTx({
      chainId: 56,
      dexType: 'pancake-v4',
      tokenA: bnb,
      tokenB: usdt,
      fee: 335,
      poolKind: 'Bin',
      account: '0x1111111111111111111111111111111111111111',
      amountA: '1',
      amountB: '600',
      slippageBps: 50,
      binCountX: 2,
      binCountY: 2,
      idSlippage: 1,
    });

    const decoded = decodeFunctionData({
      abi: infinityBinPositionManagerAbi,
      data: tx.data,
    });
    const params = decoded.args[0] as unknown as {
      activeIdDesired: bigint;
      idSlippage: bigint;
      deltaIds: readonly bigint[];
      deadline: bigint;
    };

    expect(tx).toMatchObject({
      to: config!.pancakeInfinity!.binPositionManager,
      value: 1_000_000_000_000_000_000n,
      description: `${config!.label} Bin add liquidity`,
    });
    expect(decoded.functionName).toBe('addLiquidity');
    expect(params.activeIdDesired).toBe(8_388_608n);
    expect(params.idSlippage).toBe(1n);
    expect(params.deltaIds).toEqual([-1n, 0n, 1n]);
    expect(params.deadline).toBe(1_700_001_200n);
  });

  it('builds a Bin remove-liquidity tx from explicit bin ids and amounts', async () => {
    const config = getLiquidityDexConfig(56, 'pancake-v4');
    const adapter = createAdapter(vi.fn(), () => 1_700_000_000_000);

    const tx = await adapter.buildRemoveLiquidityTx({
      chainId: 56,
      dexType: 'pancake-v4',
      tokenA: bnb,
      tokenB: usdt,
      fee: 335,
      poolKind: 'Bin',
      account: '0x1111111111111111111111111111111111111111',
      positionId: 'unused',
      percentBps: 5000,
      slippageBps: 50,
      binIds: ['8388607', '8388608'],
      binAmounts: ['1000', '3000'],
      amount0MinRaw: '10',
      amount1MinRaw: '20',
    });

    const decoded = decodeFunctionData({
      abi: infinityBinPositionManagerAbi,
      data: tx.data,
    });
    const params = decoded.args[0] as unknown as {
      ids: readonly bigint[];
      amounts: readonly bigint[];
      amount0Min: bigint;
      amount1Min: bigint;
      deadline: bigint;
    };

    expect(tx).toMatchObject({
      to: config!.pancakeInfinity!.binPositionManager,
      value: 0n,
      description: `${config!.label} Bin remove liquidity`,
    });
    expect(decoded.functionName).toBe('removeLiquidity');
    expect(params.ids).toEqual([8_388_607n, 8_388_608n]);
    expect(params.amounts).toEqual([500n, 1500n]);
    expect(params.amount0Min).toBe(10n);
    expect(params.amount1Min).toBe(20n);
    expect(params.deadline).toBe(1_700_001_200n);
  });

  it('builds a CL decrease-liquidity tx from explicit position liquidity', async () => {
    const config = getLiquidityDexConfig(56, 'pancake-v4');
    const adapter = createAdapter(vi.fn(), () => 1_700_000_000_000);

    const tx = await adapter.buildRemoveLiquidityTx({
      chainId: 56,
      dexType: 'pancake-v4',
      tokenA: bnb,
      tokenB: usdt,
      fee: 335,
      poolKind: 'CL',
      account: '0x1111111111111111111111111111111111111111',
      positionId: '123',
      liquidityRaw: '1000',
      percentBps: 2500,
      slippageBps: 50,
      tickLower: -100,
      tickUpper: 100,
      amount0MinRaw: '10',
      amount1MinRaw: '20',
    });

    const decoded = decodeFunctionData({
      abi: infinityPositionManagerAbi,
      data: tx.data,
    });
    const [actions] = decodeInfinityPlannerPayload(decoded.args[0] as `0x${string}`);

    expect(tx).toMatchObject({
      to: config!.pancakeInfinity!.clPositionManager,
      value: 0n,
      description: `${config!.label} CL decrease liquidity`,
    });
    expect(decoded.functionName).toBe('modifyLiquidities');
    expect(decoded.args[1]).toBe(1_700_001_200n);
    expect(actions).toBe('0x0111');
  });

  it('builds a CL collect-fees tx with zero-liquidity increase', async () => {
    const config = getLiquidityDexConfig(56, 'pancake-v4');
    const adapter = createAdapter(vi.fn(), () => 1_700_000_000_000);

    const tx = await adapter.buildCollectFeesTx({
      chainId: 56,
      dexType: 'pancake-v4',
      tokenA: bnb,
      tokenB: usdt,
      fee: 335,
      poolKind: 'CL',
      account: '0x1111111111111111111111111111111111111111',
      positionId: '123',
    });

    const decoded = decodeFunctionData({
      abi: infinityPositionManagerAbi,
      data: tx.data,
    });
    const [actions] = decodeInfinityPlannerPayload(decoded.args[0] as `0x${string}`);

    expect(tx).toMatchObject({
      to: config!.pancakeInfinity!.clPositionManager,
      value: 0n,
      description: `${config!.label} CL collect fees`,
    });
    expect(decoded.functionName).toBe('modifyLiquidities');
    expect(decoded.args[1]).toBe(1_700_001_200n);
    expect(actions).toBe('0x0011');
  });

  it('builds a CL burn-position tx', async () => {
    const config = getLiquidityDexConfig(56, 'pancake-v4');
    const adapter = createAdapter(vi.fn(), () => 1_700_000_000_000);

    const tx = await adapter.buildBurnPositionTx?.({
      chainId: 56,
      dexType: 'pancake-v4',
      tokenA: bnb,
      tokenB: usdt,
      fee: 335,
      poolKind: 'CL',
      account: '0x1111111111111111111111111111111111111111',
      positionId: '123',
    });
    if (!tx) throw new Error('missing burn tx');

    const decoded = decodeFunctionData({
      abi: infinityPositionManagerAbi,
      data: tx.data,
    });
    const [actions] = decodeInfinityPlannerPayload(decoded.args[0] as `0x${string}`);

    expect(tx).toMatchObject({
      to: config!.pancakeInfinity!.clPositionManager,
      value: 0n,
      description: `${config!.label} CL burn position`,
    });
    expect(decoded.functionName).toBe('modifyLiquidities');
    expect(actions).toBe('0x0311');
  });
});
