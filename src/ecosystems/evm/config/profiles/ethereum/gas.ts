import type { EvmGasProfile } from '../../chain-registration';

export const ETHEREUM_GAS_PROFILE = {
  chainId: 1,
  fixedPriceMinimum: 'latest-block-base-fee',
  presets: [
    { key: 'standard', labelKey: 'Standard', gwei: '0.2' },
    { key: 'fast', labelKey: 'Fast', gwei: '0.5' },
    { key: 'instant', labelKey: 'Instant', gwei: '0.75' },
  ],
} as const satisfies EvmGasProfile<1>;
