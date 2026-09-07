import type { Address } from '../../trading/types';

export const V2_ROUTING_STATUS_OK = 1;
export const V2_EXECUTION_BUFFER_BPS = 100;

export function resolveV2ExecutionSlippageBps(
  displayedSlippageBps: number,
): number {
  if (!Number.isInteger(displayedSlippageBps) || displayedSlippageBps < 0) {
    throw new Error('V2_SLIPPAGE_OUT_OF_RANGE');
  }
  const executionSlippageBps = displayedSlippageBps + V2_EXECUTION_BUFFER_BPS;
  if (executionSlippageBps >= 10_000) {
    throw new Error('V2_SLIPPAGE_OUT_OF_RANGE');
  }
  return executionSlippageBps;
}

export interface V2SwapParameters {
  method: number;
  router: Address;
  quotedAmountIn: bigint;
  quotedAmountOut: bigint;
  amountIn: bigint;
  amountOut: bigint;
  amountOutMin: bigint;
  amountInMax: bigint;
  path: Address[];
  value: bigint;
}

export interface V2RouteQuote {
  status: number;
  swap: V2SwapParameters;
  amounts: bigint[];
  candidateCount: bigint;
  failedCandidateCount: bigint;
}

export interface V2ChildRawQuote {
  kind: 'evm-v2-child';
  handlerAddress: Address;
  abiVersion: string;
  routerAddress: Address;
  quoteKind: 0 | 1;
  executionSlippageBps: number;
  contracts: {
    contract: Address;
  };
  swap: V2SwapParameters;
  amounts: bigint[];
}

export function isV2ChildRawQuote(value: unknown): value is V2ChildRawQuote {
  if (!value || typeof value !== 'object') return false;
  const raw = value as Partial<V2ChildRawQuote>;
  return raw.kind === 'evm-v2-child'
    && typeof raw.handlerAddress === 'string'
    && typeof raw.routerAddress === 'string'
    && raw.contracts?.contract === raw.routerAddress
    && (raw.quoteKind === 0 || raw.quoteKind === 1)
    && Boolean(raw.swap)
    && Array.isArray(raw.amounts);
}
