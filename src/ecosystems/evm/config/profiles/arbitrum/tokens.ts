import { ZERO_ADDRESS } from '../../chain-addresses';
import type { EvmTokenProfile } from '../../chain-registration';
import {
  ARBITRUM_DAI_ADDRESS,
  ARBITRUM_USDC_ADDRESS,
  ARBITRUM_USDT0_ADDRESS,
  ARBITRUM_WETH_ADDRESS,
} from './addresses';

export const ARBITRUM_TOKEN_PROFILE = {
  chainId: 42161,
  commonTokens: [
    {
      chainId: 42161,
      address: ZERO_ADDRESS,
      symbol: 'ETH',
      name: 'Ether',
      decimals: 18,
      logoUrl: '/assets/native/ethereum.png',
    },
    {
      chainId: 42161,
      address: ARBITRUM_WETH_ADDRESS,
      symbol: 'WETH',
      name: 'Wrapped Ether',
      decimals: 18,
      logoUrl: '/assets/tokens/42161/weth.png',
    },
    {
      chainId: 42161,
      address: ARBITRUM_USDC_ADDRESS,
      symbol: 'USDC',
      name: 'USD Coin',
      decimals: 6,
      logoUrl: '/assets/tokens/42161/usdc.png',
    },
    {
      chainId: 42161,
      address: ARBITRUM_USDT0_ADDRESS,
      symbol: 'USD₮0',
      name: 'USD₮0',
      decimals: 6,
      logoUrl: '/assets/tokens/42161/usdt0.svg',
    },
    {
      chainId: 42161,
      address: ARBITRUM_DAI_ADDRESS,
      symbol: 'DAI',
      name: 'Dai Stablecoin',
      decimals: 18,
      logoUrl: '/assets/tokens/42161/dai.png',
    },
  ],
  defaultTokenOutAddress: ARBITRUM_USDC_ADDRESS,
} as const satisfies EvmTokenProfile<42161>;
