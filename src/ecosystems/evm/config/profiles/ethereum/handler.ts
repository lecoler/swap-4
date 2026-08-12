import type { EvmHandlerProfile } from '../../chain-registration';

/**
 * Ethereum Mainnet deployment:
 * https://etherscan.io/address/0xE1710aFa506B405F99A8c6800087a63aab00148D
 */
export const ETHEREUM_HANDLER_PROFILE = {
  chainId: 1,
  address: '0xE1710aFa506B405F99A8c6800087a63aab00148D',
  schemaVersion: 'ethereum-handler-v3-scientific-price',
  priceMode: 'internal-anchor',
  priceFormat: 'usd-scientific-v2',
  poolDetection: false,
  routedTax: true,
  independentTax: false,
  taxSampleWei: 100_000_000_000_000n,
} as const satisfies EvmHandlerProfile<1>;
