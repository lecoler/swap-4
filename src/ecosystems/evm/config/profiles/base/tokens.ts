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
    {
      chainId: 8453,
      address: ZERO_ADDRESS,
      symbol: 'ETH',
      name: 'Ether',
      decimals: 18,
      logoUrl: '/assets/shared/ethereum.png',
    },
    {
      chainId: 8453,
      address: BASE_WETH_ADDRESS,
      symbol: 'WETH',
      name: 'Wrapped Ether',
      decimals: 18,
      logoUrl: '/assets/shared/ethereum.png',
    },
    {
      chainId: 8453,
      address: BASE_USDC_ADDRESS,
      symbol: 'USDC',
      name: 'USD Coin',
      decimals: 6,
      logoUrl: '/assets/shared/usdc.webp',
    },
    {
      chainId: 8453,
      address: BASE_EURC_ADDRESS,
      symbol: 'EURC',
      name: 'EURC',
      decimals: 6,
      logoUrl: '/assets/tokens/8453/eurc.png',
    },
  ],
  defaultTokenOutAddress: BASE_USDC_ADDRESS,
} as const satisfies EvmTokenProfile<8453>;
