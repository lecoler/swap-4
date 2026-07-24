import type { EvmGasProfile } from '../../chain-registration';

export const ARBITRUM_GAS_PROFILE = {
  chainId: 42161,
  fixedPriceMinimum: 'latest-block-base-fee',
  presets: [
    { key: 'standard', labelKey: 'Standard', gwei: '0.03' },
    { key: 'fast', labelKey: 'Fast', gwei: '0.1' },
    { key: 'instant', labelKey: 'Instant', gwei: '0.5' },
  ],
} as const satisfies EvmGasProfile<42161>;
