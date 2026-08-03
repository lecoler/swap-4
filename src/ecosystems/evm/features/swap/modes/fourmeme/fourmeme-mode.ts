import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { buildAllowanceReadItem } from '../../../../domains/wallet/allowance';
import { t } from '../../../../../../shared/i18n';
import { decimalToUnits } from '../../../../../../shared/amount';
import { getFourMemeContracts } from '../../../../domains/quotes/internal/fourmeme-contracts';
import { fourMemeInitAbi } from '../../../../domains/quotes/internal/fourmeme-init-abi';
import {
  quoteFourMemePancakeV3StockNativeBuy,
  type FourMemeNativeBuyRoute,
} from '../../../../domains/quotes/internal/fourmeme-native-buy-route';
import { fourMemeQuoteAbi } from '../../../../domains/quotes/internal/fourmeme-quote-abi';
import { buildFourMemeRouteLabel } from '../../../../domains/quotes/internal/fourmeme-mapper';
import { applyMaxSlippageValue, applySlippageValue, quoteSellExactOutByPrice } from '../../../../domains/quotes/internal/internal-quote-math';
import type {
  InternalPoolMatch,
  InternalTradeExecution,
} from '../../../../domains/quotes/internal/internal-pool-types';
import type { FourMemeRawQuote } from '../../../../domains/quotes/internal/fourmeme-quote-source';
import type { QuoteRequestContext, QuoteResult } from '../../../../domains/quotes/quote-source';
import type { AggregateReadItem, AggregateReadPlan } from '../../../../domains/rpc/aggregate-read-plan';
import type { Address, Token } from '../../../../domains/routefi/types';

export { quoteFourMemePancakeV3StockNativeBuy };

export interface FourMemeModeInput {
  chainId: number;
  match: InternalPoolMatch;
  owner?: Address;
  inputTokenAddress?: Address;
}

export interface FourMemeAmountRefreshInput {
  chainId: number;
  match: InternalPoolMatch;
  quoteSide: 'exactIn' | 'exactOut';
  inputAmount: bigint;
  outputAmount: bigint;
  execution: InternalTradeExecution;
  raisedTokenAddress: Address;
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
    spender: contracts.contract,
    allowFailure: true,
  });
  if (allowance) items.push(allowance);
  return { items };
}

export function buildFourMemeAmountRefreshPlan(input: FourMemeAmountRefreshInput): AggregateReadPlan {
  const contracts = requireContracts(input.chainId);
  const items: AggregateReadItem<unknown>[] = [buildFourMemeTokenInfoItem(input)];
  if (input.execution === 'native-buy') {
    if (input.quoteSide === 'exactOut') {
      throw new Error(t('FourMeme BNB purchases only support exact-input quotes.'));
    }
    items.push({
      id: 'fourmeme.calcTokenOut',
      target: contracts.helper,
      allowFailure: true,
      callData: encodeFunctionData({
        abi: fourMemeQuoteAbi,
        functionName: 'calcTokenOut',
        args: [input.raisedTokenAddress, input.inputAmount],
      }),
      decode: (returnData) => decodeFunctionResult({
        abi: fourMemeQuoteAbi,
        functionName: 'calcTokenOut',
        data: returnData,
      }),
    });
    return { items };
  }
  if (input.match.isSell && input.quoteSide === 'exactOut') return { items };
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
  return { items };
}

export function buildFourMemeNativeBuyQuotePlan(input: {
  chainId: number;
  match: InternalPoolMatch;
  quoteAmount: bigint;
}): AggregateReadPlan {
  const contracts = requireContracts(input.chainId);
  return {
    items: [
      {
        id: 'fourmeme.bridgeTryBuy',
        target: contracts.helper,
        allowFailure: false,
        callData: encodeFunctionData({
          abi: fourMemeQuoteAbi,
          functionName: 'tryBuy',
          args: [input.match.mainTokenAddress, 0n, input.quoteAmount],
        }),
        decode: (returnData) => decodeFunctionResult({
          abi: fourMemeQuoteAbi,
          functionName: 'tryBuy',
          data: returnData,
        }),
      },
    ],
  };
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
  execution: InternalTradeExecution;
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
  if (input.execution === 'native-buy' && input.context.quoteSide === 'exactOut') {
    throw new Error(t('FourMeme BNB purchases only support exact-input quotes.'));
  }
  const nativeBuyRoute = input.execution === 'native-buy'
    ? input.values['fourmeme.nativeBuyRoute'] as FourMemeNativeBuyRoute | undefined
    : undefined;
  if (input.execution === 'native-buy' && !nativeBuyRoute) {
    throw new Error(t('FourMeme BNB purchase route is unavailable.'));
  }

  const isExactOut = input.context.quoteSide === 'exactOut';
  const inputAmount = isExactOut
    ? input.match.isSell
      ? quoteSellExactOutByPrice(BigInt(decimalToUnits(input.context.receiveAmount, input.context.outputToken.decimals)), tokenInfo[9])
      : ((input.values['fourmeme.tryBuy'] as readonly unknown[] | undefined)?.[5] as bigint | undefined)
    : BigInt(decimalToUnits(input.context.payAmount, input.context.inputToken.decimals));
  const outputAmount = isExactOut
    ? BigInt(decimalToUnits(input.context.receiveAmount, input.context.outputToken.decimals))
    : ((input.values[
        input.execution === 'native-buy'
          ? 'fourmeme.bridgeTryBuy'
          : input.match.isSell
            ? 'fourmeme.trySell'
            : 'fourmeme.tryBuy'
      ] as readonly unknown[] | undefined)?.[2] as bigint | undefined);
  if (inputAmount === undefined || outputAmount === undefined) throw new Error(t('Quote preview is unavailable. Please try again.'));

  const amountOutMinValue = isExactOut ? outputAmount : applySlippageValue(outputAmount, input.context.slippageBps);
  const maxInputAmount = isExactOut ? applyMaxSlippageValue(inputAmount, input.context.slippageBps) : inputAmount;
  const stockNativeBuy = nativeBuyRoute?.kind === 'pancake-v3-stock';
  const routeLabel = stockNativeBuy
    ? 'Pancake V3 → FourMeme'
    : buildFourMemeRouteLabel(input.match);
  const routeTokens = stockNativeBuy
    ? [input.context.inputToken.address, input.raisedToken.address, input.context.outputToken.address]
    : [input.context.inputToken.address, input.context.outputToken.address];
  const progressRate = buildProgressRate(tokenInfo[4], tokenInfo[7]);
  const raw: FourMemeRawQuote = {
    kind: 'fourmeme',
    execution: input.execution,
    quoteSide: input.context.quoteSide,
    match: input.match,
    contracts,
    tokenInfo,
    inputAmount: maxInputAmount,
    requiredInputAmount: isExactOut ? inputAmount : undefined,
    outputAmount,
    minOutputAmount: amountOutMinValue,
    nativeBuyRoute,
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
        protocols: stockNativeBuy ? ['Pancake V3', 'FourMeme'] : [routeLabel],
      },
      source: 'fourmeme',
    },
    raw,
  };
}
