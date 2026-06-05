import type { QuoteRequestContext, QuoteRequestOptions, QuoteResult, QuoteSource } from '../quote-source';
import { QuoteUnsupportedError } from '../quote-source';
import { t } from '../../i18n';
import { decimalToUnits } from '../../swap/amount';
import { fourMemeAbi, fourMemeHelperAbi, getFourMemeContracts } from './fourmeme-contracts';
import { buildFourMemeRouteLabel } from './fourmeme-mapper';
import { createInternalPublicClient } from './internal-public-client';
import { findInternalRaisedToken } from './internal-raised-tokens';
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
      throw new QuoteUnsupportedError(t('swap.fourmemeNotMatched'));
    }
    const contracts = getFourMemeContracts(context.chainId);
    if (!contracts?.helper || !contracts.contract) throw new QuoteUnsupportedError(t('swap.fourmemeHelperMissing'));

    const client = createInternalPublicClient(context.chainId);
    const isExactOut = context.quoteSide === 'exactOut';
    const quoted = isExactOut
      ? await quoteExactOut(context, match, contracts, client)
      : await quoteExactIn(context, match, contracts, client);
    const tokenInfo = quoted.tokenInfo;
    if (tokenInfo[2] === 65536n) {
      throw new QuoteUnsupportedError(t('swap.fourmemeNotMatched'));
    }
    const amountOutMinValue = isExactOut ? quoted.outputAmount : applySlippageValue(quoted.outputAmount, context.slippageBps);
    const maxInputAmount = isExactOut ? applyMaxSlippageValue(quoted.inputAmount, context.slippageBps) : quoted.inputAmount;
    const amountOutMin = amountOutMinValue.toString();
    const routeLabel = buildFourMemeRouteLabel(match);
    const progressRate = buildProgressRate(tokenInfo[4], tokenInfo[7]);
    const raisedToken = findInternalRaisedToken('fourmeme', match.raisedTokenAddress);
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
      routeTokens: [context.inputToken.address, context.outputToken.address],
      dexType: routeLabel,
      minReceiveAmount: isExactOut ? undefined : amountOutMin,
      maxPayAmount: isExactOut ? maxInputAmount.toString() : undefined,
      internalDetails: {
        kind: 'fourmeme',
        status: Number(tokenInfo[12]),
        launchTime: Number(tokenInfo[6]),
        progressRate,
        availableAmount: tokenInfo[7].toString(),
        availableSymbol: context.outputToken.address.toLowerCase() === match.mainTokenAddress.toLowerCase()
          ? context.outputToken.symbol
          : context.inputToken.symbol,
        availableTokenAddress: match.mainTokenAddress,
        raisedAmount: tokenInfo[8].toString(),
        saleRaisedAmount: tokenInfo[5].toString(),
        raisedSymbol: raisedToken?.symbol,
        raisedTokenAddress: match.raisedTokenAddress,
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
          path: [context.inputToken.address, context.outputToken.address],
          protocols: [routeLabel],
        },
        source: this.id,
      },
      raw,
    };
  }
}

async function quoteExactIn(
  context: QuoteRequestContext,
  match: InternalPoolMatch,
  contracts: NonNullable<ReturnType<typeof getFourMemeContracts>>,
  client: ReturnType<typeof createInternalPublicClient>,
): Promise<{ tokenInfo: FourMemeTokenInfo; inputAmount: bigint; outputAmount: bigint }> {
  const inputAmount = BigInt(decimalToUnits(context.payAmount, context.inputToken.decimals));
  const [tokenInfo, quote] = await client.multicall({
    allowFailure: false,
    contracts: [
      {
        address: contracts.contract,
        abi: fourMemeAbi,
        functionName: '_tokenInfos',
        args: [match.mainTokenAddress],
      },
      match.isSell
        ? {
            address: contracts.helper,
            abi: fourMemeHelperAbi,
            functionName: 'trySell',
            args: [match.mainTokenAddress, inputAmount],
          }
        : {
            address: contracts.helper,
            abi: fourMemeHelperAbi,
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
): Promise<{ tokenInfo: FourMemeTokenInfo; inputAmount: bigint; outputAmount: bigint }> {
  const outputAmount = BigInt(decimalToUnits(context.receiveAmount, context.outputToken.decimals));
  if (match.isSell) {
    const tokenInfo = (await client.readContract({
      address: contracts.contract,
      abi: fourMemeAbi,
      functionName: '_tokenInfos',
      args: [match.mainTokenAddress],
    })) as FourMemeTokenInfo;
    return { tokenInfo, inputAmount: quoteSellExactOut(outputAmount, tokenInfo[9]), outputAmount };
  }

  const [tokenInfo, quote] = await client.multicall({
    allowFailure: false,
    contracts: [
      {
        address: contracts.contract,
        abi: fourMemeAbi,
        functionName: '_tokenInfos',
        args: [match.mainTokenAddress],
      },
      {
        address: contracts.helper,
        abi: fourMemeHelperAbi,
        functionName: 'tryBuy',
        args: [match.mainTokenAddress, outputAmount, 0n],
      },
    ],
  });
  return { tokenInfo: tokenInfo as FourMemeTokenInfo, inputAmount: quote[5], outputAmount };
}

function applySlippageValue(amount: bigint, slippageBps: number): bigint {
  return (amount * BigInt(Math.max(0, 10000 - slippageBps))) / 10000n;
}

function applyMaxSlippageValue(amount: bigint, slippageBps: number): bigint {
  return (amount * BigInt(10000 + Math.max(0, slippageBps))) / 10000n;
}

function quoteSellExactOut(outputAmount: bigint, price: bigint): bigint {
  if (price <= 0n) throw new QuoteUnsupportedError(t('swap.noPreviewQuote'));
  return (outputAmount * (10n ** 18n)) / price;
}

function buildProgressRate(saleAmount: bigint, availableAmount: bigint): number {
  if (saleAmount <= 0n) return 0;
  const value = Number(((saleAmount - availableAmount) * 10000n) / saleAmount) / 100;
  return Math.max(0, Math.min(100, value));
}
