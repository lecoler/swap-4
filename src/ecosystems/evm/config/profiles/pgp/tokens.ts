import { ZERO_ADDRESS } from '../../chain-addresses';
import type { EvmTokenProfile } from '../../chain-registration';
import {
  PGP_BTCD_ADDRESS,
  PGP_CHAIN_ID,
  PGP_FIST_ADDRESS,
  PGP_WPGA_ADDRESS,
} from './addresses';

export const PGP_TOKEN_PROFILE = {
  chainId: PGP_CHAIN_ID,
  commonTokens: [
    {
      chainId: PGP_CHAIN_ID,
      address: ZERO_ADDRESS,
      symbol: 'PGA',
      name: 'PGA',
      decimals: 18,
      logoUrl: '/assets/chains/pga.webp',
    },
    {
      chainId: PGP_CHAIN_ID,
      address: PGP_WPGA_ADDRESS,
      symbol: 'WPGA',
      name: 'Wrapped PGA',
      decimals: 18,
      logoUrl: '/assets/chains/pga.webp',
    },
    {
      chainId: PGP_CHAIN_ID,
      address: PGP_FIST_ADDRESS,
      symbol: 'FIST',
      name: 'FIST',
      decimals: 18,
      logoUrl: '/assets/tokens/860621/fist.webp',
    },
    {
      chainId: PGP_CHAIN_ID,
      address: PGP_BTCD_ADDRESS,
      symbol: 'BTCD',
      name: 'BTC Dollar',
      decimals: 18,
      logoUrl: '/assets/tokens/860621/btcd.webp',
    },
  ],
  defaultTokenOutAddress: PGP_FIST_ADDRESS,
} as const satisfies EvmTokenProfile<typeof PGP_CHAIN_ID>;
