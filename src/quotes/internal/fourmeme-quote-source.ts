import type { QuoteRequestContext, QuoteRequestOptions, QuoteResult, QuoteSource } from '../quote-source';
import { QuoteUnsupportedError } from '../quote-source';
import { t } from '../../i18n';
import { decimalToUnits } from '../../swap/amount';
import { detectInternalPool } from './internal-pool-detector';
import { fourMemeHelperAbi, getFourMemeContracts } from './fourmeme-contracts';
import { buildFourMemeRouteLabel } from './fourmeme-mapper';
import { createInternalPublicClient } from './internal-public-client';

export class FourMemeQuoteSource implements QuoteSource {
  readonly id = 'fourmeme' as const;
  readonly name = 'FourMeme';
  readonly priority = 100;

  supports(context: QuoteRequestContext): boolean {
    return detectInternalPool({
      chainId: context.chainId,
      inputToken: context.inputToken,
      outputToken: context.outputToken,
    })?.kind === 'fourmeme';
  }

  async quote(context: QuoteRequestContext, options: QuoteRequestOptions): Promise<QuoteResult> {
    const match = detectInternalPool({
      chainId: context.chainId,
      inputToken: context.inputToken,
      outputToken: context.outputToken,
    });
    if (!match || match.kind !== 'fourmeme') {
      throw new QuoteUnsupportedError(t('swap.fourmemeNotMatched'));
    }
    if (context.quoteSide !== 'exactIn') {
      throw new QuoteUnsupportedError(t('swap.fourmemeExactOutUnsupported'));
    }

    const contracts = getFourMemeContracts(context.chainId);
    if (!contracts?.helper) throw new QuoteUnsupportedError(t('swap.fourmemeHelperMissing'));

    const inputAmount = BigInt(decimalToUnits(context.payAmount, context.inputToken.decimals));
    const client = createInternalPublicClient(context.chainId);
    const outputAmount = match.isSell
      ? await client
          .readContract({
            address: contracts.helper,
            abi: fourMemeHelperAbi,
            functionName: 'trySell',
            args: [match.mainTokenAddress, inputAmount],
          })
          .then((result) => result[2])
      : await client
          .readContract({
            address: contracts.helper,
            abi: fourMemeHelperAbi,
            functionName: 'tryBuy',
            args: [match.mainTokenAddress, 0n, inputAmount],
          })
          .then((result) => result[2]);
    const amountOutMin = applySlippage(outputAmount, context.slippageBps);
    const routeLabel = buildFourMemeRouteLabel(match);

    return {
      sourceId: this.id,
      requestKey: options.requestKey,
      inputAmount: inputAmount.toString(),
      outputAmount: outputAmount.toString(),
      routeLabel,
      routeTokens: [context.inputToken.address, context.outputToken.address],
      dexType: routeLabel,
      minReceiveAmount: amountOutMin,
      previewRequest: undefined,
      preview: {
        previewQuoteId: `internal-${this.id}-${options.requestKey}`,
        quoteSide: 'EXACT_INPUT',
        expectedAmountOut: outputAmount.toString(),
        amountOutMin,
        route: {
          label: routeLabel,
          path: [context.inputToken.address, context.outputToken.address],
          protocols: [routeLabel],
        },
        source: this.id,
      },
      raw: { outputAmount },
    };
  }
}

function applySlippage(amount: bigint, slippageBps: number): string {
  return ((amount * BigInt(Math.max(0, 10000 - slippageBps))) / 10000n).toString();
}
