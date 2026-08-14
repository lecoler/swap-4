import { getFlapContracts } from './flap-contracts';
import { flapInitAbi } from './flap-init-abi';
import { getFourMemeContracts } from './fourmeme-contracts';
import { fourMemeInitAbi } from './fourmeme-init-abi';
import { getOpenFourContracts } from './openfour-contracts';
import { openFourInitAbi } from './openfour-init-abi';
import { normalizeOpenFourRuntime, type OpenFourRuntime } from './openfour-mapper';
import { getCheeseContracts } from './cheese-contracts';
import { cheeseInitAbi } from './cheese-init-abi';
import { requireTradeableCheeseRuntime } from './cheese-quote-model';
import { createInternalPublicClient } from './internal-public-client';
import { getWrappedNative } from '../../tokens/wrapped-native';
import { isCommonToken } from '../../tokens/common-tokens';
import { ZERO_ADDRESS } from '../../../config/chains';
import { detectHandlerPoolTypes } from '../../handler/handler-pool-types';
import type { HandlerPoolKind } from '../../handler/handler-types';
import type { InternalPoolContext, InternalPoolKind, InternalPoolMatch, InternalPoolToken } from './internal-pool-types';
import { isNativeIntentForDetectedPair } from './internal-execution';
import { isBscInternalAggregatorIntentForPair } from './aggregator/bsc-internal-aggregator-intent';

interface DetectedMainToken {
  kind: InternalPoolKind;
  mainToken: InternalPoolToken;
  quoteToken: InternalPoolToken;
  mainSide: 'input' | 'output';
}

interface RaisedTokenRuntime {
  address: string;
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
  return kind === 'fourmeme' || kind === 'openfour' || kind === 'flap' || kind === 'cheese';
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

function matchesSelectedRaisedToken(
  kind: InternalPoolKind,
  chainId: number,
  actualRaised: string,
  selectedQuoteToken: InternalPoolToken,
): boolean {
  if (kind === 'cheese') return sameAddress(actualRaised, selectedQuoteToken.address);
  return sameAddress(actualRaised, selectedQuoteToken.address)
    || isNativeWrappedEquivalent(chainId, actualRaised, selectedQuoteToken.address);
}

function resolveDisplayedQuoteAsset(
  kind: InternalPoolKind,
  chainId: number,
  quoteAsset: string,
  selectedQuoteToken?: InternalPoolToken,
): `0x${string}` {
  if (kind === 'cheese') return quoteAsset.toLowerCase() as `0x${string}`;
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
        abi: openFourInitAbi,
        functionName: 'tokens',
        args: [tokenAddress as `0x${string}`],
      }),
      client.readContract({
        address: tokenAddress as `0x${string}`,
        abi: openFourInitAbi,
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

async function readRaisedTokenRuntime(
  kind: InternalPoolKind,
  chainId: number,
  mainTokenAddress: string,
): Promise<RaisedTokenRuntime | undefined> {
  const client = createInternalPublicClient(chainId);
  try {
    if (kind === 'fourmeme') {
      const contracts = getFourMemeContracts(chainId);
      if (!contracts?.contract) return undefined;
      const info = await client.readContract({
        address: contracts.contract,
        abi: fourMemeInitAbi,
        functionName: '_tokenInfos',
        args: [mainTokenAddress as `0x${string}`],
      });
      if (info[2] === 65536n) return undefined;
      return { address: normalizeRaisedAddress(info[1]) };
    }

    if (kind === 'flap') {
      const contracts = getFlapContracts(chainId);
      if (!contracts?.contract) return undefined;
      const info = await client.readContract({
        address: contracts.contract,
        abi: flapInitAbi,
        functionName: 'getTokenV8Safe',
        args: [mainTokenAddress as `0x${string}`],
      });
      return {
        address: normalizeRaisedAddress(Array.isArray(info) ? info[9] : info.quoteTokenAddress),
      };
    }

    if (kind === 'cheese') {
      const contracts = getCheeseContracts(chainId);
      if (!contracts?.contract) return undefined;
      const pool = await client.readContract({
        address: contracts.contract,
        abi: cheeseInitAbi,
        functionName: 'getBondingCurvePoolByToken',
        args: [mainTokenAddress as `0x${string}`],
      });
      const runtime = requireTradeableCheeseRuntime(pool, mainTokenAddress);
      return { address: normalizeRaisedAddress(runtime.quoteToken) };
    }

    const probe = await readOpenFourCandidate(chainId, mainTokenAddress);
    return probe?.runtime.quoteAsset
      ? { address: normalizeRaisedAddress(probe.runtime.quoteAsset) }
      : undefined;
  } catch {
    return undefined;
  }
}

async function detectMainTokens(context: InternalPoolContext): Promise<DetectedMainToken[]> {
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

export async function resolveInternalPool(
  kind: InternalPoolKind,
  context: InternalPoolContext,
): Promise<InternalPoolMatch | undefined> {
  const detected = (await detectMainTokens(context)).find((match) => match.kind === kind);
  if (!detected) {
    return undefined;
  }

  const runtime = await readRaisedTokenRuntime(kind, context.chainId, detected.mainToken.address);
  if (!runtime) return undefined;

  const isSelectedRaised = matchesSelectedRaisedToken(kind, context.chainId, runtime.address, detected.quoteToken);
  const isExplicitNative = isNativeIntentForDetectedPair({
    chainId: context.chainId,
    kind,
    mainTokenAddress: detected.mainToken.address,
    actualRaisedTokenAddress: runtime.address,
    selectedQuoteTokenAddress: detected.quoteToken.address,
    isSell: detected.mainSide === 'input',
    intent: context.internalIntent,
  });
  const aggregatorDirection = detected.mainSide === 'input' ? 'sell' : 'buy';
  const isAggregatorPair = isBscInternalAggregatorIntentForPair({
    intent: context.internalAggregatorIntent,
    chainId: context.chainId,
    kind,
    mainTokenAddress: detected.mainToken.address,
    actualRaisedTokenAddress: runtime.address,
    direction: aggregatorDirection,
    selectedQuoteTokenAddress: detected.quoteToken.address,
  });
  if (!isSelectedRaised && !isExplicitNative && !isAggregatorPair) return undefined;

  return {
    kind,
    mainTokenAddress: detected.mainToken.address,
    raisedTokenAddress: kind === 'fourmeme' || kind === 'flap' || kind === 'openfour'
      ? runtime.address.toLowerCase() as `0x${string}`
      : resolveDisplayedQuoteAsset(kind, context.chainId, runtime.address, detected.quoteToken),
    isSell: detected.mainSide === 'input',
  };
}
