import type { EvmHandlerProfile } from '../../chain-registration';
import { PGP_CHAIN_ID, PGP_HANDLER_ADDRESS } from './addresses';

export const PGP_HANDLER_PROFILE = {
  chainId: PGP_CHAIN_ID,
  address: PGP_HANDLER_ADDRESS,
  schemaVersion: 'pgp-handler-v1-stable-anchor',
  priceMode: 'internal-anchor',
  poolDetection: false,
  routedTax: true,
  independentTax: false,
  taxSampleWei: 10_000_000_000_000_000_000n,
} as const satisfies EvmHandlerProfile<typeof PGP_CHAIN_ID>;
