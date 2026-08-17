import type { EvmGasProfile } from '../../chain-registration';

export const BSC_GAS_PROFILE = {
  chainId: 56,
  presets: [
    { key: 'lowest', labelKey: 'Lowest', gwei: '0.05' },
    { key: 'standard', labelKey: 'Standard', gwei: '0.5' },
    { key: 'fast', labelKey: 'Fast', gwei: '1' },
    { key: 'instant', labelKey: 'Instant', gwei: '5' },
  ],
} as const satisfies EvmGasProfile<56>;
