import { encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chains';
import { createInternalPublicClient } from '../../../../domains/quotes/internal/internal-public-client';
import { executeAggregateReadPlan } from '../../../../domains/rpc/aggregate-read-plan';
import type { ReadMulticallClient } from '../../../../domains/rpc/read-multicall';
import type { Token } from '../../../../domains/routefi/types';
import { decimalToUnits } from '../../../../../../shared/amount';
import { getAmountsForLiquidity, getBurnAmountsWithSlippage, getFullRangeTicks } from '../../math/ticks';
import type {
  BuildAddLiquidityInput,
  BuildBurnPositionInput,
  BuildCollectFeesInput,
  BuildIncreaseLiquidityInput,
  BuildRemoveLiquidityInput,
  LiquidityDexConfig,
  LiquidityPairInput,
  LiquidityPoolLookupResult,
  LiquidityPositionInput,
  LiquidityTxPlan,
  LiquidityUserPositionResult,
} from '../../types';
import type { LiquidityAdapter } from '../liquidity-adapter';
import { v3FactoryAbi, v3PositionManagerAbi } from './v3-abis';
import {
  buildV3ExplicitPositionReadPlan,
  buildV3OwnerTokenIdsReadPlan,
  buildV3PoolReadPlan,
  buildV3PositionsReadPlan,
  readV3ExplicitPositionValues,
  readV3OwnerTokenIds,
  readV3PoolValues,
  readV3Positions,
  type V3PositionReadValues,
} from './v3-read-plan';

const DEFAULT_DEADLINE_SECONDS = 20 * 60;
const BASIS_POINTS = 10000n;
const MAX_UINT128 = (1n << 128n) - 1n;
const MAX_V3_POSITION_SCAN = 50;

interface V3ReadClient extends ReadMulticallClient {
  readContract(args: {
    address: `0x${string}`;
    abi: readonly unknown[];
    functionName: string;
    args?: readonly unknown[];
  }): Promise<unknown>;
}

export interface V3LiquidityAdapterOptions {
  config: LiquidityDexConfig;
  client?: V3ReadClient;
  now?: () => number;
}

interface SortedTokenAmounts {
  token0: `0x${string}`;
  token1: `0x${string}`;
  amount0: bigint;
  amount1: bigint;
  amount0Min: bigint;
  amount1Min: bigint;
  nativeValue: bigint;
}

function normalizeAddress(address: string): `0x${string}` {
  return address.toLowerCase() as `0x${string}`;
}

function isNativeToken(token: Token): boolean {
  return token.address.toLowerCase() === ZERO_ADDRESS;
}

function applySlippage(amount: bigint, slippageBps: number): bigint {
  const safeBps = BigInt(Math.max(0, Math.min(10000, Math.floor(slippageBps))));
  return (amount * (BASIS_POINTS - safeBps)) / BASIS_POINTS;
}

function percentOf(amount: bigint, percentBps: number): bigint {
  const safeBps = BigInt(Math.max(0, Math.min(10000, Math.floor(percentBps))));
  return (amount * safeBps) / BASIS_POINTS;
}

function deadline(now: () => number): bigint {
  return BigInt(Math.floor(now() / 1000) + DEFAULT_DEADLINE_SECONDS);
}

export class V3LiquidityAdapter implements LiquidityAdapter {
  readonly dexType: LiquidityAdapter['dexType'];
  private readonly config: LiquidityDexConfig;
  private readonly client: V3ReadClient;
  private readonly now: () => number;

  constructor(options: V3LiquidityAdapterOptions) {
    this.config = options.config;
    this.dexType = options.config.dexType;
    this.client = options.client ?? createInternalPublicClient(options.config.chainId);
    this.now = options.now ?? Date.now;
  }

  async getPool(input: LiquidityPairInput): Promise<LiquidityPoolLookupResult> {
    this.assertFactory();
    const fee = input.fee ?? this.config.feeTiers?.[0]?.fee;
    if (!fee) throw new Error(`${this.config.dexType} requires fee tier`);
    const tokenA = this.normalizeTokenAddress(input.tokenA);
    const tokenB = this.normalizeTokenAddress(input.tokenB);
    const pool = normalizeAddress(
      (await this.client.readContract({
        address: this.config.factory!,
        abi: v3FactoryAbi,
        functionName: 'getPool',
        args: [tokenA, tokenB, fee],
      })) as string,
    );
    if (pool.toLowerCase() === ZERO_ADDRESS) return { status: 'missing' };

    const poolValues = await this.readPoolValues(pool);

    return {
      status: 'exists',
      poolAddress: pool,
      token0: poolValues.token0,
      token1: poolValues.token1,
      totalSupply: poolValues.liquidity.toString(),
      sqrtPriceX96: poolValues.sqrtPriceX96.toString(),
      currentTick: poolValues.currentTick,
    };
  }

  async getUserPosition(input: LiquidityPositionInput): Promise<LiquidityUserPositionResult> {
    const positions = input.positionId
      ? await this.readExplicitPosition(input)
      : await this.readMatchingOwnerPositions(input);
    if (!positions.length) return { hasPosition: false };

    const liquidity = positions.reduce((sum, position) => sum + position.liquidity, 0n);
    const tokensOwed0 = positions.reduce((sum, position) => sum + position.tokensOwed0, 0n);
    const tokensOwed1 = positions.reduce((sum, position) => sum + position.tokensOwed1, 0n);
    const pool = await this.getPool(input);
    const withdrawable = pool.status === 'exists' && pool.sqrtPriceX96
      ? this.estimateWithdrawableAmounts(BigInt(pool.sqrtPriceX96), positions)
      : undefined;
    return {
      hasPosition: liquidity > 0n || tokensOwed0 > 0n || tokensOwed1 > 0n,
      positionIds: positions.map((position) => position.positionId),
      selectedPosition: positions.length === 1
        ? {
            positionId: positions[0].positionId,
            token0: positions[0].token0,
            token1: positions[0].token1,
            fee: positions[0].fee,
            tickLower: positions[0].tickLower,
            tickUpper: positions[0].tickUpper,
            liquidityRaw: positions[0].liquidity.toString(),
          }
        : undefined,
      lpBalance: liquidity.toString(),
      token0: positions[0].token0,
      token1: positions[0].token1,
      reserve0: tokensOwed0.toString(),
      reserve1: tokensOwed1.toString(),
      withdrawable0: withdrawable?.amount0.toString(),
      withdrawable1: withdrawable?.amount1.toString(),
    };
  }

  async buildIncreaseLiquidityTx(input: BuildIncreaseLiquidityInput): Promise<LiquidityTxPlan> {
    // 追加已有 V3 仓位必须绑定用户持有且匹配当前币对/费率的 tokenId，避免误把输入金额加到错误 NFT。
    const positions = await this.readExplicitPosition(input);
    if (!positions.length) {
      throw new Error(`${this.config.dexType} position is not owned or does not match current pair`);
    }
    const sorted = this.sortAmounts(input);
    const increaseData = encodeFunctionData({
      abi: v3PositionManagerAbi,
      functionName: 'increaseLiquidity',
      args: [
        {
          tokenId: BigInt(input.positionId),
          amount0Desired: sorted.amount0,
          amount1Desired: sorted.amount1,
          amount0Min: sorted.amount0Min,
          amount1Min: sorted.amount1Min,
          deadline: deadline(this.now),
        },
      ],
    });
    return {
      to: this.getPositionManager(),
      value: sorted.nativeValue,
      data: sorted.nativeValue > 0n
        ? this.encodeMulticall([increaseData, this.encodeRefundNative()])
        : increaseData,
      description: `${this.config.label} increase liquidity`,
    };
  }

  async buildAddLiquidityTx(input: BuildAddLiquidityInput): Promise<LiquidityTxPlan> {
    const fee = this.getFee(input);
    const tickSpacing = this.getTickSpacing(fee);
    const fullRange = getFullRangeTicks(tickSpacing);
    const tickLower = input.tickLower ?? fullRange.tickLower;
    const tickUpper = input.tickUpper ?? fullRange.tickUpper;
    this.assertUsableTickRange(tickLower, tickUpper, tickSpacing);
    const sorted = this.sortAmounts(input);

    const mintData = encodeFunctionData({
      abi: v3PositionManagerAbi,
      functionName: 'mint',
      args: [
        {
          token0: sorted.token0,
          token1: sorted.token1,
          fee,
          tickLower,
          tickUpper,
          amount0Desired: sorted.amount0,
          amount1Desired: sorted.amount1,
          amount0Min: sorted.amount0Min,
          amount1Min: sorted.amount1Min,
          recipient: input.account,
          deadline: deadline(this.now),
        },
      ],
    });
    const calls: `0x${string}`[] = [];
    if (input.initialSqrtPriceX96) {
      calls.push(encodeFunctionData({
        abi: v3PositionManagerAbi,
        functionName: 'createAndInitializePoolIfNecessary',
        args: [sorted.token0, sorted.token1, fee, BigInt(input.initialSqrtPriceX96)],
      }));
    }
    calls.push(mintData);
    // 原生币作为 value 发送时，实际铸造/追加数量可能小于 desired，必须在同一 multicall 退回余款。
    if (sorted.nativeValue > 0n) calls.push(this.encodeRefundNative());
    const data = calls.length > 1 ? this.encodeMulticall(calls) : mintData;

    return {
      to: this.getPositionManager(),
      value: sorted.nativeValue,
      data,
      description: `${this.config.label} mint liquidity`,
    };
  }

  async buildRemoveLiquidityTx(input: BuildRemoveLiquidityInput): Promise<LiquidityTxPlan> {
    if (!input.positionId) throw new Error(`${this.config.dexType} requires position id`);
    const position = await this.readOwnedMatchingPosition(input);
    const liquidity = percentOf(position.liquidity, input.percentBps);
    if (liquidity <= 0n) throw new Error(`${this.config.dexType} remove liquidity amount is zero`);
    const pool = await this.getPool(input);
    if (pool.status !== 'exists' || !pool.sqrtPriceX96) {
      throw new Error(`${this.config.dexType} pool price is unavailable`);
    }
    const minimums = getBurnAmountsWithSlippage({
      sqrtRatioCurrentX96: BigInt(pool.sqrtPriceX96),
      tickLower: position.tickLower,
      tickUpper: position.tickUpper,
      liquidity,
      slippageBps: input.slippageBps,
    });
    const amount0Min = minimums.amount0;
    const amount1Min = minimums.amount1;
    const calls = [
      encodeFunctionData({
        abi: v3PositionManagerAbi,
        functionName: 'decreaseLiquidity',
        args: [
          {
            tokenId: BigInt(input.positionId),
            liquidity,
            amount0Min,
            amount1Min,
            deadline: deadline(this.now),
          },
        ],
      }),
      ...this.buildCollectCalls(input, position, amount0Min, amount1Min),
    ];
    return {
      to: this.getPositionManager(),
      data: this.encodeMulticall(calls),
      description: `${this.config.label} decrease and collect liquidity`,
    };
  }

  async buildCollectFeesTx(input: BuildCollectFeesInput): Promise<LiquidityTxPlan> {
    if (!input.positionId) throw new Error(`${this.config.dexType} requires position id`);
    const position = await this.readOwnedMatchingPosition(input);
    const calls = this.buildCollectCalls(input, position, 0n, 0n);
    return {
      to: this.getPositionManager(),
      data: calls.length > 1 ? this.encodeMulticall(calls) : calls[0],
      description: `${this.config.label} collect fees`,
    };
  }

  async buildBurnPositionTx(input: BuildBurnPositionInput): Promise<LiquidityTxPlan> {
    if (!input.positionId) throw new Error(`${this.config.dexType} requires position id`);
    const position = await this.readOwnedMatchingPosition(input);
    if (position.liquidity > 0n || position.tokensOwed0 > 0n || position.tokensOwed1 > 0n) {
      throw new Error(`${this.config.dexType} position must be empty before burn`);
    }
    return {
      to: this.getPositionManager(),
      data: encodeFunctionData({
        abi: v3PositionManagerAbi,
        functionName: 'burn',
        args: [BigInt(input.positionId)],
      }),
      description: `${this.config.label} burn position`,
    };
  }

  private normalizeTokenAddress(token: Token): `0x${string}` {
    if (!isNativeToken(token)) return normalizeAddress(token.address);
    if (!this.config.wrappedNative) throw new Error(`${this.config.dexType} misses wrapped native token`);
    return normalizeAddress(this.config.wrappedNative);
  }

  private encodeMulticall(calls: `0x${string}`[]): `0x${string}` {
    return encodeFunctionData({
      abi: v3PositionManagerAbi,
      functionName: 'multicall',
      args: [calls],
    });
  }

  private encodeRefundNative(): `0x${string}` {
    return encodeFunctionData({
      abi: v3PositionManagerAbi,
      functionName: 'refundETH',
    });
  }

  private buildCollectCalls(
    input: BuildCollectFeesInput | BuildRemoveLiquidityInput,
    position: V3PositionReadValues,
    amount0Min: bigint,
    amount1Min: bigint,
  ): `0x${string}`[] {
    const hasNative = isNativeToken(input.tokenA) || isNativeToken(input.tokenB);
    const calls: `0x${string}`[] = [encodeFunctionData({
      abi: v3PositionManagerAbi,
      functionName: 'collect',
      args: [
        {
          tokenId: BigInt(input.positionId!),
          // PositionManager 将零地址解释为自身，随后才能把 WETH 解包为用户选择的原生币。
          recipient: hasNative ? ZERO_ADDRESS : input.account,
          amount0Max: MAX_UINT128,
          amount1Max: MAX_UINT128,
        },
      ],
    })];
    if (!hasNative) return calls;

    const wrappedNative = this.config.wrappedNative
      ? normalizeAddress(this.config.wrappedNative)
      : undefined;
    if (!wrappedNative || (position.token0 !== wrappedNative && position.token1 !== wrappedNative)) {
      throw new Error(`${this.config.dexType} position does not contain wrapped native token`);
    }
    const wrappedIsToken0 = position.token0 === wrappedNative;
    const otherToken = wrappedIsToken0 ? position.token1 : position.token0;
    calls.push(
      encodeFunctionData({
        abi: v3PositionManagerAbi,
        functionName: 'unwrapWETH9',
        args: [wrappedIsToken0 ? amount0Min : amount1Min, input.account],
      }),
      encodeFunctionData({
        abi: v3PositionManagerAbi,
        functionName: 'sweepToken',
        args: [otherToken, wrappedIsToken0 ? amount1Min : amount0Min, input.account],
      }),
    );
    return calls;
  }

  private sortAmounts(input: BuildAddLiquidityInput | BuildIncreaseLiquidityInput): SortedTokenAmounts {
    const tokenA = this.normalizeTokenAddress(input.tokenA);
    const tokenB = this.normalizeTokenAddress(input.tokenB);
    if (tokenA === tokenB) throw new Error('V3 token pair must be different');

    const amountA = BigInt(decimalToUnits(input.amountA, input.tokenA.decimals));
    const amountB = BigInt(decimalToUnits(input.amountB, input.tokenB.decimals));
    const amountAMin = applySlippage(amountA, input.slippageBps);
    const amountBMin = applySlippage(amountB, input.slippageBps);
    const tokenAIsToken0 = tokenA.toLowerCase() < tokenB.toLowerCase();
    const nativeValue = isNativeToken(input.tokenA) ? amountA : isNativeToken(input.tokenB) ? amountB : 0n;

    return {
      token0: tokenAIsToken0 ? tokenA : tokenB,
      token1: tokenAIsToken0 ? tokenB : tokenA,
      amount0: tokenAIsToken0 ? amountA : amountB,
      amount1: tokenAIsToken0 ? amountB : amountA,
      amount0Min: tokenAIsToken0 ? amountAMin : amountBMin,
      amount1Min: tokenAIsToken0 ? amountBMin : amountAMin,
      nativeValue,
    };
  }

  private async readExplicitPosition(input: LiquidityPositionInput): Promise<V3PositionReadValues[]> {
    if (!input.positionId) return [];
    const aggregate = await executeAggregateReadPlan({
      chainId: this.config.chainId,
      source: 'liquidity:v3:position-explicit',
      client: this.client,
      plan: buildV3ExplicitPositionReadPlan({
        positionManager: this.getPositionManager(),
        positionId: input.positionId,
      }),
    });
    const { owner, position } = readV3ExplicitPositionValues(aggregate);
    return owner === normalizeAddress(input.account) && this.matchesPosition(input, position) ? [position] : [];
  }

  private async readOwnedMatchingPosition(input: LiquidityPositionInput): Promise<V3PositionReadValues> {
    const [position] = await this.readExplicitPosition(input);
    if (!position) {
      throw new Error(`${this.config.dexType} position is not owned or does not match current pair`);
    }
    return position;
  }

  private async readMatchingOwnerPositions(input: LiquidityPositionInput): Promise<V3PositionReadValues[]> {
    const balance = (await this.client.readContract({
      address: this.getPositionManager(),
      abi: v3PositionManagerAbi,
      functionName: 'balanceOf',
      args: [input.account],
    })) as bigint;
    const scanCount = Math.min(Number(balance), MAX_V3_POSITION_SCAN);
    if (scanCount <= 0) return [];

    const tokenIdsAggregate = await executeAggregateReadPlan({
      chainId: this.config.chainId,
      source: 'liquidity:v3:owner-token-ids',
      client: this.client,
      plan: buildV3OwnerTokenIdsReadPlan({
        positionManager: this.getPositionManager(),
        account: input.account,
        count: scanCount,
      }),
    });
    const tokenIds = readV3OwnerTokenIds(tokenIdsAggregate, scanCount).map((tokenId) => tokenId.toString());
    const positionsAggregate = await executeAggregateReadPlan({
      chainId: this.config.chainId,
      source: 'liquidity:v3:owner-positions',
      client: this.client,
      plan: buildV3PositionsReadPlan({
        positionManager: this.getPositionManager(),
        positionIds: tokenIds,
      }),
    });
    const positions = readV3Positions(positionsAggregate, tokenIds);
    // 只在用户已选定 pair + fee 后过滤当前 pair 的仓位，不做全局资产页式扫描展示。
    return positions.filter((position) => this.matchesPosition(input, position));
  }

  private matchesPosition(input: LiquidityPairInput, position: V3PositionReadValues): boolean {
    const tokenA = this.normalizeTokenAddress(input.tokenA);
    const tokenB = this.normalizeTokenAddress(input.tokenB);
    const fee = this.getFee(input);
    return (
      position.fee === fee &&
      ((position.token0 === tokenA && position.token1 === tokenB) || (position.token0 === tokenB && position.token1 === tokenA))
    );
  }

  private estimateWithdrawableAmounts(
    sqrtRatioCurrentX96: bigint,
    positions: V3PositionReadValues[],
  ): { amount0: bigint; amount1: bigint } {
    // 页面会按用户选择的撤出比例再次折算，这里只返回当前仓位全量可撤出的 token0/token1。
    return positions.reduce(
      (sum, position) => {
        const amounts = getAmountsForLiquidity({
          sqrtRatioCurrentX96,
          tickLower: position.tickLower,
          tickUpper: position.tickUpper,
          liquidity: position.liquidity,
        });
        return {
          amount0: sum.amount0 + amounts.amount0,
          amount1: sum.amount1 + amounts.amount1,
        };
      },
      { amount0: 0n, amount1: 0n },
    );
  }

  private getFee(input: LiquidityPairInput): number {
    const fee = input.fee ?? this.config.feeTiers?.[0]?.fee;
    if (!fee) throw new Error(`${this.config.dexType} requires fee tier`);
    return fee;
  }

  private getTickSpacing(fee: number): number {
    const tier = this.config.feeTiers?.find((item) => item.fee === fee);
    if (!tier?.tickSpacing) throw new Error(`${this.config.dexType} misses tick spacing`);
    return tier.tickSpacing;
  }

  private assertUsableTickRange(tickLower: number, tickUpper: number, tickSpacing: number): void {
    if (!Number.isInteger(tickLower) || !Number.isInteger(tickUpper) || tickLower >= tickUpper) {
      throw new Error(`${this.config.dexType} invalid tick range`);
    }
    if (tickLower % tickSpacing !== 0 || tickUpper % tickSpacing !== 0) {
      throw new Error(`${this.config.dexType} tick range must align with tick spacing`);
    }
  }

  private getPositionManager(): `0x${string}` {
    if (!this.config.positionManager) throw new Error(`${this.config.dexType} misses position manager address`);
    return this.config.positionManager;
  }

  private assertFactory(): void {
    if (!this.config.factory) throw new Error(`${this.config.dexType} misses factory address`);
  }

  private async readPoolValues(pool: `0x${string}`) {
    const aggregate = await executeAggregateReadPlan({
      chainId: this.config.chainId,
      source: 'liquidity:v3:pool',
      client: this.client,
      plan: buildV3PoolReadPlan(pool),
    });
    return readV3PoolValues(aggregate);
  }
}
