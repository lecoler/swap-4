import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../config/chains';
import { buildAllowanceReadItem } from './allowance-readiness';
import { decimalToUnits } from './amount';
import type { InternalPoolMatch } from '../quotes/internal/internal-pool-types';
import {
  OPEN_FOUR_OPTIONS,
  OPEN_FOUR_PROOF,
  getOpenFourContracts,
  openFourMemeAbi,
  openFourMemeHelperAbi,
  openFourTokenPhaseAbi,
} from '../quotes/internal/openfour-contracts';
import {
  buildOpenFourRouteLabel,
  calculateOpenFourEstimateFeeRate,
  calculateOpenFourProgressRate,
  normalizeOpenFourEstimate,
  normalizeOpenFourRuntime,
  normalizeOpenFourSnapshot,
  type OpenFourEstimate,
  type OpenFourRuntime,
  type OpenFourSnapshot,
} from '../quotes/internal/openfour-mapper';
import type { OpenFourRawQuote } from '../quotes/internal/openfour-quote-source';
import type { QuoteRequestContext, QuoteResult } from '../quotes/quote-source';
import type { AggregateReadItem, AggregateReadPlan } from '../rpc/aggregate-read-plan';
import type { Address } from '../routefi/types';

export interface OpenFourModeInput {
  chainId: number;
  match: InternalPoolMatch;
  owner?: Address;
  inputTokenAddress?: Address;
}

export interface OpenFourAmountRefreshInput {
  chainId: number;
  match: InternalPoolMatch;
  quoteSide: 'exactIn' | 'exactOut';
  trader?: Address;
  inputAmount: bigint;
  outputAmount: bigint;
}

function requireContracts(chainId: number): NonNullable<ReturnType<typeof getOpenFourContracts>> {
  const contracts = getOpenFourContracts(chainId);
  if (!contracts?.contract || !contracts.helper) throw new Error(`OpenFour contracts are not configured for chain ${chainId}`);
  return contracts;
}

export function buildOpenFourSnapshotItem(input: {
  chainId: number;
  match: InternalPoolMatch;
  id?: string;
}): AggregateReadItem<unknown> {
  const contracts = requireContracts(input.chainId);
  return {
    id: input.id ?? 'openfour.snapshot',
    target: contracts.helper,
    allowFailure: false,
    callData: encodeFunctionData({
      abi: openFourMemeHelperAbi,
      functionName: 'getCurveLiquiditySnapshot',
      args: [input.match.mainTokenAddress],
    }),
    decode: (returnData) => decodeFunctionResult({
      abi: openFourMemeHelperAbi,
      functionName: 'getCurveLiquiditySnapshot',
      data: returnData,
    }),
  };
}

export function buildOpenFourInitPlan(input: OpenFourModeInput): AggregateReadPlan {
  const contracts = requireContracts(input.chainId);
  const items: AggregateReadItem<unknown>[] = [
    {
      id: 'openfour.tokens',
      target: contracts.contract,
      allowFailure: false,
      callData: encodeFunctionData({
        abi: openFourMemeAbi,
        functionName: 'tokens',
        args: [input.match.mainTokenAddress],
      }),
      decode: (returnData) => decodeFunctionResult({
        abi: openFourMemeAbi,
        functionName: 'tokens',
        data: returnData,
      }),
    },
    {
      id: 'openfour.tokenPhase',
      target: input.match.mainTokenAddress,
      allowFailure: true,
      callData: encodeFunctionData({
        abi: openFourTokenPhaseAbi,
        functionName: 'tokenPhase',
      }),
      decode: (returnData) => decodeFunctionResult({
        abi: openFourTokenPhaseAbi,
        functionName: 'tokenPhase',
        data: returnData,
      }),
    },
    buildOpenFourSnapshotItem(input),
  ];
  const allowance = buildAllowanceReadItem({
    chainId: input.chainId,
    token: input.inputTokenAddress,
    owner: input.owner,
    spender: contracts.contract,
    allowFailure: true,
  });
  if (allowance) items.push(allowance);
  return { items };
}

export function buildOpenFourAmountRefreshPlan(input: OpenFourAmountRefreshInput): AggregateReadPlan {
  const contracts = requireContracts(input.chainId);
  const items: AggregateReadItem<unknown>[] = [buildOpenFourSnapshotItem(input)];
  const trader = input.trader ?? ZERO_ADDRESS;
  if (input.match.isSell && input.quoteSide === 'exactOut') return { items };
  if (input.match.isSell) {
    items.push({
      id: 'openfour.estimateSell',
      target: contracts.helper,
      allowFailure: false,
      callData: encodeFunctionData({
        abi: openFourMemeHelperAbi,
        functionName: 'estimateSell',
        args: [input.match.mainTokenAddress, trader, input.inputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF],
      }),
      decode: (returnData) => decodeFunctionResult({
        abi: openFourMemeHelperAbi,
        functionName: 'estimateSell',
        data: returnData,
      }),
    });
    return { items };
  }
  if (input.quoteSide === 'exactOut') {
    items.push({
      id: 'openfour.estimateBuy',
      target: contracts.helper,
      allowFailure: false,
      callData: encodeFunctionData({
        abi: openFourMemeHelperAbi,
        functionName: 'estimateBuy',
        args: [input.match.mainTokenAddress, trader, input.outputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF],
      }),
      decode: (returnData) => decodeFunctionResult({
        abi: openFourMemeHelperAbi,
        functionName: 'estimateBuy',
        data: returnData,
      }),
    });
    return { items };
  }
  items.push({
    id: 'openfour.estimateBuyByBudget',
    target: contracts.helper,
    allowFailure: false,
    callData: encodeFunctionData({
      abi: openFourMemeHelperAbi,
      functionName: 'estimateBuyByBudget',
      args: [input.match.mainTokenAddress, trader, input.inputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF],
    }),
    decode: (returnData) => decodeFunctionResult({
      abi: openFourMemeHelperAbi,
      functionName: 'estimateBuyByBudget',
      data: returnData,
    }),
  });
  return { items };
}

function applySlippageValue(amount: bigint, slippageBps: number): bigint {
  return (amount * BigInt(Math.max(0, 10000 - slippageBps))) / 10000n;
}

function applyMaxSlippageValue(amount: bigint, slippageBps: number): bigint {
  return (amount * BigInt(10000 + Math.max(0, slippageBps))) / 10000n;
}

function quoteSellExactOut(outputAmount: bigint, lastPrice: bigint): bigint {
  return lastPrice <= 0n ? 0n : (outputAmount * 10n ** 18n) / lastPrice;
}

export function buildOpenFourInitContextFromAggregate(values: Record<string, unknown>): {
  runtime?: OpenFourRuntime;
  snapshot?: OpenFourSnapshot;
} {
  return {
    runtime: normalizeOpenFourRuntime(values['openfour.tokens']),
    snapshot: normalizeOpenFourSnapshot(values['openfour.snapshot']),
  };
}

export function buildOpenFourQuoteResultFromAggregate(input: {
  context: QuoteRequestContext;
  requestKey: string;
  match: InternalPoolMatch;
  runtime: OpenFourRuntime;
  values: Record<string, unknown>;
}): QuoteResult {
  const contracts = getOpenFourContracts(input.context.chainId);
  if (!contracts?.contract || !contracts.helper) throw new Error('OpenFour contract missing');
  const snapshot = normalizeOpenFourSnapshot(input.values['openfour.snapshot']);
  if (!input.runtime?.exists || !input.runtime.quoteAsset || !snapshot) throw new Error('OpenFour pool not matched');

  const isExactOut = input.context.quoteSide === 'exactOut';
  let estimate: OpenFourEstimate | undefined;
  let inputAmount: bigint;
  let outputAmount: bigint;
  if (input.match.isSell && isExactOut) {
    outputAmount = BigInt(decimalToUnits(input.context.receiveAmount, input.context.outputToken.decimals));
    inputAmount = quoteSellExactOut(outputAmount, snapshot.lastPrice);
    estimate = {
      curveQuote: outputAmount,
      totalFee: 0n,
      userPays: inputAmount,
      userReceives: outputAmount,
      tokenAmount: inputAmount,
      executionPrice: snapshot.lastPrice,
    };
  } else {
    const estimateId = input.match.isSell
      ? 'openfour.estimateSell'
      : isExactOut
        ? 'openfour.estimateBuy'
        : 'openfour.estimateBuyByBudget';
    estimate = normalizeOpenFourEstimate(input.values[estimateId]);
    if (!estimate) throw new Error('OpenFour quote unavailable');
    if (input.match.isSell) {
      inputAmount = BigInt(decimalToUnits(input.context.payAmount, input.context.inputToken.decimals));
      outputAmount = estimate.userReceives;
    } else if (isExactOut) {
      outputAmount = BigInt(decimalToUnits(input.context.receiveAmount, input.context.outputToken.decimals));
      inputAmount = estimate.userPays;
    } else {
      inputAmount = BigInt(decimalToUnits(input.context.payAmount, input.context.inputToken.decimals));
      outputAmount = estimate.tokenAmount;
    }
  }

  const minOutputAmount = isExactOut ? outputAmount : applySlippageValue(outputAmount, input.context.slippageBps);
  const maxInputAmount = isExactOut ? applyMaxSlippageValue(inputAmount, input.context.slippageBps) : undefined;
  const rawInputAmount = maxInputAmount ?? inputAmount;
  const routeLabel = buildOpenFourRouteLabel(input.match);
  const quoteToken = input.match.isSell ? input.context.outputToken : input.context.inputToken;
  const status = input.runtime.paused || !snapshot.available || outputAmount <= 0n || estimate.tokenAmount <= 0n ? 1 : 0;
  const raw: OpenFourRawQuote = {
    kind: 'openfour',
    quoteSide: input.context.quoteSide,
    match: input.match,
    contracts,
    runtime: input.runtime,
    snapshot,
    estimate,
    inputAmount: rawInputAmount,
    requiredInputAmount: isExactOut ? inputAmount : undefined,
    outputAmount,
    minOutputAmount,
    maxInputAmount,
  };

  return {
    sourceId: 'openfour',
    requestKey: input.requestKey,
    inputAmount: inputAmount.toString(),
    outputAmount: outputAmount.toString(),
    routeLabel,
    routeTokens: [input.context.inputToken.address, input.context.outputToken.address],
    dexType: routeLabel,
    minReceiveAmount: isExactOut ? undefined : minOutputAmount.toString(),
    maxPayAmount: isExactOut ? rawInputAmount.toString() : undefined,
    internalDetails: {
      kind: 'openfour',
      status,
      taxRateText: calculateOpenFourEstimateFeeRate(estimate),
      progressRate: calculateOpenFourProgressRate(snapshot),
      availableAmount: snapshot.remainingForSale.toString(),
      availableSymbol: input.match.isSell ? input.context.inputToken.symbol : input.context.outputToken.symbol,
      availableTokenAddress: input.match.mainTokenAddress,
      raisedAmount: snapshot.totalRaised.toString(),
      saleRaisedAmount: input.runtime.raiseAmount?.toString(),
      raisedSymbol: quoteToken.symbol,
      raisedTokenAddress: input.match.raisedTokenAddress,
    },
    preview: {
      previewQuoteId: `internal-openfour-${input.requestKey}`,
      quoteSide: isExactOut ? 'EXACT_OUTPUT' : 'EXACT_INPUT',
      expectedAmountOut: isExactOut ? undefined : outputAmount.toString(),
      requestedAmountOut: isExactOut ? outputAmount.toString() : undefined,
      requiredAmountIn: isExactOut ? inputAmount.toString() : undefined,
      maxAmountIn: isExactOut ? rawInputAmount.toString() : undefined,
      amountOutMin: isExactOut ? undefined : minOutputAmount.toString(),
      route: {
        label: routeLabel,
        path: [input.context.inputToken.address, input.context.outputToken.address],
        protocols: [routeLabel],
      },
      source: 'openfour',
    },
    raw,
  };
}
