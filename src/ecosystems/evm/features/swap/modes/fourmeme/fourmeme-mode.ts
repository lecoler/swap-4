import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { buildAllowanceReadItem } from '../../../../domains/wallet/allowance';
import { t } from '../../../../../../shared/i18n';
import { ZERO_ADDRESS } from '../../../../config/chains';
import { decimalToUnits } from '../../../../../../shared/amount';
import { getFourMemeContracts } from '../../../../domains/quotes/internal/fourmeme-contracts';
import { fourMemeInitAbi } from '../../../../domains/quotes/internal/fourmeme-init-abi';
import { fourMemeQuoteAbi } from '../../../../domains/quotes/internal/fourmeme-quote-abi';
import { buildFourMemeRouteLabel } from '../../../../domains/quotes/internal/fourmeme-mapper';
import { applyMaxSlippageValue, applySlippageValue, quoteSellExactOutByPrice } from '../../../../domains/quotes/internal/internal-quote-math';
import {
  buildInternalTaxDetails,
  fourMemeTokenTaxAbi,
  resolveFourMemeTokenTaxRates,
} from '../../../../domains/quotes/internal/internal-token-tax';
import type { InternalPoolMatch } from '../../../../domains/quotes/internal/internal-pool-types';
import type { InternalQuoteIntent } from '../../../../domains/quotes/internal/internal-pool-types';
import {
  buildInternalCapabilityRevision,
  internalDirection,
  isNativeBridgeRoute,
  requireInternalQuoteIntent,
  resolveInternalExecutionRoute,
  sameInternalAddress,
} from '../../../../domains/quotes/internal/internal-execution';
import type { FourMemeRawQuote } from '../../../../domains/quotes/internal/fourmeme-quote-source';
import type { QuoteRequestContext, QuoteResult } from '../../../../domains/quotes/quote-source';
import type { AggregateReadItem, AggregateReadPlan } from '../../../../domains/rpc/aggregate-read-plan';
import type { Address, Token } from '../../../../domains/routefi/types';

export interface FourMemeModeInput {
  chainId: number;
  match: InternalPoolMatch;
  owner?: Address;
  inputTokenAddress?: Address;
  approvalSpender?: Address;
}

export interface FourMemeAmountRefreshInput {
  chainId: number;
  match: InternalPoolMatch;
  quoteSide: 'exactIn' | 'exactOut';
  inputAmount: bigint;
  outputAmount: bigint;
  intent?: InternalQuoteIntent;
}

function requireContracts(chainId: number): NonNullable<ReturnType<typeof getFourMemeContracts>> {
  const contracts = getFourMemeContracts(chainId);
  if (!contracts?.contract || !contracts.helper) throw new Error(`FourMeme contracts are not configured for chain ${chainId}`);
  return contracts;
}

export function buildFourMemeTokenInfoItem(input: {
  chainId: number;
  match: InternalPoolMatch;
  id?: string;
}): AggregateReadItem<unknown> {
  const contracts = requireContracts(input.chainId);
  return {
    id: input.id ?? 'fourmeme.tokenInfo',
    target: contracts.contract,
    allowFailure: false,
    callData: encodeFunctionData({
      abi: fourMemeInitAbi,
      functionName: '_tokenInfos',
      args: [input.match.mainTokenAddress],
    }),
    decode: (returnData) => decodeFunctionResult({
      abi: fourMemeInitAbi,
      functionName: '_tokenInfos',
      data: returnData,
    }),
  };
}

export function buildFourMemeInitPlan(input: FourMemeModeInput): AggregateReadPlan {
  const contracts = requireContracts(input.chainId);
  const items: AggregateReadItem<unknown>[] = [buildFourMemeTokenInfoItem(input)];
  const allowance = buildAllowanceReadItem({
    token: input.inputTokenAddress,
    owner: input.owner,
    spender: input.approvalSpender ?? contracts.contract,
    allowFailure: true,
  });
  if (allowance) items.push(allowance);
  return { items };
}

export function buildFourMemeAmountRefreshPlan(input: FourMemeAmountRefreshInput): AggregateReadPlan {
  const contracts = requireContracts(input.chainId);
  const items: AggregateReadItem<unknown>[] = [buildFourMemeTokenInfoItem(input)];
  if (isNativeBridgeRoute(input.intent?.executionRoute ?? 'raised-direct')) {
    if (input.quoteSide === 'exactOut') throw new Error('FOURMEME_NATIVE_EXACT_OUT_UNSUPPORTED');
    if (input.match.isSell) {
      items.push({
        id: 'fourmeme.trySell',
        target: contracts.helper,
        allowFailure: false,
        callData: encodeFunctionData({
          abi: fourMemeQuoteAbi,
          functionName: 'trySell',
          args: [input.match.mainTokenAddress, input.inputAmount],
        }),
        decode: (returnData) => decodeFunctionResult({
          abi: fourMemeQuoteAbi,
          functionName: 'trySell',
          data: returnData,
        }),
      });
    } else {
      items.push({
        id: 'fourmeme.calcTokenOut',
        target: contracts.helper,
        allowFailure: false,
        callData: encodeFunctionData({
          abi: fourMemeQuoteAbi,
          functionName: 'calcTokenOut',
          args: [input.intent!.actualRaisedTokenAddress, input.inputAmount],
        }),
        decode: (returnData) => decodeFunctionResult({
          abi: fourMemeQuoteAbi,
          functionName: 'calcTokenOut',
          data: returnData,
        }),
      });
    }
    items.push(...buildFourMemeTokenTaxItems(input.match));
    return { items };
  }
  if (input.match.isSell && input.quoteSide === 'exactOut') {
    items.push(...buildFourMemeTokenTaxItems(input.match));
    return { items };
  }
  if (input.match.isSell) {
    items.push({
      id: 'fourmeme.trySell',
      target: contracts.helper,
      allowFailure: false,
      callData: encodeFunctionData({
        abi: fourMemeQuoteAbi,
        functionName: 'trySell',
        args: [input.match.mainTokenAddress, input.inputAmount],
      }),
      decode: (returnData) => decodeFunctionResult({
        abi: fourMemeQuoteAbi,
        functionName: 'trySell',
        data: returnData,
      }),
    });
    items.push(...buildFourMemeTokenTaxItems(input.match));
    return { items };
  }

  items.push({
    id: 'fourmeme.tryBuy',
    target: contracts.helper,
    allowFailure: false,
    callData: encodeFunctionData({
      abi: fourMemeQuoteAbi,
      functionName: 'tryBuy',
      args: [
        input.match.mainTokenAddress,
        input.quoteSide === 'exactOut' ? input.outputAmount : 0n,
        input.quoteSide === 'exactOut' ? 0n : input.inputAmount,
      ],
    }),
    decode: (returnData) => decodeFunctionResult({
      abi: fourMemeQuoteAbi,
      functionName: 'tryBuy',
      data: returnData,
    }),
  });
  items.push(...buildFourMemeTokenTaxItems(input.match));
  return { items };
}

export function buildFourMemeNativeBridgeQuotePlan(input: {
  chainId: number;
  match: InternalPoolMatch;
  direction: 'buy' | 'sell';
  quoteTokenAddress: Address;
  quoteAmount: bigint;
}): AggregateReadPlan {
  const contracts = requireContracts(input.chainId);
  return {
    items: [input.direction === 'buy'
      ? {
          id: 'fourmeme.bridgeTryBuy',
          target: contracts.helper,
          allowFailure: false,
          callData: encodeFunctionData({
            abi: fourMemeQuoteAbi,
            functionName: 'tryBuy',
            args: [input.match.mainTokenAddress, 0n, input.quoteAmount],
          }),
          decode: (returnData: `0x${string}`) => decodeFunctionResult({
            abi: fourMemeQuoteAbi,
            functionName: 'tryBuy',
            data: returnData,
          }),
        }
      : {
          id: 'fourmeme.calcEthOut',
          target: contracts.helper,
          allowFailure: false,
          callData: encodeFunctionData({
            abi: fourMemeQuoteAbi,
            functionName: 'calcEthOut',
            args: [input.quoteTokenAddress, input.quoteAmount],
          }),
          decode: (returnData: `0x${string}`) => decodeFunctionResult({
            abi: fourMemeQuoteAbi,
            functionName: 'calcEthOut',
            data: returnData,
          }),
        }],
  };
}

export function buildFourMemeCapabilityRevision(input: {
  chainId: number;
  match: InternalPoolMatch;
  tokenInfo: FourMemeRawQuote['tokenInfo'];
}): string {
  const contracts = requireContracts(input.chainId);
  return buildInternalCapabilityRevision({
    kind: 'fourmeme',
    contract: contracts.contract,
    helper: contracts.helper,
    mainTokenAddress: input.match.mainTokenAddress,
    actualRaisedTokenAddress: input.tokenInfo[1],
    status: input.tokenInfo[12],
    templateOrVersion: input.tokenInfo[2],
  });
}

function buildFourMemeTokenTaxItems(match: InternalPoolMatch): AggregateReadItem<unknown>[] {
  return [
    {
      id: 'fourmeme.buyTaxRate',
      target: match.mainTokenAddress,
      allowFailure: true,
      callData: encodeFunctionData({
        abi: fourMemeTokenTaxAbi,
        functionName: 'feeRateBuy',
      }),
      decode: (returnData) => decodeFunctionResult({
        abi: fourMemeTokenTaxAbi,
        functionName: 'feeRateBuy',
        data: returnData,
      }),
    },
    {
      id: 'fourmeme.sellTaxRate',
      target: match.mainTokenAddress,
      allowFailure: true,
      callData: encodeFunctionData({
        abi: fourMemeTokenTaxAbi,
        functionName: 'feeRateSell',
      }),
      decode: (returnData) => decodeFunctionResult({
        abi: fourMemeTokenTaxAbi,
        functionName: 'feeRateSell',
        data: returnData,
      }),
    },
  ];
}

function buildProgressRate(saleAmount: bigint, availableAmount: bigint): number {
  if (saleAmount <= 0n) return 0;
  const value = Number(((saleAmount - availableAmount) * 10000n) / saleAmount) / 100;
  return Math.max(0, Math.min(100, value));
}

export function buildFourMemeQuoteResultFromAggregate(input: {
  context: QuoteRequestContext;
  requestKey: string;
  match: InternalPoolMatch;
  raisedToken: Token;
  values: Record<string, unknown>;
}): QuoteResult {
  const contracts = getFourMemeContracts(input.context.chainId);
  if (!contracts?.helper || !contracts.contract) throw new Error(t('FourMeme helper is not configured for the current chain.'));
  const tokenInfo = input.values['fourmeme.tokenInfo'] as FourMemeRawQuote['tokenInfo'] | undefined;
  if (!tokenInfo) throw new Error(t('The current pair is not a FourMeme internal pool.'));
  if (tokenInfo[2] === 65536n) throw new Error(t('The current pair is not a FourMeme internal pool.'));
  if (tokenInfo[1].toLowerCase() !== input.raisedToken.address.toLowerCase()) {
    throw new Error('FOURMEME_RAISED_TOKEN_CHANGED');
  }
  const executionRoute = resolveInternalExecutionRoute({
    chainId: input.context.chainId,
    kind: 'fourmeme',
    actualRaisedTokenAddress: tokenInfo[1],
    settlementPreference: input.context.internalIntent?.settlementPreference ?? 'raised',
  });
  if (isNativeBridgeRoute(executionRoute) && input.context.quoteSide === 'exactOut') {
    throw new Error('FOURMEME_NATIVE_EXACT_OUT_UNSUPPORTED');
  }
  const capabilityRevision = buildFourMemeCapabilityRevision({
    chainId: input.context.chainId,
    match: input.match,
    tokenInfo,
  });
  const intent = requireInternalQuoteIntent({
    chainId: input.context.chainId,
    intent: input.context.internalIntent,
    kind: 'fourmeme',
    mainTokenAddress: input.match.mainTokenAddress,
    actualRaisedTokenAddress: tokenInfo[1],
    direction: internalDirection(input.match.isSell),
    executionRoute,
    capabilityRevision,
  });
  const isExactOut = input.context.quoteSide === 'exactOut';
  const inputAmount = isExactOut
    ? input.match.isSell
      ? quoteSellExactOutByPrice(BigInt(decimalToUnits(input.context.receiveAmount, input.context.outputToken.decimals)), tokenInfo[9])
      : ((input.values['fourmeme.tryBuy'] as readonly unknown[] | undefined)?.[5] as bigint | undefined)
    : BigInt(decimalToUnits(input.context.payAmount, input.context.inputToken.decimals));
  const bridgeTrySell = input.values['fourmeme.trySell'] as readonly unknown[] | undefined;
  const directTryBuy = input.values['fourmeme.tryBuy'] as readonly unknown[] | undefined;
  const bridgeTryBuy = input.values['fourmeme.bridgeTryBuy'] as readonly unknown[] | undefined;
  if ([bridgeTrySell, directTryBuy, bridgeTryBuy].some((quote) => (
    quote && !sameInternalAddress(quote[1] as string | undefined, tokenInfo[1])
  ))) throw new Error('FOURMEME_RAISED_TOKEN_CHANGED');
  const outputAmount = isExactOut
    ? BigInt(decimalToUnits(input.context.receiveAmount, input.context.outputToken.decimals))
    : executionRoute === 'fourmeme-native-bridge'
      ? input.match.isSell
        ? input.values['fourmeme.calcEthOut'] as bigint | undefined
        : bridgeTryBuy?.[2] as bigint | undefined
      : ((input.values[input.match.isSell ? 'fourmeme.trySell' : 'fourmeme.tryBuy'] as readonly unknown[] | undefined)?.[2] as bigint | undefined);
  if (inputAmount === undefined || outputAmount === undefined) throw new Error(t('Quote preview is unavailable. Please try again.'));
  if (outputAmount <= 0n) throw new Error(t('Quote preview is unavailable. Please try again.'));

  const amountOutMinValue = isExactOut ? outputAmount : applySlippageValue(outputAmount, input.context.slippageBps);
  const maxInputAmount = isExactOut ? applyMaxSlippageValue(inputAmount, input.context.slippageBps) : inputAmount;
  const routeLabel = buildFourMemeRouteLabel(input.match);
  const routeTokens = [input.context.inputToken.address, input.context.outputToken.address];
  const progressRate = buildProgressRate(tokenInfo[4], tokenInfo[7]);
  const taxDetails = buildInternalTaxDetails(
    resolveFourMemeTokenTaxRates({
      template: tokenInfo[2],
      buyRate: input.values['fourmeme.buyTaxRate'],
      sellRate: input.values['fourmeme.sellTaxRate'],
    }),
    input.match.isSell,
  );
  const raw: FourMemeRawQuote = {
    kind: 'fourmeme',
    quoteSide: input.context.quoteSide,
    match: input.match,
    contracts,
    tokenInfo,
    intent,
    direction: internalDirection(input.match.isSell),
    executionRoute,
    actualRaisedTokenAddress: tokenInfo[1],
    settlementTokenAddress: input.match.isSell
      ? input.context.outputToken.address
      : input.context.inputToken.address,
    approvalSpender: input.context.inputToken.address.toLowerCase() === ZERO_ADDRESS
      ? undefined
      : input.match.isSell
        ? executionRoute === 'fourmeme-native-bridge'
          ? bridgeTrySell?.[0] as Address | undefined
          : (bridgeTrySell?.[0] as Address | undefined) ?? contracts.contract
        : (directTryBuy?.[0] as Address | undefined) ?? contracts.contract,
    swapTarget: executionRoute === 'fourmeme-native-bridge' ? contracts.helper : contracts.contract,
    capabilityRevision,
    recipient: input.context.account,
    inputAmount: maxInputAmount,
    requiredInputAmount: isExactOut ? inputAmount : undefined,
    outputAmount,
    minOutputAmount: amountOutMinValue,
  };

  return {
    sourceId: 'fourmeme',
    requestKey: input.requestKey,
    inputAmount: inputAmount.toString(),
    outputAmount: outputAmount.toString(),
    routeLabel,
    routeTokens,
    dexType: routeLabel,
    minReceiveAmount: isExactOut ? undefined : amountOutMinValue.toString(),
    maxPayAmount: isExactOut ? maxInputAmount.toString() : undefined,
    internalDetails: {
      kind: 'fourmeme',
      status: Number(tokenInfo[12]),
      launchTime: Number(tokenInfo[6]),
      ...taxDetails,
      progressRate,
      availableAmount: tokenInfo[7].toString(),
      availableSymbol: input.context.outputToken.address.toLowerCase() === input.match.mainTokenAddress.toLowerCase()
        ? input.context.outputToken.symbol
        : input.context.inputToken.symbol,
      availableTokenAddress: input.match.mainTokenAddress,
      raisedAmount: tokenInfo[8].toString(),
      saleRaisedAmount: tokenInfo[5].toString(),
      raisedSymbol: input.raisedToken.symbol,
      raisedTokenAddress: input.raisedToken.address,
    },
    preview: {
      previewQuoteId: `internal-fourmeme-${input.requestKey}`,
      quoteSide: isExactOut ? 'EXACT_OUTPUT' : 'EXACT_INPUT',
      expectedAmountOut: isExactOut ? undefined : outputAmount.toString(),
      requestedAmountOut: isExactOut ? outputAmount.toString() : undefined,
      requiredAmountIn: isExactOut ? inputAmount.toString() : undefined,
      maxAmountIn: isExactOut ? maxInputAmount.toString() : undefined,
      amountOutMin: isExactOut ? undefined : amountOutMinValue.toString(),
      route: {
        label: routeLabel,
        path: routeTokens,
        protocols: [routeLabel],
      },
      source: 'fourmeme',
    },
    raw,
  };
}
