import type { Address } from '../../../routefi/types';
import type { EvmUnifiedSwapProfile } from '../../../../config/chain-registration';

export type BscUnifiedV7DeploymentLaneId = 'primary-v26';

export interface BscUnifiedV7DeploymentLane {
  readonly id: BscUnifiedV7DeploymentLaneId;
  readonly quoteFacade: Address;
  readonly executor: Address;
  readonly quoteCallGas: bigint;
  readonly attemptGasLimit: bigint;
}

const BSC_UNIFIED_V7_EXECUTOR = '0x131d9aBF313Ca1239F37649284a005c37BEd41C5' as Address;

export const BSC_UNIFIED_V7_PROFILE = {
  chainId: 56,
  protocolFamily: 'unified',
  protocolVersion: 'single-plan-v7',
  profileRevision: 'bsc-single-plan-v7-20260831-v26',
  abiAdapterRevision: 'single-plan-v7-r2',
  // User-provided; runtime/codehash verified through two BSC public RPCs:
  // https://bscscan.com/address/0x65D38161De6FE7377297EF3A845C0c9Ffa312AB7
  quoteFacade: '0x65D38161De6FE7377297EF3A845C0c9Ffa312AB7' as Address,
  // User-provided; runtime/codehash and unpaused state verified through two BSC public RPCs:
  // https://bscscan.com/address/0x131d9aBF313Ca1239F37649284a005c37BEd41C5
  executor: BSC_UNIFIED_V7_EXECUTOR,
  wrappedNative: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c' as Address,
  childRouter: '0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4' as Address,
  internalAdapter: '0x720C2f2bB38844081B08DCFBCE70DBB3DC777323' as Address,
  quoteCallGas: 55_000_000n,
  attemptGasLimit: 30_000_000n,
  defaultSlippageBps: 100,
  historicalSpenders: [
    '0x713034FBfB494Fd0fFd1acf3AD79388431971417',
    '0x649924bC268F4fDbc75BAC26E6a5BA3e69c1afCC',
    '0x6bb474e4BCBCE51cC10B0be2F1D37B40AF43331b',
    '0xA6383c2da8AA2B7ab00e3B95ba01Efe0E68B9EE1',
    '0xF8B41A0Bdede24B4F40c91b57D092C9D45F18899',
    '0x19F94f5636e308278fAf9CD4dB92D2030C2C16cf',
    '0xf1Ab4B7AD1580e6A4E6ae25d20bBA2b294186755',
    '0xbe28D06699150C25Ed2d40A4d4bA8db00824BDC4',
  ] as readonly Address[],
  helpers: {
    poolClassifier: '0x0A42Dad2730072027E416fB744Acec54dDF969Aa' as Address,
    tokenPriceLens: '0xfF276Fb1452197Bc32c5C7bCe62bd5368cD8C67d' as Address,
    taxSimulator: '0x9a0Fa028a708923E08727f50936F6831C823F1C4' as Address,
    runtimeHashes: {
      poolClassifier: '0x686e2a97f67014b1256fd3f116fe41a91cadb64e6e21ec6671515fa9693fbb68',
      tokenPriceLens: '0xaed7cb7275e6a8937ab6ddbdca524ee139206440c3247a3fa806c0687f70ba70',
      taxSimulator: '0x61684abbf65737a1e140adb92500fd3884f5e74d1f32f36e58a9a62298e65144',
    },
  },
} as const satisfies EvmUnifiedSwapProfile<56>;

export function isBscUnifiedV7Chain(chainId: number): chainId is 56 {
  return chainId === BSC_UNIFIED_V7_PROFILE.chainId;
}

export function resolveBscUnifiedV7DeploymentLane(
  _mode: 'standard' | 'parent-child' | 'internal',
  _quoteSide: 'exactIn' | 'exactOut',
): BscUnifiedV7DeploymentLane {
  return {
    id: 'primary-v26',
    quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
    executor: BSC_UNIFIED_V7_PROFILE.executor,
    quoteCallGas: BSC_UNIFIED_V7_PROFILE.quoteCallGas,
    attemptGasLimit: BSC_UNIFIED_V7_PROFILE.attemptGasLimit,
  };
}
