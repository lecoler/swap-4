import type { QuoteRequestContext, QuoteRequestOptions, QuoteResult, QuoteSource } from '../quote-source';
import { QuoteUnsupportedError } from '../quote-source';
import { t } from '../../../../../shared/i18n';
import { decimalToUnits } from '../../../../../shared/amount';
import { getFlapContracts } from './flap-contracts';
import { flapInitAbi } from './flap-init-abi';
import { flapQuoteAbi } from './flap-quote-abi';
import { buildFlapRouteLabel } from './flap-mapper';
import { applySlippageValue } from './internal-quote-math';
import { createInternalPublicClient } from './internal-public-client';
import {
  buildInternalTaxDetails,
  flapTokenTaxAbi,
  resolveFlapTokenTaxRates,
} from './internal-token-tax';
import type { InternalPoolMatch } from './internal-pool-types';
import { resolveInternalPool } from './internal-pool-resolver';

interface FlapTokenInfo {
  status: number;
  reserve: bigint;
  circulatingSupply: bigint;
  price: bigint;
  tokenVersion: number;
  r: bigint;
  h: bigint;
  k: bigint;
  dexSupplyThresh: bigint;
  quoteTokenAddress: `0x${string}`;
  nativeToQuoteSwapEnabled: boolean;
  extensionID: `0x${string}`;
  taxRate: bigint;
  pool: `0x${string}`;
  progress: bigint;
  lpFeeProfile: number;
  dexId: number;
}

export interface FlapRawQuote {
  kind: 'flap';
  match: InternalPoolMatch;
  contracts: NonNullable<ReturnType<typeof getFlapContracts>>;
  tokenInfo: FlapTokenInfo;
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
    }))?.kind === 'flap';
  }

  async quote(context: QuoteRequestContext, options: QuoteRequestOptions): Promise<QuoteResult> {
    const match = await resolveInternalPool('flap', {
      chainId: context.chainId,
      inputToken: context.inputToken,
      outputToken: context.outputToken,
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
        functionName: 'getTokenV7',
        args: [match.mainTokenAddress],
      }),
    );
    const quoteTokenAddress = resolveFlapContractQuoteToken(match, tokenInfo);
    const [quotedOutputAmount, poolStateData] = await Promise.all([
      client.readContract({
        address: contracts.contract,
        abi: flapQuoteAbi,
        functionName: 'quoteExactInput',
        args: [
          {
            inputToken: match.isSell ? match.mainTokenAddress : quoteTokenAddress,
            outputToken: match.isSell ? quoteTokenAddress : match.mainTokenAddress,
            inputAmount,
          },
        ],
      }) as Promise<bigint>,
      client.readContract({
        address: match.mainTokenAddress,
        abi: flapTokenTaxAbi,
        functionName: 'getPoolStateData',
      }).catch(() => undefined),
    ]);
    const taxDetails = buildInternalTaxDetails(
      resolveFlapTokenTaxRates({ fallbackTaxRate: tokenInfo.taxRate, poolStateData }),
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
        progressRate: buildProgressRate(tokenInfo.progress),
        availableAmount: tokenInfo.circulatingSupply.toString(),
        availableSymbol: context.outputToken.address.toLowerCase() === match.mainTokenAddress.toLowerCase()
          ? context.outputToken.symbol
          : context.inputToken.symbol,
        availableTokenAddress: match.mainTokenAddress,
        raisedAmount: tokenInfo.reserve.toString(),
        saleRaisedAmount: buildFlapSaleRaisedAmount(tokenInfo.reserve, tokenInfo.progress),
        raisedSymbol: match.isSell ? context.outputToken.symbol : context.inputToken.symbol,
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

function resolveFlapContractQuoteToken(
  match: Pick<InternalPoolMatch, 'raisedTokenAddress'>,
  tokenInfo: Pick<FlapTokenInfo, 'quoteTokenAddress'>,
): `0x${string}` {
  return (tokenInfo.quoteTokenAddress || match.raisedTokenAddress) as `0x${string}`;
}

function buildProgressRate(progress: bigint): number {
  const base = 10n ** 18n;
  // Flap getTokenV7.progress 是 X18 比例值；QuoteDetails 负责把 0-1 比例归一化成百分比展示。
  const value = Number((progress * 1_000_000n) / base) / 1_000_000;
  return Math.max(0, Math.min(1, value));
}

function buildFlapSaleRaisedAmount(reserve: bigint, progress: bigint): string | undefined {
  if (reserve <= 0n || progress <= 0n) return undefined;
  return ((reserve * (10n ** 18n)) / progress).toString();
}

function normalizeFlapTokenInfo(value: unknown): FlapTokenInfo {
  if (Array.isArray(value)) {
    const parts = value as unknown as readonly [
      number,
      bigint,
      bigint,
      bigint,
      number,
      bigint,
      bigint,
      bigint,
      bigint,
      `0x${string}`,
      boolean,
      `0x${string}`,
      bigint,
      `0x${string}`,
      bigint,
      number,
      number,
    ];
    const [
      status,
      reserve,
      circulatingSupply,
      price,
      tokenVersion,
      r,
      h,
      k,
      dexSupplyThresh,
      quoteTokenAddress,
      nativeToQuoteSwapEnabled,
      extensionID,
      taxRate,
      pool,
      progress,
      lpFeeProfile,
      dexId,
    ] = parts;
    return {
      status: Number(status),
      reserve,
      circulatingSupply,
      price,
      tokenVersion: Number(tokenVersion),
      r,
      h,
      k,
      dexSupplyThresh,
      quoteTokenAddress,
      nativeToQuoteSwapEnabled,
      extensionID,
      taxRate,
      pool,
      progress,
      lpFeeProfile: Number(lpFeeProfile),
      dexId: Number(dexId),
    };
  }
  return value as FlapTokenInfo;
}
