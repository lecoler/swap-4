import {
  BSC_BINANCE_PEG_ETH_ADDRESS,
  BSC_WBNB_ADDRESS,
  ZERO_ADDRESS,
} from '../../chain-addresses';
import type { EvmTokenProfile } from '../../chain-registration';

export const BSC_WRAPPED_NATIVE_TOKEN = { chainId: 56, address: BSC_WBNB_ADDRESS, symbol: 'WBNB', name: 'Wrapped BNB', decimals: 18, logoUrl: '/assets/tokens/56/wbnb.png' } as const;

export const BSC_TOKEN_PROFILE = {
  chainId: 56,
  commonTokens: [
    { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', name: 'BNB', decimals: 18, logoUrl: '/assets/shared/bnb.png' },
    BSC_WRAPPED_NATIVE_TOKEN,
    {
      chainId: 56,
      address: BSC_BINANCE_PEG_ETH_ADDRESS,
      symbol: 'ETH',
      name: 'Binance-Peg Ethereum Token',
      decimals: 18,
      logoUrl: '/assets/shared/ethereum.png',
    },
    { chainId: 56, address: '0x55d398326f99059ff775485246999027b3197955', symbol: 'USDT', name: 'Tether USD', decimals: 18, logoUrl: '/assets/shared/usdt.png' },
    { chainId: 56, address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', symbol: 'USDC', name: 'USD Coin', decimals: 18, logoUrl: '/assets/shared/usdc.webp' },
    {
      chainId: 56,
      address: '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d',
      symbol: 'USD1',
      name: 'World Liberty Financial USD',
      decimals: 18,
      logoUrl: '/assets/tokens/56/usd1.jpg',
    },
    { chainId: 56, address: '0xc9882def23bc42d53895b8361d0b1edc7570bc6a', symbol: 'FIST', name: 'FistToken', decimals: 6, logoUrl: '/assets/tokens/56/fist.webp' },
  ],
  defaultTokenOutAddress: '0x55d398326f99059ff775485246999027b3197955',
  tokenAssets: {
    '0xf263cc32caed261a819713f3dcc494a96c3e5111': { label: '1Piece', src: '/assets/tokens/56/1piece.webp' },
    '0xbe9d156892e55e7154bcd3cb0fea677f9d3103e1': { label: 'SPCXB', src: '/assets/tokens/56/spcxb.webp' },
    '0x7138b48df7d98d7e3cc221bfe7192d0a178182d8': { label: 'SPYB', src: '/assets/tokens/56/spyb.webp' },
    '0xca750ef65f295bbecd685abf54e82caf297bdb61': { label: 'SKHYB', src: '/assets/tokens/56/skhyb.webp' },
    '0x21caef8a43163eea865baee23b9c2e327696a3bf': { label: 'XAUt', src: '/assets/tokens/56/xaut.webp' },
    '0x205812cdbed920aff76c6580abd681a46d11efc7': { label: 'QQQB', src: '/assets/tokens/56/qqqb.webp' },
    '0x02fca66c1d1afb4e2a7884261eb00f63598a7436': { label: 'NVDAB', src: '/assets/tokens/56/nvdab.webp' },
    '0x431a3bee82e2ca41e49895cbece5bb0f76a89b7a': { label: 'AAPLB', src: '/assets/tokens/56/aaplb.webp' },
    '0x5b1910eaad6450e50f816082aa078c41f10c292f': { label: 'TSLAB', src: '/assets/tokens/56/tslab.webp' },
    '0x61a10e8556bed032ea176330e7f17d6a12a10000': { label: 'UUSD', src: '/assets/tokens/56/uusd.png' },
    '0x80106cb3ead06659a5ad19df39d9b4733863b9b0': { label: 'MSFTB', src: '/assets/tokens/56/msftb.webp' },
    '0xa394dcea3fd3847fd793afbfd163e2e3858b7c65': { label: 'HOODB', src: '/assets/tokens/56/hoodb.webp' },
    '0x4ef9d3062c7f6eba4aae4990c5036598c6eff4ec': { label: 'BABAB', src: '/assets/tokens/56/babab.webp' },
    '0x46ceefda28dd7207059ed19b0acdc026955bb15c': { label: 'GMEB', src: '/assets/tokens/56/gmeb.webp' },
    '0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c': { label: 'BTCB', src: '/assets/tokens/56/btcb.webp' },
    '0xf2ec508422174ee564de98187db9359d318afb6b': { label: 'DJTB', src: '/assets/tokens/56/djtb.webp' },
    '0xe87afb3076aeb0f9b14e368de8145ae6a2826a14': { label: 'MSTRB', src: '/assets/tokens/56/mstrb.webp' },
    '0x3f53de71c126bdabae20f9cd64848d317f6c3238': { label: 'GOOGLB', src: '/assets/tokens/56/googlb.webp' },
    '0xd6829ea836b6fa224d099d40e54b31262f874631': { label: 'NFLXB', src: '/assets/tokens/56/nflxb.webp' },
    '0x4902c5ebc598265ed2212b559b042de8a5eeec3f': { label: 'BNCB', src: '/assets/tokens/56/bncb.webp' },
  },
} as const satisfies EvmTokenProfile<56>;
