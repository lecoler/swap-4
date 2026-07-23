import type { EvmHandlerProfile } from '../../chain-registration';

export const BASE_HANDLER_PROFILE = {
  chainId: 8453,
  address: '0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17',
  schemaVersion: 'base-handler-v1',
  priceMode: 'route-aware',
  poolDetection: false,
  routedTax: true,
  independentTax: false,
  taxSampleWei: 100_000_000_000_000n,
} as const satisfies EvmHandlerProfile<8453>;
