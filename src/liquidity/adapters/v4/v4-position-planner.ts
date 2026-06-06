import { decodeAbiParameters, encodeAbiParameters, encodeFunctionData } from 'viem';
import { buildBinLiquidityDistribution } from '../../math/bin-liquidity';
import type { V4EncodedPoolKey } from '../../math/pool-key';
import { infinityPositionManagerAbi } from './v4-abis';

export const INFINITY_ACTIONS = {
  CL_INCREASE_LIQUIDITY: '00',
  CL_DECREASE_LIQUIDITY: '01',
  CL_MINT_POSITION: '02',
  CL_BURN_POSITION: '03',
  TAKE_PAIR: '11',
  BIN_ADD_LIQUIDITY: '19',
  BIN_REMOVE_LIQUIDITY: '1a',
  CLOSE_CURRENCY: '12',
} as const;

const poolKeyAbiParameter = {
  type: 'tuple',
  components: [
    { name: 'currency0', type: 'address' },
    { name: 'currency1', type: 'address' },
    { name: 'hooks', type: 'address' },
    { name: 'poolManager', type: 'address' },
    { name: 'fee', type: 'uint24' },
    { name: 'parameters', type: 'bytes32' },
  ],
} as const;

const closeCurrencyAbiParameters = [{ type: 'address' }] as const;
const takePairAbiParameters = [{ type: 'address' }, { type: 'address' }, { type: 'address' }] as const;
const modifyLiquidityPayloadAbiParameters = [{ type: 'bytes' }, { type: 'bytes[]' }] as const;
const clMintAbiParameters = [
  poolKeyAbiParameter,
  { type: 'int24' },
  { type: 'int24' },
  { type: 'uint256' },
  { type: 'uint128' },
  { type: 'uint128' },
  { type: 'address' },
  { type: 'bytes' },
] as const;
const binAddLiquidityAbiParameters = [
  {
    type: 'tuple',
    components: [
      ...poolKeyAbiParameter.components,
    ],
  },
  { type: 'uint128' },
  { type: 'uint128' },
  { type: 'uint128' },
  { type: 'uint128' },
  { type: 'uint256' },
  { type: 'uint256' },
  { type: 'int256[]' },
  { type: 'uint256[]' },
  { type: 'uint256[]' },
  { type: 'address' },
] as const;
const clDecreaseLiquidityAbiParameters = [
  { type: 'uint256' },
  { type: 'uint256' },
  { type: 'uint128' },
  { type: 'uint128' },
  { type: 'bytes' },
] as const;
const clBurnPositionAbiParameters = [
  { type: 'uint256' },
  { type: 'uint128' },
  { type: 'uint128' },
  { type: 'bytes' },
] as const;
const binRemoveLiquidityAbiParameters = [
  poolKeyAbiParameter,
  { type: 'uint128' },
  { type: 'uint128' },
  { type: 'uint256[]' },
  { type: 'uint256[]' },
  { type: 'address' },
] as const;

export interface InfinityPlannerPayload {
  actions: `0x${string}`;
  params: `0x${string}`[];
  payload: `0x${string}`;
}

export interface BuildInfinityClMintPayloadInput {
  poolKey: V4EncodedPoolKey;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  amount0Max: bigint;
  amount1Max: bigint;
  recipient: `0x${string}`;
  hookData?: `0x${string}`;
}

export interface BuildInfinityBinAddLiquidityPayloadInput {
  poolKey: V4EncodedPoolKey;
  amount0: bigint;
  amount1: bigint;
  amount0Min: bigint;
  amount1Min: bigint;
  activeIdDesired: bigint;
  idSlippage: bigint;
  deltaIds: bigint[];
  distributionX: bigint[];
  distributionY: bigint[];
  recipient: `0x${string}`;
}

export interface BuildInfinityBinAddLiquidityPayloadFromRangeInput {
  poolKey: V4EncodedPoolKey;
  amount0: bigint;
  amount1: bigint;
  amount0Min: bigint;
  amount1Min: bigint;
  activeIdDesired: bigint;
  idSlippage: bigint;
  binCountX: number;
  binCountY: number;
  recipient: `0x${string}`;
}

export interface BuildInfinityClDecreaseLiquidityPayloadInput {
  poolKey: V4EncodedPoolKey;
  tokenId: bigint;
  liquidity: bigint;
  amount0Min: bigint;
  amount1Min: bigint;
  recipient: `0x${string}`;
  hookData?: `0x${string}`;
}

export interface BuildInfinityClCollectFeesPayloadInput {
  poolKey: V4EncodedPoolKey;
  tokenId: bigint;
  recipient: `0x${string}`;
  hookData?: `0x${string}`;
}

export interface BuildInfinityClBurnPositionPayloadInput {
  poolKey: V4EncodedPoolKey;
  tokenId: bigint;
  amount0Min: bigint;
  amount1Min: bigint;
  recipient: `0x${string}`;
  hookData?: `0x${string}`;
}

export interface BuildInfinityBinRemoveLiquidityPayloadInput {
  poolKey: V4EncodedPoolKey;
  amount0Min: bigint;
  amount1Min: bigint;
  ids: bigint[];
  amounts: bigint[];
  owner: `0x${string}`;
  recipient: `0x${string}`;
}

function toPoolKeyValue(poolKey: V4EncodedPoolKey) {
  return {
    currency0: poolKey.currency0,
    currency1: poolKey.currency1,
    hooks: poolKey.hooks,
    poolManager: poolKey.poolManager,
    fee: poolKey.fee,
    parameters: poolKey.parameters,
  };
}

function concatActions(actions: Array<(typeof INFINITY_ACTIONS)[keyof typeof INFINITY_ACTIONS]>): `0x${string}` {
  return `0x${actions.join('')}`;
}

function encodeCloseCurrency(currency: `0x${string}`): `0x${string}` {
  return encodeAbiParameters(closeCurrencyAbiParameters, [currency]);
}

function encodeTakePair(poolKey: V4EncodedPoolKey, recipient: `0x${string}`): `0x${string}` {
  return encodeAbiParameters(takePairAbiParameters, [poolKey.currency0, poolKey.currency1, recipient]);
}

function encodePayload(actions: `0x${string}`, params: `0x${string}`[]): `0x${string}` {
  return encodeAbiParameters(modifyLiquidityPayloadAbiParameters, [actions, params]);
}

export function decodeInfinityPlannerPayload(payload: `0x${string}`): [`0x${string}`, `0x${string}`[]] {
  return decodeAbiParameters(modifyLiquidityPayloadAbiParameters, payload) as [`0x${string}`, `0x${string}`[]];
}

export function buildInfinityClMintPayload(input: BuildInfinityClMintPayloadInput): InfinityPlannerPayload {
  const actions = concatActions([
    INFINITY_ACTIONS.CL_MINT_POSITION,
    INFINITY_ACTIONS.CLOSE_CURRENCY,
    INFINITY_ACTIONS.CLOSE_CURRENCY,
  ]);
  const params = [
    encodeAbiParameters(clMintAbiParameters, [
      toPoolKeyValue(input.poolKey),
      input.tickLower,
      input.tickUpper,
      input.liquidity,
      input.amount0Max,
      input.amount1Max,
      input.recipient,
      input.hookData ?? '0x',
    ]),
    encodeCloseCurrency(input.poolKey.currency0),
    encodeCloseCurrency(input.poolKey.currency1),
  ];

  return {
    actions,
    params,
    payload: encodePayload(actions, params),
  };
}

export function buildInfinityBinAddLiquidityPayload(
  input: BuildInfinityBinAddLiquidityPayloadInput,
): InfinityPlannerPayload {
  const actions = concatActions([
    INFINITY_ACTIONS.BIN_ADD_LIQUIDITY,
    INFINITY_ACTIONS.CLOSE_CURRENCY,
    INFINITY_ACTIONS.CLOSE_CURRENCY,
  ]);
  const params = [
    encodeAbiParameters(binAddLiquidityAbiParameters, [
      toPoolKeyValue(input.poolKey),
      input.amount0,
      input.amount1,
      input.amount0Min,
      input.amount1Min,
      input.activeIdDesired,
      input.idSlippage,
      input.deltaIds,
      input.distributionX,
      input.distributionY,
      input.recipient,
    ]),
    encodeCloseCurrency(input.poolKey.currency0),
    encodeCloseCurrency(input.poolKey.currency1),
  ];

  return {
    actions,
    params,
    payload: encodePayload(actions, params),
  };
}

export function buildInfinityBinAddLiquidityPayloadFromRange(
  input: BuildInfinityBinAddLiquidityPayloadFromRangeInput,
): InfinityPlannerPayload {
  const distribution = buildBinLiquidityDistribution({
    activeId: input.activeIdDesired,
    binCountX: input.binCountX,
    binCountY: input.binCountY,
  });

  return buildInfinityBinAddLiquidityPayload({
    poolKey: input.poolKey,
    amount0: input.amount0,
    amount1: input.amount1,
    amount0Min: input.amount0Min,
    amount1Min: input.amount1Min,
    activeIdDesired: input.activeIdDesired,
    idSlippage: input.idSlippage,
    deltaIds: distribution.deltaIds,
    distributionX: distribution.distributionX,
    distributionY: distribution.distributionY,
    recipient: input.recipient,
  });
}

export function buildInfinityClDecreaseLiquidityPayload(
  input: BuildInfinityClDecreaseLiquidityPayloadInput,
): InfinityPlannerPayload {
  const actions = concatActions([INFINITY_ACTIONS.CL_DECREASE_LIQUIDITY, INFINITY_ACTIONS.TAKE_PAIR]);
  const params = [
    encodeAbiParameters(clDecreaseLiquidityAbiParameters, [
      input.tokenId,
      input.liquidity,
      input.amount0Min,
      input.amount1Min,
      input.hookData ?? '0x',
    ]),
    encodeTakePair(input.poolKey, input.recipient),
  ];

  return {
    actions,
    params,
    payload: encodePayload(actions, params),
  };
}

export function buildInfinityClCollectFeesPayload(input: BuildInfinityClCollectFeesPayloadInput): InfinityPlannerPayload {
  const actions = concatActions([INFINITY_ACTIONS.CL_INCREASE_LIQUIDITY, INFINITY_ACTIONS.TAKE_PAIR]);
  const params = [
    // Pancake Infinity CLPositionManager 明确支持用 0 liquidity 的 increase 结算仓位手续费。
    encodeAbiParameters(clDecreaseLiquidityAbiParameters, [
      input.tokenId,
      0n,
      0n,
      0n,
      input.hookData ?? '0x',
    ]),
    encodeTakePair(input.poolKey, input.recipient),
  ];

  return {
    actions,
    params,
    payload: encodePayload(actions, params),
  };
}

export function buildInfinityClBurnPositionPayload(input: BuildInfinityClBurnPositionPayloadInput): InfinityPlannerPayload {
  const actions = concatActions([INFINITY_ACTIONS.CL_BURN_POSITION, INFINITY_ACTIONS.TAKE_PAIR]);
  const params = [
    encodeAbiParameters(clBurnPositionAbiParameters, [
      input.tokenId,
      input.amount0Min,
      input.amount1Min,
      input.hookData ?? '0x',
    ]),
    encodeTakePair(input.poolKey, input.recipient),
  ];

  return {
    actions,
    params,
    payload: encodePayload(actions, params),
  };
}

export function buildInfinityBinRemoveLiquidityPayload(
  input: BuildInfinityBinRemoveLiquidityPayloadInput,
): InfinityPlannerPayload {
  const actions = concatActions([INFINITY_ACTIONS.BIN_REMOVE_LIQUIDITY, INFINITY_ACTIONS.TAKE_PAIR]);
  const params = [
    encodeAbiParameters(binRemoveLiquidityAbiParameters, [
      toPoolKeyValue(input.poolKey),
      input.amount0Min,
      input.amount1Min,
      input.ids,
      input.amounts,
      input.owner,
    ]),
    encodeTakePair(input.poolKey, input.recipient),
  ];

  return {
    actions,
    params,
    payload: encodePayload(actions, params),
  };
}

export function buildInfinityModifyLiquiditiesCalldata(
  payload: `0x${string}`,
  deadline: bigint,
): `0x${string}` {
  return encodeFunctionData({
    abi: infinityPositionManagerAbi,
    functionName: 'modifyLiquidities',
    args: [payload, deadline],
  });
}
