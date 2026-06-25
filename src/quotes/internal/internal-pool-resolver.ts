import { flapAbi, getFlapContracts } from './flap-contracts';
import { fourMemeAbi, getFourMemeContracts } from './fourmeme-contracts';
import { getOpenFourContracts, openFourMemeAbi, openFourTokenPhaseAbi } from './openfour-contracts';
import { normalizeOpenFourRuntime, type OpenFourRuntime } from './openfour-mapper';
import { createInternalPublicClient } from './internal-public-client';
import { BSC_CHAIN_ID } from './internal-raised-tokens';
import { getWrappedNative } from '../../tokens/wrapped-native';
import { isCommonToken } from '../../tokens/common-tokens';
import { ZERO_ADDRESS } from '../../config/chains';
import { detectHandlerPoolTypes } from '../../handler/handler-pool-types';
import type { HandlerPoolKind } from '../../handler/handler-types';
import type { InternalPoolContext, InternalPoolKind, InternalPoolMatch, InternalPoolToken } from './internal-pool-types';

const CACHE_TTL_MS = 30_000;
const cache = new Map<string, { expiresAt: number; value: InternalPoolMatch | undefined }>();

export interface InternalPairCorrection {
  kind: InternalPoolKind;
  mainToken: InternalPoolToken;
  mainSide: 'input' | 'output';
  raisedTokenAddress: string;
}

interface DetectedMainToken {
  kind: InternalPoolKind;
  mainToken: InternalPoolToken;
  quoteToken: InternalPoolToken;
  mainSide: 'input' | 'output';
}

function keyOf(kind: InternalPoolKind, context: InternalPoolContext): string {
  return [
    kind,
    context.chainId,
    context.inputToken.address.toLowerCase(),
    context.outputToken.address.toLowerCase(),
  ].join(':');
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

function isInternalHandlerKind(kind: HandlerPoolKind | undefined): kind is InternalPoolKind {
  return kind === 'fourmeme' || kind === 'openfour' || kind === 'flap';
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

function matchesSelectedRaisedToken(chainId: number, actualRaised: string, selectedQuoteToken: InternalPoolToken): boolean {
  return sameAddress(actualRaised, selectedQuoteToken.address) || isNativeWrappedEquivalent(chainId, actualRaised, selectedQuoteToken.address);
}

function resolveDisplayedQuoteAsset(chainId: number, quoteAsset: string, selectedQuoteToken?: InternalPoolToken): `0x${string}` {
  const wrapped = getWrappedNative(chainId);
  if (selectedQuoteToken && sameAddress(selectedQuoteToken.address, wrapped?.address)) {
    return selectedQuoteToken.address.toLowerCase() as `0x${string}`;
  }
  // OpenFour/Flap 链上 quoteAsset 可能是 WBNB，UI 默认用原生 BNB 展示和支付。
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

    if (kind === 'flap') {
      const contracts = getFlapContracts(chainId);
      if (!contracts?.contract) return undefined;
      const info = await client.readContract({
        address: contracts.contract,
        abi: flapAbi,
        functionName: 'getTokenV7',
        args: [mainTokenAddress as `0x${string}`],
      });
      return normalizeRaisedAddress(Array.isArray(info) ? info[9] : info.quoteTokenAddress);
    }

    const probe = await readOpenFourCandidate(chainId, mainTokenAddress);
    return probe?.runtime.quoteAsset ? normalizeRaisedAddress(probe.runtime.quoteAsset) : undefined;
  } catch {
    return undefined;
  }
}

async function detectMainTokens(context: InternalPoolContext): Promise<DetectedMainToken[]> {
  if (context.chainId !== BSC_CHAIN_ID) return [];
  const detectionTokens = [context.inputToken, context.outputToken].filter(
    (token) => !isCommonToken(token) && !sameAddress(token.address, ZERO_ADDRESS),
  );
  if (!detectionTokens.length) return [];
  let detected: Record<string, HandlerPoolKind>;
  try {
    detected = await detectHandlerPoolTypes({
      chainId: context.chainId,
      tokens: detectionTokens.map((token) => token.address),
    });
  } catch {
    // Handler 是唯一池子类型判断来源；失败时本轮不确认任何内盘。
    return [];
  }

  const inputKind = detected[context.inputToken.address.toLowerCase()];
  const outputKind = detected[context.outputToken.address.toLowerCase()];
  const matches: DetectedMainToken[] = [];
  if (isInternalHandlerKind(inputKind)) {
    matches.push({
      kind: inputKind,
      mainToken: context.inputToken,
      quoteToken: context.outputToken,
      mainSide: 'input',
    });
  }
  if (isInternalHandlerKind(outputKind)) {
    matches.push({
      kind: outputKind,
      mainToken: context.outputToken,
      quoteToken: context.inputToken,
      mainSide: 'output',
    });
  }
  return matches;
}

function orderDetectedMatches(
  matches: DetectedMainToken[],
  preferredSide?: 'input' | 'output',
): DetectedMainToken[] {
  if (!preferredSide) return matches;
  return [...matches].sort((a, b) => (a.mainSide === preferredSide ? -1 : b.mainSide === preferredSide ? 1 : 0));
}

export function clearInternalPoolResolverCache(): void {
  cache.clear();
}

export async function resolveInternalPairCorrection(
  context: InternalPoolContext,
  preferredSide?: 'input' | 'output',
): Promise<InternalPairCorrection | undefined> {
  const matches = orderDetectedMatches(await detectMainTokens(context), preferredSide);
  for (const match of matches) {
    const raisedTokenAddress = await readRaisedAddress(match.kind, context.chainId, match.mainToken.address);
    if (!raisedTokenAddress) continue;
    return {
      kind: match.kind,
      mainToken: match.mainToken,
      mainSide: match.mainSide,
      raisedTokenAddress: resolveDisplayedQuoteAsset(context.chainId, raisedTokenAddress),
    };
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

  const detected = (await detectMainTokens(context)).find((match) => match.kind === kind);
  if (!detected) {
    cache.set(key, { value: undefined, expiresAt: Date.now() + CACHE_TTL_MS });
    return undefined;
  }

  const raisedTokenAddress = await readRaisedAddress(kind, context.chainId, detected.mainToken.address);
  const value = raisedTokenAddress && matchesSelectedRaisedToken(context.chainId, raisedTokenAddress, detected.quoteToken)
    ? {
        kind,
        mainTokenAddress: detected.mainToken.address,
        raisedTokenAddress: resolveDisplayedQuoteAsset(context.chainId, raisedTokenAddress, detected.quoteToken),
        isSell: detected.mainSide === 'input',
      }
    : undefined;
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
}
