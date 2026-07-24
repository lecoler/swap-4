import type { EvmHandlerProfile } from '../../chain-registration';

export const BASE_HANDLER_PROFILE = {
  chainId: 8453,
  address: '0x8b163a5Da98d09e1eD2B4dB24740b4815f2aA155',
  schemaVersion: 'base-handler-v2-internal-anchor',
  priceMode: 'internal-anchor',
  poolDetection: false,
  routedTax: true,
  independentTax: false,
  taxSampleWei: 100_000_000_000_000n,
} as const satisfies EvmHandlerProfile<8453>;
