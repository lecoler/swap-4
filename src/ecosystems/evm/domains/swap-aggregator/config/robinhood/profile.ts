import {
  ROBINHOOD_USDG_ADDRESS,
  ROBINHOOD_WETH_ADDRESS,
  ZERO_ADDRESS,
} from '../../../../config/chain-addresses';

export const ROBINHOOD_AGGREGATOR_PROFILE = {
  chainId: 4663,
  wrappedNative: ROBINHOOD_WETH_ADDRESS,
  intermediates: [ZERO_ADDRESS, ROBINHOOD_USDG_ADDRESS],
  validationIntermediates: [ZERO_ADDRESS, ROBINHOOD_USDG_ADDRESS, '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec'],
  maxHops: 4,
  modes: ['exactInput', 'exactOutput'],
  dynamicTaxRevision: 3,
} as const;
