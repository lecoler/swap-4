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
import { buildBinLiquidityDistribution } from '../../math/bin-liquidity';
import { getFullRangeTicks, getSqrtRatioAtTick, maxLiquidityForAmounts } from '../../math/ticks';
import { encodeV4PoolKey, getPancakeInfinityPoolId } from '../../math/pool-key';
import type { LiquidityAdapter } from '../liquidity-adapter';
import { fetchPancakeBinPositionRowsByOwner, mapPancakeBinApiRowsToTokenIds } from './pancake-bin-position-api';
import { infinityBinPoolManagerAbi, infinityBinPositionManagerAbi, infinityClPoolManagerAbi, infinityPositionManagerAbi } from './v4-abis';
import { scanV4NftPositionIdsByOwner } from './v4-nft-position-scanner';
import {
  buildInfinityClCollectFeesPayload,
  buildInfinityClBurnPositionPayload,
  buildInfinityClDecreaseLiquidityPayload,
  buildInfinityClMintPayload,
  buildInfinityModifyLiquiditiesCalldata,
} from './v4-position-planner';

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

export interface PancakeInfinityAdapterOptions {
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

interface InfinityPoolKeyLike {
  currency0?: string;
  currency1?: string;
  hooks?: string;
  poolManager?: string;
  fee?: number | bigint;
  parameters?: string;
  [index: number]: unknown;
}

interface InfinityClPositionLike {
  poolKey?: InfinityPoolKeyLike;
  tickLower?: number;
  tickUpper?: number;
  liquidity?: bigint;
  [index: number]: unknown;
}

interface InfinityBinPositionLike {
  currency0?: string;
  currency1?: string;
  fee?: number | bigint;
  binId?: number | bigint;
  [index: number]: unknown;
}

function normalizeTokenAddress(address: string): `0x${string}` {
  return address.toLowerCase() as `0x${string}`;
}

function percentOf(amount: bigint, percentBps: number): bigint {
  const safeBps = BigInt(Math.max(0, Math.min(10000, Math.floor(percentBps))));
  return (amount * safeBps) / BASIS_POINTS;
}

export class PancakeInfinityAdapter implements LiquidityAdapter {
  readonly dexType: LiquidityAdapter['dexType'];
  private readonly config: LiquidityDexConfig;
  private readonly client: V4ReadClient;
  private readonly now: () => number;

  constructor(options: PancakeInfinityAdapterOptions) {
    this.config = options.config;
    this.dexType = options.config.dexType;
    this.client = options.client ?? createInternalPublicClient(options.config.chainId);
    this.now = options.now ?? Date.now;
  }

  async getPool(input: LiquidityPairInput): Promise<LiquidityPoolLookupResult> {
    const infinity = this.getInfinityConfig();
    const feeTier = this.getFeeTier(input.fee, input.poolKind);
    const poolKind = feeTier.poolKind ?? 'CL';
    if (poolKind === 'Bin') return this.getBinPool(input, feeTier);
    if (!feeTier.tickSpacing) throw new Error(`${this.config.dexType} requires CL tick spacing`);
    const poolKeyInput = {
      currencyA: this.normalizeInfinityCurrency(input.tokenA.address),
      currencyB: this.normalizeInfinityCurrency(input.tokenB.address),
      poolManager: infinity.clPoolManager,
      fee: feeTier.fee,
      parameters: {
        kind: 'CL' as const,
        tickSpacing: feeTier.tickSpacing,
      },
    };
    const poolKey = encodeV4PoolKey(poolKeyInput);
    const poolId = getPancakeInfinityPoolId(poolKeyInput);

    try {
      const [slot0, liquidity] = await Promise.all([
        this.client.readContract({
          address: infinity.clPoolManager,
          abi: infinityClPoolManagerAbi,
          functionName: 'getSlot0',
          args: [poolId],
        }),
        this.client.readContract({
          address: infinity.clPoolManager,
          abi: infinityClPoolManagerAbi,
          functionName: 'getLiquidity',
          args: [poolId],
        }),
      ]);

      const clSlot0 = slot0 as readonly [bigint, number, number, number];

      return {
        status: 'exists',
        poolId,
        token0: poolKey.currency0,
        token1: poolKey.currency1,
        totalSupply: (liquidity as bigint).toString(),
        sqrtPriceX96: clSlot0[0].toString(),
        currentTick: clSlot0[1],
      };
    } catch {
      // 未初始化的 Infinity 池读取 slot0 会回退，前端统一视为交易对不存在。
      return { status: 'missing', poolId };
    }
  }

  private async getBinPool(input: LiquidityPairInput, feeTier: LiquidityFeeTier): Promise<LiquidityPoolLookupResult> {
    const infinity = this.getInfinityConfig();
    if (!feeTier.binStep) throw new Error(`${this.config.dexType} requires Bin step`);
    const poolKeyInput = {
      currencyA: this.normalizeInfinityCurrency(input.tokenA.address),
      currencyB: this.normalizeInfinityCurrency(input.tokenB.address),
      poolManager: infinity.binPoolManager,
      fee: feeTier.fee,
      parameters: {
        kind: 'Bin' as const,
        binStep: feeTier.binStep,
      },
    };
    const poolKey = encodeV4PoolKey(poolKeyInput);
    const poolId = getPancakeInfinityPoolId(poolKeyInput);

    try {
      const slot0 = (await this.client.readContract({
        address: infinity.binPoolManager,
        abi: infinityBinPoolManagerAbi,
        functionName: 'getSlot0',
        args: [poolId],
      })) as readonly [number, number, number];
      const [reserve0, reserve1] = (await this.client.readContract({
        address: infinity.binPoolManager,
        abi: infinityBinPoolManagerAbi,
        functionName: 'getBin',
        args: [poolId, slot0[0]],
      })) as readonly [bigint, bigint];

      return {
        status: 'exists',
        poolId,
        token0: poolKey.currency0,
        token1: poolKey.currency1,
        reserve0: reserve0.toString(),
        reserve1: reserve1.toString(),
        activeId: slot0[0],
      };
    } catch {
      // Bin 池未初始化或当前 active bin 不存在时统一按缺失池处理。
      return { status: 'missing', poolId };
    }
  }

  async getUserPosition(input: LiquidityPositionInput): Promise<LiquidityUserPositionResult> {
    if (input.poolKind === 'Bin') return this.getBinUserPosition(input);
    return this.getClUserPosition(input);
  }

  async buildInitializePoolTx(input: BuildInitializePoolInput): Promise<LiquidityTxPlan> {
    const infinity = this.getInfinityConfig();
    const feeTier = this.getFeeTier(input.fee, input.poolKind);
    const poolKind = feeTier.poolKind ?? 'CL';
    if (poolKind === 'Bin') {
      if (!feeTier.binStep) throw new Error(`${this.config.dexType} requires Bin step`);
      if (input.activeId === undefined || !Number.isInteger(input.activeId) || input.activeId < 0 || input.activeId > 16777215) {
        throw new Error(`${this.config.dexType} Bin initialize requires uint24 active id`);
      }
      const poolKey = encodeV4PoolKey({
        currencyA: this.normalizeInfinityCurrency(input.tokenA.address),
        currencyB: this.normalizeInfinityCurrency(input.tokenB.address),
        poolManager: infinity.binPoolManager,
        fee: feeTier.fee,
        parameters: { kind: 'Bin', binStep: feeTier.binStep },
      });
      return {
        to: infinity.binPositionManager,
        value: 0n,
        data: encodeFunctionData({
          abi: infinityBinPositionManagerAbi,
          functionName: 'initialize',
          args: [poolKey, input.activeId, '0x'],
        }),
        description: `${this.config.label} Bin initialize pool`,
      };
    }

    if (!feeTier.tickSpacing) throw new Error(`${this.config.dexType} requires CL tick spacing`);
    if (!input.initialSqrtPriceX96) throw new Error(`${this.config.dexType} CL initialize requires sqrtPriceX96`);
    const poolKey = encodeV4PoolKey({
      currencyA: this.normalizeInfinityCurrency(input.tokenA.address),
      currencyB: this.normalizeInfinityCurrency(input.tokenB.address),
      poolManager: infinity.clPoolManager,
      fee: feeTier.fee,
      parameters: { kind: 'CL', tickSpacing: feeTier.tickSpacing },
    });
    return {
      to: infinity.clPoolManager,
      value: 0n,
      data: encodeFunctionData({
        abi: infinityClPoolManagerAbi,
        functionName: 'initialize',
        args: [poolKey, BigInt(input.initialSqrtPriceX96), '0x'],
      }),
      description: `${this.config.label} CL initialize pool`,
    };
  }

  async buildAddLiquidityTx(input: BuildAddLiquidityInput): Promise<LiquidityTxPlan> {
    const infinity = this.getInfinityConfig();
    const feeTier = this.getFeeTier(input.fee, input.poolKind);
    const poolKind = feeTier.poolKind ?? 'CL';
    if (poolKind === 'Bin') return this.buildBinAddLiquidityTx(input, feeTier);
    if (!feeTier.tickSpacing) throw new Error(`${this.config.dexType} requires CL tick spacing`);

    const pool = await this.getPool({ ...input, poolKind: 'CL' });
    if (pool.status !== 'exists' || !pool.sqrtPriceX96) {
      throw new Error(`${this.config.dexType} CL pool must be initialized before adding liquidity`);
    }
    const fullRange = getFullRangeTicks(feeTier.tickSpacing);
    const tickLower = input.tickLower ?? fullRange.tickLower;
    const tickUpper = input.tickUpper ?? fullRange.tickUpper;
    this.assertUsableTickRange(tickLower, tickUpper, feeTier.tickSpacing);

    const sorted = this.sortAmounts(input);
    // 用滑点后的数量推导 liquidity，原始数量作为 max 输入，避免价格轻微移动时直接回退。
    const liquidity = maxLiquidityForAmounts({
      sqrtRatioCurrentX96: BigInt(pool.sqrtPriceX96),
      sqrtRatioAX96: getSqrtRatioAtTick(tickLower),
      sqrtRatioBX96: getSqrtRatioAtTick(tickUpper),
      amount0: sorted.liquidityAmount0,
      amount1: sorted.liquidityAmount1,
    });
    if (liquidity <= 0n) throw new Error(`${this.config.dexType} CL liquidity must be greater than 0`);

    const poolKey = encodeV4PoolKey({
      currencyA: sorted.token0,
      currencyB: sorted.token1,
      poolManager: infinity.clPoolManager,
      fee: feeTier.fee,
      parameters: { kind: 'CL', tickSpacing: feeTier.tickSpacing },
    });
    const payload = buildInfinityClMintPayload({
      poolKey,
      tickLower,
      tickUpper,
      liquidity,
      amount0Max: sorted.amount0,
      amount1Max: sorted.amount1,
      recipient: input.account,
    });

    return {
      to: infinity.clPositionManager,
      value: sorted.nativeValue,
      data: buildInfinityModifyLiquiditiesCalldata(payload.payload, this.deadline()),
      description: `${this.config.label} CL mint liquidity`,
    };
  }

  async buildRemoveLiquidityTx(input: BuildRemoveLiquidityInput): Promise<LiquidityTxPlan> {
    if (input.poolKind === 'Bin') return this.buildBinRemoveLiquidityTx(input);
    return this.buildClRemoveLiquidityTx(input);
  }

  async buildCollectFeesTx(input: BuildCollectFeesInput): Promise<LiquidityTxPlan> {
    if (input.poolKind === 'Bin') throw new Error(`${this.config.dexType} Bin collect fees is not implemented`);
    const infinity = this.getInfinityConfig();
    const feeTier = this.getFeeTier(input.fee, 'CL');
    if (!feeTier.tickSpacing) throw new Error(`${this.config.dexType} requires CL tick spacing`);
    const token0 = this.normalizeToken(input.tokenA);
    const token1 = this.normalizeToken(input.tokenB);
    if (token0 === token1) throw new Error('Pancake Infinity token pair must be different');
    const poolKey = encodeV4PoolKey({
      currencyA: token0,
      currencyB: token1,
      poolManager: infinity.clPoolManager,
      fee: feeTier.fee,
      parameters: { kind: 'CL', tickSpacing: feeTier.tickSpacing },
    });
    const payload = buildInfinityClCollectFeesPayload({
      poolKey,
      tokenId: BigInt(input.positionId),
      recipient: input.account,
    });

    return {
      to: infinity.clPositionManager,
      value: 0n,
      data: buildInfinityModifyLiquiditiesCalldata(payload.payload, this.deadline()),
      description: `${this.config.label} CL collect fees`,
    };
  }

  async buildBurnPositionTx(input: BuildBurnPositionInput): Promise<LiquidityTxPlan> {
    if (input.poolKind === 'Bin') throw new Error(`${this.config.dexType} Bin burn position is not implemented`);
    const infinity = this.getInfinityConfig();
    const feeTier = this.getFeeTier(input.fee, 'CL');
    if (!feeTier.tickSpacing) throw new Error(`${this.config.dexType} requires CL tick spacing`);
    const token0 = this.normalizeToken(input.tokenA);
    const token1 = this.normalizeToken(input.tokenB);
    if (token0 === token1) throw new Error('Pancake Infinity token pair must be different');
    const poolKey = encodeV4PoolKey({
      currencyA: token0,
      currencyB: token1,
      poolManager: infinity.clPoolManager,
      fee: feeTier.fee,
      parameters: { kind: 'CL', tickSpacing: feeTier.tickSpacing },
    });
    const payload = buildInfinityClBurnPositionPayload({
      poolKey,
      tokenId: BigInt(input.positionId),
      amount0Min: 0n,
      amount1Min: 0n,
      recipient: input.account,
    });

    return {
      to: infinity.clPositionManager,
      value: 0n,
      data: buildInfinityModifyLiquiditiesCalldata(payload.payload, this.deadline()),
      description: `${this.config.label} CL burn position`,
    };
  }

  private async buildBinAddLiquidityTx(
    input: BuildAddLiquidityInput,
    feeTier: LiquidityFeeTier,
  ): Promise<LiquidityTxPlan> {
    const infinity = this.getInfinityConfig();
    if (!feeTier.binStep) throw new Error(`${this.config.dexType} requires Bin step`);
    const pool = await this.getPool({ ...input, poolKind: 'Bin' });
    if (pool.status !== 'exists' || pool.activeId === undefined) {
      throw new Error(`${this.config.dexType} Bin pool must be initialized before adding liquidity`);
    }
    const sorted = this.sortAmounts(input);
    const poolKey = encodeV4PoolKey({
      currencyA: sorted.token0,
      currencyB: sorted.token1,
      poolManager: infinity.binPoolManager,
      fee: feeTier.fee,
      parameters: { kind: 'Bin', binStep: feeTier.binStep },
    });
    const distribution = buildBinLiquidityDistribution({
      activeId: BigInt(pool.activeId),
      // UI 启用 V4 前应显式提供 Bin 范围；这里给 adapter 测试和兜底路径保留轻量默认值。
      binCountX: input.binCountX ?? 2,
      binCountY: input.binCountY ?? 2,
    });

    return {
      to: infinity.binPositionManager,
      value: sorted.nativeValue,
      data: encodeFunctionData({
        abi: infinityBinPositionManagerAbi,
        functionName: 'addLiquidity',
        args: [
          {
            poolKey,
            amount0: sorted.amount0,
            amount1: sorted.amount1,
            amount0Min: sorted.liquidityAmount0,
            amount1Min: sorted.liquidityAmount1,
            activeIdDesired: BigInt(pool.activeId),
            idSlippage: BigInt(Math.max(0, Math.floor(input.idSlippage ?? 0))),
            deltaIds: distribution.deltaIds,
            distributionX: distribution.distributionX,
            distributionY: distribution.distributionY,
            to: input.account,
            deadline: this.deadline(),
          },
        ],
      }),
      description: `${this.config.label} Bin add liquidity`,
    };
  }

  private async buildBinRemoveLiquidityTx(input: BuildRemoveLiquidityInput): Promise<LiquidityTxPlan> {
    const infinity = this.getInfinityConfig();
    const feeTier = this.getFeeTier(input.fee, 'Bin');
    if (!feeTier.binStep) throw new Error(`${this.config.dexType} requires Bin step`);
    // Bin 仓位是 ERC1155 tokenIds；上层自动发现后仍需把链上校验过的 ids/amounts 显式传入交易。
    if (!input.binIds?.length || !input.binAmounts?.length || input.binIds.length !== input.binAmounts.length) {
      throw new Error(`${this.config.dexType} Bin remove liquidity requires bin ids and amounts`);
    }
    const token0 = this.normalizeToken(input.tokenA);
    const token1 = this.normalizeToken(input.tokenB);
    if (token0 === token1) throw new Error('Pancake Infinity token pair must be different');
    const poolKey = encodeV4PoolKey({
      currencyA: token0,
      currencyB: token1,
      poolManager: infinity.binPoolManager,
      fee: feeTier.fee,
      parameters: { kind: 'Bin', binStep: feeTier.binStep },
    });
    const ids = input.binIds.map((id) => BigInt(id));
    const amounts = input.binAmounts.map((amount) => percentOf(BigInt(amount), input.percentBps));

    return {
      to: infinity.binPositionManager,
      value: 0n,
      data: encodeFunctionData({
        abi: infinityBinPositionManagerAbi,
        functionName: 'removeLiquidity',
        args: [
          {
            poolKey,
            amount0Min: BigInt(input.amount0MinRaw ?? '0'),
            amount1Min: BigInt(input.amount1MinRaw ?? '0'),
            ids,
            amounts,
            from: input.account,
            to: input.account,
            deadline: this.deadline(),
          },
        ],
      }),
      description: `${this.config.label} Bin remove liquidity`,
    };
  }

  private async buildClRemoveLiquidityTx(input: BuildRemoveLiquidityInput): Promise<LiquidityTxPlan> {
    const infinity = this.getInfinityConfig();
    const feeTier = this.getFeeTier(input.fee, 'CL');
    if (!feeTier.tickSpacing) throw new Error(`${this.config.dexType} requires CL tick spacing`);
    if (!input.positionId || !input.liquidityRaw) {
      throw new Error(`${this.config.dexType} CL remove liquidity requires position id and liquidity`);
    }
    const token0 = this.normalizeToken(input.tokenA);
    const token1 = this.normalizeToken(input.tokenB);
    if (token0 === token1) throw new Error('Pancake Infinity token pair must be different');
    const fullRange = getFullRangeTicks(feeTier.tickSpacing);
    const tickLower = input.tickLower ?? fullRange.tickLower;
    const tickUpper = input.tickUpper ?? fullRange.tickUpper;
    this.assertUsableTickRange(tickLower, tickUpper, feeTier.tickSpacing);
    const poolKey = encodeV4PoolKey({
      currencyA: token0,
      currencyB: token1,
      poolManager: infinity.clPoolManager,
      fee: feeTier.fee,
      parameters: { kind: 'CL', tickSpacing: feeTier.tickSpacing },
    });
    const payload = buildInfinityClDecreaseLiquidityPayload({
      poolKey,
      tokenId: BigInt(input.positionId),
      // CL NFT 的 liquidity 需要从 position 读取；UI 未实现前由底层调用方显式传入。
      liquidity: percentOf(BigInt(input.liquidityRaw), input.percentBps),
      amount0Min: BigInt(input.amount0MinRaw ?? '0'),
      amount1Min: BigInt(input.amount1MinRaw ?? '0'),
      recipient: input.account,
    });

    return {
      to: infinity.clPositionManager,
      value: 0n,
      data: buildInfinityModifyLiquiditiesCalldata(payload.payload, this.deadline()),
      description: `${this.config.label} CL decrease liquidity`,
    };
  }

  private getInfinityConfig() {
    if (!this.config.pancakeInfinity) throw new Error(`${this.config.dexType} misses Pancake Infinity config`);
    return this.config.pancakeInfinity;
  }

  private async getClUserPosition(input: LiquidityPositionInput): Promise<LiquidityUserPositionResult> {
    const infinity = this.getInfinityConfig();
    const feeTier = this.getFeeTier(input.fee, 'CL');
    if (!feeTier.tickSpacing) throw new Error(`${this.config.dexType} requires CL tick spacing`);
    const positionIds = input.positionId?.trim() ? [input.positionId.trim()] : await this.discoverClPositionIds(input);
    if (!positionIds.length) return { hasPosition: false };
    const expectedPoolKey = encodeV4PoolKey({
      currencyA: this.normalizeToken(input.tokenA),
      currencyB: this.normalizeToken(input.tokenB),
      poolManager: infinity.clPoolManager,
      fee: feeTier.fee,
      parameters: { kind: 'CL', tickSpacing: feeTier.tickSpacing },
    });

    try {
      const pool = await this.getPool({ ...input, poolKind: 'CL' });
      const matchedIds: string[] = [];
      let totalLiquidityRaw = 0n;
      for (const id of positionIds) {
        try {
          const tokenId = BigInt(id);
          const [owner, position] = await Promise.all([
            this.client.readContract({
              address: infinity.clPositionManager,
              abi: infinityPositionManagerAbi,
              functionName: 'ownerOf',
              args: [tokenId],
            }),
            this.client.readContract({
              address: infinity.clPositionManager,
              abi: infinityPositionManagerAbi,
              functionName: 'positions',
              args: [tokenId],
            }),
          ]);
          if ((owner as string).toLowerCase() !== input.account.toLowerCase()) continue;

          const positionData = position as InfinityClPositionLike | readonly unknown[];
          const poolKey = this.readPositionPoolKey(positionData);
          const liquidity = this.readPositionLiquidity(positionData);
          if (!poolKey || liquidity <= 0n || !this.matchesPoolKey(poolKey, expectedPoolKey)) continue;
          matchedIds.push(id);
          totalLiquidityRaw += liquidity;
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
      // 用户输入的 NFT ID 可能不存在、不是本人所有或不是当前池子，统一按无仓位处理。
      return { hasPosition: false };
    }
  }

  private async discoverClPositionIds(input: LiquidityPositionInput): Promise<string[]> {
    const infinity = this.getInfinityConfig();
    if (!this.client.multicall) return [];
    try {
      // V4 CL PositionManager 不提供按 owner 枚举 NFT 的接口，这里用 nextTokenId + ownerOf 扫描候选仓位。
      return scanV4NftPositionIdsByOwner({
        client: this.client as V4ReadClient & { multicall: NonNullable<V4ReadClient['multicall']> },
        positionManager: infinity.clPositionManager,
        owner: input.account,
        abi: infinityPositionManagerAbi,
      });
    } catch {
      return [];
    }
  }

  private async getBinUserPosition(input: LiquidityPositionInput): Promise<LiquidityUserPositionResult> {
    const infinity = this.getInfinityConfig();
    const feeTier = this.getFeeTier(input.fee, 'Bin');
    if (!feeTier.binStep) throw new Error(`${this.config.dexType} requires Bin step`);
    const manualIds = (input.binIds ?? [])
      .map((id) => id.trim())
      .filter(Boolean)
      .map((id) => BigInt(id));
    const ids = manualIds.length ? manualIds : await this.discoverBinPositionIds(input, feeTier);
    if (!ids.length) return { hasPosition: false };

    const token0 = this.normalizeToken(input.tokenA);
    const token1 = this.normalizeToken(input.tokenB);
    if (token0 === token1) throw new Error('Pancake Infinity token pair must be different');
    const sortedToken0 = token0.toLowerCase() < token1.toLowerCase() ? token0 : token1;
    const sortedToken1 = token0.toLowerCase() < token1.toLowerCase() ? token1 : token0;

    try {
      const [positions, balances] = await Promise.all([
        Promise.all(
          ids.map((id) =>
            this.client.readContract({
              address: infinity.binPositionManager,
              abi: infinityBinPositionManagerAbi,
              functionName: 'positions',
              args: [id],
            }),
          ),
        ),
        this.client.readContract({
          address: infinity.binPositionManager,
          abi: infinityBinPositionManagerAbi,
          functionName: 'balanceOfBatch',
          args: [ids.map(() => input.account), ids],
        }),
      ]);

      const matchedIds: string[] = [];
      const matchedAmounts: string[] = [];
      let totalAmount = 0n;
      positions.forEach((position, index) => {
        const parsed = this.readBinPosition(position as InfinityBinPositionLike | readonly unknown[]);
        const amount = (balances as readonly bigint[])[index] ?? 0n;
        if (
          amount > 0n &&
          parsed.currency0 === sortedToken0.toLowerCase() &&
          parsed.currency1 === sortedToken1.toLowerCase() &&
          parsed.fee === feeTier.fee
        ) {
          matchedIds.push(ids[index].toString());
          matchedAmounts.push(amount.toString());
          totalAmount += amount;
        }
      });

      if (!matchedIds.length) return { hasPosition: false };
      return {
        hasPosition: true,
        positionIds: matchedIds,
        lpBalance: totalAmount.toString(),
        token0: sortedToken0,
        token1: sortedToken1,
        binIds: matchedIds,
        binAmounts: matchedAmounts,
      };
    } catch {
      // 用户输入或自动发现的 Bin tokenIds 可能不存在或不属于当前池子，统一按无仓位处理。
      return { hasPosition: false };
    }
  }

  private async discoverBinPositionIds(input: LiquidityPositionInput, feeTier: LiquidityFeeTier): Promise<bigint[]> {
    const infinity = this.getInfinityConfig();
    if (!feeTier.binStep) return [];
    try {
      const poolId = getPancakeInfinityPoolId({
        currencyA: this.normalizeInfinityCurrency(input.tokenA.address),
        currencyB: this.normalizeInfinityCurrency(input.tokenB.address),
        poolManager: infinity.binPoolManager,
        fee: feeTier.fee,
        parameters: { kind: 'Bin', binStep: feeTier.binStep },
      });
      // Pancake Infinity Bin 仓位由 ERC1155 tokenId 表示，先复用 Pancake explorer API 发现 poolId/binId，再链上校验余额。
      const rows = await fetchPancakeBinPositionRowsByOwner({ chainId: input.chainId, owner: input.account });
      return mapPancakeBinApiRowsToTokenIds(rows, poolId).map((id) => BigInt(id));
    } catch {
      return [];
    }
  }

  private readPositionPoolKey(position: InfinityClPositionLike | readonly unknown[]): InfinityPoolKeyLike | undefined {
    const value = position as InfinityClPositionLike & readonly unknown[];
    if (Array.isArray(value)) return value[0] as InfinityPoolKeyLike | undefined;
    return value.poolKey;
  }

  private readPositionLiquidity(position: InfinityClPositionLike | readonly unknown[]): bigint {
    const value = position as InfinityClPositionLike & readonly unknown[];
    const liquidity = Array.isArray(value) ? value[3] : value.liquidity;
    return typeof liquidity === 'bigint' ? liquidity : BigInt(liquidity?.toString() ?? '0');
  }

  private readBinPosition(position: InfinityBinPositionLike | readonly unknown[]) {
    const value = position as InfinityBinPositionLike & readonly unknown[];
    const currency0 = String((Array.isArray(value) ? value[0] : value.currency0) ?? '').toLowerCase();
    const currency1 = String((Array.isArray(value) ? value[1] : value.currency1) ?? '').toLowerCase();
    const fee = Number((Array.isArray(value) ? value[2] : value.fee) ?? -1);
    const binId = Number((Array.isArray(value) ? value[3] : value.binId) ?? -1);
    return { currency0, currency1, fee, binId };
  }

  private matchesPoolKey(actual: InfinityPoolKeyLike, expected: ReturnType<typeof encodeV4PoolKey>): boolean {
    const getString = (key: InfinityPoolKeyLike, name: keyof InfinityPoolKeyLike, index: number) =>
      String(key[name] ?? key[index] ?? '').toLowerCase();
    const actualFee = Number(actual.fee ?? actual[4]);
    return (
      getString(actual, 'currency0', 0) === expected.currency0.toLowerCase() &&
      getString(actual, 'currency1', 1) === expected.currency1.toLowerCase() &&
      getString(actual, 'hooks', 2) === expected.hooks.toLowerCase() &&
      getString(actual, 'poolManager', 3) === expected.poolManager.toLowerCase() &&
      actualFee === expected.fee &&
      getString(actual, 'parameters', 5) === expected.parameters.toLowerCase()
    );
  }

  private getFeeTier(fee?: number, poolKind?: 'CL' | 'Bin') {
    const selectedFee = fee ?? this.config.feeTiers?.[0]?.fee;
    const feeTier = this.config.feeTiers?.find((tier) => {
      if (tier.fee !== selectedFee) return false;
      return poolKind ? (tier.poolKind ?? 'CL') === poolKind : true;
    });
    if (!feeTier) throw new Error(`${this.config.dexType} requires supported fee tier`);
    return feeTier;
  }

  private normalizeInfinityCurrency(address: string): `0x${string}` {
    if (address.toLowerCase() === ZERO_ADDRESS) return ZERO_ADDRESS;
    return normalizeTokenAddress(address);
  }

  private sortAmounts(input: BuildAddLiquidityInput): SortedAmounts {
    const tokenA = this.normalizeToken(input.tokenA);
    const tokenB = this.normalizeToken(input.tokenB);
    if (tokenA === tokenB) throw new Error('Pancake Infinity token pair must be different');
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
    return this.isNativeToken(token) ? ZERO_ADDRESS : normalizeTokenAddress(token.address);
  }

  private isNativeToken(token: Token): boolean {
    return token.address.toLowerCase() === ZERO_ADDRESS;
  }

  private applySlippage(amount: bigint, slippageBps: number): bigint {
    const safeBps = BigInt(Math.max(0, Math.min(10000, Math.floor(slippageBps))));
    return (amount * (BASIS_POINTS - safeBps)) / BASIS_POINTS;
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
