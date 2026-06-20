import { detectInternalPool, detectInternalPoolCandidate, INTERNAL_POOL_CONTRACTS } from './internal-pool-detector';
import { fourMemeAbi, getFourMemeContracts } from './fourmeme-contracts';
import { flapAbi, getFlapContracts } from './flap-contracts';
import { getOpenFourContracts, openFourMemeAbi, openFourTokenPhaseAbi } from './openfour-contracts';
import { normalizeOpenFourRuntime, type OpenFourRuntime } from './openfour-mapper';
import { createInternalPublicClient } from './internal-public-client';
import { BSC_CHAIN_ID, isInternalRaisedToken } from './internal-raised-tokens';
import { getWrappedNative } from '../../tokens/wrapped-native';
import { ZERO_ADDRESS } from '../../config/chains';
import type { InternalPoolContext, InternalPoolKind, InternalPoolMatch, InternalPoolToken } from './internal-pool-types';

const CACHE_TTL_MS = 30_000;
const cache = new Map<string, { expiresAt: number; value: InternalPoolMatch | undefined }>();
const ownerCache = new Map<string, { expiresAt: number; value: string | undefined }>();

const ownableAbi = [
  {
    inputs: [],
    name: 'owner',
    outputs: [{ internalType: 'address', name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

export interface InternalPairCorrection {
  kind: InternalPoolKind;
  mainToken: InternalPoolToken;
  mainSide: 'input' | 'output';
  raisedTokenAddress: string;
}

function keyOf(kind: InternalPoolKind, context: InternalPoolContext): string {
  return [
    kind,
    context.chainId,
    context.inputToken.address.toLowerCase(),
    context.outputToken.address.toLowerCase(),
  ].join(':');
}

async function readTokenOwner(chainId: number, tokenAddress: string): Promise<string | undefined> {
  const key = `${chainId}:${tokenAddress.toLowerCase()}`;
  const cached = ownerCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  try {
    const owner = await createInternalPublicClient(chainId).readContract({
      address: tokenAddress as `0x${string}`,
      abi: ownableAbi,
      functionName: 'owner',
    });
    const value = String(owner).toLowerCase();
    ownerCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
    return value;
  } catch {
    ownerCache.set(key, { value: undefined, expiresAt: Date.now() + CACHE_TTL_MS });
    return undefined;
  }
}

async function confirmByOwner(kind: InternalPoolKind, context: InternalPoolContext): Promise<InternalPoolMatch | undefined> {
  if (kind === 'openfour') return resolveOpenFourPool(context);
  const match = detectInternalPoolCandidate(kind, context);
  if (!match) return undefined;

  // Four/Flap 内盘按 MuskSwap 逻辑读取主币 owner 判断，不能依赖后端返回 owner 字段。
  const owner = await readTokenOwner(context.chainId, match.mainTokenAddress);
  const expectedOwner = INTERNAL_POOL_CONTRACTS[kind][56].owner;
  return owner === expectedOwner ? match : undefined;
}

function isAnyInternalRaisedToken(address: string): boolean {
  return isInternalRaisedToken('fourmeme', address) || isInternalRaisedToken('flap', address);
}

function kindFromOwnerAddress(chainId: number, ownerAddress: string | undefined): InternalPoolKind | undefined {
  if (chainId !== BSC_CHAIN_ID || !ownerAddress) return undefined;
  const owner = ownerAddress.toLowerCase();
  if (owner === INTERNAL_POOL_CONTRACTS.fourmeme[56].owner) return 'fourmeme';
  if (owner === INTERNAL_POOL_CONTRACTS.flap[56].owner) return 'flap';
  return undefined;
}

async function detectKindByOwner(chainId: number, token: InternalPoolToken): Promise<InternalPoolKind | undefined> {
  if (chainId !== BSC_CHAIN_ID || isAnyInternalRaisedToken(token.address)) return undefined;
  const metadataKind = kindFromOwnerAddress(chainId, token.ownerAddress);
  if (metadataKind) return metadataKind;
  const owner = await readTokenOwner(chainId, token.address);
  return kindFromOwnerAddress(chainId, owner);
}

function normalizeRaisedAddress(address: string): string {
  return address.toLowerCase();
}

function sameAddress(left: string | undefined, right: string | undefined): boolean {
  return Boolean(left && right && left.toLowerCase() === right.toLowerCase());
}

function normalizeTokenPhase(value: unknown): number | undefined {
  if (typeof value === 'number') return value;
  if (typeof value === 'bigint') return Number(value);
  return undefined;
}

function isNativeWrappedEquivalent(chainId: number, left: string | undefined, right: string | undefined): boolean {
  const wrapped = getWrappedNative(chainId);
  if (!wrapped || !left || !right) return false;
  const native = ZERO_ADDRESS;
  const wrappedAddress = wrapped.address;
  return (
    (sameAddress(left, native) && sameAddress(right, wrappedAddress)) ||
    (sameAddress(left, wrappedAddress) && sameAddress(right, native))
  );
}

function matchesOpenFourQuoteAsset(chainId: number, quoteAsset: string | undefined, token: InternalPoolToken): boolean {
  return sameAddress(quoteAsset, token.address) || isNativeWrappedEquivalent(chainId, quoteAsset, token.address);
}

function isOpenFourMainCandidate(chainId: number, token: InternalPoolToken): boolean {
  const wrapped = getWrappedNative(chainId);
  return (
    !sameAddress(token.address, ZERO_ADDRESS) &&
    !sameAddress(token.address, wrapped?.address) &&
    !isAnyInternalRaisedToken(token.address)
  );
}

function resolveDisplayedQuoteAsset(chainId: number, quoteAsset: string, selectedQuoteToken?: InternalPoolToken): `0x${string}` {
  const wrapped = getWrappedNative(chainId);
  if (selectedQuoteToken && sameAddress(selectedQuoteToken.address, wrapped?.address)) {
    return selectedQuoteToken.address.toLowerCase() as `0x${string}`;
  }
  // OpenFour 链上 quoteAsset 可能是 WBNB，UI 默认用原生 BNB 展示和支付。
  if (wrapped && sameAddress(quoteAsset, wrapped.address)) return ZERO_ADDRESS as `0x${string}`;
  return quoteAsset.toLowerCase() as `0x${string}`;
}

async function readOpenFourCandidate(
  chainId: number,
  tokenAddress: string,
): Promise<{ runtime: OpenFourRuntime; phase: number } | undefined> {
  const contracts = getOpenFourContracts(chainId);
  if (!contracts?.contract) return undefined;
  const client = createInternalPublicClient(chainId);
  try {
    const [runtimeRaw, phaseRaw] = await Promise.all([
      client.readContract({
        address: contracts.contract,
        abi: openFourMemeAbi,
        functionName: 'tokens',
        args: [tokenAddress as `0x${string}`],
      }),
      client.readContract({
        address: tokenAddress as `0x${string}`,
        abi: openFourTokenPhaseAbi,
        functionName: 'tokenPhase',
      }),
    ]);
    const runtime = normalizeOpenFourRuntime(runtimeRaw);
    const phase = normalizeTokenPhase(phaseRaw);
    if (!runtime?.exists || phase === undefined || phase >= 3 || !runtime.quoteAsset) return undefined;
    return { runtime, phase };
  } catch {
    return undefined;
  }
}

async function resolveOpenFourPool(context: InternalPoolContext): Promise<InternalPoolMatch | undefined> {
  if (context.chainId !== BSC_CHAIN_ID) return undefined;
  const candidates: Array<{ mainToken: InternalPoolToken; quoteToken: InternalPoolToken; isSell: boolean }> = [
    { mainToken: context.inputToken, quoteToken: context.outputToken, isSell: true },
    { mainToken: context.outputToken, quoteToken: context.inputToken, isSell: false },
  ];

  for (const candidate of candidates) {
    if (!isOpenFourMainCandidate(context.chainId, candidate.mainToken)) continue;
    const probe = await readOpenFourCandidate(context.chainId, candidate.mainToken.address);
    if (!probe?.runtime.quoteAsset) continue;
    if (!matchesOpenFourQuoteAsset(context.chainId, probe.runtime.quoteAsset, candidate.quoteToken)) continue;
    return {
      kind: 'openfour',
      mainTokenAddress: candidate.mainToken.address,
      raisedTokenAddress: resolveDisplayedQuoteAsset(context.chainId, probe.runtime.quoteAsset, candidate.quoteToken),
      isSell: candidate.isSell,
    };
  }
  return undefined;
}

async function readRaisedAddress(kind: InternalPoolKind, chainId: number, mainTokenAddress: string): Promise<string | undefined> {
  const client = createInternalPublicClient(chainId);
  try {
    if (kind === 'fourmeme') {
      const contracts = getFourMemeContracts(chainId);
      if (!contracts?.contract) return undefined;
      const info = await client.readContract({
        address: contracts.contract,
        abi: fourMemeAbi,
        functionName: '_tokenInfos',
        args: [mainTokenAddress as `0x${string}`],
      });
      if (info[2] === 65536n) return undefined;
      return normalizeRaisedAddress(info[1]);
    }

    const contracts = getFlapContracts(chainId);
    if (!contracts?.contract) return undefined;
    const info = await client.readContract({
      address: contracts.contract,
      abi: flapAbi,
      functionName: 'getTokenV7',
      args: [mainTokenAddress as `0x${string}`],
    });
    return normalizeRaisedAddress(Array.isArray(info) ? info[9] : info.quoteTokenAddress);
  } catch {
    return undefined;
  }
}

export async function resolveInternalPairCorrection(
  context: InternalPoolContext,
  preferredSide?: 'input' | 'output',
): Promise<InternalPairCorrection | undefined> {
  if (context.chainId !== BSC_CHAIN_ID) return undefined;
  const candidates: Array<{ token: InternalPoolToken; side: 'input' | 'output' }> = [
    { token: context.inputToken, side: 'input' },
    { token: context.outputToken, side: 'output' },
  ];
  const orderedCandidates = preferredSide
    ? [...candidates].sort((a, b) => (a.side === preferredSide ? -1 : b.side === preferredSide ? 1 : 0))
    : candidates;

  for (const candidate of orderedCandidates) {
    const kind = await detectKindByOwner(context.chainId, candidate.token);
    if (kind) {
      const raisedTokenAddress = await readRaisedAddress(kind, context.chainId, candidate.token.address);
      if (!raisedTokenAddress) continue;
      return {
        kind,
        mainToken: candidate.token,
        mainSide: candidate.side,
        raisedTokenAddress,
      };
    }

    if (!isOpenFourMainCandidate(context.chainId, candidate.token)) continue;
    const openFourProbe = await readOpenFourCandidate(context.chainId, candidate.token.address);
    if (openFourProbe?.runtime.quoteAsset) {
      return {
        kind: 'openfour',
        mainToken: candidate.token,
        mainSide: candidate.side,
        raisedTokenAddress: resolveDisplayedQuoteAsset(context.chainId, openFourProbe.runtime.quoteAsset),
      };
    }
  }

  return undefined;
}

export async function resolveInternalPool(
  kind: InternalPoolKind,
  context: InternalPoolContext,
): Promise<InternalPoolMatch | undefined> {
  if (context.chainId !== BSC_CHAIN_ID) return undefined;
  const key = keyOf(kind, context);
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const staticMatch = kind === 'openfour' ? undefined : detectInternalPool(context);
  const value = kind === 'openfour'
    ? await resolveOpenFourPool(context)
    : staticMatch?.kind === kind
      ? staticMatch
      : await confirmByOwner(kind, context);
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
}
