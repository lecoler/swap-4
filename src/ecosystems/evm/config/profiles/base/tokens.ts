import {
  BASE_EURC_ADDRESS,
  BASE_USDC_ADDRESS,
  BASE_WETH_ADDRESS,
  ZERO_ADDRESS,
} from '../../chain-addresses';
import type { EvmTokenProfile } from '../../chain-registration';

export const BASE_TOKEN_PROFILE = {
  chainId: 8453,
  commonTokens: [
    { chainId: 8453, address: ZERO_ADDRESS, symbol: 'ETH', name: 'Ether', decimals: 18 },
    {
      chainId: 8453,
      address: BASE_WETH_ADDRESS,
      symbol: 'WETH',
      name: 'Wrapped Ether',
      decimals: 18,
    },
    {
      chainId: 8453,
      address: BASE_USDC_ADDRESS,
      symbol: 'USDC',
      name: 'USD Coin',
      decimals: 6,
    },
    {
      chainId: 8453,
      address: BASE_EURC_ADDRESS,
      symbol: 'EURC',
      name: 'EURC',
      decimals: 6,
    },
  ],
  defaultTokenOutAddress: BASE_USDC_ADDRESS,
} as const satisfies EvmTokenProfile<8453>;
