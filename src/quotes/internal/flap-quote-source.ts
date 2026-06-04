import type { QuoteRequestContext, QuoteRequestOptions, QuoteResult, QuoteSource } from '../quote-source';
import { QuoteUnsupportedError } from '../quote-source';
import { ZERO_ADDRESS } from '../../config/chains';
import { t } from '../../i18n';
import { decimalToUnits } from '../../swap/amount';
import { detectInternalPool } from './internal-pool-detector';
import { flapAbi, getFlapContracts } from './flap-contracts';
import { buildFlapRouteLabel } from './flap-mapper';
import { createInternalPublicClient } from './internal-public-client';

export class FlapQuoteSource implements QuoteSource {
  readonly id = 'flap' as const;
  readonly name = 'Flap';
  readonly priority = 90;

  supports(context: QuoteRequestContext): boolean {
    return detectInternalPool({
      chainId: context.chainId,
      inputToken: context.inputToken,
      outputToken: context.outputToken,
    })?.kind === 'flap';
  }

  async quote(context: QuoteRequestContext, options: QuoteRequestOptions): Promise<QuoteResult> {
    const match = detectInternalPool({
      chainId: context.chainId,
      inputToken: context.inputToken,
      outputToken: context.outputToken,
    });
    if (!match || match.kind !== 'flap') {
      throw new QuoteUnsupportedError(t('swap.flapNotMatched'));
    }
    if (context.quoteSide === 'exactOut') {
      throw new QuoteUnsupportedError(t('swap.flapExactOutUnsupported'));
    }

    const contracts = getFlapContracts(context.chainId);
    if (!contracts?.contract) throw new QuoteUnsupportedError(t('swap.flapContractMissing'));

    const inputAmount = BigInt(decimalToUnits(context.payAmount, context.inputToken.decimals));
    const client = createInternalPublicClient(context.chainId);
    const outputAmount = await client
      .simulateContract({
        address: contracts.contract,
        abi: flapAbi,
        functionName: 'quoteExactInput',
        account: context.account ?? ZERO_ADDRESS,
        args: [
          {
            inputToken: context.inputToken.address,
            outputToken: context.outputToken.address,
            inputAmount,
          },
        ],
      })
      .then((result) => result.result);
    const amountOutMin = applySlippage(outputAmount, context.slippageBps);
    const routeLabel = buildFlapRouteLabel(match);

    return {
      sourceId: this.id,
      requestKey: options.requestKey,
      inputAmount: inputAmount.toString(),
      outputAmount: outputAmount.toString(),
      routeLabel,
      routeTokens: [context.inputToken.address, context.outputToken.address],
      dexType: routeLabel,
      minReceiveAmount: amountOutMin,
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
