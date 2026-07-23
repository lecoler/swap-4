import {
  BSC_BINANCE_PEG_ETH_ADDRESS,
  BSC_WBNB_ADDRESS,
  ZERO_ADDRESS,
} from '../../chain-addresses';
import type { EvmTokenProfile } from '../../chain-registration';

export const BSC_TOKEN_PROFILE = {
  chainId: 56,
  commonTokens: [
    { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', name: 'BNB', decimals: 18 },
    { chainId: 56, address: BSC_WBNB_ADDRESS, symbol: 'WBNB', name: 'Wrapped BNB', decimals: 18 },
    {
      chainId: 56,
      address: BSC_BINANCE_PEG_ETH_ADDRESS,
      symbol: 'ETH',
      name: 'Binance-Peg Ethereum Token',
      decimals: 18,
    },
    { chainId: 56, address: '0x55d398326f99059ff775485246999027b3197955', symbol: 'USDT', name: 'Tether USD', decimals: 18 },
    { chainId: 56, address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', symbol: 'USDC', name: 'USD Coin', decimals: 18 },
    {
      chainId: 56,
      address: '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d',
      symbol: 'USD1',
      name: 'World Liberty Financial USD',
      decimals: 18,
    },
    { chainId: 56, address: '0xc9882def23bc42d53895b8361d0b1edc7570bc6a', symbol: 'FIST', name: 'FistToken', decimals: 6 },
  ],
  defaultTokenOutAddress: '0x55d398326f99059ff775485246999027b3197955',
} as const satisfies EvmTokenProfile<56>;
