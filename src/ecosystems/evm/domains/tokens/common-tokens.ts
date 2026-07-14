import type { Token } from '../routefi/types';
import { ZERO_ADDRESS } from '../../config/chains';

// BSC Binance-Peg Ethereum Token；BscScan 已验证源码与 18 位精度：
// https://bscscan.com/token/0x2170Ed0880ac9A755fd29B2688956BD959F933F8
export const BSC_BINANCE_PEG_ETH_ADDRESS = '0x2170Ed0880ac9A755fd29B2688956BD959F933F8';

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
  1: [
    { chainId: 1, address: ZERO_ADDRESS, symbol: 'ETH', name: 'Ether', decimals: 18 },
    { chainId: 1, address: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', symbol: 'WETH', name: 'Wrapped Ether', decimals: 18 },
    { chainId: 1, address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
    { chainId: 1, address: '0xdac17f958d2ee523a2206206994597c13d831ec7', symbol: 'USDT', name: 'Tether USD', decimals: 6 },
  ],
  8453: [
    { chainId: 8453, address: ZERO_ADDRESS, symbol: 'ETH', name: 'Ether', decimals: 18 },
    { chainId: 8453, address: '0x4200000000000000000000000000000000000006', symbol: 'WETH', name: 'Wrapped Ether', decimals: 18 },
    { chainId: 8453, address: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  ],
  196: [
    { chainId: 196, address: ZERO_ADDRESS, symbol: 'OKB', name: 'OKB', decimals: 18 },
    { chainId: 196, address: '0x74b7f16337b8972027f6196a17a631ac6de26d22', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  ],
};

const DEFAULT_TOKEN_OUT: Record<number, string> = {
  1: '0xdac17f958d2ee523a2206206994597c13d831ec7',
  56: '0x55d398326f99059ff775485246999027b3197955',
  196: '0x74b7f16337b8972027f6196a17a631ac6de26d22',
  8453: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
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
    tokens.find((token) => preferredOut && normalizeAddress(token.address) === preferredOut) ??
    tokens.find((token) => normalizeAddress(token.address) !== normalizeAddress(tokenIn?.address ?? ''));
  return { tokenIn, tokenOut };
}
