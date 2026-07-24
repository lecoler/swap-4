import type { EvmGasProfile } from '../../chain-registration';
import { PGP_CHAIN_ID } from './addresses';

export const PGP_GAS_PROFILE = {
  chainId: PGP_CHAIN_ID,
  presets: [],
} as const satisfies EvmGasProfile<typeof PGP_CHAIN_ID>;
