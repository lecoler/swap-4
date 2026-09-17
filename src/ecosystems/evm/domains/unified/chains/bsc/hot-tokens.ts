import type { Token } from '../../../trading/types';
import { isCommonTokenAddress } from '../../../tokens/common-tokens';

export const BSC_UNIFIED_HOT_TOKENS = [
  { chainId: 56, symbol: '1Piece', address: '0xf263cc32caed261a819713f3dcc494a96c3e5111', decimals: 18 },
  { chainId: 56, symbol: 'FIST', address: '0xc9882def23bc42d53895b8361d0b1edc7570bc6a', decimals: 6 },
  { chainId: 56, symbol: 'SPCXB', address: '0xbe9d156892e55e7154bcd3cb0fea677f9d3103e1', decimals: 18 },
  { chainId: 56, symbol: 'SPYB', address: '0x7138b48df7d98d7e3cc221bfe7192d0a178182d8', decimals: 18 },
  { chainId: 56, symbol: 'SKHYB', address: '0xca750ef65f295bbecd685abf54e82caf297bdb61', decimals: 18 },
  { chainId: 56, symbol: 'XAUt', address: '0x21caef8a43163eea865baee23b9c2e327696a3bf', decimals: 6 },
  { chainId: 56, symbol: 'QQQB', address: '0x205812cdbed920aff76c6580abd681a46d11efc7', decimals: 18 },
  { chainId: 56, symbol: 'NVDAB', address: '0x02fca66c1d1afb4e2a7884261eb00f63598a7436', decimals: 18 },
  { chainId: 56, symbol: 'AAPLB', address: '0x431a3bee82e2ca41e49895cbece5bb0f76a89b7a', decimals: 18 },
  { chainId: 56, symbol: 'TSLAB', address: '0x5b1910eaad6450e50f816082aa078c41f10c292f', decimals: 18 },
  { chainId: 56, symbol: 'UUSD', address: '0x61a10e8556bed032ea176330e7f17d6a12a10000', decimals: 18 },
  { chainId: 56, symbol: 'MSFTB', address: '0x80106cb3ead06659a5ad19df39d9b4733863b9b0', decimals: 18 },
  { chainId: 56, symbol: 'HOODB', address: '0xa394dcea3fd3847fd793afbfd163e2e3858b7c65', decimals: 18 },
  { chainId: 56, symbol: 'BABAB', address: '0x4ef9d3062c7f6eba4aae4990c5036598c6eff4ec', decimals: 18 },
  { chainId: 56, symbol: 'GMEB', address: '0x46ceefda28dd7207059ed19b0acdc026955bb15c', decimals: 18 },
  { chainId: 56, symbol: 'BTCB', address: '0x7130d2a12b9bcbfae4f2634d864a1ee1ce3ead9c', decimals: 18 },
  // BscScan: https://bscscan.com/token/0xf2ec508422174ee564de98187db9359d318afb6b
  { chainId: 56, symbol: 'DJTB', address: '0xf2ec508422174ee564de98187db9359d318afb6b', decimals: 18 },
  // BscScan: https://bscscan.com/token/0xe87afb3076aeb0f9b14e368de8145ae6a2826a14
  { chainId: 56, symbol: 'MSTRB', address: '0xe87afb3076aeb0f9b14e368de8145ae6a2826a14', decimals: 18 },
  // BscScan: https://bscscan.com/token/0x3f53de71c126bdabae20f9cd64848d317f6c3238
  { chainId: 56, symbol: 'GOOGLB', address: '0x3f53de71c126bdabae20f9cd64848d317f6c3238', decimals: 18 },
  // BscScan: https://bscscan.com/token/0xD6829Ea836b6FA224d099D40E54B31262f874631
  { chainId: 56, symbol: 'NFLXB', address: '0xd6829ea836b6fa224d099d40e54b31262f874631', decimals: 18 },
  { chainId: 56, symbol: 'BNCB', address: '0x4902c5ebc598265ed2212b559b042de8a5eeec3f', decimals: 18 },
] as const satisfies readonly Token[];

export function getBscUnifiedHotTokens(chainId: number): Token[] {
  return chainId === 56 ? [...BSC_UNIFIED_HOT_TOKENS] : [];
}

export function isBscUnifiedHotToken(address: string): boolean {
  const normalized = address.toLowerCase();
  return BSC_UNIFIED_HOT_TOKENS.some((token) => token.address === normalized);
}

export function isBscUnifiedOneSidedPairAllowed(
  tokenIn: string,
  tokenOut: string,
  hasParentChildConfig: boolean,
): boolean {
  return hasParentChildConfig
    || isCommonTokenAddress(56, tokenIn)
    || isCommonTokenAddress(56, tokenOut)
    || isBscUnifiedHotToken(tokenIn)
    || isBscUnifiedHotToken(tokenOut);
}
