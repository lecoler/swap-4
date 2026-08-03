import type { QuoteRequestContext, QuoteRequestOptions, QuoteResult, QuoteSource } from '../quote-source';
import { QuoteUnsupportedError } from '../quote-source';
import { t } from '../../../../../shared/i18n';
import { decimalToUnits } from '../../../../../shared/amount';
import { getFourMemeContracts } from './fourmeme-contracts';
import { fourMemeInitAbi } from './fourmeme-init-abi';
import {
  quoteFourMemePancakeV3StockNativeBuy,
  type FourMemeNativeBuyRoute,
} from './fourmeme-native-buy-route';
import { fourMemeQuoteAbi } from './fourmeme-quote-abi';
import { buildFourMemeRouteLabel } from './fourmeme-mapper';
import { applyMaxSlippageValue, applySlippageValue, quoteSellExactOutByPrice } from './internal-quote-math';
import { createInternalPublicClient } from './internal-public-client';
import { ZERO_ADDRESS } from '../../../config/chains';
import type { InternalPoolMatch, InternalTradeExecution } from './internal-pool-types';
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
  execution: InternalTradeExecution;
  quoteSide: 'exactIn' | 'exactOut';
  match: InternalPoolMatch;
  contracts: NonNullable<ReturnType<typeof getFourMemeContracts>>;
  tokenInfo: FourMemeTokenInfo;
  inputAmount: bigint;
  requiredInputAmount?: bigint;
  outputAmount: bigint;
  minOutputAmount: bigint;
  nativeBuyRoute?: FourMemeNativeBuyRoute;
}

interface FourMemeQuotedAmounts {
  tokenInfo: FourMemeTokenInfo;
  inputAmount: bigint;
  outputAmount: bigint;
  nativeBuyRoute?: FourMemeNativeBuyRoute;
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
    const execution = resolveExecution(context, match);
    if (execution === 'native-buy' && isExactOut) {
      throw new QuoteUnsupportedError(t('FourMeme BNB purchases only support exact-input quotes.'));
    }
    const quoted: FourMemeQuotedAmounts = isExactOut
      ? await quoteExactOut(context, match, contracts, client)
      : await quoteExactIn(context, match, contracts, client, execution);
    const tokenInfo = quoted.tokenInfo;
    if (tokenInfo[2] === 65536n) {
      throw new QuoteUnsupportedError(t('The current pair is not a FourMeme internal pool.'));
    }
    const amountOutMinValue = isExactOut ? quoted.outputAmount : applySlippageValue(quoted.outputAmount, context.slippageBps);
    const maxInputAmount = isExactOut ? applyMaxSlippageValue(quoted.inputAmount, context.slippageBps) : quoted.inputAmount;
    const amountOutMin = amountOutMinValue.toString();
    const stockNativeBuy = quoted.nativeBuyRoute?.kind === 'pancake-v3-stock';
    const routeLabel = stockNativeBuy
      ? 'Pancake V3 → FourMeme'
      : buildFourMemeRouteLabel(match);
    const routeTokens = stockNativeBuy
      ? [context.inputToken.address, match.raisedTokenAddress, context.outputToken.address]
      : [context.inputToken.address, context.outputToken.address];
    const progressRate = buildProgressRate(tokenInfo[4], tokenInfo[7]);
    const raw: FourMemeRawQuote = {
      kind: 'fourmeme',
      execution,
      quoteSide: context.quoteSide,
      match,
      contracts,
      tokenInfo,
      inputAmount: maxInputAmount,
      requiredInputAmount: isExactOut ? quoted.inputAmount : undefined,
      outputAmount: quoted.outputAmount,
      minOutputAmount: amountOutMinValue,
      nativeBuyRoute: quoted.nativeBuyRoute,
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
        progressRate,
        availableAmount: tokenInfo[7].toString(),
        availableSymbol: context.outputToken.address.toLowerCase() === match.mainTokenAddress.toLowerCase()
          ? context.outputToken.symbol
          : context.inputToken.symbol,
        availableTokenAddress: match.mainTokenAddress,
        raisedAmount: tokenInfo[8].toString(),
        saleRaisedAmount: tokenInfo[5].toString(),
        raisedSymbol: execution === 'native-buy'
          ? undefined
          : match.isSell
            ? context.outputToken.symbol
            : context.inputToken.symbol,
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
          path: routeTokens,
          protocols: stockNativeBuy ? ['Pancake V3', 'FourMeme'] : [routeLabel],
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
  execution: InternalTradeExecution,
): Promise<FourMemeQuotedAmounts> {
  const inputAmount = BigInt(decimalToUnits(context.payAmount, context.inputToken.decimals));
  if (execution === 'native-buy') {
    let helperResult: readonly [FourMemeTokenInfo, bigint] | undefined;
    try {
      helperResult = await client.multicall({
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
            functionName: 'calcTokenOut',
            args: [match.raisedTokenAddress, inputAmount],
          },
        ],
      }) as readonly [FourMemeTokenInfo, bigint];
    } catch {
      helperResult = undefined;
    }
    const tokenInfo = helperResult?.[0] ?? await client.readContract({
      address: contracts.contract,
      abi: fourMemeInitAbi,
      functionName: '_tokenInfos',
      args: [match.mainTokenAddress],
    }) as FourMemeTokenInfo;
    let quoteAmount = helperResult?.[1] ?? 0n;
    let nativeBuyRoute: FourMemeNativeBuyRoute = { kind: 'helper3' };
    if (quoteAmount <= 0n) {
      try {
        const stockQuote = await quoteFourMemePancakeV3StockNativeBuy({
          chainId: context.chainId,
          raisedTokenAddress: match.raisedTokenAddress,
          inputAmount,
          slippageBps: context.slippageBps,
        });
        quoteAmount = stockQuote.quoteAmount;
        nativeBuyRoute = stockQuote.route;
      } catch {
        throw new QuoteUnsupportedError(t('FourMeme BNB purchase route is unavailable.'));
      }
    }
    const quote = await client.readContract({
      address: contracts.helper,
      abi: fourMemeQuoteAbi,
      functionName: 'tryBuy',
      args: [match.mainTokenAddress, 0n, quoteAmount],
    });
    return {
      tokenInfo,
      inputAmount,
      outputAmount: quote[2],
      nativeBuyRoute,
    };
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

function resolveExecution(
  context: QuoteRequestContext,
  match: InternalPoolMatch,
): InternalTradeExecution {
  return !match.isSell
    && context.inputToken.address.toLowerCase() === ZERO_ADDRESS
    && match.raisedTokenAddress.toLowerCase() !== ZERO_ADDRESS
    ? 'native-buy'
    : 'direct';
}

function buildProgressRate(saleAmount: bigint, availableAmount: bigint): number {
  if (saleAmount <= 0n) return 0;
  const value = Number(((saleAmount - availableAmount) * 10000n) / saleAmount) / 100;
  return Math.max(0, Math.min(100, value));
}
