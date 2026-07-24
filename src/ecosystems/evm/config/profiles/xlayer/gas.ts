import type { EvmGasProfile } from '../../chain-registration';
import { X_LAYER_CHAIN_ID } from './addresses';

export const X_LAYER_GAS_PROFILE = {
  chainId: X_LAYER_CHAIN_ID,
  fixedPriceMinimum: 'latest-block-base-fee',
  presets: [
    { key: 'standard', labelKey: 'Standard', gwei: '0.03' },
    { key: 'fast', labelKey: 'Fast', gwei: '0.1' },
    { key: 'instant', labelKey: 'Instant', gwei: '0.5' },
  ],
} as const satisfies EvmGasProfile<typeof X_LAYER_CHAIN_ID>;
