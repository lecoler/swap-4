import type { EvmTokenProfile } from '../../chain-registration';
import { ZERO_ADDRESS } from '../../chain-addresses';
import {
  ETHEREUM_DAI_ADDRESS,
  ETHEREUM_USDC_ADDRESS,
  ETHEREUM_USDT_ADDRESS,
  ETHEREUM_WETH_ADDRESS,
} from './addresses';

export const ETHEREUM_TOKEN_PROFILE = {
  chainId: 1,
  commonTokens: [
    {
      chainId: 1,
      address: ZERO_ADDRESS,
      symbol: 'ETH',
      name: 'Ether',
      decimals: 18,
      logoUrl: '/assets/native/ethereum.png',
    },
    {
      chainId: 1,
      address: ETHEREUM_WETH_ADDRESS,
      symbol: 'WETH',
      name: 'Wrapped Ether',
      decimals: 18,
      logoUrl: '/assets/tokens/1/weth.png',
    },
    {
      chainId: 1,
      address: ETHEREUM_USDC_ADDRESS,
      symbol: 'USDC',
      name: 'USD Coin',
      decimals: 6,
      logoUrl: '/assets/tokens/1/usdc.png',
    },
    {
      chainId: 1,
      address: ETHEREUM_USDT_ADDRESS,
      symbol: 'USDT',
      name: 'Tether USD',
      decimals: 6,
      logoUrl: '/assets/tokens/1/usdt.png',
    },
    {
      chainId: 1,
      address: ETHEREUM_DAI_ADDRESS,
      symbol: 'DAI',
      name: 'Dai Stablecoin',
      decimals: 18,
      logoUrl: '/assets/tokens/1/dai.png',
    },
  ],
  defaultTokenOutAddress: ETHEREUM_USDC_ADDRESS,
} as const satisfies EvmTokenProfile<1>;
