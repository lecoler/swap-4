import type { EvmHandlerProfile } from '../../chain-registration';
import {
  X_LAYER_CHAIN_ID,
  X_LAYER_HANDLER_ADDRESS,
} from './addresses';

export const X_LAYER_HANDLER_PROFILE = {
  chainId: X_LAYER_CHAIN_ID,
  address: X_LAYER_HANDLER_ADDRESS,
  schemaVersion: 'xlayer-handler-v2-scientific-price',
  priceMode: 'internal-anchor',
  priceFormat: 'usd-scientific-v2',
  poolDetection: false,
  routedTax: true,
  independentTax: false,
  taxSampleWei: 1_000_000_000_000_000n,
} as const satisfies EvmHandlerProfile<typeof X_LAYER_CHAIN_ID>;
