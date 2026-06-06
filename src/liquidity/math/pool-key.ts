import { concat, encodeAbiParameters, encodePacked, getAddress, keccak256, pad, parseAbiParameters } from 'viem';
import { ZERO_ADDRESS } from '../../config/chains';

export type V4PoolKind = 'CL' | 'Bin';

export type V4HooksRegistration = {
  beforeInitialize?: boolean;
  afterInitialize?: boolean;
  beforeAddLiquidity?: boolean;
  afterAddLiquidity?: boolean;
  beforeRemoveLiquidity?: boolean;
  afterRemoveLiquidity?: boolean;
  beforeSwap?: boolean;
  afterSwap?: boolean;
  beforeDonate?: boolean;
  afterDonate?: boolean;
};

export type V4PoolParameters =
  | {
      kind: 'CL';
      tickSpacing: number;
      hooksRegistration?: V4HooksRegistration;
    }
  | {
      kind: 'Bin';
      binStep: number;
      hooksRegistration?: V4HooksRegistration;
    };

export interface V4PoolKeyInput {
  currencyA: `0x${string}`;
  currencyB: `0x${string}`;
  hooks?: `0x${string}`;
  poolManager: `0x${string}`;
  fee: number;
  parameters: V4PoolParameters;
}

export interface V4EncodedPoolKey {
  currency0: `0x${string}`;
  currency1: `0x${string}`;
  hooks: `0x${string}`;
  poolManager: `0x${string}`;
  fee: number;
  parameters: `0x${string}`;
}

export interface UniswapV4PoolKeyInput {
  currencyA: `0x${string}`;
  currencyB: `0x${string}`;
  fee: number;
  tickSpacing: number;
  hooks?: `0x${string}`;
}

export interface UniswapV4EncodedPoolKey {
  currency0: `0x${string}`;
  currency1: `0x${string}`;
  fee: number;
  tickSpacing: number;
  hooks: `0x${string}`;
}

const HOOKS_REGISTRATION_OFFSET: Record<keyof V4HooksRegistration, number> = {
  beforeInitialize: 0,
  afterInitialize: 1,
  beforeAddLiquidity: 2,
  afterAddLiquidity: 3,
  beforeRemoveLiquidity: 4,
  afterRemoveLiquidity: 5,
  beforeSwap: 6,
  afterSwap: 7,
  beforeDonate: 8,
  afterDonate: 9,
};
const UNISWAP_V4_POOL_KEY_ABI = parseAbiParameters([
  'PoolKey poolKey',
  'struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
]);

function normalizeAddress(address: `0x${string}`): `0x${string}` {
  return getAddress(address) as `0x${string}`;
}

export function sortV4Currencies(
  currencyA: `0x${string}`,
  currencyB: `0x${string}`,
): [`0x${string}`, `0x${string}`] {
  const left = normalizeAddress(currencyA);
  const right = normalizeAddress(currencyB);
  return left.toLowerCase() < right.toLowerCase() ? [left, right] : [right, left];
}

export function encodeV4HooksRegistration(hooksRegistration?: V4HooksRegistration): `0x${string}` {
  let registration = 0;

  if (hooksRegistration) {
    for (const key of Object.keys(hooksRegistration) as Array<keyof V4HooksRegistration>) {
      if (hooksRegistration[key]) {
        // Pancake Infinity 使用 2 字节 bitset 记录 hook 回调注册项。
        registration |= 1 << HOOKS_REGISTRATION_OFFSET[key];
      }
    }
  }

  return `0x${registration.toString(16).padStart(4, '0')}`;
}

export function encodeV4PoolParameters(parameters: V4PoolParameters): `0x${string}` {
  const hooks = encodeV4HooksRegistration(parameters.hooksRegistration);
  const poolParameter =
    parameters.kind === 'CL'
      ? encodePacked(['int24'], [parameters.tickSpacing])
      : encodePacked(['uint16'], [parameters.binStep]);

  return pad(concat([poolParameter, hooks]));
}

export function encodeV4PoolKey(input: V4PoolKeyInput): V4EncodedPoolKey {
  const [currency0, currency1] = sortV4Currencies(input.currencyA, input.currencyB);

  return {
    currency0,
    currency1,
    hooks: input.hooks ? normalizeAddress(input.hooks) : ZERO_ADDRESS,
    poolManager: normalizeAddress(input.poolManager),
    fee: input.fee,
    parameters: encodeV4PoolParameters(input.parameters),
  };
}

export function getPancakeInfinityPoolId(input: V4PoolKeyInput): `0x${string}` {
  const poolKey = encodeV4PoolKey(input);

  return keccak256(
    encodeAbiParameters(parseAbiParameters('address, address, address, address, uint24, bytes32'), [
      poolKey.currency0,
      poolKey.currency1,
      poolKey.hooks,
      poolKey.poolManager,
      poolKey.fee,
      poolKey.parameters,
    ]),
  );
}

export function encodeUniswapV4PoolKey(input: UniswapV4PoolKeyInput): UniswapV4EncodedPoolKey {
  const [currency0, currency1] = sortV4Currencies(input.currencyA, input.currencyB);

  return {
    currency0,
    currency1,
    fee: input.fee,
    tickSpacing: input.tickSpacing,
    hooks: input.hooks ? normalizeAddress(input.hooks) : ZERO_ADDRESS,
  };
}

export function getUniswapV4PoolId(input: UniswapV4PoolKeyInput): `0x${string}` {
  const poolKey = encodeUniswapV4PoolKey(input);

  // Uniswap V4 PoolId 为 keccak256(abi.encode(PoolKey))，PoolKey 不包含 PoolManager。
  return keccak256(encodeAbiParameters(UNISWAP_V4_POOL_KEY_ABI, [poolKey]));
}
