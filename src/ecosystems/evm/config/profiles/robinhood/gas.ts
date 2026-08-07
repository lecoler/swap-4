import type { EvmGasProfile } from '../../chain-registration';
import { ROBINHOOD_CHAIN_ID } from './addresses';

export const ROBINHOOD_GAS_PROFILE = {
  chainId: ROBINHOOD_CHAIN_ID,
  fixedPriceMinimum: 'latest-block-base-fee',
  presets: [
    { key: 'standard', labelKey: 'Medium speed', gwei: '0.05' },
    { key: 'fast', labelKey: 'Fast speed', gwei: '0.1' },
    { key: 'instant', labelKey: 'Instant', gwei: '0.3' },
  ],
} as const satisfies EvmGasProfile<typeof ROBINHOOD_CHAIN_ID>;
