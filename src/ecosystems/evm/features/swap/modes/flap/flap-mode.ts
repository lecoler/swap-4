import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chains';
import { buildAllowanceReadItem } from '../../../../domains/wallet/allowance';
import { decimalToUnits } from '../../../../../../shared/amount';
import { getFlapContracts } from '../../../../domains/quotes/internal/flap-contracts';
import { flapInitAbi } from '../../../../domains/quotes/internal/flap-init-abi';
import { flapQuoteAbi } from '../../../../domains/quotes/internal/flap-quote-abi';
import { buildFlapRouteLabel } from '../../../../domains/quotes/internal/flap-mapper';
import {
  buildFlapProgressRate,
  buildFlapSaleRaisedAmount,
  normalizeFlapTokenInfo,
  resolveFlapContractQuoteToken,
} from '../../../../domains/quotes/internal/flap-quote-model';
import { applySlippageValue } from '../../../../domains/quotes/internal/internal-quote-math';
import { buildInternalTaxDetails, resolveFlapTokenTaxRates } from '../../../../domains/quotes/internal/internal-token-tax';
import {
  buildInternalCapabilityRevision,
  internalDirection,
  isNativeSettlementRoute,
  requireInternalQuoteIntent,
  resolveInternalExecutionRoute,
} from '../../../../domains/quotes/internal/internal-execution';
import type { InternalPoolMatch, InternalQuoteIntent } from '../../../../domains/quotes/internal/internal-pool-types';
import type { FlapRawQuote } from '../../../../domains/quotes/internal/flap-quote-source';
import type { QuoteRequestContext, QuoteResult } from '../../../../domains/quotes/quote-source';
import type { AggregateReadItem, AggregateReadPlan } from '../../../../domains/rpc/aggregate-read-plan';
import type { Address, Token } from '../../../../domains/routefi/types';

export interface FlapModeInput {
  chainId: number;
  match: InternalPoolMatch;
  owner?: Address;
  inputTokenAddress?: Address;
  approvalSpender?: Address;
}

export interface FlapAmountRefreshInput {
  chainId: number;
  match: InternalPoolMatch;
  inputAmount: bigint;
  intent?: InternalQuoteIntent;
  raisedTokenAddress?: Address;
}

function requireContracts(chainId: number): NonNullable<ReturnType<typeof getFlapContracts>> {
  const contracts = getFlapContracts(chainId);
  if (!contracts?.contract) throw new Error(`Flap contracts are not configured for chain ${chainId}`);
  return contracts;
}

export function buildFlapTokenInfoItem(input: {
  chainId: number;
  match: InternalPoolMatch;
  id?: string;
}): AggregateReadItem<unknown> {
  const contracts = requireContracts(input.chainId);
  return {
    id: input.id ?? 'flap.getTokenV8Safe',
    target: contracts.contract,
    allowFailure: false,
    callData: encodeFunctionData({
      abi: flapInitAbi,
      functionName: 'getTokenV8Safe',
      args: [input.match.mainTokenAddress],
    }),
    decode: (returnData) => decodeFunctionResult({
      abi: flapInitAbi,
      functionName: 'getTokenV8Safe',
      data: returnData,
    }),
  };
}

export function buildFlapInitPlan(input: FlapModeInput): AggregateReadPlan {
  const contracts = requireContracts(input.chainId);
  const items: AggregateReadItem<unknown>[] = [buildFlapTokenInfoItem(input)];
  const allowance = buildAllowanceReadItem({
    token: input.inputTokenAddress,
    owner: input.owner,
    spender: input.approvalSpender ?? contracts.contract,
    allowFailure: true,
  });
  if (allowance) items.push(allowance);
  return { items };
}

export function buildFlapAmountRefreshPlan(input: FlapAmountRefreshInput): AggregateReadPlan {
  const contracts = requireContracts(input.chainId);
  const quoteToken = isNativeSettlementRoute(input.intent?.executionRoute ?? 'raised-direct')
    ? ZERO_ADDRESS as Address
    : input.intent?.actualRaisedTokenAddress ?? input.raisedTokenAddress ?? input.match.raisedTokenAddress;
  return {
    items: [
      buildFlapTokenInfoItem(input),
      {
        id: 'flap.quoteExactInput',
        target: contracts.contract,
        allowFailure: false,
        callData: encodeFunctionData({
          abi: flapQuoteAbi,
          functionName: 'quoteExactInput',
          args: [
            {
              inputToken: input.match.isSell ? input.match.mainTokenAddress : quoteToken,
              outputToken: input.match.isSell ? quoteToken : input.match.mainTokenAddress,
              inputAmount: input.inputAmount,
            },
          ],
        }),
        decode: (returnData) => decodeFunctionResult({
          abi: flapQuoteAbi,
          functionName: 'quoteExactInput',
          data: returnData,
        }),
      },
    ],
  };
}

export function getFlapQuoteTokenAddressFromValue(input: {
  match: InternalPoolMatch;
  value: unknown;
}): Address {
  return resolveFlapContractQuoteToken(input.match, normalizeFlapTokenInfo(input.value));
}

export function getFlapTokenInfoFromValue(value: unknown): ReturnType<typeof normalizeFlapTokenInfo> {
  return normalizeFlapTokenInfo(value);
}

export function buildFlapCapabilityRevision(input: {
  chainId: number;
  match: InternalPoolMatch;
  tokenInfo: ReturnType<typeof normalizeFlapTokenInfo>;
}): string {
  const contracts = requireContracts(input.chainId);
  return buildInternalCapabilityRevision({
    kind: 'flap',
    contract: contracts.contract,
    mainTokenAddress: input.match.mainTokenAddress,
    actualRaisedTokenAddress: input.tokenInfo.quoteTokenAddress,
    status: input.tokenInfo.status,
    templateOrVersion: input.tokenInfo.tokenVersion,
    nativeToQuoteSwapEnabled: input.tokenInfo.nativeToQuoteSwapEnabled,
    buyTaxRate: input.tokenInfo.buyTaxRate,
    sellTaxRate: input.tokenInfo.sellTaxRate,
  });
}

export function buildFlapQuoteResultFromAggregate(input: {
  context: QuoteRequestContext;
  requestKey: string;
  match: InternalPoolMatch;
  raisedToken: Token;
  values: Record<string, unknown>;
}): QuoteResult {
  if (input.context.quoteSide === 'exactOut') throw new Error('Flap exactOut is not supported');
  const contracts = getFlapContracts(input.context.chainId);
  if (!contracts?.contract) throw new Error('Flap contract missing');
  const tokenInfo = normalizeFlapTokenInfo(input.values['flap.getTokenV8Safe']);
  const quotedOutputAmount = input.values['flap.quoteExactInput'] as bigint | undefined;
  if (!tokenInfo || quotedOutputAmount === undefined) throw new Error('Flap quote unavailable');
  if (tokenInfo.status !== 1) throw new Error('FLAP_NOT_TRADABLE');
  if (tokenInfo.quoteTokenAddress.toLowerCase() !== input.raisedToken.address.toLowerCase()) {
    throw new Error('FLAP_RAISED_TOKEN_CHANGED');
  }
  const executionRoute = resolveInternalExecutionRoute({
    chainId: input.context.chainId,
    kind: 'flap',
    actualRaisedTokenAddress: tokenInfo.quoteTokenAddress,
    settlementPreference: input.context.internalIntent?.settlementPreference ?? 'raised',
  });
  const capabilityRevision = buildFlapCapabilityRevision({
    chainId: input.context.chainId,
    match: input.match,
    tokenInfo,
  });
  const intent = requireInternalQuoteIntent({
    chainId: input.context.chainId,
    intent: input.context.internalIntent,
    kind: 'flap',
    mainTokenAddress: input.match.mainTokenAddress,
    actualRaisedTokenAddress: tokenInfo.quoteTokenAddress,
    direction: internalDirection(input.match.isSell),
    executionRoute,
    capabilityRevision,
  });
  if (executionRoute === 'flap-native-bridge' && !input.match.isSell && !tokenInfo.nativeToQuoteSwapEnabled) {
    throw new Error('FLAP_NATIVE_BUY_DISABLED');
  }
  if (quotedOutputAmount <= 0n) throw new Error('FLAP_NATIVE_QUOTE_UNAVAILABLE');
  const inputAmount = BigInt(decimalToUnits(input.context.payAmount, input.context.inputToken.decimals));
  const amountOutMinValue = applySlippageValue(quotedOutputAmount, input.context.slippageBps);
  const routeLabel = buildFlapRouteLabel(input.match);
  const taxDetails = buildInternalTaxDetails(
    resolveFlapTokenTaxRates({
      buyTaxRate: tokenInfo.buyTaxRate,
      sellTaxRate: tokenInfo.sellTaxRate,
    }),
    input.match.isSell,
  );
  const raw: FlapRawQuote = {
    kind: 'flap',
    match: input.match,
    contracts,
    tokenInfo,
    intent,
    direction: internalDirection(input.match.isSell),
    executionRoute,
    actualRaisedTokenAddress: tokenInfo.quoteTokenAddress,
    settlementTokenAddress: input.match.isSell
      ? input.context.outputToken.address
      : input.context.inputToken.address,
    contractInputTokenAddress: input.match.isSell
      ? input.match.mainTokenAddress
      : isNativeSettlementRoute(executionRoute)
        ? ZERO_ADDRESS
        : tokenInfo.quoteTokenAddress,
    contractOutputTokenAddress: input.match.isSell
      ? isNativeSettlementRoute(executionRoute)
        ? ZERO_ADDRESS
        : tokenInfo.quoteTokenAddress
      : input.match.mainTokenAddress,
    approvalSpender: input.context.inputToken.address.toLowerCase() === ZERO_ADDRESS
      ? undefined
      : contracts.contract,
    swapTarget: contracts.contract,
    capabilityRevision,
    inputAmount,
    outputAmount: quotedOutputAmount,
    minOutputAmount: amountOutMinValue,
  };

  return {
    sourceId: 'flap',
    requestKey: input.requestKey,
    inputAmount: inputAmount.toString(),
    outputAmount: quotedOutputAmount.toString(),
    routeLabel,
    routeTokens: [input.context.inputToken.address, input.context.outputToken.address],
    dexType: routeLabel,
    minReceiveAmount: amountOutMinValue.toString(),
    internalDetails: {
      kind: 'flap',
      status: Number(tokenInfo.status),
      ...taxDetails,
      progressRate: buildFlapProgressRate(tokenInfo.progress),
      availableAmount: tokenInfo.circulatingSupply.toString(),
      availableSymbol: input.context.outputToken.address.toLowerCase() === input.match.mainTokenAddress.toLowerCase()
        ? input.context.outputToken.symbol
        : input.context.inputToken.symbol,
      availableTokenAddress: input.match.mainTokenAddress,
      raisedAmount: tokenInfo.reserve.toString(),
      saleRaisedAmount: buildFlapSaleRaisedAmount(tokenInfo.reserve, tokenInfo.progress),
      raisedSymbol: input.raisedToken.symbol,
      raisedTokenAddress: input.raisedToken.address,
    },
    preview: {
      previewQuoteId: `internal-flap-${input.requestKey}`,
      quoteSide: 'EXACT_INPUT',
      expectedAmountOut: quotedOutputAmount.toString(),
      amountOutMin: amountOutMinValue.toString(),
      route: {
        label: routeLabel,
        path: [input.context.inputToken.address, input.context.outputToken.address],
        protocols: [routeLabel],
      },
      source: 'flap',
    },
    raw,
  };
}
