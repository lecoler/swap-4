import type { Token } from '../routefi/types';
import { BASE_WETH_ADDRESS, ZERO_ADDRESS } from '../../config/chains';

// BSC Binance-Peg Ethereum Token；BscScan 已验证源码与 18 位精度：
// https://bscscan.com/token/0x2170Ed0880ac9A755fd29B2688956BD959F933F8
export const BSC_BINANCE_PEG_ETH_ADDRESS = '0x2170Ed0880ac9A755fd29B2688956BD959F933F8';
// Circle official Base USDC: https://developers.circle.com/stablecoins/usdc-contract-addresses
export const BASE_USDC_ADDRESS = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
// Circle official Base EURC: https://developers.circle.com/stablecoins/eurc-contract-addresses
export const BASE_EURC_ADDRESS = '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42';

const COMMON_TOKENS: Record<number, Token[]> = {
  56: [
    { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', name: 'BNB', decimals: 18 },
    { chainId: 56, address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', symbol: 'WBNB', name: 'Wrapped BNB', decimals: 18 },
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
  8453: [
    { chainId: 8453, address: ZERO_ADDRESS, symbol: 'ETH', name: 'Ether', decimals: 18 },
    {
      chainId: 8453,
      address: BASE_WETH_ADDRESS,
      symbol: 'WETH',
      name: 'Wrapped Ether',
      decimals: 18,
    },
    {
      chainId: 8453,
      address: BASE_USDC_ADDRESS,
      symbol: 'USDC',
      name: 'USD Coin',
      decimals: 6,
    },
    {
      chainId: 8453,
      address: BASE_EURC_ADDRESS,
      symbol: 'EURC',
      name: 'EURC',
      decimals: 6,
    },
  ],
};

const DEFAULT_TOKEN_OUT: Record<number, string> = {
  56: '0x55d398326f99059ff775485246999027b3197955',
  8453: BASE_USDC_ADDRESS,
};

function normalizeAddress(address: string): string {
  return address.toLowerCase();
}

export function getCommonTokens(chainId: number): Token[] {
  return COMMON_TOKENS[chainId] ?? [];
}

export function isCommonTokenAddress(chainId: number, address: string): boolean {
  const normalized = normalizeAddress(address);
  return getCommonTokens(chainId).some((token) => normalizeAddress(token.address) === normalized);
}

export function isCommonToken(token: Token | undefined): boolean {
  return Boolean(token && isCommonTokenAddress(token.chainId, token.address));
}

export function isCommonTokenPair(tokenIn: Token | undefined, tokenOut: Token | undefined): boolean {
  return Boolean(tokenIn && tokenOut && tokenIn.chainId === tokenOut.chainId && isCommonToken(tokenIn) && isCommonToken(tokenOut));
}

export function mergeCommonTokens(chainId: number, tokens: Token[]): Token[] {
  const merged = [...tokens];
  const known = new Set(tokens.map((token) => normalizeAddress(token.address)));
  for (const token of getCommonTokens(chainId)) {
    if (!known.has(normalizeAddress(token.address))) {
      merged.push(token);
      known.add(normalizeAddress(token.address));
    }
  }
  return merged;
}

export function resolveDefaultTokenPair(chainId: number, tokens: Token[]): { tokenIn?: Token; tokenOut?: Token } {
  const tokenIn = tokens.find((token) => normalizeAddress(token.address) === ZERO_ADDRESS) ?? tokens[0];
  const preferredOut = DEFAULT_TOKEN_OUT[chainId];
  const tokenOut =
    tokens.find((token) => preferredOut && normalizeAddress(token.address) === normalizeAddress(preferredOut)) ??
    tokens.find((token) => normalizeAddress(token.address) !== normalizeAddress(tokenIn?.address ?? ''));
  return { tokenIn, tokenOut };
}
