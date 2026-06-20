import { encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../../../config/chains';
import { createInternalPublicClient } from '../../../quotes/internal/internal-public-client';
import type { Token } from '../../../routefi/types';
import { decimalToUnits } from '../../../swap/amount';
import type {
  BuildAddLiquidityInput,
  BuildBurnPositionInput,
  BuildCollectFeesInput,
  BuildInitializePoolInput,
  BuildRemoveLiquidityInput,
  LiquidityDexConfig,
  LiquidityFeeTier,
  LiquidityPairInput,
  LiquidityPoolLookupResult,
  LiquidityPositionInput,
  LiquidityTxPlan,
  LiquidityUserPositionResult,
} from '../../types';
import { encodeUniswapV4PoolKey, getUniswapV4PoolId } from '../../math/pool-key';
import { getFullRangeTicks, getSqrtRatioAtTick, maxLiquidityForAmounts } from '../../math/ticks';
import type { LiquidityAdapter } from '../liquidity-adapter';
import { uniswapV4PositionManagerAbi, uniswapV4StateViewAbi } from './v4-abis';
import { scanV4NftPositionIdsByOwner } from './v4-nft-position-scanner';
import {
  buildUniswapV4BurnPositionPayload,
  buildUniswapV4CollectFeesPayload,
  buildUniswapV4DecreaseLiquidityPayload,
  buildUniswapV4MintPayload,
  buildUniswapV4ModifyLiquiditiesCalldata,
} from './uniswap-v4-position-planner';

const DEFAULT_DEADLINE_SECONDS = 20 * 60;
const BASIS_POINTS = 10000n;

interface V4ReadClient {
  readContract(args: {
    address: `0x${string}`;
    abi: readonly unknown[];
    functionName: string;
    args?: readonly unknown[];
  }): Promise<unknown>;
  multicall?(args: unknown): Promise<unknown>;
}

export interface UniswapV4AdapterOptions {
  config: LiquidityDexConfig;
  client?: V4ReadClient;
  now?: () => number;
}

interface SortedAmounts {
  token0: `0x${string}`;
  token1: `0x${string}`;
  amount0: bigint;
  amount1: bigint;
  liquidityAmount0: bigint;
  liquidityAmount1: bigint;
  nativeValue: bigint;
}

interface UniswapV4PoolKeyLike {
  currency0?: string;
  currency1?: string;
  fee?: number | bigint;
  tickSpacing?: number | bigint;
  hooks?: string;
  [index: number]: unknown;
}

function normalizeCurrency(address: string): `0x${string}` {
  return address.toLowerCase() === ZERO_ADDRESS ? ZERO_ADDRESS : (address.toLowerCase() as `0x${string}`);
}

export class UniswapV4Adapter implements LiquidityAdapter {
  readonly dexType: LiquidityAdapter['dexType'];
  private readonly config: LiquidityDexConfig;
  private readonly client: V4ReadClient;
  private readonly now: () => number;

  constructor(options: UniswapV4AdapterOptions) {
    this.config = options.config;
    this.dexType = options.config.dexType;
    this.client = options.client ?? createInternalPublicClient(options.config.chainId);
    this.now = options.now ?? Date.now;
  }

  async getPool(input: LiquidityPairInput): Promise<LiquidityPoolLookupResult> {
    const feeTier = this.getFeeTier(input.fee);
    const poolKey = encodeUniswapV4PoolKey({
      currencyA: normalizeCurrency(input.tokenA.address),
      currencyB: normalizeCurrency(input.tokenB.address),
      fee: feeTier.fee,
      tickSpacing: feeTier.tickSpacing,
      hooks: input.hooks,
    });
    const poolId = getUniswapV4PoolId({
      currencyA: poolKey.currency0,
      currencyB: poolKey.currency1,
      fee: poolKey.fee,
      tickSpacing: poolKey.tickSpacing,
      hooks: poolKey.hooks,
    });

    try {
      const [slot0, liquidity] = await Promise.all([
        this.client.readContract({
          address: this.getStateView(),
          abi: uniswapV4StateViewAbi,
          functionName: 'getSlot0',
          args: [poolId],
        }),
        this.client.readContract({
          address: this.getStateView(),
          abi: uniswapV4StateViewAbi,
          functionName: 'getLiquidity',
          args: [poolId],
        }),
      ]);
      const v4Slot0 = slot0 as readonly [bigint, number, number, number];
      if (v4Slot0[0] <= 0n) return { status: 'missing', poolId };

      return {
        status: 'exists',
        poolId,
        token0: poolKey.currency0,
        token1: poolKey.currency1,
        totalSupply: (liquidity as bigint).toString(),
        sqrtPriceX96: v4Slot0[0].toString(),
        currentTick: v4Slot0[1],
      };
    } catch {
      // Uniswap V4 StateView 在 poolId 不存在时可能回退，前端统一视为交易对不存在。
      return { status: 'missing', poolId };
    }
  }

  async getUserPosition(input: LiquidityPositionInput): Promise<LiquidityUserPositionResult> {
    const positionIds = input.positionId?.trim() ? [input.positionId.trim()] : await this.discoverPositionIds(input);
    if (!positionIds.length) return { hasPosition: false };
    const feeTier = this.getFeeTier(input.fee);
    const expectedPoolKey = encodeUniswapV4PoolKey({
      currencyA: this.normalizeToken(input.tokenA),
      currencyB: this.normalizeToken(input.tokenB),
      fee: feeTier.fee,
      tickSpacing: feeTier.tickSpacing,
      hooks: input.hooks,
    });

    try {
      const pool = await this.getPool(input);
      const matchedIds: string[] = [];
      let totalLiquidityRaw = 0n;
      for (const id of positionIds) {
        try {
          const tokenId = BigInt(id);
          const [owner, poolInfo, liquidity] = await Promise.all([
            this.client.readContract({
              address: this.getPositionManager(),
              abi: uniswapV4PositionManagerAbi,
              functionName: 'ownerOf',
              args: [tokenId],
            }),
            this.client.readContract({
              address: this.getPositionManager(),
              abi: uniswapV4PositionManagerAbi,
              functionName: 'getPoolAndPositionInfo',
              args: [tokenId],
            }),
            this.client.readContract({
              address: this.getPositionManager(),
              abi: uniswapV4PositionManagerAbi,
              functionName: 'getPositionLiquidity',
              args: [tokenId],
            }),
          ]);
          if ((owner as string).toLowerCase() !== input.account.toLowerCase()) continue;
          const poolKey = this.readPoolKeyFromPositionInfo(poolInfo as readonly unknown[]);
          if (!poolKey || !this.matchesPoolKey(poolKey, expectedPoolKey)) continue;
          matchedIds.push(id);
          totalLiquidityRaw += liquidity as bigint;
        } catch {
          continue;
        }
      }

      if (!matchedIds.length) return { hasPosition: false };
      const totalLiquidity = pool.status === 'exists' && pool.totalSupply ? BigInt(pool.totalSupply) : 0n;
      const shareBps = totalLiquidity > 0n ? Number((totalLiquidityRaw * BASIS_POINTS) / totalLiquidity) : undefined;
      return {
        hasPosition: true,
        positionIds: matchedIds,
        lpBalance: totalLiquidityRaw.toString(),
        token0: expectedPoolKey.currency0,
        token1: expectedPoolKey.currency1,
        totalSupply: totalLiquidity > 0n ? totalLiquidity.toString() : undefined,
        shareBps,
      };
    } catch {
      // 手动输入的 V4 NFT ID 可能不存在、不是本人所有或不属于当前池子，统一按无仓位处理。
      return { hasPosition: false };
    }
  }

  private async discoverPositionIds(input: LiquidityPositionInput): Promise<string[]> {
    if (!this.client.multicall) return [];
    try {
      // Uniswap V4 PositionManager 没有 ERC721Enumerable，这里使用 nextTokenId + ownerOf 找出当前钱包持有的候选 NFT。
      return scanV4NftPositionIdsByOwner({
        client: this.client as V4ReadClient & { multicall: NonNullable<V4ReadClient['multicall']> },
        positionManager: this.getPositionManager(),
        owner: input.account,
        abi: uniswapV4PositionManagerAbi,
      });
    } catch {
      return [];
    }
  }

  async buildInitializePoolTx(input: BuildInitializePoolInput): Promise<LiquidityTxPlan> {
    if (!input.initialSqrtPriceX96) throw new Error(`${this.config.dexType} initialize requires sqrtPriceX96`);
    const feeTier = this.getFeeTier(input.fee);
    const poolKey = encodeUniswapV4PoolKey({
      currencyA: normalizeCurrency(input.tokenA.address),
      currencyB: normalizeCurrency(input.tokenB.address),
      fee: feeTier.fee,
      tickSpacing: feeTier.tickSpacing,
      hooks: input.hooks,
    });

    return {
      to: this.getPositionManager(),
      value: 0n,
      data: encodeFunctionData({
        abi: uniswapV4PositionManagerAbi,
        functionName: 'initializePool',
        args: [poolKey, BigInt(input.initialSqrtPriceX96)],
      }),
      description: `${this.config.label} initialize pool`,
    };
  }

  async buildAddLiquidityTx(input: BuildAddLiquidityInput): Promise<LiquidityTxPlan> {
    const feeTier = this.getFeeTier(input.fee);
    const pool = await this.getPool(input);
    if (pool.status !== 'exists' || !pool.sqrtPriceX96) {
      throw new Error(`${this.config.dexType} pool must be initialized before adding liquidity`);
    }
    const fullRange = getFullRangeTicks(feeTier.tickSpacing);
    const tickLower = input.tickLower ?? fullRange.tickLower;
    const tickUpper = input.tickUpper ?? fullRange.tickUpper;
    this.assertUsableTickRange(tickLower, tickUpper, feeTier.tickSpacing);

    const sorted = this.sortAmounts(input);
    const liquidity = maxLiquidityForAmounts({
      sqrtRatioCurrentX96: BigInt(pool.sqrtPriceX96),
      sqrtRatioAX96: getSqrtRatioAtTick(tickLower),
      sqrtRatioBX96: getSqrtRatioAtTick(tickUpper),
      amount0: sorted.liquidityAmount0,
      amount1: sorted.liquidityAmount1,
    });
    if (liquidity <= 0n) throw new Error(`${this.config.dexType} liquidity must be greater than 0`);

    const poolKey = encodeUniswapV4PoolKey({
      currencyA: sorted.token0,
      currencyB: sorted.token1,
      fee: feeTier.fee,
      tickSpacing: feeTier.tickSpacing,
      hooks: input.hooks,
    });
    const payload = buildUniswapV4MintPayload({
      poolKey,
      tickLower,
      tickUpper,
      liquidity,
      amount0Max: sorted.amount0,
      amount1Max: sorted.amount1,
      recipient: input.account,
    });

    return {
      to: this.getPositionManager(),
      value: sorted.nativeValue,
      data: buildUniswapV4ModifyLiquiditiesCalldata(payload.payload, this.deadline()),
      description: `${this.config.label} mint liquidity`,
    };
  }

  async buildRemoveLiquidityTx(_input: BuildRemoveLiquidityInput): Promise<LiquidityTxPlan> {
    if (!_input.positionId || !_input.liquidityRaw) {
      throw new Error(`${this.config.dexType} remove liquidity requires position id and liquidity`);
    }
    const feeTier = this.getFeeTier(_input.fee);
    const poolKey = encodeUniswapV4PoolKey({
      currencyA: this.normalizeToken(_input.tokenA),
      currencyB: this.normalizeToken(_input.tokenB),
      fee: feeTier.fee,
      tickSpacing: feeTier.tickSpacing,
      hooks: _input.hooks,
    });
    const payload = buildUniswapV4DecreaseLiquidityPayload({
      poolKey,
      tokenId: BigInt(_input.positionId),
      liquidity: this.percentOf(BigInt(_input.liquidityRaw), _input.percentBps),
      amount0Min: BigInt(_input.amount0MinRaw ?? '0'),
      amount1Min: BigInt(_input.amount1MinRaw ?? '0'),
      recipient: _input.account,
    });

    return {
      to: this.getPositionManager(),
      value: 0n,
      data: buildUniswapV4ModifyLiquiditiesCalldata(payload.payload, this.deadline()),
      description: `${this.config.label} decrease liquidity`,
    };
  }

  async buildCollectFeesTx(input: BuildCollectFeesInput): Promise<LiquidityTxPlan> {
    const feeTier = this.getFeeTier(input.fee);
    const poolKey = encodeUniswapV4PoolKey({
      currencyA: this.normalizeToken(input.tokenA),
      currencyB: this.normalizeToken(input.tokenB),
      fee: feeTier.fee,
      tickSpacing: feeTier.tickSpacing,
      hooks: input.hooks,
    });
    const payload = buildUniswapV4CollectFeesPayload({
      poolKey,
      tokenId: BigInt(input.positionId),
      recipient: input.account,
    });

    return {
      to: this.getPositionManager(),
      value: 0n,
      data: buildUniswapV4ModifyLiquiditiesCalldata(payload.payload, this.deadline()),
      description: `${this.config.label} collect fees`,
    };
  }

  async buildBurnPositionTx(input: BuildBurnPositionInput): Promise<LiquidityTxPlan> {
    const liquidity = (await this.client.readContract({
      address: this.getPositionManager(),
      abi: uniswapV4PositionManagerAbi,
      functionName: 'getPositionLiquidity',
      args: [BigInt(input.positionId)],
    })) as bigint;
    if (liquidity > 0n) throw new Error(`${this.config.dexType} position must be empty before burn`);
    const feeTier = this.getFeeTier(input.fee);
    const poolKey = encodeUniswapV4PoolKey({
      currencyA: this.normalizeToken(input.tokenA),
      currencyB: this.normalizeToken(input.tokenB),
      fee: feeTier.fee,
      tickSpacing: feeTier.tickSpacing,
      hooks: input.hooks,
    });
    const payload = buildUniswapV4BurnPositionPayload({
      poolKey,
      tokenId: BigInt(input.positionId),
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: input.account,
    });

    return {
      to: this.getPositionManager(),
      value: 0n,
      data: buildUniswapV4ModifyLiquiditiesCalldata(payload.payload, this.deadline()),
      description: `${this.config.label} burn position`,
    };
  }

  private getStateView(): `0x${string}` {
    if (!this.config.stateView) throw new Error(`${this.config.dexType} misses StateView address`);
    return this.config.stateView;
  }

  private getPositionManager(): `0x${string}` {
    if (!this.config.positionManager) throw new Error(`${this.config.dexType} misses position manager address`);
    return this.config.positionManager;
  }

  private getFeeTier(fee?: number): LiquidityFeeTier & { tickSpacing: number } {
    const selectedFee = fee ?? this.config.feeTiers?.[0]?.fee;
    const feeTier = this.config.feeTiers?.find((tier) => tier.fee === selectedFee);
    if (!feeTier?.tickSpacing) throw new Error(`${this.config.dexType} requires supported fee tier`);
    return feeTier as LiquidityFeeTier & { tickSpacing: number };
  }

  private readPoolKeyFromPositionInfo(value: readonly unknown[]): UniswapV4PoolKeyLike | undefined {
    return value[0] as UniswapV4PoolKeyLike | undefined;
  }

  private matchesPoolKey(actual: UniswapV4PoolKeyLike, expected: ReturnType<typeof encodeUniswapV4PoolKey>): boolean {
    const getString = (key: UniswapV4PoolKeyLike, name: keyof UniswapV4PoolKeyLike, index: number) =>
      String(key[name] ?? key[index] ?? '').toLowerCase();
    return (
      getString(actual, 'currency0', 0) === expected.currency0.toLowerCase() &&
      getString(actual, 'currency1', 1) === expected.currency1.toLowerCase() &&
      Number(actual.fee ?? actual[2]) === expected.fee &&
      Number(actual.tickSpacing ?? actual[3]) === expected.tickSpacing &&
      getString(actual, 'hooks', 4) === expected.hooks.toLowerCase()
    );
  }

  private sortAmounts(input: BuildAddLiquidityInput): SortedAmounts {
    const tokenA = this.normalizeToken(input.tokenA);
    const tokenB = this.normalizeToken(input.tokenB);
    if (tokenA === tokenB) throw new Error('Uniswap V4 token pair must be different');
    const amountA = BigInt(decimalToUnits(input.amountA, input.tokenA.decimals));
    const amountB = BigInt(decimalToUnits(input.amountB, input.tokenB.decimals));
    const amountAForLiquidity = this.applySlippage(amountA, input.slippageBps);
    const amountBForLiquidity = this.applySlippage(amountB, input.slippageBps);
    const tokenAIsToken0 = tokenA.toLowerCase() < tokenB.toLowerCase();
    const nativeValue = this.isNativeToken(input.tokenA) ? amountA : this.isNativeToken(input.tokenB) ? amountB : 0n;

    return {
      token0: tokenAIsToken0 ? tokenA : tokenB,
      token1: tokenAIsToken0 ? tokenB : tokenA,
      amount0: tokenAIsToken0 ? amountA : amountB,
      amount1: tokenAIsToken0 ? amountB : amountA,
      liquidityAmount0: tokenAIsToken0 ? amountAForLiquidity : amountBForLiquidity,
      liquidityAmount1: tokenAIsToken0 ? amountBForLiquidity : amountAForLiquidity,
      nativeValue,
    };
  }

  private normalizeToken(token: Token): `0x${string}` {
    return this.isNativeToken(token) ? ZERO_ADDRESS : normalizeCurrency(token.address);
  }

  private isNativeToken(token: Token): boolean {
    return token.address.toLowerCase() === ZERO_ADDRESS;
  }

  private applySlippage(amount: bigint, slippageBps: number): bigint {
    const safeBps = BigInt(Math.max(0, Math.min(10000, Math.floor(slippageBps))));
    return (amount * (BASIS_POINTS - safeBps)) / BASIS_POINTS;
  }

  private percentOf(amount: bigint, percentBps: number): bigint {
    const safeBps = BigInt(Math.max(0, Math.min(10000, Math.floor(percentBps))));
    return (amount * safeBps) / BASIS_POINTS;
  }

  private assertUsableTickRange(tickLower: number, tickUpper: number, tickSpacing: number): void {
    if (!Number.isInteger(tickLower) || !Number.isInteger(tickUpper) || tickLower >= tickUpper) {
      throw new Error(`${this.config.dexType} invalid tick range`);
    }
    if (tickLower % tickSpacing !== 0 || tickUpper % tickSpacing !== 0) {
      throw new Error(`${this.config.dexType} tick range must align with tick spacing`);
    }
  }

  private deadline(): bigint {
    return BigInt(Math.floor(this.now() / 1000) + DEFAULT_DEADLINE_SECONDS);
  }
}
