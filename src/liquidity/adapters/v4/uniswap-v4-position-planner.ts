import { decodeAbiParameters, encodeAbiParameters, encodeFunctionData } from 'viem';
import type { UniswapV4EncodedPoolKey } from '../../math/pool-key';
import { uniswapV4PositionManagerAbi } from './v4-abis';

export const UNISWAP_V4_ACTIONS = {
  INCREASE_LIQUIDITY: '00',
  DECREASE_LIQUIDITY: '01',
  MINT_POSITION: '02',
  BURN_POSITION: '03',
  TAKE_PAIR: '11',
  CLOSE_CURRENCY: '12',
} as const;

const poolKeyAbiParameter = {
  type: 'tuple',
  components: [
    { name: 'currency0', type: 'address' },
    { name: 'currency1', type: 'address' },
    { name: 'fee', type: 'uint24' },
    { name: 'tickSpacing', type: 'int24' },
    { name: 'hooks', type: 'address' },
  ],
} as const;

const closeCurrencyAbiParameters = [{ type: 'address' }] as const;
const takePairAbiParameters = [{ type: 'address' }, { type: 'address' }, { type: 'address' }] as const;
const modifyLiquidityPayloadAbiParameters = [{ type: 'bytes' }, { type: 'bytes[]' }] as const;
const modifyLiquidityAbiParameters = [
  { type: 'uint256' },
  { type: 'uint256' },
  { type: 'uint128' },
  { type: 'uint128' },
  { type: 'bytes' },
] as const;
const burnPositionAbiParameters = [
  { type: 'uint256' },
  { type: 'uint128' },
  { type: 'uint128' },
  { type: 'bytes' },
] as const;
const mintPositionAbiParameters = [
  poolKeyAbiParameter,
  { type: 'int24' },
  { type: 'int24' },
  { type: 'uint256' },
  { type: 'uint128' },
  { type: 'uint128' },
  { type: 'address' },
  { type: 'bytes' },
] as const;

export interface UniswapV4PlannerPayload {
  actions: `0x${string}`;
  params: `0x${string}`[];
  payload: `0x${string}`;
}

export interface BuildUniswapV4MintPayloadInput {
  poolKey: UniswapV4EncodedPoolKey;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  amount0Max: bigint;
  amount1Max: bigint;
  recipient: `0x${string}`;
  hookData?: `0x${string}`;
}

export interface BuildUniswapV4DecreaseLiquidityPayloadInput {
  poolKey: UniswapV4EncodedPoolKey;
  tokenId: bigint;
  liquidity: bigint;
  amount0Min: bigint;
  amount1Min: bigint;
  recipient: `0x${string}`;
  hookData?: `0x${string}`;
}

export interface BuildUniswapV4CollectFeesPayloadInput {
  poolKey: UniswapV4EncodedPoolKey;
  tokenId: bigint;
  recipient: `0x${string}`;
  hookData?: `0x${string}`;
}

export interface BuildUniswapV4BurnPositionPayloadInput {
  poolKey: UniswapV4EncodedPoolKey;
  tokenId: bigint;
  amount0Min: bigint;
  amount1Min: bigint;
  recipient: `0x${string}`;
  hookData?: `0x${string}`;
}

function toPoolKeyValue(poolKey: UniswapV4EncodedPoolKey) {
  return {
    currency0: poolKey.currency0,
    currency1: poolKey.currency1,
    fee: poolKey.fee,
    tickSpacing: poolKey.tickSpacing,
    hooks: poolKey.hooks,
  };
}

function concatActions(actions: Array<(typeof UNISWAP_V4_ACTIONS)[keyof typeof UNISWAP_V4_ACTIONS]>): `0x${string}` {
  return `0x${actions.join('')}`;
}

function encodeCloseCurrency(currency: `0x${string}`): `0x${string}` {
  return encodeAbiParameters(closeCurrencyAbiParameters, [currency]);
}

function encodeTakePair(poolKey: UniswapV4EncodedPoolKey, recipient: `0x${string}`): `0x${string}` {
  return encodeAbiParameters(takePairAbiParameters, [poolKey.currency0, poolKey.currency1, recipient]);
}

function encodePayload(actions: `0x${string}`, params: `0x${string}`[]): `0x${string}` {
  return encodeAbiParameters(modifyLiquidityPayloadAbiParameters, [actions, params]);
}

export function decodeUniswapV4PlannerPayload(payload: `0x${string}`): [`0x${string}`, `0x${string}`[]] {
  return decodeAbiParameters(modifyLiquidityPayloadAbiParameters, payload) as [`0x${string}`, `0x${string}`[]];
}

export function buildUniswapV4MintPayload(input: BuildUniswapV4MintPayloadInput): UniswapV4PlannerPayload {
  const actions = concatActions([
    UNISWAP_V4_ACTIONS.MINT_POSITION,
    UNISWAP_V4_ACTIONS.CLOSE_CURRENCY,
    UNISWAP_V4_ACTIONS.CLOSE_CURRENCY,
  ]);
  const params = [
    encodeAbiParameters(mintPositionAbiParameters, [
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

export function buildUniswapV4DecreaseLiquidityPayload(
  input: BuildUniswapV4DecreaseLiquidityPayloadInput,
): UniswapV4PlannerPayload {
  const actions = concatActions([UNISWAP_V4_ACTIONS.DECREASE_LIQUIDITY, UNISWAP_V4_ACTIONS.TAKE_PAIR]);
  const params = [
    encodeAbiParameters(modifyLiquidityAbiParameters, [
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

export function buildUniswapV4CollectFeesPayload(
  input: BuildUniswapV4CollectFeesPayloadInput,
): UniswapV4PlannerPayload {
  const actions = concatActions([UNISWAP_V4_ACTIONS.INCREASE_LIQUIDITY, UNISWAP_V4_ACTIONS.TAKE_PAIR]);
  const params = [
    // Uniswap V4 PositionManager 支持用 0 liquidity 的 increase 结算仓位手续费。
    encodeAbiParameters(modifyLiquidityAbiParameters, [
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

export function buildUniswapV4BurnPositionPayload(
  input: BuildUniswapV4BurnPositionPayloadInput,
): UniswapV4PlannerPayload {
  const actions = concatActions([UNISWAP_V4_ACTIONS.BURN_POSITION, UNISWAP_V4_ACTIONS.TAKE_PAIR]);
  const params = [
    encodeAbiParameters(burnPositionAbiParameters, [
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

export function buildUniswapV4ModifyLiquiditiesCalldata(
  payload: `0x${string}`,
  deadline: bigint,
): `0x${string}` {
  return encodeFunctionData({
    abi: uniswapV4PositionManagerAbi,
    functionName: 'modifyLiquidities',
    args: [payload, deadline],
  });
}
