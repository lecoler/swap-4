import type { ContractFunctionReturnType } from 'viem';
import { FAST_QUOTER_ABI } from '../../../../src/ecosystems/evm/domains/swap-aggregator/abi/FastPathQuoter';
import { fastPathConfig, fastPathRequest } from '../../../../src/ecosystems/evm/domains/swap-aggregator/fast-path-config';
import { FAST_QUOTERS } from '../../../../src/ecosystems/evm/domains/swap-aggregator/deployments/fast-quoters';
import type { AggregatorClient } from '../../../../src/ecosystems/evm/domains/swap-aggregator/client';
import type { AggregatorCandidateOptions } from '../../../../src/ecosystems/evm/domains/swap-aggregator/quote-source';
import type { DiscoveryRequest, FastQuoteStage } from '../../../../src/ecosystems/evm/domains/swap-aggregator/types';

export async function fastQuote(request: DiscoveryRequest, client: AggregatorClient, options: AggregatorCandidateOptions): Promise<FastQuoteStage | undefined> {
  const deployment = FAST_QUOTERS[client.deployment.chainId];
  if (!deployment || !options.current()) return undefined;
  const [inputToken, outputToken] = options.tokens;
  const input = fastPathRequest({ chainId: client.deployment.chainId, inputToken, outputToken, amount: options.amount,
    maxHops: request.maxHops, context: options.context, ...options.boundaries });
  const { result } = await client.call<ContractFunctionReturnType<typeof FAST_QUOTER_ABI, 'nonpayable', 'quote'>>(
    deployment.address, FAST_QUOTER_ABI, 'quote', [input, fastPathConfig(client.deployment.chainId), options.exactOutput], options.account);
  if (!options.current()) throw new DOMException('Quote superseded', 'AbortError');
  if (result.status !== 0 || !result.evaluationComplete) return undefined;
  return { kind: 'fast-quote', tokenIn: request.tokenIn, tokenOut: request.tokenOut, wrappedNative: request.wrappedNative,
    maxHops: request.maxHops, pools: [], first: input.first, last: input.last, quotedAt: Date.now(),
    result: { status: result.status, quote: result.quote, failures: [],
      // Fast coverage is intentionally bounded; only the completed backend stream closes full coverage.
      evaluationComplete: false, prunedByK: false, liquidityFiltered: true, depthFiltered: true } };
}
