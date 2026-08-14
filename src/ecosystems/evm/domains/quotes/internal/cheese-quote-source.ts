import { decimalToUnits } from '../../../../../shared/amount';
import { t } from '../../../../../shared/i18n';
import type { QuoteRequestContext, QuoteRequestOptions, QuoteResult, QuoteSource } from '../quote-source';
import { QuoteUnsupportedError } from '../quote-source';
import { getCheeseContracts } from './cheese-contracts';
import { cheeseInitAbi } from './cheese-init-abi';
import {
  buildCheeseQuoteResult,
  requireTradeableCheeseRuntime,
} from './cheese-quote-model';
import { cheeseQuoteAbi } from './cheese-quote-abi';
import { cheeseTokenTaxAbi, isCheeseTaxTokenType } from './cheese-token-tax';
import { resolveInternalPool } from './internal-pool-resolver';
import { createInternalPublicClient } from './internal-public-client';

export class CheeseQuoteSource implements QuoteSource {
  readonly id = 'cheese' as const;
  readonly name = 'Cheese';
  readonly priority = 85;

  async supports(context: QuoteRequestContext): Promise<boolean> {
    return (await resolveInternalPool('cheese', {
      chainId: context.chainId,
      inputToken: context.inputToken,
      outputToken: context.outputToken,
      internalAggregatorIntent: context.internalAggregatorIntent,
    }))?.kind === 'cheese';
  }

  async quote(context: QuoteRequestContext, options: QuoteRequestOptions): Promise<QuoteResult> {
    if (context.quoteSide === 'exactOut') {
      throw new QuoteUnsupportedError(t('Cheese does not support exact-output quotes yet.'));
    }
    const match = await resolveInternalPool('cheese', {
      chainId: context.chainId,
      inputToken: context.inputToken,
      outputToken: context.outputToken,
      internalAggregatorIntent: context.internalAggregatorIntent,
    });
    if (!match || match.kind !== 'cheese') {
      throw new QuoteUnsupportedError(t('The current pair is not a Cheese internal pool.'));
    }
    const { quoteBscInternalAggregatorOrOfficialFallback } = await import('./aggregator/bsc-internal-aggregator-quote');
    const aggregated = await quoteBscInternalAggregatorOrOfficialFallback({
      context,
      requestKey: options.requestKey,
      match,
      signal: options.signal,
    });
    if (aggregated) return aggregated;
    const contracts = getCheeseContracts(context.chainId);
    if (!contracts?.contract) {
      throw new QuoteUnsupportedError(t('Cheese contract is not configured for the current chain.'));
    }

    const client = createInternalPublicClient(context.chainId);
    const poolValue = await client.readContract({
      address: contracts.contract,
      abi: cheeseInitAbi,
      functionName: 'getBondingCurvePoolByToken',
      args: [match.mainTokenAddress],
    });
    const runtime = requireTradeableCheeseRuntime(poolValue, match.mainTokenAddress);
    const raisedToken = match.isSell ? context.outputToken : context.inputToken;
    if (runtime.quoteToken.toLowerCase() !== raisedToken.address.toLowerCase()) {
      throw new QuoteUnsupportedError(t('The selected token is not the quote token of this Cheese pool.'));
    }
    const inputAmount = BigInt(decimalToUnits(context.payAmount, context.inputToken.decimals));
    const quoteFunction = match.isSell ? 'quoteSellBondingCurve' : 'quoteBuyBondingCurve';
    const taxReads = isCheeseTaxTokenType(runtime.tokenType)
      ? Promise.all([
          client.readContract({
            address: runtime.token,
            abi: cheeseTokenTaxAbi,
            functionName: 'BUY_TAX_BPS',
          }).catch(() => undefined),
          client.readContract({
            address: runtime.token,
            abi: cheeseTokenTaxAbi,
            functionName: 'SELL_TAX_BPS',
          }).catch(() => undefined),
        ])
      : Promise.resolve([undefined, undefined] as const);
    const [quotedOutputAmount, progressBps, graduationQuote, [buyTaxBps, sellTaxBps]] = await Promise.all([
      client.readContract({
        address: contracts.contract,
        abi: cheeseQuoteAbi,
        functionName: quoteFunction,
        args: [runtime.fundManager, inputAmount],
      }),
      client.readContract({
        address: contracts.contract,
        abi: cheeseInitAbi,
        functionName: 'bondingCurveProgressBps',
        args: [runtime.fundManager],
      }),
      client.readContract({
        address: contracts.contract,
        abi: cheeseInitAbi,
        functionName: 'bondingCurveGraduationQuote',
        args: [runtime.fundManager],
      }),
      taxReads,
    ]);

    return buildCheeseQuoteResult({
      context,
      requestKey: options.requestKey,
      match,
      raisedToken,
      runtime,
      poolValue,
      quotedOutputAmount,
      progressBps,
      graduationQuote,
      buyTaxBps,
      sellTaxBps,
    });
  }
}
