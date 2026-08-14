import type { QuoteRequestContext, QuoteRequestOptions, QuoteResult, QuoteSource } from '../quote-source';
import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { QuoteUnsupportedError } from '../quote-source';
import { t } from '../../../../../shared/i18n';
import { decimalToUnits } from '../../../../../shared/amount';
import { ZERO_ADDRESS } from '../../../config/chains';
import { getFourMemeContracts } from './fourmeme-contracts';
import { fourMemeInitAbi } from './fourmeme-init-abi';
import { fourMemeQuoteAbi } from './fourmeme-quote-abi';
import { buildFourMemeRouteLabel } from './fourmeme-mapper';
import { applyMaxSlippageValue, applySlippageValue, quoteSellExactOutByPrice } from './internal-quote-math';
import { createInternalPublicClient } from './internal-public-client';
import {
  buildInternalTaxDetails,
  fourMemeTokenTaxAbi,
  isFourMemeNewTaxToken,
  resolveFourMemeTokenTaxRates,
} from './internal-token-tax';
import {
  buildInternalCapabilityRevision,
  internalDirection,
  isNativeBridgeRoute,
  requireInternalQuoteIntent,
  resolveInternalExecutionRoute,
  sameInternalAddress,
} from './internal-execution';
import type {
  InternalExecutionRoute,
  InternalPoolMatch,
  InternalQuoteIntent,
  InternalTradeDirection,
} from './internal-pool-types';
import { resolveInternalPool } from './internal-pool-resolver';

export type FourMemeTokenInfo = readonly [
  `0x${string}`,
  `0x${string}`,
  bigint,
  bigint,
  bigint,
  bigint,
  bigint,
  bigint,
  bigint,
  bigint,
  bigint,
  bigint,
  bigint,
];

export interface FourMemeRawQuote {
  kind: 'fourmeme';
  quoteSide: 'exactIn' | 'exactOut';
  match: InternalPoolMatch;
  contracts: NonNullable<ReturnType<typeof getFourMemeContracts>>;
  tokenInfo: FourMemeTokenInfo;
  intent: InternalQuoteIntent;
  direction: InternalTradeDirection;
  executionRoute: InternalExecutionRoute;
  actualRaisedTokenAddress: `0x${string}`;
  settlementTokenAddress: `0x${string}`;
  approvalSpender?: `0x${string}`;
  swapTarget: `0x${string}`;
  capabilityRevision: string;
  recipient?: `0x${string}`;
  inputAmount: bigint;
  requiredInputAmount?: bigint;
  outputAmount: bigint;
  minOutputAmount: bigint;
}

interface FourMemeQuotedAmounts {
  inputAmount: bigint;
  outputAmount: bigint;
  approvalSpender?: `0x${string}`;
}

function requireHelperQuoteIdentity(
  quote: readonly unknown[],
  tokenInfo: FourMemeTokenInfo,
): void {
  if (!sameInternalAddress(quote[1] as string | undefined, tokenInfo[1])) {
    throw new Error('FOURMEME_RAISED_TOKEN_CHANGED');
  }
}

export class FourMemeQuoteSource implements QuoteSource {
  readonly id = 'fourmeme' as const;
  readonly name = 'FourMeme';
  readonly priority = 100;

  async supports(context: QuoteRequestContext): Promise<boolean> {
    return (await resolveInternalPool('fourmeme', {
      chainId: context.chainId,
      inputToken: context.inputToken,
      outputToken: context.outputToken,
      internalIntent: context.internalIntent,
      internalAggregatorIntent: context.internalAggregatorIntent,
    }))?.kind === 'fourmeme';
  }

  async quote(context: QuoteRequestContext, options: QuoteRequestOptions): Promise<QuoteResult> {
    const match = await resolveInternalPool('fourmeme', {
      chainId: context.chainId,
      inputToken: context.inputToken,
      outputToken: context.outputToken,
      internalIntent: context.internalIntent,
      internalAggregatorIntent: context.internalAggregatorIntent,
    });
    if (!match || match.kind !== 'fourmeme') {
      throw new QuoteUnsupportedError(t('The current pair is not a FourMeme internal pool.'));
    }
    const contracts = getFourMemeContracts(context.chainId);
    if (!contracts?.helper || !contracts.contract) throw new QuoteUnsupportedError(t('FourMeme helper is not configured for the current chain.'));

    const client = createInternalPublicClient(context.chainId);
    const tokenInfo = await client.readContract({
      address: contracts.contract,
      abi: fourMemeInitAbi,
      functionName: '_tokenInfos',
      args: [match.mainTokenAddress],
    }) as FourMemeTokenInfo;
    if (tokenInfo[2] === 65536n) {
      throw new QuoteUnsupportedError(t('The current pair is not a FourMeme internal pool.'));
    }
    const { quoteBscInternalAggregatorOrOfficialFallback } = await import('./aggregator/bsc-internal-aggregator-quote');
    const aggregated = await quoteBscInternalAggregatorOrOfficialFallback({
      context,
      requestKey: options.requestKey,
      match,
      signal: options.signal,
    });
    if (aggregated) return aggregated;
    const executionRoute = resolveInternalExecutionRoute({
      chainId: context.chainId,
      kind: 'fourmeme',
      actualRaisedTokenAddress: tokenInfo[1],
      settlementPreference: context.internalIntent?.settlementPreference ?? 'raised',
    });
    if (isNativeBridgeRoute(executionRoute) && context.quoteSide === 'exactOut') {
      throw new QuoteUnsupportedError();
    }
    const capabilityRevision = buildInternalCapabilityRevision({
      kind: 'fourmeme',
      contract: contracts.contract,
      helper: contracts.helper,
      mainTokenAddress: match.mainTokenAddress,
      actualRaisedTokenAddress: tokenInfo[1],
      status: tokenInfo[12],
      templateOrVersion: tokenInfo[2],
    });
    const intent = requireInternalQuoteIntent({
      chainId: context.chainId,
      intent: context.internalIntent,
      kind: 'fourmeme',
      mainTokenAddress: match.mainTokenAddress,
      actualRaisedTokenAddress: tokenInfo[1],
      direction: internalDirection(match.isSell),
      executionRoute,
      capabilityRevision,
    });
    const isExactOut = context.quoteSide === 'exactOut';
    const quoted: FourMemeQuotedAmounts = isExactOut
      ? await quoteExactOut(context, match, contracts, client, tokenInfo)
      : await quoteExactIn(context, match, contracts, client, tokenInfo, executionRoute);
    if (quoted.outputAmount <= 0n) throw new QuoteUnsupportedError(t('Quote preview is unavailable. Please try again.'));
    const amountOutMinValue = isExactOut ? quoted.outputAmount : applySlippageValue(quoted.outputAmount, context.slippageBps);
    const maxInputAmount = isExactOut ? applyMaxSlippageValue(quoted.inputAmount, context.slippageBps) : quoted.inputAmount;
    const taxDetails = buildInternalTaxDetails(
      await readFourMemeTokenTaxRates(client, match.mainTokenAddress, tokenInfo[2]),
      match.isSell,
    );
    const amountOutMin = amountOutMinValue.toString();
    const routeLabel = buildFourMemeRouteLabel(match);
    const routeTokens = [context.inputToken.address, context.outputToken.address];
    const progressRate = buildProgressRate(tokenInfo[4], tokenInfo[7]);
    const raw: FourMemeRawQuote = {
      kind: 'fourmeme',
      quoteSide: context.quoteSide,
      match,
      contracts,
      tokenInfo,
      intent,
      direction: internalDirection(match.isSell),
      executionRoute,
      actualRaisedTokenAddress: tokenInfo[1],
      settlementTokenAddress: match.isSell ? context.outputToken.address : context.inputToken.address,
      approvalSpender: context.inputToken.address.toLowerCase() === ZERO_ADDRESS
        ? undefined
        : quoted.approvalSpender ?? contracts.contract,
      swapTarget: executionRoute === 'fourmeme-native-bridge' ? contracts.helper : contracts.contract,
      capabilityRevision,
      recipient: context.account,
      inputAmount: maxInputAmount,
      requiredInputAmount: isExactOut ? quoted.inputAmount : undefined,
      outputAmount: quoted.outputAmount,
      minOutputAmount: amountOutMinValue,
    };

    return {
      sourceId: this.id,
      requestKey: options.requestKey,
      inputAmount: quoted.inputAmount.toString(),
      outputAmount: quoted.outputAmount.toString(),
      routeLabel,
      routeTokens,
      dexType: routeLabel,
      minReceiveAmount: isExactOut ? undefined : amountOutMin,
      maxPayAmount: isExactOut ? maxInputAmount.toString() : undefined,
      internalDetails: {
        kind: 'fourmeme',
        status: Number(tokenInfo[12]),
        launchTime: Number(tokenInfo[6]),
        ...taxDetails,
        progressRate,
        availableAmount: tokenInfo[7].toString(),
        availableSymbol: context.outputToken.address.toLowerCase() === match.mainTokenAddress.toLowerCase()
          ? context.outputToken.symbol
          : context.inputToken.symbol,
        availableTokenAddress: match.mainTokenAddress,
        raisedAmount: tokenInfo[8].toString(),
        saleRaisedAmount: tokenInfo[5].toString(),
        raisedSymbol: isNativeBridgeRoute(executionRoute)
          ? undefined
          : match.isSell ? context.outputToken.symbol : context.inputToken.symbol,
        raisedTokenAddress: tokenInfo[1],
      },
      previewRequest: undefined,
      preview: {
        previewQuoteId: `internal-${this.id}-${options.requestKey}`,
        quoteSide: isExactOut ? 'EXACT_OUTPUT' : 'EXACT_INPUT',
        expectedAmountOut: isExactOut ? undefined : quoted.outputAmount.toString(),
        requestedAmountOut: isExactOut ? quoted.outputAmount.toString() : undefined,
        requiredAmountIn: isExactOut ? quoted.inputAmount.toString() : undefined,
        maxAmountIn: isExactOut ? maxInputAmount.toString() : undefined,
        amountOutMin: isExactOut ? undefined : amountOutMin,
        route: {
          label: routeLabel,
          path: routeTokens,
          protocols: [routeLabel],
        },
        source: this.id,
      },
      raw,
    };
  }
}

async function readFourMemeTokenTaxRates(
  client: ReturnType<typeof createInternalPublicClient>,
  tokenAddress: `0x${string}`,
  template: bigint,
) {
  if (!isFourMemeNewTaxToken(template)) {
    return resolveFourMemeTokenTaxRates({ template, buyRate: undefined, sellRate: undefined });
  }
  const [buyRate, sellRate] = await Promise.all([
    client.readContract({
      address: tokenAddress,
      abi: fourMemeTokenTaxAbi,
      functionName: 'feeRateBuy',
    }).catch(() => undefined),
    client.readContract({
      address: tokenAddress,
      abi: fourMemeTokenTaxAbi,
      functionName: 'feeRateSell',
    }).catch(() => undefined),
  ]);
  return resolveFourMemeTokenTaxRates({ template, buyRate, sellRate });
}

async function quoteExactIn(
  context: QuoteRequestContext,
  match: InternalPoolMatch,
  contracts: NonNullable<ReturnType<typeof getFourMemeContracts>>,
  client: ReturnType<typeof createInternalPublicClient>,
  tokenInfo: FourMemeTokenInfo,
  executionRoute: InternalExecutionRoute,
): Promise<FourMemeQuotedAmounts> {
  const inputAmount = BigInt(decimalToUnits(context.payAmount, context.inputToken.decimals));
  if (executionRoute === 'fourmeme-native-bridge' && !match.isSell) {
    const raisedCall = await client.call({
      to: contracts.helper,
      data: encodeFunctionData({
        abi: fourMemeQuoteAbi,
        functionName: 'calcTokenOut',
        args: [tokenInfo[1], inputAmount],
      }),
    });
    if (!raisedCall.data) throw new QuoteUnsupportedError();
    const raisedAmount = decodeFunctionResult({
      abi: fourMemeQuoteAbi,
      functionName: 'calcTokenOut',
      data: raisedCall.data,
    });
    if (raisedAmount <= 0n) throw new QuoteUnsupportedError();
    const quote = await client.readContract({
      address: contracts.helper,
      abi: fourMemeQuoteAbi,
      functionName: 'tryBuy',
      args: [match.mainTokenAddress, 0n, raisedAmount],
    });
    requireHelperQuoteIdentity(quote, tokenInfo);
    return { inputAmount, outputAmount: quote[2], approvalSpender: quote[0] };
  }

  if (match.isSell) {
    const quote = await client.readContract({
      address: contracts.helper,
      abi: fourMemeQuoteAbi,
      functionName: 'trySell',
      args: [match.mainTokenAddress, inputAmount],
    });
    requireHelperQuoteIdentity(quote, tokenInfo);
    let outputAmount = quote[2];
    if (executionRoute === 'fourmeme-native-bridge') {
      const outputCall = await client.call({
        to: contracts.helper,
        data: encodeFunctionData({
          abi: fourMemeQuoteAbi,
          functionName: 'calcEthOut',
          args: [quote[1], quote[2]],
        }),
      });
      if (!outputCall.data) throw new QuoteUnsupportedError();
      outputAmount = decodeFunctionResult({
        abi: fourMemeQuoteAbi,
        functionName: 'calcEthOut',
        data: outputCall.data,
      });
    }
    return { inputAmount, outputAmount, approvalSpender: quote[0] };
  }

  const quote = await client.readContract({
    address: contracts.helper,
    abi: fourMemeQuoteAbi,
    functionName: 'tryBuy',
    args: [match.mainTokenAddress, 0n, inputAmount],
  });
  requireHelperQuoteIdentity(quote, tokenInfo);
  return { inputAmount, outputAmount: quote[2], approvalSpender: quote[0] };
}

async function quoteExactOut(
  context: QuoteRequestContext,
  match: InternalPoolMatch,
  contracts: NonNullable<ReturnType<typeof getFourMemeContracts>>,
  client: ReturnType<typeof createInternalPublicClient>,
  tokenInfo: FourMemeTokenInfo,
): Promise<FourMemeQuotedAmounts> {
  const outputAmount = BigInt(decimalToUnits(context.receiveAmount, context.outputToken.decimals));
  if (match.isSell) {
    return { inputAmount: quoteSellExactOutByPrice(outputAmount, tokenInfo[9]), outputAmount };
  }

  const quote = await client.readContract({
    address: contracts.helper,
    abi: fourMemeQuoteAbi,
    functionName: 'tryBuy',
    args: [match.mainTokenAddress, outputAmount, 0n],
  });
  requireHelperQuoteIdentity(quote, tokenInfo);
  return { inputAmount: quote[5], outputAmount, approvalSpender: quote[0] };
}

function buildProgressRate(saleAmount: bigint, availableAmount: bigint): number {
  if (saleAmount <= 0n) return 0;
  const value = Number(((saleAmount - availableAmount) * 10000n) / saleAmount) / 100;
  return Math.max(0, Math.min(100, value));
}
