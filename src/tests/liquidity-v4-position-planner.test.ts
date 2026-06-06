import { decodeAbiParameters, decodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../config/chains';
import {
  buildInfinityBinAddLiquidityPayload,
  buildInfinityBinAddLiquidityPayloadFromRange,
  buildInfinityBinRemoveLiquidityPayload,
  buildInfinityClCollectFeesPayload,
  buildInfinityClBurnPositionPayload,
  buildInfinityClDecreaseLiquidityPayload,
  buildInfinityClMintPayload,
  buildInfinityModifyLiquiditiesCalldata,
  decodeInfinityPlannerPayload,
  INFINITY_ACTIONS,
} from '../liquidity/adapters/v4/v4-position-planner';
import { infinityPositionManagerAbi } from '../liquidity/adapters/v4/v4-abis';
import { encodeV4PoolKey } from '../liquidity/math/pool-key';

const token = '0x55d398326f99059ff775485246999027b3197955';
const clPoolManager = '0x000000000004444c5dc75cB358380D2e3dE08A90';
const binPoolManager = '0xC697d2898e0D09264376196696c51D7aBbbAA4a9';
const recipient = '0x1111111111111111111111111111111111111111';
const closeCurrencyAbiParameters = [{ type: 'address' }] as const;
const takePairAbiParameters = [{ type: 'address' }, { type: 'address' }, { type: 'address' }] as const;

describe('Pancake Infinity position planner', () => {
  it('builds official CL_MINT_POSITION payload with close-currency actions', () => {
    const poolKey = encodeV4PoolKey({
      currencyA: ZERO_ADDRESS,
      currencyB: token,
      poolManager: clPoolManager,
      fee: 335,
      parameters: { kind: 'CL', tickSpacing: 10 },
    });

    const plan = buildInfinityClMintPayload({
      poolKey,
      tickLower: -100,
      tickUpper: 100,
      liquidity: 123n,
      amount0Max: 456n,
      amount1Max: 789n,
      recipient,
    });

    expect(plan.actions).toBe(`0x${INFINITY_ACTIONS.CL_MINT_POSITION}${INFINITY_ACTIONS.CLOSE_CURRENCY}${INFINITY_ACTIONS.CLOSE_CURRENCY}`);
    expect(plan.params).toHaveLength(3);
    expect(decodeInfinityPlannerPayload(plan.payload)).toEqual([plan.actions, plan.params]);
    expect(decodeAbiParameters(closeCurrencyAbiParameters, plan.params[1])[0]).toBe(poolKey.currency0);
    expect(decodeAbiParameters(closeCurrencyAbiParameters, plan.params[2])[0]).toBe(poolKey.currency1);

    const calldata = buildInfinityModifyLiquiditiesCalldata(plan.payload, 999n);
    expect(decodeFunctionData({ abi: infinityPositionManagerAbi, data: calldata })).toEqual({
      functionName: 'modifyLiquidities',
      args: [plan.payload, 999n],
    });
  });

  it('builds official BIN_ADD_LIQUIDITY payload with Pancake Infinity action code', () => {
    const poolKey = encodeV4PoolKey({
      currencyA: ZERO_ADDRESS,
      currencyB: token,
      poolManager: binPoolManager,
      fee: 335,
      parameters: { kind: 'Bin', binStep: 10 },
    });

    const plan = buildInfinityBinAddLiquidityPayload({
      poolKey,
      amount0: 100n,
      amount1: 200n,
      amount0Min: 90n,
      amount1Min: 180n,
      activeIdDesired: 8388608n,
      idSlippage: 1n,
      deltaIds: [-1n, 0n, 1n],
      distributionX: [0n, 50_000_000_000_000_000_000n, 50_000_000_000_000_000_000n],
      distributionY: [50_000_000_000_000_000_000n, 50_000_000_000_000_000_000n, 0n],
      recipient,
    });

    expect(plan.actions).toBe(`0x${INFINITY_ACTIONS.BIN_ADD_LIQUIDITY}${INFINITY_ACTIONS.CLOSE_CURRENCY}${INFINITY_ACTIONS.CLOSE_CURRENCY}`);
    expect(plan.params).toHaveLength(3);
    expect(decodeInfinityPlannerPayload(plan.payload)).toEqual([plan.actions, plan.params]);
    expect(decodeAbiParameters(closeCurrencyAbiParameters, plan.params[1])[0]).toBe(poolKey.currency0);
    expect(decodeAbiParameters(closeCurrencyAbiParameters, plan.params[2])[0]).toBe(poolKey.currency1);
  });

  it('builds Bin add-liquidity payload from active id and bin counts', () => {
    const poolKey = encodeV4PoolKey({
      currencyA: ZERO_ADDRESS,
      currencyB: token,
      poolManager: binPoolManager,
      fee: 335,
      parameters: { kind: 'Bin', binStep: 10 },
    });
    const manual = buildInfinityBinAddLiquidityPayload({
      poolKey,
      amount0: 100n,
      amount1: 200n,
      amount0Min: 90n,
      amount1Min: 180n,
      activeIdDesired: 8388608n,
      idSlippage: 1n,
      deltaIds: [-1n, 0n, 1n],
      distributionX: [0n, 500000000000000000n, 500000000000000000n],
      distributionY: [500000000000000000n, 500000000000000000n, 0n],
      recipient,
    });

    expect(
      buildInfinityBinAddLiquidityPayloadFromRange({
        poolKey,
        amount0: 100n,
        amount1: 200n,
        amount0Min: 90n,
        amount1Min: 180n,
        activeIdDesired: 8388608n,
        idSlippage: 1n,
        binCountX: 2,
        binCountY: 2,
        recipient,
      }),
    ).toEqual(manual);
  });

  it('builds CL_DECREASE_LIQUIDITY payload and takes both pool currencies', () => {
    const poolKey = encodeV4PoolKey({
      currencyA: ZERO_ADDRESS,
      currencyB: token,
      poolManager: clPoolManager,
      fee: 335,
      parameters: { kind: 'CL', tickSpacing: 10 },
    });

    const plan = buildInfinityClDecreaseLiquidityPayload({
      poolKey,
      tokenId: 123n,
      liquidity: 456n,
      amount0Min: 10n,
      amount1Min: 20n,
      recipient,
    });

    expect(plan.actions).toBe(`0x${INFINITY_ACTIONS.CL_DECREASE_LIQUIDITY}${INFINITY_ACTIONS.TAKE_PAIR}`);
    expect(plan.params).toHaveLength(2);
    expect(decodeInfinityPlannerPayload(plan.payload)).toEqual([plan.actions, plan.params]);
    expect(decodeAbiParameters(takePairAbiParameters, plan.params[1])).toEqual([
      poolKey.currency0,
      poolKey.currency1,
      recipient,
    ]);
  });

  it('builds CL collect-fees payload with zero-liquidity increase and takes both currencies', () => {
    const poolKey = encodeV4PoolKey({
      currencyA: ZERO_ADDRESS,
      currencyB: token,
      poolManager: clPoolManager,
      fee: 335,
      parameters: { kind: 'CL', tickSpacing: 10 },
    });
    const plan = buildInfinityClCollectFeesPayload({
      poolKey,
      tokenId: 123n,
      recipient,
    });

    expect(plan.actions).toBe('0x0011');
    expect(decodeInfinityPlannerPayload(plan.payload)).toEqual([plan.actions, plan.params]);
  });

  it('builds CL_BURN_POSITION payload and takes both pool currencies', () => {
    const poolKey = encodeV4PoolKey({
      currencyA: ZERO_ADDRESS,
      currencyB: token,
      poolManager: clPoolManager,
      fee: 335,
      parameters: { kind: 'CL', tickSpacing: 10 },
    });

    const plan = buildInfinityClBurnPositionPayload({
      poolKey,
      tokenId: 123n,
      amount0Min: 10n,
      amount1Min: 20n,
      recipient,
    });

    expect(plan.actions).toBe(`0x${INFINITY_ACTIONS.CL_BURN_POSITION}${INFINITY_ACTIONS.TAKE_PAIR}`);
    expect(plan.params).toHaveLength(2);
    expect(decodeInfinityPlannerPayload(plan.payload)).toEqual([plan.actions, plan.params]);
    expect(decodeAbiParameters(takePairAbiParameters, plan.params[1])[2]).toBe(recipient);
  });

  it('builds BIN_REMOVE_LIQUIDITY payload and takes both pool currencies', () => {
    const poolKey = encodeV4PoolKey({
      currencyA: ZERO_ADDRESS,
      currencyB: token,
      poolManager: binPoolManager,
      fee: 335,
      parameters: { kind: 'Bin', binStep: 10 },
    });

    const plan = buildInfinityBinRemoveLiquidityPayload({
      poolKey,
      amount0Min: 10n,
      amount1Min: 20n,
      ids: [8388607n, 8388608n],
      amounts: [100n, 200n],
      owner: recipient,
      recipient,
    });

    expect(plan.actions).toBe(`0x${INFINITY_ACTIONS.BIN_REMOVE_LIQUIDITY}${INFINITY_ACTIONS.TAKE_PAIR}`);
    expect(plan.params).toHaveLength(2);
    expect(decodeInfinityPlannerPayload(plan.payload)).toEqual([plan.actions, plan.params]);
    expect(decodeAbiParameters(takePairAbiParameters, plan.params[1])).toEqual([
      poolKey.currency0,
      poolKey.currency1,
      recipient,
    ]);
  });
});
