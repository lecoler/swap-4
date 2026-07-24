import type { EvmHandlerProfile } from '../../chain-registration';

/**
 * Ethereum Mainnet deployment:
 * https://etherscan.io/address/0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042
 */
export const ETHEREUM_HANDLER_PROFILE = {
  chainId: 1,
  address: '0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042',
  schemaVersion: 'ethereum-handler-v2-internal-anchor',
  priceMode: 'internal-anchor',
  poolDetection: false,
  routedTax: true,
  independentTax: false,
  taxSampleWei: 100_000_000_000_000n,
} as const satisfies EvmHandlerProfile<1>;
