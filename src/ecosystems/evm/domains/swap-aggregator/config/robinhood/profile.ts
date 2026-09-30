import {
  ROBINHOOD_USDG_ADDRESS,
  ROBINHOOD_WETH_ADDRESS,
  ZERO_ADDRESS,
} from '../../../../config/chain-addresses';
import { AGGREGATOR_CHAIN_ID, AGGREGATOR_ENABLED } from '../../chain-support';

export const ROBINHOOD_AGGREGATOR_PROFILE = {
  chainId: AGGREGATOR_CHAIN_ID,
  enabled: AGGREGATOR_ENABLED,
  wrappedNative: ROBINHOOD_WETH_ADDRESS,
  intermediates: [ZERO_ADDRESS, ROBINHOOD_USDG_ADDRESS],
  validationIntermediates: [ZERO_ADDRESS, ROBINHOOD_USDG_ADDRESS, '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec'],
  maxHops: 4,
  modes: ['exactInput', 'exactOutput'],
  dynamicTaxRevision: 3,
} as const;
