import { ZERO_ADDRESS } from '../../chain-addresses';
import type { EvmTokenProfile } from '../../chain-registration';
import {
  X_LAYER_CHAIN_ID,
  X_LAYER_USDC_ADDRESS,
  X_LAYER_USDT0_ADDRESS,
  X_LAYER_USDT_ADDRESS,
  X_LAYER_WETH_ADDRESS,
  X_LAYER_WOKB_ADDRESS,
} from './addresses';

export const X_LAYER_TOKEN_PROFILE = {
  chainId: X_LAYER_CHAIN_ID,
  commonTokens: [
    {
      chainId: X_LAYER_CHAIN_ID,
      address: ZERO_ADDRESS,
      symbol: 'OKB',
      name: 'OKB',
      decimals: 18,
      logoUrl: '/assets/native/xlayer.png',
    },
    {
      chainId: X_LAYER_CHAIN_ID,
      address: X_LAYER_WOKB_ADDRESS,
      symbol: 'WOKB',
      name: 'Wrapped OKB',
      decimals: 18,
      logoUrl: '/assets/native/xlayer.png',
    },
    {
      chainId: X_LAYER_CHAIN_ID,
      address: X_LAYER_USDC_ADDRESS,
      symbol: 'USDC',
      name: 'USD Coin',
      decimals: 6,
      logoUrl: '/assets/shared/usdc.webp',
    },
    {
      chainId: X_LAYER_CHAIN_ID,
      address: X_LAYER_WETH_ADDRESS,
      symbol: 'WETH',
      name: 'Wrapped Ether',
      decimals: 18,
      logoUrl: '/assets/shared/weth.png',
    },
    {
      chainId: X_LAYER_CHAIN_ID,
      address: X_LAYER_USDT_ADDRESS,
      symbol: 'USDT',
      name: 'Tether USD',
      decimals: 6,
      logoUrl: '/assets/shared/usdt.png',
    },
    {
      chainId: X_LAYER_CHAIN_ID,
      address: X_LAYER_USDT0_ADDRESS,
      symbol: 'USD₮0',
      name: 'USD₮0',
      decimals: 6,
      logoUrl: '/assets/shared/usdt0.svg',
    },
  ],
  defaultTokenOutAddress: X_LAYER_USDC_ADDRESS,
} as const satisfies EvmTokenProfile<typeof X_LAYER_CHAIN_ID>;
