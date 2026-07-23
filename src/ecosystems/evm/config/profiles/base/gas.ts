import type { EvmGasProfile } from '../../chain-registration';

export const BASE_GAS_PROFILE = {
  chainId: 8453,
  presets: [
    { key: 'standard', labelKey: 'Standard', gwei: '0.01' },
    { key: 'fast', labelKey: 'Fast', gwei: '0.1' },
    { key: 'instant', labelKey: 'Instant', gwei: '0.5' },
  ],
} as const satisfies EvmGasProfile<8453>;
