import type { InternalPoolContext, InternalPoolKind, InternalPoolMatch, InternalPoolToken } from './internal-pool-types';
import { BSC_CHAIN_ID, isInternalRaisedToken } from './internal-raised-tokens';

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
      owner: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
      contract: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
    },
  },
  openfour: {
    56: {
      contract: '0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3',
      helper: '0x97da82f56fef1a0b974587a48135fa9da2a4e905',
    },
  },
} as const;

function normalizeAddress(address: string): string {
  return address.toLowerCase();
}

function normalizePoolType(value: string | undefined): InternalPoolKind | undefined {
  const normalized = value?.toLowerCase();
  if (!normalized) return undefined;
  if (normalized === 'openfour') return 'openfour';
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
  const inputRaised = isInternalRaisedToken(kind, inputToken.address);
  const outputRaised = isInternalRaisedToken(kind, outputToken.address);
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

export function detectInternalPoolCandidate(
  kind: InternalPoolKind,
  context: InternalPoolContext,
): InternalPoolMatch | undefined {
  if (context.chainId !== BSC_CHAIN_ID) return undefined;
  return buildMatch(kind, context.inputToken, context.outputToken);
}

export function detectInternalPool(context: InternalPoolContext): InternalPoolMatch | undefined {
  if (context.chainId !== BSC_CHAIN_ID) return undefined;
  const inputKind = kindFromToken(context.chainId, context.inputToken);
  if (inputKind) return buildMatch(inputKind, context.inputToken, context.outputToken);

  const outputKind = kindFromToken(context.chainId, context.outputToken);
  if (outputKind) return buildMatch(outputKind, context.inputToken, context.outputToken);

  return undefined;
}
