import { ZERO_ADDRESS } from '../../config/chains';
import type { InternalPoolContext, InternalPoolKind, InternalPoolMatch, InternalPoolToken } from './internal-pool-types';

const BSC_CHAIN_ID = 56;

export const INTERNAL_POOL_CONTRACTS = {
  fourmeme: {
    56: {
      owner: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
      contract: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
      helper: '0xf251f83e40a78868fcfa3fa4599dad6494e46034',
    },
  },
  flap: {
    56: {
      owner: '0xe2ce6ab80874fa9fa2aae65d277ddb8e65c9de0',
      contract: '0xe2ce6ab80874fa9fa2aae65d277ddb8e65c9de0',
    },
  },
} as const;

const FOURMEME_RAISED_TOKENS = [
  ZERO_ADDRESS,
  '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
  '0x55d398326f99059ff775485246999027b3197955',
  '0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82',
  '0x9ec02756a559700d8d9e79ece56809f7bcc5dc27',
  '0x0782b6d8c4551b9760e74c0545a9bcd90bdc41e5',
  '0xf4c8e32eadec4bfe97e0f595add0f4450a863a11',
  '0xf2c88757f8d03634671208935974b60a2a28bdb3',
  '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d',
];

const FLAP_RAISED_TOKENS = [
  ZERO_ADDRESS,
  '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
  '0x0782b6d8c4551b9760e74c0545a9bcd90bdc41e5',
  '0x55d398326f99059ff775485246999027b3197955',
  '0xce24439f2d9c6a2289f741120fe202248b666666',
  '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d',
  '0x924fa68a0fc644485b8df8abfa0a41c2e7744444',
  '0x94be0bba8e1e303fe998c9360b57b826f1a4f828',
];

function normalizeAddress(address: string): string {
  return address.toLowerCase();
}

function isRaisedToken(kind: InternalPoolKind, address: string): boolean {
  const normalized = normalizeAddress(address);
  const raisedTokens = kind === 'fourmeme' ? FOURMEME_RAISED_TOKENS : FLAP_RAISED_TOKENS;
  return raisedTokens.some((item) => normalizeAddress(item) === normalized);
}

function normalizePoolType(value: string | undefined): InternalPoolKind | undefined {
  const normalized = value?.toLowerCase();
  if (!normalized) return undefined;
  if (normalized === 'fourv2' || normalized === 'fourmeme') return 'fourmeme';
  if (normalized === 'flap') return 'flap';
  return undefined;
}

function kindFromOwner(chainId: number, ownerAddress: string | undefined): InternalPoolKind | undefined {
  if (chainId !== BSC_CHAIN_ID || !ownerAddress) return undefined;
  const owner = normalizeAddress(ownerAddress);
  if (owner === INTERNAL_POOL_CONTRACTS.fourmeme[56].owner) return 'fourmeme';
  if (owner === INTERNAL_POOL_CONTRACTS.flap[56].owner) return 'flap';
  return undefined;
}

function kindFromToken(chainId: number, token: InternalPoolToken): InternalPoolKind | undefined {
  return (
    token.internalPoolKind ??
    normalizePoolType(token.poolType) ??
    (token.isInternalPool ? normalizePoolType(token.poolType) : undefined) ??
    kindFromOwner(chainId, token.ownerAddress)
  );
}

function buildMatch(
  kind: InternalPoolKind,
  inputToken: InternalPoolToken,
  outputToken: InternalPoolToken,
): InternalPoolMatch | undefined {
  const inputRaised = isRaisedToken(kind, inputToken.address);
  const outputRaised = isRaisedToken(kind, outputToken.address);
  if (inputRaised === outputRaised) return undefined;
  const mainToken = inputRaised ? outputToken : inputToken;
  const raisedToken = inputRaised ? inputToken : outputToken;
  return {
    kind,
    mainTokenAddress: mainToken.address,
    raisedTokenAddress: raisedToken.address,
    isSell: mainToken.address.toLowerCase() === inputToken.address.toLowerCase(),
  };
}

export function detectInternalPool(context: InternalPoolContext): InternalPoolMatch | undefined {
  if (context.chainId !== BSC_CHAIN_ID) return undefined;
  const inputKind = kindFromToken(context.chainId, context.inputToken);
  if (inputKind) return buildMatch(inputKind, context.inputToken, context.outputToken);

  const outputKind = kindFromToken(context.chainId, context.outputToken);
  if (outputKind) return buildMatch(outputKind, context.inputToken, context.outputToken);

  return undefined;
}
