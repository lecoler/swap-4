import { ZERO_ADDRESS } from '../../chain-addresses';
import type { EvmTokenProfile } from '../../chain-registration';
import {
  ROBINHOOD_CHAIN_ID,
  ROBINHOOD_USDG_ADDRESS,
  ROBINHOOD_WETH_ADDRESS,
} from './addresses';

export const ROBINHOOD_TOKEN_PROFILE = {
  chainId: ROBINHOOD_CHAIN_ID,
  commonTokens: [
    {
      chainId: ROBINHOOD_CHAIN_ID,
      address: ZERO_ADDRESS,
      symbol: 'ETH',
      name: 'Ether',
      decimals: 18,
      logoUrl: '/assets/chains/robinhood.webp',
    },
    {
      chainId: ROBINHOOD_CHAIN_ID,
      address: ROBINHOOD_WETH_ADDRESS,
      symbol: 'WETH',
      name: 'Wrapped Ether',
      decimals: 18,
      logoUrl: '/assets/chains/robinhood.webp',
    },
    {
      chainId: ROBINHOOD_CHAIN_ID,
      address: ROBINHOOD_USDG_ADDRESS,
      symbol: 'USDG',
      name: 'Global Dollar',
      decimals: 6,
      logoUrl: '/assets/tokens/4663/usdg.webp',
    },
  ],
  defaultTokenOutAddress: ROBINHOOD_USDG_ADDRESS,
} as const satisfies EvmTokenProfile<typeof ROBINHOOD_CHAIN_ID>;
