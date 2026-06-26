import { ZERO_ADDRESS } from '../../../config/chains';
import type { Address } from '../../routefi/types';
import type { InternalPoolKind } from './internal-pool-types';

export const BSC_CHAIN_ID = 56;

export interface InternalRaisedToken {
  symbol: string;
  address: Address;
  decimals: number;
}

export const FOURMEME_RAISED_TOKENS_BSC: InternalRaisedToken[] = [
  { symbol: 'BNB', address: ZERO_ADDRESS, decimals: 18 },
  { symbol: 'WBNB', address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', decimals: 18 },
  { symbol: 'USDT', address: '0x55d398326f99059ff775485246999027b3197955', decimals: 18 },
  { symbol: 'CAKE', address: '0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82', decimals: 18 },
  { symbol: 'WHY', address: '0x9ec02756a559700d8d9e79ece56809f7bcc5dc27', decimals: 18 },
  { symbol: 'LisUSD', address: '0x0782b6d8c4551b9760e74c0545a9bcd90bdc41e5', decimals: 18 },
  { symbol: 'Thena', address: '0xf4c8e32eadec4bfe97e0f595add0f4450a863a11', decimals: 18 },
  { symbol: 'SHELL', address: '0xf2c88757f8d03634671208935974b60a2a28bdb3', decimals: 18 },
  { symbol: 'USD1', address: '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d', decimals: 18 },
  { symbol: 'ASTER', address: '0x000ae314e2a2172a039b26378814c252734f556a', decimals: 18 },
];

export const FLAP_RAISED_TOKENS_BSC: InternalRaisedToken[] = [
  { symbol: 'BNB', address: ZERO_ADDRESS, decimals: 18 },
  { symbol: 'WBNB', address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', decimals: 18 },
  { symbol: 'ASTER', address: '0x000ae314e2a2172a039b26378814c252734f556a', decimals: 18 },
  { symbol: 'LisUSD', address: '0x0782b6d8c4551b9760e74c0545a9bcd90bdc41e5', decimals: 18 },
  { symbol: 'USDT', address: '0x55d398326f99059ff775485246999027b3197955', decimals: 18 },
  { symbol: 'U', address: '0xce24439f2d9c6a2289f741120fe202248b666666', decimals: 18 },
  { symbol: 'USD1', address: '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d', decimals: 18 },
  { symbol: '币安人生', address: '0x924fa68a0fc644485b8df8abfa0a41c2e7744444', decimals: 18 },
  { symbol: 'KGST', address: '0x94be0bba8e1e303fe998c9360b57b826f1a4f828', decimals: 18 },
];

export function getInternalRaisedTokens(kind: InternalPoolKind): InternalRaisedToken[] {
  if (kind === 'fourmeme') return FOURMEME_RAISED_TOKENS_BSC;
  if (kind === 'flap') return FLAP_RAISED_TOKENS_BSC;
  return [];
}

export function isInternalRaisedToken(kind: InternalPoolKind, address: string): boolean {
  const normalized = address.toLowerCase();
  return getInternalRaisedTokens(kind).some((token) => token.address.toLowerCase() === normalized);
}

export function findInternalRaisedToken(kind: InternalPoolKind, address: string): InternalRaisedToken | undefined {
  const normalized = address.toLowerCase();
  return getInternalRaisedTokens(kind).find((token) => token.address.toLowerCase() === normalized);
}
