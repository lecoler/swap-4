import { decodeFunctionResult, encodeFunctionData, type Hex } from 'viem';
import { createInternalPublicClient } from '../internal-public-client';
import { BSC_INTERNAL_AGGREGATOR_QUOTE_ABI } from './bsc-internal-aggregator-quote-abi';
import type {
  BscInternalAggregatorProfile,
  BscInternalAggregatorQuoteParams,
  BscInternalAggregatorQuoteResult,
  BscInternalAggregatorRoute,
} from './bsc-internal-aggregator-types';

export interface BscInternalAggregatorReadClient {
  call(input: {
    to: `0x${string}`;
    data: Hex;
    account?: `0x${string}`;
  }): Promise<{ data?: Hex }>;
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('The operation was aborted', 'AbortError');
}

async function call(input: {
  profile: BscInternalAggregatorProfile;
  data: Hex;
  account?: `0x${string}`;
  signal?: AbortSignal;
  client?: BscInternalAggregatorReadClient;
}): Promise<Hex> {
  assertNotAborted(input.signal);
  const response = await (input.client ?? createInternalPublicClient(56)).call({
    to: input.profile.contracts.quoteEngine,
    data: input.data,
    account: input.account,
  });
  assertNotAborted(input.signal);
  if (!response.data || response.data === '0x') {
    throw new Error('BSC_INTERNAL_AGGREGATOR_RPC_EMPTY_RESULT');
  }
  return response.data;
}

export async function hashBscInternalAggregatorRoute(input: {
  profile: BscInternalAggregatorProfile;
  route: BscInternalAggregatorRoute;
  account?: `0x${string}`;
  signal?: AbortSignal;
  client?: BscInternalAggregatorReadClient;
}): Promise<`0x${string}`> {
  const data = await call({
    ...input,
    data: encodeFunctionData({
      abi: BSC_INTERNAL_AGGREGATOR_QUOTE_ABI,
      functionName: 'hashRoute',
      args: [input.route],
    }),
  });
  return decodeFunctionResult({
    abi: BSC_INTERNAL_AGGREGATOR_QUOTE_ABI,
    functionName: 'hashRoute',
    data,
  });
}

export async function quoteBestBscInternalAggregatorExactInput(input: {
  profile: BscInternalAggregatorProfile;
  params: BscInternalAggregatorQuoteParams;
  slippageBps: number;
  account?: `0x${string}`;
  signal?: AbortSignal;
  client?: BscInternalAggregatorReadClient;
}): Promise<BscInternalAggregatorQuoteResult> {
  const data = await call({
    ...input,
    data: encodeFunctionData({
      abi: BSC_INTERNAL_AGGREGATOR_QUOTE_ABI,
      functionName: 'quoteBestExactInput',
      args: [input.params, input.slippageBps],
    }),
  });
  return decodeFunctionResult({
    abi: BSC_INTERNAL_AGGREGATOR_QUOTE_ABI,
    functionName: 'quoteBestExactInput',
    data,
  });
}

export async function quoteBscInternalAggregatorFixedRoute(input: {
  profile: BscInternalAggregatorProfile;
  params: BscInternalAggregatorQuoteParams;
  route: BscInternalAggregatorRoute;
  slippageBps: number;
  account?: `0x${string}`;
  signal?: AbortSignal;
  client?: BscInternalAggregatorReadClient;
}): Promise<BscInternalAggregatorQuoteResult> {
  const data = await call({
    ...input,
    data: encodeFunctionData({
      abi: BSC_INTERNAL_AGGREGATOR_QUOTE_ABI,
      functionName: 'quoteRouteExactInput',
      args: [input.params, input.route, input.slippageBps],
    }),
  });
  return decodeFunctionResult({
    abi: BSC_INTERNAL_AGGREGATOR_QUOTE_ABI,
    functionName: 'quoteRouteExactInput',
    data,
  });
}
