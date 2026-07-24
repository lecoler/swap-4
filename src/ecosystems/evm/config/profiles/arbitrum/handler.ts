import type { EvmHandlerProfile } from '../../chain-registration';

/**
 * Verified Arbitrum One deployment:
 * https://arbiscan.io/address/0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17
 */
export const ARBITRUM_HANDLER_PROFILE = {
  chainId: 42161,
  address: '0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17',
  schemaVersion: 'arbitrum-handler-v1-internal-anchor',
  priceMode: 'internal-anchor',
  poolDetection: false,
  routedTax: true,
  independentTax: false,
  taxSampleWei: 100_000_000_000_000n,
} as const satisfies EvmHandlerProfile<42161>;
