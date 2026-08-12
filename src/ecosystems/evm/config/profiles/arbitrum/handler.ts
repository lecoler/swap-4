import type { EvmHandlerProfile } from '../../chain-registration';

/**
 * Verified Arbitrum One deployment:
 * https://arbiscan.io/address/0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3
 */
export const ARBITRUM_HANDLER_PROFILE = {
  chainId: 42161,
  address: '0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3',
  schemaVersion: 'arbitrum-handler-v2-scientific-price',
  priceMode: 'internal-anchor',
  priceFormat: 'usd-scientific-v2',
  poolDetection: false,
  routedTax: true,
  independentTax: false,
  taxSampleWei: 100_000_000_000_000n,
} as const satisfies EvmHandlerProfile<42161>;
