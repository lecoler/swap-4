import type { EvmGasProfile } from '../../chain-registration';
import { ROBINHOOD_CHAIN_ID } from './addresses';

export const ROBINHOOD_GAS_PROFILE = {
  chainId: ROBINHOOD_CHAIN_ID,
  presets: [],
} as const satisfies EvmGasProfile<typeof ROBINHOOD_CHAIN_ID>;
