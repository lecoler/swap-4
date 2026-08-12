import type { EvmHandlerProfile } from '../../chain-registration';
import {
  ROBINHOOD_CHAIN_ID,
  ROBINHOOD_HANDLER_ADDRESS,
} from './addresses';

export const ROBINHOOD_HANDLER_PROFILE = {
  chainId: ROBINHOOD_CHAIN_ID,
  address: ROBINHOOD_HANDLER_ADDRESS,
  schemaVersion: 'robinhood-handler-v2-scientific-price',
  priceMode: 'internal-anchor',
  priceFormat: 'usd-scientific-v2',
  poolDetection: false,
  routedTax: true,
  independentTax: true,
  independentTaxProtocolTypes: [4],
  allowUnscopedIndependentTax: false,
  taxSampleWei: 100_000_000_000_000n,
} as const satisfies EvmHandlerProfile<typeof ROBINHOOD_CHAIN_ID>;
