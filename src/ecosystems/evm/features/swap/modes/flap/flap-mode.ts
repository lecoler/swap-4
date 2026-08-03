import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { buildAllowanceReadItem } from '../../../../domains/wallet/allowance';
import { decimalToUnits } from '../../../../../../shared/amount';
import { getFlapContracts } from '../../../../domains/quotes/internal/flap-contracts';
import { flapInitAbi } from '../../../../domains/quotes/internal/flap-init-abi';
import { flapQuoteAbi } from '../../../../domains/quotes/internal/flap-quote-abi';
import { buildFlapRouteLabel } from '../../../../domains/quotes/internal/flap-mapper';
import { applySlippageValue } from '../../../../domains/quotes/internal/internal-quote-math';
import { ZERO_ADDRESS } from '../../../../config/chains';
import type {
  InternalPoolMatch,
  InternalTradeExecution,
} from '../../../../domains/quotes/internal/internal-pool-types';
import type { FlapRawQuote } from '../../../../domains/quotes/internal/flap-quote-source';
import type { QuoteRequestContext, QuoteResult } from '../../../../domains/quotes/quote-source';
import type { AggregateReadItem, AggregateReadPlan } from '../../../../domains/rpc/aggregate-read-plan';
import type { Address, Token } from '../../../../domains/routefi/types';

export interface FlapModeInput {
  chainId: number;
  match: InternalPoolMatch;
  owner?: Address;
  inputTokenAddress?: Address;
}

export interface FlapAmountRefreshInput {
  chainId: number;
  match: InternalPoolMatch;
  inputAmount: bigint;
  execution: InternalTradeExecution;
  raisedTokenAddress: Address;
}

function requireContracts(chainId: number): NonNullable<ReturnType<typeof getFlapContracts>> {
  const contracts = getFlapContracts(chainId);
  if (!contracts?.contract) throw new Error(`Flap contracts are not configured for chain ${chainId}`);
  return contracts;
}

export function buildFlapTokenInfoItem(input: {
  chainId: number;
  match: InternalPoolMatch;
  id?: string;
}): AggregateReadItem<unknown> {
  const contracts = requireContracts(input.chainId);
  return {
    id: input.id ?? 'flap.getTokenV7',
    target: contracts.contract,
    allowFailure: false,
    callData: encodeFunctionData({
      abi: flapInitAbi,
      functionName: 'getTokenV7',
      args: [input.match.mainTokenAddress],
    }),
    decode: (returnData) => decodeFunctionResult({
      abi: flapInitAbi,
      functionName: 'getTokenV7',
      data: returnData,
    }),
  };
}

export function buildFlapInitPlan(input: FlapModeInput): AggregateReadPlan {
  const contracts = requireContracts(input.chainId);
  const items: AggregateReadItem<unknown>[] = [buildFlapTokenInfoItem(input)];
  const allowance = buildAllowanceReadItem({
    token: input.inputTokenAddress,
    owner: input.owner,
    spender: contracts.contract,
    allowFailure: true,
  });
  if (allowance) items.push(allowance);
  return { items };
}

export function buildFlapAmountRefreshPlan(input: FlapAmountRefreshInput): AggregateReadPlan {
  const contracts = requireContracts(input.chainId);
  const quoteToken = input.execution === 'native-buy'
    ? ZERO_ADDRESS as Address
    : input.raisedTokenAddress;
  return {
    items: [
      buildFlapTokenInfoItem(input),
      {
        id: 'flap.quoteExactInput',
        target: contracts.contract,
        allowFailure: false,
        callData: encodeFunctionData({
          abi: flapQuoteAbi,
          functionName: 'quoteExactInput',
          args: [
            {
              inputToken: input.match.isSell ? input.match.mainTokenAddress : quoteToken,
              outputToken: input.match.isSell ? quoteToken : input.match.mainTokenAddress,
              inputAmount: input.inputAmount,
            },
          ],
        }),
        decode: (returnData) => decodeFunctionResult({
          abi: flapQuoteAbi,
          functionName: 'quoteExactInput',
          data: returnData,
        }),
      },
    ],
  };
}

type FlapTokenInfo = FlapRawQuote['tokenInfo'];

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

function resolveFlapContractQuoteToken(
  match: Pick<InternalPoolMatch, 'raisedTokenAddress'>,
  tokenInfo: Pick<FlapTokenInfo, 'quoteTokenAddress'>,
): `0x${string}` {
  return (tokenInfo.quoteTokenAddress || match.raisedTokenAddress) as `0x${string}`;
}

function buildProgressRate(progress: bigint): number {
  const base = 10n ** 18n;
  const value = Number((progress * 1_000_000n) / base) / 1_000_000;
  return Math.max(0, Math.min(1, value));
}

function buildFlapSaleRaisedAmount(reserve: bigint, progress: bigint): string | undefined {
  if (reserve <= 0n || progress <= 0n) return undefined;
  return ((reserve * (10n ** 18n)) / progress).toString();
}

function trimPercent(value: number): string {
  return value.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

export function getFlapQuoteTokenAddressFromValue(input: {
  match: InternalPoolMatch;
  value: unknown;
}): Address {
  return resolveFlapContractQuoteToken(input.match, normalizeFlapTokenInfo(input.value));
}

export function getFlapInitContextFromValue(input: {
  match: InternalPoolMatch;
  value: unknown;
}): {
  quoteTokenAddress: Address;
  nativeToQuoteSwapEnabled: boolean;
} {
  const tokenInfo = normalizeFlapTokenInfo(input.value);
  return {
    quoteTokenAddress: resolveFlapContractQuoteToken(input.match, tokenInfo),
    nativeToQuoteSwapEnabled: Boolean(tokenInfo.nativeToQuoteSwapEnabled),
  };
}

export function buildFlapQuoteResultFromAggregate(input: {
  context: QuoteRequestContext;
  requestKey: string;
  match: InternalPoolMatch;
  execution: InternalTradeExecution;
  raisedToken: Token;
  values: Record<string, unknown>;
}): QuoteResult {
  if (input.context.quoteSide === 'exactOut') throw new Error('Flap exactOut is not supported');
  const contracts = getFlapContracts(input.context.chainId);
  if (!contracts?.contract) throw new Error('Flap contract missing');
  const tokenInfo = normalizeFlapTokenInfo(input.values['flap.getTokenV7']);
  const quotedOutputAmount = input.values['flap.quoteExactInput'] as bigint | undefined;
  if (!tokenInfo || quotedOutputAmount === undefined) throw new Error('Flap quote unavailable');
  if (tokenInfo.quoteTokenAddress.toLowerCase() !== input.raisedToken.address.toLowerCase()) {
    throw new Error('FLAP_RAISED_TOKEN_CHANGED');
  }
  if (input.execution === 'native-buy' && !tokenInfo.nativeToQuoteSwapEnabled) {
    throw new Error('FLAP_NATIVE_BUY_DISABLED');
  }

  const inputAmount = BigInt(decimalToUnits(input.context.payAmount, input.context.inputToken.decimals));
  const amountOutMinValue = applySlippageValue(quotedOutputAmount, input.context.slippageBps);
  const routeLabel = buildFlapRouteLabel(input.match);
  const raw: FlapRawQuote = {
    kind: 'flap',
    execution: input.execution,
    match: input.match,
    contracts,
    tokenInfo,
    inputAmount,
    outputAmount: quotedOutputAmount,
    minOutputAmount: amountOutMinValue,
  };

  return {
    sourceId: 'flap',
    requestKey: input.requestKey,
    inputAmount: inputAmount.toString(),
    outputAmount: quotedOutputAmount.toString(),
    routeLabel,
    routeTokens: [input.context.inputToken.address, input.context.outputToken.address],
    dexType: routeLabel,
    minReceiveAmount: amountOutMinValue.toString(),
    internalDetails: {
      kind: 'flap',
      status: Number(tokenInfo.status),
      taxRateText: trimPercent(Number(tokenInfo.taxRate) / 100),
      progressRate: buildProgressRate(tokenInfo.progress),
      availableAmount: tokenInfo.circulatingSupply.toString(),
      availableSymbol: input.context.outputToken.address.toLowerCase() === input.match.mainTokenAddress.toLowerCase()
        ? input.context.outputToken.symbol
        : input.context.inputToken.symbol,
      availableTokenAddress: input.match.mainTokenAddress,
      raisedAmount: tokenInfo.reserve.toString(),
      saleRaisedAmount: buildFlapSaleRaisedAmount(tokenInfo.reserve, tokenInfo.progress),
      raisedSymbol: input.raisedToken.symbol,
      raisedTokenAddress: input.raisedToken.address,
    },
    preview: {
      previewQuoteId: `internal-flap-${input.requestKey}`,
      quoteSide: 'EXACT_INPUT',
      expectedAmountOut: quotedOutputAmount.toString(),
      amountOutMin: amountOutMinValue.toString(),
      route: {
        label: routeLabel,
        path: [input.context.inputToken.address, input.context.outputToken.address],
        protocols: [routeLabel],
      },
      source: 'flap',
    },
    raw,
  };
}
