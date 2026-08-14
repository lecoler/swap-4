import { ZERO_ADDRESS } from '../../../config/chains';
import { t } from '../../../../../shared/i18n';
import { decimalToUnits } from '../../../../../shared/amount';
import { QuoteUnsupportedError, type QuoteRequestContext, type QuoteRequestOptions, type QuoteResult, type QuoteSource } from '../quote-source';
import { applyMaxSlippageValue, applySlippageValue, quoteSellExactOutByPrice } from './internal-quote-math';
import { createInternalPublicClient } from './internal-public-client';
import type {
  InternalExecutionRoute,
  InternalPoolMatch,
  InternalQuoteIntent,
  InternalTradeDirection,
} from './internal-pool-types';
import { resolveInternalPool } from './internal-pool-resolver';
import { OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF, getOpenFourContracts } from './openfour-contracts';
import { openFourInitAbi } from './openfour-init-abi';
import { openFourQuoteAbi } from './openfour-quote-abi';
import {
  buildOpenFourRouteLabel,
  buildOpenFourExecutionIdentity,
  calculateOpenFourEstimateFeeRate,
  calculateOpenFourProgressRate,
  normalizeOpenFourEstimate,
  normalizeOpenFourRuntime,
  normalizeOpenFourSnapshot,
  type OpenFourEstimate,
  type OpenFourRuntime,
  type OpenFourSnapshot,
} from './openfour-mapper';
import { assertOpenFourBuyTransferable } from './openfour-transfer-liveness';

export interface OpenFourRawQuote {
  kind: 'openfour';
  quoteSide: 'exactIn' | 'exactOut';
  match: InternalPoolMatch;
  contracts: NonNullable<ReturnType<typeof getOpenFourContracts>>;
  runtime: OpenFourRuntime;
  snapshot: OpenFourSnapshot;
  estimate: OpenFourEstimate;
  intent: InternalQuoteIntent;
  direction: InternalTradeDirection;
  executionRoute: InternalExecutionRoute;
  actualRaisedTokenAddress: `0x${string}`;
  settlementTokenAddress: `0x${string}`;
  capabilityRevision: string;
  swapTarget: `0x${string}`;
  approvalSpender: `0x${string}`;
  recipient?: `0x${string}`;
  inputAmount: bigint;
  requiredInputAmount?: bigint;
  outputAmount: bigint;
  minOutputAmount: bigint;
  maxInputAmount?: bigint;
}

export class OpenFourQuoteSource implements QuoteSource {
  readonly id = 'openfour' as const;
  readonly name = 'OpenFour';
  readonly priority = 95;

  async supports(context: QuoteRequestContext): Promise<boolean> {
    return (await resolveInternalPool('openfour', {
      chainId: context.chainId,
      inputToken: context.inputToken,
      outputToken: context.outputToken,
      internalAggregatorIntent: context.internalAggregatorIntent,
    }))?.kind === 'openfour';
  }

  async quote(context: QuoteRequestContext, options: QuoteRequestOptions): Promise<QuoteResult> {
    const match = await resolveInternalPool('openfour', {
      chainId: context.chainId,
      inputToken: context.inputToken,
      outputToken: context.outputToken,
      internalAggregatorIntent: context.internalAggregatorIntent,
    });
    if (!match || match.kind !== 'openfour') throw new QuoteUnsupportedError(t('The current pair is not an OpenFour internal pool.'));
    const { quoteBscInternalAggregatorOrOfficialFallback } = await import('./aggregator/bsc-internal-aggregator-quote');
    const aggregated = await quoteBscInternalAggregatorOrOfficialFallback({
      context,
      requestKey: options.requestKey,
      match,
      signal: options.signal,
    });
    if (aggregated) return aggregated;

    const contracts = getOpenFourContracts(context.chainId);
    if (!contracts?.contract || !contracts.helper) throw new QuoteUnsupportedError(t('OpenFour contracts are not configured for the current chain.'));

    const client = createInternalPublicClient(context.chainId);
    const [runtimeRaw, snapshotRaw] = await client.multicall({
      allowFailure: false,
      contracts: [
        {
          address: contracts.contract,
          abi: openFourInitAbi,
          functionName: 'tokens',
          args: [match.mainTokenAddress],
        },
        {
          address: contracts.helper,
          abi: openFourInitAbi,
          functionName: 'getCurveLiquiditySnapshot',
          args: [match.mainTokenAddress],
        },
      ],
    });
    const runtime = normalizeOpenFourRuntime(runtimeRaw);
    const snapshot = normalizeOpenFourSnapshot(snapshotRaw);
    if (!runtime?.exists || !runtime.quoteAsset || !snapshot) throw new QuoteUnsupportedError(t('The current pair is not an OpenFour internal pool.'));

    if (!match.isSell && context.account && runtime.token && runtime.vault) {
      await assertOpenFourBuyTransferable({
        chainId: context.chainId,
        token: runtime.token,
        tokenSymbol: context.outputToken.symbol,
        vault: runtime.vault,
        recipient: context.account,
      });
    }

    const quoted = await quoteOpenFourEstimate(context, match, contracts, client, snapshot);
    const isExactOut = context.quoteSide === 'exactOut';
    const minOutputAmount = isExactOut ? quoted.outputAmount : applySlippageValue(quoted.outputAmount, context.slippageBps);
    const maxInputAmount = isExactOut ? applyMaxSlippageValue(quoted.inputAmount, context.slippageBps) : undefined;
    const rawInputAmount = maxInputAmount ?? quoted.inputAmount;
    const routeLabel = buildOpenFourRouteLabel(match);
    const quoteToken = match.isSell ? context.outputToken : context.inputToken;
    const status = runtime.paused || !snapshot.available || quoted.outputAmount <= 0n || quoted.estimate.tokenAmount <= 0n ? 1 : 0;
    const executionIdentity = buildOpenFourExecutionIdentity({
      chainId: context.chainId,
      match,
      runtime,
      intent: context.internalIntent,
    });
    const raw: OpenFourRawQuote = {
      kind: 'openfour',
      quoteSide: context.quoteSide,
      match,
      contracts,
      runtime,
      snapshot,
      estimate: quoted.estimate,
      ...executionIdentity,
      recipient: context.account,
      inputAmount: rawInputAmount,
      requiredInputAmount: isExactOut ? quoted.inputAmount : undefined,
      outputAmount: quoted.outputAmount,
      minOutputAmount,
      maxInputAmount,
    };

    return {
      sourceId: this.id,
      requestKey: options.requestKey,
      inputAmount: quoted.inputAmount.toString(),
      outputAmount: quoted.outputAmount.toString(),
      routeLabel,
      routeTokens: [context.inputToken.address, context.outputToken.address],
      dexType: routeLabel,
      minReceiveAmount: isExactOut ? undefined : minOutputAmount.toString(),
      maxPayAmount: isExactOut ? rawInputAmount.toString() : undefined,
      internalDetails: {
        kind: 'openfour',
        status,
        taxRateText: calculateOpenFourEstimateFeeRate(quoted.estimate),
        progressRate: calculateOpenFourProgressRate(snapshot),
        availableAmount: snapshot.remainingForSale.toString(),
        availableSymbol: match.isSell ? context.inputToken.symbol : context.outputToken.symbol,
        availableTokenAddress: match.mainTokenAddress,
        raisedAmount: snapshot.totalRaised.toString(),
        saleRaisedAmount: runtime.raiseAmount?.toString(),
        raisedSymbol: quoteToken.symbol,
        raisedTokenAddress: match.raisedTokenAddress,
      },
      preview: {
        previewQuoteId: `internal-${this.id}-${options.requestKey}`,
        quoteSide: isExactOut ? 'EXACT_OUTPUT' : 'EXACT_INPUT',
        expectedAmountOut: isExactOut ? undefined : quoted.outputAmount.toString(),
        requestedAmountOut: isExactOut ? quoted.outputAmount.toString() : undefined,
        requiredAmountIn: isExactOut ? quoted.inputAmount.toString() : undefined,
        maxAmountIn: isExactOut ? rawInputAmount.toString() : undefined,
        amountOutMin: isExactOut ? undefined : minOutputAmount.toString(),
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

async function quoteOpenFourEstimate(
  context: QuoteRequestContext,
  match: InternalPoolMatch,
  contracts: NonNullable<ReturnType<typeof getOpenFourContracts>>,
  client: ReturnType<typeof createInternalPublicClient>,
  snapshot?: OpenFourSnapshot,
): Promise<{ estimate: OpenFourEstimate; inputAmount: bigint; outputAmount: bigint }> {
  const trader = context.account ?? ZERO_ADDRESS;
  const mainTokenSymbol = match.isSell ? context.inputToken.symbol : context.outputToken.symbol;
  const tradingUnavailableMessage = () => t('This {{symbol}} is currently unavailable for trading.', {
    symbol: mainTokenSymbol,
  });
  if (match.isSell) {
    if (context.quoteSide === 'exactOut') {
      const outputAmount = BigInt(decimalToUnits(context.receiveAmount, context.outputToken.decimals));
      const inputAmount = quoteSellExactOutByPrice(outputAmount, snapshot?.lastPrice ?? 0n);
      return {
        estimate: {
          curveQuote: outputAmount,
          totalFee: 0n,
          userPays: inputAmount,
          userReceives: outputAmount,
          tokenAmount: inputAmount,
          executionPrice: snapshot?.lastPrice ?? 0n,
        },
        inputAmount,
        outputAmount,
      };
    }
    const inputAmount = BigInt(decimalToUnits(context.payAmount, context.inputToken.decimals));
    const estimate = normalizeOpenFourEstimate(await client.readContract({
      address: contracts.helper,
      abi: openFourQuoteAbi,
      functionName: 'estimateSell',
      args: [match.mainTokenAddress, trader, inputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF],
    }));
    if (!estimate) throw new QuoteUnsupportedError(tradingUnavailableMessage());
    return { estimate, inputAmount, outputAmount: estimate.userReceives };
  }

  if (context.quoteSide === 'exactOut') {
    const outputAmount = BigInt(decimalToUnits(context.receiveAmount, context.outputToken.decimals));
    const estimate = normalizeOpenFourEstimate(await client.readContract({
      address: contracts.helper,
      abi: openFourQuoteAbi,
      functionName: 'estimateBuy',
      args: [match.mainTokenAddress, trader, outputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF],
    }));
    if (!estimate) throw new QuoteUnsupportedError(tradingUnavailableMessage());
    return { estimate, inputAmount: estimate.userPays, outputAmount };
  }

  const inputAmount = BigInt(decimalToUnits(context.payAmount, context.inputToken.decimals));
  const estimate = normalizeOpenFourEstimate(await client.readContract({
    address: contracts.helper,
    abi: openFourQuoteAbi,
    functionName: 'estimateBuyByBudget',
    args: [match.mainTokenAddress, trader, inputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF],
  }));
  if (!estimate) throw new QuoteUnsupportedError(tradingUnavailableMessage());
  return { estimate, inputAmount, outputAmount: estimate.tokenAmount };
}
