import type { EvmHandlerProfile } from '../../chain-registration';

/**
 * Ethereum Mainnet deployment:
 * https://etherscan.io/address/0x8b163a5Da98d09e1eD2B4dB24740b4815f2aA155
 */
export const ETHEREUM_HANDLER_PROFILE = {
  chainId: 1,
  address: '0x8b163a5Da98d09e1eD2B4dB24740b4815f2aA155',
  schemaVersion: 'ethereum-handler-v1',
  priceMode: 'route-aware',
  poolDetection: false,
  routedTax: true,
  independentTax: false,
  taxSampleWei: 100_000_000_000_000n,
} as const satisfies EvmHandlerProfile<1>;
