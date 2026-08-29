import { getDefaultTokenAsset, type AssetInfo } from '../../../shared/assets/asset-manifest';
import {
  ARBITRUM_DAI_ADDRESS,
  ARBITRUM_USDC_ADDRESS,
  ARBITRUM_USDT0_ADDRESS,
  ARBITRUM_WETH_ADDRESS,
  BASE_EURC_ADDRESS,
  BASE_USDC_ADDRESS,
  BASE_WETH_ADDRESS,
  ETHEREUM_DAI_ADDRESS,
  ETHEREUM_USDC_ADDRESS,
  ETHEREUM_USDT_ADDRESS,
  ETHEREUM_WETH_ADDRESS,
  ROBINHOOD_USDG_ADDRESS,
  ROBINHOOD_WETH_ADDRESS,
  X_LAYER_USDC_ADDRESS,
  X_LAYER_USDT0_ADDRESS,
  X_LAYER_USDT_ADDRESS,
  X_LAYER_WETH_ADDRESS,
  X_LAYER_WOKB_ADDRESS,
} from '../config/chain-addresses';
import { getChainAsset } from './asset-manifest';

const nativeAssets: Record<number, AssetInfo> = {
  56: { label: 'BNB', src: '/assets/shared/bnb.png' },
  8453: { label: 'ETH', src: '/assets/shared/ethereum.png' },
  1: { label: 'ETH', src: '/assets/shared/ethereum.png' },
  42161: { label: 'ETH', src: '/assets/shared/ethereum.png' },
  860621: { label: 'PGA', src: '/assets/chains/pga.webp' },
  196: { label: 'OKB', src: '/assets/native/xlayer.png' },
  4663: { label: 'ETH', src: '/assets/shared/ethereum.png' },
};

const tokenAssets: Record<string, AssetInfo> = {
  '56:0x55d398326f99059ff775485246999027b3197955': {
    label: 'USDT',
    src: '/assets/shared/usdt.png',
  },
  '56:0x2170ed0880ac9a755fd29b2688956bd959f933f8': {
    label: 'ETH',
    src: '/assets/shared/ethereum.png',
  },
  '56:0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d': {
    label: 'USDC',
    src: '/assets/shared/usdc.webp',
  },
  '56:0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d': {
    label: 'USD1',
    src: '/assets/tokens/56/usd1.jpg',
  },
  '56:0xc9882def23bc42d53895b8361d0b1edc7570bc6a': {
    label: 'FIST',
    src: '/assets/tokens/56/fist.webp',
  },
  '56:0xf263cc32caed261a819713f3dcc494a96c3e5111': {
    label: '1Piece',
    src: '/assets/tokens/56/1piece.webp',
  },
  '56:0xbe9d156892e55e7154bcd3cb0fea677f9d3103e1': {
    label: 'SPCXB',
    src: '/assets/tokens/56/spcxb.webp',
  },
  '56:0x7138b48df7d98d7e3cc221bfe7192d0a178182d8': {
    label: 'SPYB',
    src: '/assets/tokens/56/spyb.webp',
  },
  '56:0xca750ef65f295bbecd685abf54e82caf297bdb61': {
    label: 'SKHYB',
    src: '/assets/tokens/56/skhyb.webp',
  },
  '56:0x21caef8a43163eea865baee23b9c2e327696a3bf': {
    label: 'XAUt',
    src: '/assets/tokens/56/xaut.webp',
  },
  '56:0x205812cdbed920aff76c6580abd681a46d11efc7': {
    label: 'QQQB',
    src: '/assets/tokens/56/qqqb.webp',
  },
  '56:0x02fca66c1d1afb4e2a7884261eb00f63598a7436': {
    label: 'NVDAB',
    src: '/assets/tokens/56/nvdab.webp',
  },
  '56:0x431a3bee82e2ca41e49895cbece5bb0f76a89b7a': {
    label: 'AAPLB',
    src: '/assets/tokens/56/aaplb.webp',
  },
  '56:0x5b1910eaad6450e50f816082aa078c41f10c292f': {
    label: 'TSLAB',
    src: '/assets/tokens/56/tslab.webp',
  },
  '56:0x61a10e8556bed032ea176330e7f17d6a12a10000': {
    label: 'UUSD',
    src: '/assets/tokens/56/uusd.png',
  },
  '56:0x80106cb3ead06659a5ad19df39d9b4733863b9b0': {
    label: 'MSFTB',
    src: '/assets/tokens/56/msftb.webp',
  },
  '56:0xa394dcea3fd3847fd793afbfd163e2e3858b7c65': {
    label: 'HOODB',
    src: '/assets/tokens/56/hoodb.webp',
  },
  '56:0x4ef9d3062c7f6eba4aae4990c5036598c6eff4ec': {
    label: 'BABAB',
    src: '/assets/tokens/56/babab.webp',
  },
  '56:0x46ceefda28dd7207059ed19b0acdc026955bb15c': {
    label: 'GMEB',
    src: '/assets/tokens/56/gmeb.webp',
  },
  '56:0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c': {
    label: 'BTCB',
    src: '/assets/tokens/56/btcb.webp',
  },
  '56:0xf2ec508422174ee564de98187db9359d318afb6b': {
    label: 'DJTB',
    src: '/assets/tokens/56/djtb.webp',
  },
  '56:0xe87afb3076aeb0f9b14e368de8145ae6a2826a14': {
    label: 'MSTRB',
    src: '/assets/tokens/56/mstrb.webp',
  },
  '56:0x3f53de71c126bdabae20f9cd64848d317f6c3238': {
    label: 'GOOGLB',
    src: '/assets/tokens/56/googlb.webp',
  },
  '56:0xd6829ea836b6fa224d099d40e54b31262f874631': {
    label: 'NFLXB',
    src: '/assets/tokens/56/nflxb.webp',
  },
  '56:0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c': {
    label: 'WBNB',
    src: '/assets/tokens/56/wbnb.png',
  },
  [`8453:${BASE_WETH_ADDRESS.toLowerCase()}`]: {
    label: 'WETH',
    src: '/assets/shared/ethereum.png',
  },
  [`8453:${BASE_USDC_ADDRESS.toLowerCase()}`]: {
    label: 'USDC',
    src: '/assets/shared/usdc.webp',
  },
  [`8453:${BASE_EURC_ADDRESS.toLowerCase()}`]: {
    label: 'EURC',
    src: '/assets/tokens/8453/eurc.png',
  },
  [`1:${ETHEREUM_WETH_ADDRESS.toLowerCase()}`]: {
    label: 'WETH',
    src: '/assets/shared/weth.png',
  },
  [`1:${ETHEREUM_USDC_ADDRESS.toLowerCase()}`]: {
    label: 'USDC',
    src: '/assets/shared/usdc.webp',
  },
  [`1:${ETHEREUM_USDT_ADDRESS.toLowerCase()}`]: {
    label: 'USDT',
    src: '/assets/shared/usdt.png',
  },
  [`1:${ETHEREUM_DAI_ADDRESS.toLowerCase()}`]: {
    label: 'DAI',
    src: '/assets/shared/dai.webp',
  },
  [`42161:${ARBITRUM_WETH_ADDRESS.toLowerCase()}`]: {
    label: 'WETH',
    src: '/assets/shared/weth.png',
  },
  [`42161:${ARBITRUM_USDC_ADDRESS.toLowerCase()}`]: {
    label: 'USDC',
    src: '/assets/shared/usdc.webp',
  },
  [`42161:${ARBITRUM_USDT0_ADDRESS.toLowerCase()}`]: {
    label: 'USD₮0',
    src: '/assets/shared/usdt0.svg',
  },
  [`42161:${ARBITRUM_DAI_ADDRESS.toLowerCase()}`]: {
    label: 'DAI',
    src: '/assets/shared/dai.webp',
  },
  '860621:0x1369a5f999618607bb0bb92892ef69e2233f88f8': {
    label: 'WPGA',
    src: '/assets/chains/pga.webp',
  },
  '860621:0x800e5c441b84a3e809e2ec922beee9f32f954b11': {
    label: 'FIST',
    src: '/assets/tokens/860621/fist.webp',
  },
  '860621:0xf9bf836fed97a9c9bfe4d4c28316b9400c59cc6b': {
    label: 'BTCD',
    src: '/assets/tokens/860621/btcd.webp',
  },
  [`196:${X_LAYER_WOKB_ADDRESS.toLowerCase()}`]: {
    label: 'WOKB',
    src: '/assets/native/xlayer.png',
  },
  [`196:${X_LAYER_USDC_ADDRESS.toLowerCase()}`]: {
    label: 'USDC',
    src: '/assets/shared/usdc.webp',
  },
  [`196:${X_LAYER_WETH_ADDRESS.toLowerCase()}`]: {
    label: 'WETH',
    src: '/assets/shared/weth.png',
  },
  [`196:${X_LAYER_USDT_ADDRESS.toLowerCase()}`]: {
    label: 'USDT',
    src: '/assets/shared/usdt.png',
  },
  [`196:${X_LAYER_USDT0_ADDRESS.toLowerCase()}`]: {
    label: 'USD₮0',
    src: '/assets/shared/usdt0.svg',
  },
  [`4663:${ROBINHOOD_WETH_ADDRESS.toLowerCase()}`]: {
    label: 'WETH',
    src: '/assets/shared/ethereum.png',
  },
  [`4663:${ROBINHOOD_USDG_ADDRESS.toLowerCase()}`]: {
    label: 'USDG',
    src: '/assets/tokens/4663/usdg.webp',
  },
};

export function getTokenAsset(chainId: number, address: string, symbol?: string): AssetInfo {
  if (address.toLowerCase() === '0x0000000000000000000000000000000000000000') {
    return nativeAssets[chainId] ?? getChainAsset(chainId);
  }
  const key = `${chainId}:${address.toLowerCase()}`;
  return tokenAssets[key] ?? getDefaultTokenAsset(symbol);
}
