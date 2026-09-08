import { decodeFunctionResult, encodeFunctionData, getAddress } from 'viem';
import { ZERO_ADDRESS } from '../../../config/chains';
import { loadEvmChainFeatureProfiles } from '../../../config/chain-feature-profiles';
import { loadEvmChainRegistration } from '../../../config/chain-registry';
import { decimalToUnits } from '../../../../../shared/amount';
import { t } from '../../../../../shared/i18n';
import { createRouteFiQuoteRpcClient } from '../../routefi/onchain/quote-rpc-client';
import type { Address, PreviewQuote, PreviewRequest, Token } from '../../trading/types';
import { getCommonTokens } from '../../tokens/common-tokens';
import type {
  QuoteRequestContext,
  QuoteRequestOptions,
  QuoteResult,
  QuoteSource,
} from '../quote-source';
import { QuoteUnsupportedError, toPreviewQuoteSide } from '../quote-source';
import { computeExactInputAmountOutMin } from '../exact-input-min-receive';
import { V2_ROUTING_HANDLER_ABI } from './v2-routing-abi';
import {
  resolveV2ExecutionSlippageBps,
  V2_ROUTING_STATUS_OK,
  type V2ChildRawQuote,
  type V2RouteQuote,
} from './v2-child-types';
import {
  deleteV2ChildRouteCacheEntry,
  getV2ChildRouteCacheEntry,
  setV2ChildRouteCacheEntry,
  type V2ChildRouteCacheContext,
} from '../cache/v2-child-route-cache';

const BEST_ROUTE_REFRESH_MS = 30_000;
const BPS_DENOMINATOR = 10_000n;

function v2Token(tokens: readonly Token[]): Token | undefined {
  const matches = tokens.filter((token) => token.v2Routing);
  return matches.length === 1 ? matches[0] : undefined;
}

function dedupeBaseTokens(input: {
  chainId: number;
  childToken: Token;
  tokenIn: Address;
  tokenOut: Address;
}): Address[] {
  const excluded = new Set([
    ZERO_ADDRESS,
    input.tokenIn.toLowerCase(),
    input.tokenOut.toLowerCase(),
  ]);
  const result = new Map<string, Address>();
  const candidates = [
    ...getCommonTokens(input.chainId).map((token) => token.address),
    ...(input.childToken.v2Routing?.additionalBaseAddresses ?? []),
  ];
  for (const candidate of candidates) {
    const normalized = candidate.toLowerCase();
    if (excluded.has(normalized) || result.has(normalized)) continue;
    result.set(normalized, getAddress(candidate));
  }
  return [...result.values()];
}

function tokenListVersion(token: Token): string {
  return token.v2Routing?.tokenListVersion ?? [
    'inline-v2',
    token.address.toLowerCase(),
    token.decimals,
    token.v2Routing?.routerAddress.toLowerCase(),
    ...(token.v2Routing?.additionalBaseAddresses ?? [])
      .map((address) => address.toLowerCase()),
  ].join(':');
}

function validateV2Quote(input: {
  quote: V2RouteQuote;
  request: {
    quoteKind: 0 | 1;
    router: Address;
    tokenIn: Address;
    tokenOut: Address;
    amountSpecified: bigint;
    executionSlippageBps: number;
    nativeIn: boolean;
    nativeOut: boolean;
  };
}): void {
  const { quote, request } = input;
  const exactInput = request.quoteKind === 0;
  const expectedMethod = exactInput
    ? request.nativeIn ? 1 : request.nativeOut ? 2 : 3
    : request.nativeIn ? 4 : request.nativeOut ? 5 : 6;
  const path = quote.swap.path;
  const amounts = quote.amounts;
  const uniquePath = new Set(path.map((address) => address.toLowerCase()));
  const quotedAmountIn = amounts[0];
  const quotedAmountOut = amounts[amounts.length - 1];
  const expectedAmountOutMin = exactInput && quotedAmountOut !== undefined
    ? computeExactInputAmountOutMin(quotedAmountOut, request.executionSlippageBps)
    : 0n;
  const bps = BigInt(request.executionSlippageBps);
  const expectedAmountInMax = !exactInput && quotedAmountIn !== undefined
    ? (
        quotedAmountIn * (BPS_DENOMINATOR + bps)
        + BPS_DENOMINATOR - 1n
      ) / BPS_DENOMINATOR
    : 0n;
  const expectedValue = request.nativeIn
    ? exactInput ? request.amountSpecified : expectedAmountInMax
    : 0n;

  if (
    path.length < 2
    || path.length > 4
    || uniquePath.size !== path.length
    || path[0]?.toLowerCase() !== request.tokenIn.toLowerCase()
    || path[path.length - 1]?.toLowerCase() !== request.tokenOut.toLowerCase()
    || amounts.length !== path.length
    || amounts.some((amount) => amount <= 0n)
    || quotedAmountIn === undefined
    || quotedAmountOut === undefined
    || quote.swap.router.toLowerCase() !== request.router.toLowerCase()
    || quote.swap.method !== expectedMethod
    || quote.swap.quotedAmountIn !== quotedAmountIn
    || quote.swap.quotedAmountOut !== quotedAmountOut
    || quote.swap.amountIn !== (exactInput ? request.amountSpecified : 0n)
    || quote.swap.amountOut !== (exactInput ? 0n : request.amountSpecified)
    || (exactInput && quotedAmountIn !== request.amountSpecified)
    || (!exactInput && quotedAmountOut !== request.amountSpecified)
    || quote.swap.amountOutMin !== expectedAmountOutMin
    || quote.swap.amountInMax !== expectedAmountInMax
    || quote.swap.value !== expectedValue
  ) {
    throw new Error('V2_ROUTING_INVALID_RESPONSE');
  }
}

async function resolveV2Config(chainId: number) {
  const [registration, profiles] = await Promise.all([
    loadEvmChainRegistration(chainId),
    loadEvmChainFeatureProfiles(chainId, ['handlerProfile']),
  ]);
  const handler = profiles.handlerProfile?.v2RoutingHandler;
  if (!handler || handler.status !== 'deployed') return undefined;
  return {
    handler,
    wrappedNative: registration.core.wrappedNative.address,
  };
}

export async function supportsV2ChildQuote(
  context: QuoteRequestContext,
): Promise<boolean> {
  const tokens = [context.inputToken, context.outputToken];
  if (!tokens.some((token) => token.v2Routing)) return false;
  return Boolean(await resolveV2Config(context.chainId));
}

export class V2ChildQuoteSource implements QuoteSource {
  readonly id = 'evm-v2-child' as const;
  readonly name = 'V2 Router';
  readonly priority = 20;

  async supports(context: QuoteRequestContext): Promise<boolean> {
    return supportsV2ChildQuote(context);
  }

  async quote(
    context: QuoteRequestContext,
    options: QuoteRequestOptions,
  ): Promise<QuoteResult> {
    const childToken = v2Token([context.inputToken, context.outputToken]);
    const config = await resolveV2Config(context.chainId);
    if (!childToken?.v2Routing || !config) {
      throw new QuoteUnsupportedError();
    }

    const nativeIn = context.inputToken.address.toLowerCase() === ZERO_ADDRESS;
    const nativeOut = context.outputToken.address.toLowerCase() === ZERO_ADDRESS;
    const tokenIn = nativeIn
      ? config.wrappedNative
      : context.inputToken.address;
    const tokenOut = nativeOut
      ? config.wrappedNative
      : context.outputToken.address;
    if (tokenIn.toLowerCase() === tokenOut.toLowerCase()) {
      throw new QuoteUnsupportedError();
    }
    const exactInput = context.quoteSide === 'exactIn';
    const amountSpecified = BigInt(decimalToUnits(
      exactInput ? context.payAmount : context.receiveAmount,
      exactInput ? context.inputToken.decimals : context.outputToken.decimals,
    ));
    if (amountSpecified <= 0n) throw new QuoteUnsupportedError();
    const executionSlippageBps = resolveV2ExecutionSlippageBps(
      context.slippageBps,
    );

    const request = {
      quoteKind: exactInput ? 0 : 1,
      router: getAddress(childToken.v2Routing.routerAddress),
      wrappedNative: getAddress(config.wrappedNative),
      tokenIn: getAddress(tokenIn),
      tokenOut: getAddress(tokenOut),
      amountSpecified,
      executionSlippageBps,
      nativeIn,
      nativeOut,
      baseTokens: dedupeBaseTokens({
        chainId: context.chainId,
        childToken,
        tokenIn,
        tokenOut,
      }),
    } as const;
    const cacheContext: V2ChildRouteCacheContext = {
      chainId: context.chainId,
      handlerAddress: config.handler.address,
      handlerAbiVersion: config.handler.abiVersion,
      cacheSchemaVersion: config.handler.cacheSchemaVersion,
      tokenListVersion: tokenListVersion(childToken),
      routerAddress: request.router,
      tokenIn: request.tokenIn,
      tokenOut: request.tokenOut,
      quoteKind: request.quoteKind,
      baseTokens: request.baseTokens,
    };
    const rpc = createRouteFiQuoteRpcClient(context.chainId);
    const call = async (
      functionName: 'quoteBestV2Route' | 'quoteV2Path',
      args: readonly [typeof request] | readonly [{
        quoteKind: 0 | 1;
        router: Address;
        amountSpecified: bigint;
        executionSlippageBps: number;
        path: Address[];
      }],
    ) => {
      const callData = encodeFunctionData({
        abi: V2_ROUTING_HANDLER_ABI,
        functionName,
        args: args as never,
      });
      const response = await rpc.call({
        to: config.handler.address,
        data: callData,
        batch: false,
      });
      if (!response.data) throw new Error('V2_ROUTING_RPC_EMPTY_RESULT');
      return decodeFunctionResult({
        abi: V2_ROUTING_HANDLER_ABI,
        functionName,
        data: response.data,
      });
    };
    const cached = await getV2ChildRouteCacheEntry(cacheContext);
    let quote: V2RouteQuote;
    if (cached && Date.now() - cached.updatedAt < BEST_ROUTE_REFRESH_MS) {
      const fixed = await call('quoteV2Path', [{
        quoteKind: request.quoteKind,
        router: request.router,
        amountSpecified,
        executionSlippageBps,
        path: cached.path,
      }]) as {
        status: number;
        quotedAmountIn: bigint;
        quotedAmountOut: bigint;
        amountOutMin: bigint;
        amountInMax: bigint;
        amounts: bigint[];
      };
      if (Number(fixed.status) === V2_ROUTING_STATUS_OK) {
        const method = exactInput
          ? nativeIn ? 1 : nativeOut ? 2 : 3
          : nativeIn ? 4 : nativeOut ? 5 : 6;
        quote = {
          status: fixed.status,
          swap: {
            method,
            router: request.router,
            quotedAmountIn: fixed.quotedAmountIn,
            quotedAmountOut: fixed.quotedAmountOut,
            amountIn: exactInput ? amountSpecified : 0n,
            amountOut: exactInput ? 0n : amountSpecified,
            amountOutMin: fixed.amountOutMin,
            amountInMax: fixed.amountInMax,
            path: cached.path,
            value: nativeIn
              ? exactInput ? amountSpecified : fixed.amountInMax
              : 0n,
          },
          amounts: fixed.amounts,
          candidateCount: 0n,
          failedCandidateCount: 0n,
        };
      } else {
        await deleteV2ChildRouteCacheEntry(cacheContext);
        quote = await call('quoteBestV2Route', [request]) as V2RouteQuote;
      }
    } else {
      quote = await call('quoteBestV2Route', [request]) as V2RouteQuote;
    }
    if (Number(quote.status) !== V2_ROUTING_STATUS_OK) {
      if (Number(quote.status) === 2) {
        throw new Error(t('This trade currently has no liquidity.'));
      }
      throw new Error(`V2_ROUTING_STATUS_${quote.status}`);
    }
    validateV2Quote({ quote, request });
    const displayedAmountOutMin = exactInput
      ? computeExactInputAmountOutMin(
          quote.swap.quotedAmountOut,
          context.slippageBps,
        )
      : undefined;
    await setV2ChildRouteCacheEntry({
      context: cacheContext,
      path: quote.swap.path,
      amountIn: quote.swap.quotedAmountIn,
      amountOut: quote.swap.quotedAmountOut,
    });

    const previewRequest: PreviewRequest = {
      chainId: context.chainId,
      tokenIn: context.inputToken.address,
      tokenOut: context.outputToken.address,
      quoteSide: toPreviewQuoteSide(context.quoteSide),
      slippageBps: context.slippageBps,
      feeMode: context.feeMode,
      feeConfigVersion: context.feeConfigVersion,
      user: context.account,
      ...(exactInput
        ? { amountIn: quote.swap.quotedAmountIn.toString() }
        : { amountOut: quote.swap.quotedAmountOut.toString() }),
    };
    const routeTokens = quote.swap.path.map((address, index) => {
      if (index === 0 && nativeIn) return context.inputToken.address;
      if (index === quote.swap.path.length - 1 && nativeOut) {
        return context.outputToken.address;
      }
      return address;
    });
    const routeLabel = routeTokens.length > 2 ? 'V2 Router' : 'V2 Direct';
    const preview: PreviewQuote = {
      previewQuoteId: `v2-child-${options.requestKey}`,
      routeSnapshotKey: [
        config.handler.abiVersion,
        request.router.toLowerCase(),
        ...quote.swap.path.map((address) => address.toLowerCase()),
      ].join(':'),
      quoteSide: previewRequest.quoteSide,
      expectedAmountOut: exactInput
        ? quote.swap.quotedAmountOut.toString()
        : undefined,
      amountOutMin: displayedAmountOutMin?.toString(),
      requiredAmountIn: exactInput
        ? quote.swap.quotedAmountIn.toString()
        : undefined,
      maxAmountIn: exactInput ? undefined : quote.swap.amountInMax.toString(),
      requestedAmountOut: exactInput
        ? undefined
        : quote.swap.quotedAmountOut.toString(),
      rawExpectedAmountOut: quote.swap.quotedAmountOut.toString(),
      route: {
        label: routeLabel,
        path: routeTokens,
        protocols: quote.swap.path.slice(1).map(() => 'V2'),
      },
      source: 'evm-v2-child',
    };
    const raw: V2ChildRawQuote = {
      kind: 'evm-v2-child',
      handlerAddress: config.handler.address,
      abiVersion: config.handler.abiVersion,
      routerAddress: request.router,
      quoteKind: request.quoteKind,
      executionSlippageBps,
      contracts: {
        contract: request.router,
      },
      swap: quote.swap,
      amounts: quote.amounts,
    };

    return {
      sourceId: this.id,
      presentation: { market: 'ordinary', executionKind: 'router', revision: request.router, approvalSpender: request.router },
      requestKey: options.requestKey,
      inputAmount: quote.swap.quotedAmountIn.toString(),
      outputAmount: quote.swap.quotedAmountOut.toString(),
      routeLabel,
      routeTokens,
      dexType: routeLabel,
      minReceiveAmount: exactInput
        ? displayedAmountOutMin?.toString()
        : undefined,
      maxPayAmount: exactInput ? undefined : quote.swap.amountInMax.toString(),
      previewRequest,
      preview,
      raw,
    };
  }
}
