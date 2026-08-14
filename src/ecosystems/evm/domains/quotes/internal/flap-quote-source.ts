import type { QuoteRequestContext, QuoteRequestOptions, QuoteResult, QuoteSource } from '../quote-source';
import { QuoteUnsupportedError } from '../quote-source';
import { t } from '../../../../../shared/i18n';
import { decimalToUnits } from '../../../../../shared/amount';
import { ZERO_ADDRESS } from '../../../config/chains';
import { getFlapContracts } from './flap-contracts';
import { flapInitAbi } from './flap-init-abi';
import { flapQuoteAbi } from './flap-quote-abi';
import { buildFlapRouteLabel } from './flap-mapper';
import {
  buildFlapProgressRate,
  buildFlapSaleRaisedAmount,
  normalizeFlapTokenInfo,
  resolveFlapContractQuoteToken,
  type FlapTokenInfo,
} from './flap-quote-model';
import { applySlippageValue } from './internal-quote-math';
import { createInternalPublicClient } from './internal-public-client';
import {
  buildInternalTaxDetails,
  resolveFlapTokenTaxRates,
} from './internal-token-tax';
import {
  buildInternalCapabilityRevision,
  internalDirection,
  isNativeSettlementRoute,
  requireInternalQuoteIntent,
  resolveInternalExecutionRoute,
} from './internal-execution';
import type {
  InternalExecutionRoute,
  InternalPoolMatch,
  InternalQuoteIntent,
  InternalTradeDirection,
} from './internal-pool-types';
import { resolveInternalPool } from './internal-pool-resolver';

export interface FlapRawQuote {
  kind: 'flap';
  match: InternalPoolMatch;
  contracts: NonNullable<ReturnType<typeof getFlapContracts>>;
  tokenInfo: FlapTokenInfo;
  intent: InternalQuoteIntent;
  direction: InternalTradeDirection;
  executionRoute: InternalExecutionRoute;
  actualRaisedTokenAddress: `0x${string}`;
  settlementTokenAddress: `0x${string}`;
  contractInputTokenAddress: `0x${string}`;
  contractOutputTokenAddress: `0x${string}`;
  approvalSpender?: `0x${string}`;
  swapTarget: `0x${string}`;
  capabilityRevision: string;
  inputAmount: bigint;
  outputAmount: bigint;
  minOutputAmount: bigint;
}

export class FlapQuoteSource implements QuoteSource {
  readonly id = 'flap' as const;
  readonly name = 'Flap';
  readonly priority = 90;

  async supports(context: QuoteRequestContext): Promise<boolean> {
    return (await resolveInternalPool('flap', {
      chainId: context.chainId,
      inputToken: context.inputToken,
      outputToken: context.outputToken,
      internalIntent: context.internalIntent,
      internalAggregatorIntent: context.internalAggregatorIntent,
    }))?.kind === 'flap';
  }

  async quote(context: QuoteRequestContext, options: QuoteRequestOptions): Promise<QuoteResult> {
    const match = await resolveInternalPool('flap', {
      chainId: context.chainId,
      inputToken: context.inputToken,
      outputToken: context.outputToken,
      internalIntent: context.internalIntent,
      internalAggregatorIntent: context.internalAggregatorIntent,
    });
    if (!match || match.kind !== 'flap') {
      throw new QuoteUnsupportedError(t('The current pair is not a Flap internal pool.'));
    }
    if (context.quoteSide === 'exactOut') {
      throw new QuoteUnsupportedError(t('Flap does not support exact-output quotes yet.'));
    }

    const contracts = getFlapContracts(context.chainId);
    if (!contracts?.contract) throw new QuoteUnsupportedError(t('Flap contract is not configured for the current chain.'));

    const inputAmount = BigInt(decimalToUnits(context.payAmount, context.inputToken.decimals));
    const client = createInternalPublicClient(context.chainId);
    const tokenInfo = normalizeFlapTokenInfo(
      await client.readContract({
        address: contracts.contract,
        abi: flapInitAbi,
        functionName: 'getTokenV8Safe',
        args: [match.mainTokenAddress],
      }),
    );
    if (tokenInfo.status !== 1) throw new QuoteUnsupportedError(t('The current pair is not a Flap internal pool.'));
    const actualRaisedTokenAddress = resolveFlapContractQuoteToken(match, tokenInfo);
    const executionRoute = resolveInternalExecutionRoute({
      chainId: context.chainId,
      kind: 'flap',
      actualRaisedTokenAddress,
      settlementPreference: context.internalIntent?.settlementPreference ?? 'raised',
    });
    const capabilityRevision = buildInternalCapabilityRevision({
      kind: 'flap',
      contract: contracts.contract,
      mainTokenAddress: match.mainTokenAddress,
      actualRaisedTokenAddress,
      status: tokenInfo.status,
      templateOrVersion: tokenInfo.tokenVersion,
      nativeToQuoteSwapEnabled: tokenInfo.nativeToQuoteSwapEnabled,
      buyTaxRate: tokenInfo.buyTaxRate,
      sellTaxRate: tokenInfo.sellTaxRate,
    });
    const intent = requireInternalQuoteIntent({
      chainId: context.chainId,
      intent: context.internalIntent,
      kind: 'flap',
      mainTokenAddress: match.mainTokenAddress,
      actualRaisedTokenAddress,
      direction: internalDirection(match.isSell),
      executionRoute,
      capabilityRevision,
    });
    if (executionRoute === 'flap-native-bridge' && !match.isSell && !tokenInfo.nativeToQuoteSwapEnabled) {
      throw new QuoteUnsupportedError(t('The current pair is not a Flap internal pool.'));
    }
    const { quoteBscInternalAggregatorOrOfficialFallback } = await import('./aggregator/bsc-internal-aggregator-quote');
    const aggregated = await quoteBscInternalAggregatorOrOfficialFallback({
      context,
      requestKey: options.requestKey,
      match,
      signal: options.signal,
    });
    if (aggregated) return aggregated;
    const settlementContractToken = isNativeSettlementRoute(executionRoute)
      ? ZERO_ADDRESS as `0x${string}`
      : actualRaisedTokenAddress;
    const contractInputTokenAddress = match.isSell ? match.mainTokenAddress : settlementContractToken;
    const contractOutputTokenAddress = match.isSell ? settlementContractToken : match.mainTokenAddress;
    const quotedOutputAmount = await client.readContract({
      address: contracts.contract,
      abi: flapQuoteAbi,
      functionName: 'quoteExactInput',
      args: [{
        inputToken: contractInputTokenAddress,
        outputToken: contractOutputTokenAddress,
        inputAmount,
      }],
    }) as bigint;
    if (quotedOutputAmount <= 0n) throw new QuoteUnsupportedError(t('Quote preview is unavailable. Please try again.'));
    const taxDetails = buildInternalTaxDetails(
      resolveFlapTokenTaxRates({
        buyTaxRate: tokenInfo.buyTaxRate,
        sellTaxRate: tokenInfo.sellTaxRate,
      }),
      match.isSell,
    );
    const amountOutMinValue = applySlippageValue(quotedOutputAmount, context.slippageBps);
    const amountOutMin = amountOutMinValue.toString();
    const routeLabel = buildFlapRouteLabel(match);
    const raw: FlapRawQuote = {
      kind: 'flap',
      match,
      contracts,
      tokenInfo,
      intent,
      direction: internalDirection(match.isSell),
      executionRoute,
      actualRaisedTokenAddress,
      settlementTokenAddress: match.isSell ? context.outputToken.address : context.inputToken.address,
      contractInputTokenAddress,
      contractOutputTokenAddress,
      approvalSpender: context.inputToken.address.toLowerCase() === ZERO_ADDRESS
        ? undefined
        : contracts.contract,
      swapTarget: contracts.contract,
      capabilityRevision,
      inputAmount,
      outputAmount: quotedOutputAmount,
      minOutputAmount: amountOutMinValue,
    };

    return {
      sourceId: this.id,
      requestKey: options.requestKey,
      inputAmount: inputAmount.toString(),
      outputAmount: quotedOutputAmount.toString(),
      routeLabel,
      routeTokens: [context.inputToken.address, context.outputToken.address],
      dexType: routeLabel,
      minReceiveAmount: amountOutMin,
      internalDetails: {
        kind: 'flap',
        status: Number(tokenInfo.status),
        ...taxDetails,
        progressRate: buildFlapProgressRate(tokenInfo.progress),
        availableAmount: tokenInfo.circulatingSupply.toString(),
        availableSymbol: context.outputToken.address.toLowerCase() === match.mainTokenAddress.toLowerCase()
          ? context.outputToken.symbol
          : context.inputToken.symbol,
        availableTokenAddress: match.mainTokenAddress,
        raisedAmount: tokenInfo.reserve.toString(),
        saleRaisedAmount: buildFlapSaleRaisedAmount(tokenInfo.reserve, tokenInfo.progress),
        raisedSymbol: executionRoute === 'flap-native-bridge'
          ? undefined
          : match.isSell ? context.outputToken.symbol : context.inputToken.symbol,
        raisedTokenAddress: tokenInfo.quoteTokenAddress,
      },
      preview: {
        previewQuoteId: `internal-${this.id}-${options.requestKey}`,
        quoteSide: 'EXACT_INPUT',
        expectedAmountOut: quotedOutputAmount.toString(),
        amountOutMin,
        route: {
          label: routeLabel,
          path: [context.inputToken.address, context.outputToken.address],
          protocols: [routeLabel],
        },
        source: this.id,
      },
      raw,
    };
  }
}
