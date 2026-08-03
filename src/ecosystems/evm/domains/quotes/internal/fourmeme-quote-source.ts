import type { QuoteRequestContext, QuoteRequestOptions, QuoteResult, QuoteSource } from '../quote-source';
import { QuoteUnsupportedError } from '../quote-source';
import { t } from '../../../../../shared/i18n';
import { decimalToUnits } from '../../../../../shared/amount';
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
import type { InternalPoolMatch } from './internal-pool-types';
import { resolveInternalPool } from './internal-pool-resolver';

type FourMemeTokenInfo = readonly [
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
  inputAmount: bigint;
  requiredInputAmount?: bigint;
  outputAmount: bigint;
  minOutputAmount: bigint;
}

interface FourMemeQuotedAmounts {
  tokenInfo: FourMemeTokenInfo;
  inputAmount: bigint;
  outputAmount: bigint;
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
    }))?.kind === 'fourmeme';
  }

  async quote(context: QuoteRequestContext, options: QuoteRequestOptions): Promise<QuoteResult> {
    const match = await resolveInternalPool('fourmeme', {
      chainId: context.chainId,
      inputToken: context.inputToken,
      outputToken: context.outputToken,
    });
    if (!match || match.kind !== 'fourmeme') {
      throw new QuoteUnsupportedError(t('The current pair is not a FourMeme internal pool.'));
    }
    const contracts = getFourMemeContracts(context.chainId);
    if (!contracts?.helper || !contracts.contract) throw new QuoteUnsupportedError(t('FourMeme helper is not configured for the current chain.'));

    const client = createInternalPublicClient(context.chainId);
    const isExactOut = context.quoteSide === 'exactOut';
    const quoted: FourMemeQuotedAmounts = isExactOut
      ? await quoteExactOut(context, match, contracts, client)
      : await quoteExactIn(context, match, contracts, client);
    const tokenInfo = quoted.tokenInfo;
    if (tokenInfo[2] === 65536n) {
      throw new QuoteUnsupportedError(t('The current pair is not a FourMeme internal pool.'));
    }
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
        raisedSymbol: match.isSell ? context.outputToken.symbol : context.inputToken.symbol,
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
  if (!isFourMemeNewTaxToken(template)) return undefined;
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
): Promise<FourMemeQuotedAmounts> {
  const inputAmount = BigInt(decimalToUnits(context.payAmount, context.inputToken.decimals));
  const [tokenInfo, quote] = await client.multicall({
    allowFailure: false,
    contracts: [
      {
        address: contracts.contract,
        abi: fourMemeInitAbi,
        functionName: '_tokenInfos',
        args: [match.mainTokenAddress],
      },
      match.isSell
        ? {
            address: contracts.helper,
            abi: fourMemeQuoteAbi,
            functionName: 'trySell',
            args: [match.mainTokenAddress, inputAmount],
          }
        : {
            address: contracts.helper,
            abi: fourMemeQuoteAbi,
            functionName: 'tryBuy',
            args: [match.mainTokenAddress, 0n, inputAmount],
          },
    ],
  });
  return { tokenInfo: tokenInfo as FourMemeTokenInfo, inputAmount, outputAmount: quote[2] };
}

async function quoteExactOut(
  context: QuoteRequestContext,
  match: InternalPoolMatch,
  contracts: NonNullable<ReturnType<typeof getFourMemeContracts>>,
  client: ReturnType<typeof createInternalPublicClient>,
): Promise<FourMemeQuotedAmounts> {
  const outputAmount = BigInt(decimalToUnits(context.receiveAmount, context.outputToken.decimals));
  if (match.isSell) {
    const tokenInfo = (await client.readContract({
      address: contracts.contract,
      abi: fourMemeInitAbi,
      functionName: '_tokenInfos',
      args: [match.mainTokenAddress],
    })) as FourMemeTokenInfo;
    return { tokenInfo, inputAmount: quoteSellExactOutByPrice(outputAmount, tokenInfo[9]), outputAmount };
  }

  const [tokenInfo, quote] = await client.multicall({
    allowFailure: false,
    contracts: [
      {
        address: contracts.contract,
        abi: fourMemeInitAbi,
        functionName: '_tokenInfos',
        args: [match.mainTokenAddress],
      },
      {
        address: contracts.helper,
        abi: fourMemeQuoteAbi,
        functionName: 'tryBuy',
        args: [match.mainTokenAddress, outputAmount, 0n],
      },
    ],
  });
  return { tokenInfo: tokenInfo as FourMemeTokenInfo, inputAmount: quote[5], outputAmount };
}

function buildProgressRate(saleAmount: bigint, availableAmount: bigint): number {
  if (saleAmount <= 0n) return 0;
  const value = Number(((saleAmount - availableAmount) * 10000n) / saleAmount) / 100;
  return Math.max(0, Math.min(100, value));
}
