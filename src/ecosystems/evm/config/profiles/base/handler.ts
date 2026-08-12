import type { EvmHandlerProfile } from '../../chain-registration';

export const BASE_HANDLER_PROFILE = {
  chainId: 8453,
  address: '0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042',
  schemaVersion: 'base-handler-v3-scientific-price',
  priceMode: 'internal-anchor',
  priceFormat: 'usd-scientific-v2',
  poolDetection: false,
  routedTax: true,
  independentTax: false,
  taxSampleWei: 100_000_000_000_000n,
} as const satisfies EvmHandlerProfile<8453>;
