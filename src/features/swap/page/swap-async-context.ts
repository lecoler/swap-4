import type { Token } from '../../../domains/routefi/types';
import type { SwapAsyncContext } from './swap-page-types';

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export function buildSwapAsyncContext(input: {
  quoteKey: string;
  tokenIn?: Token;
  tokenOut?: Token;
  account?: string;
}): SwapAsyncContext {
  return {
    quoteKey: input.quoteKey,
    tokenInAddress: input.tokenIn?.address.toLowerCase() ?? '',
    tokenOutAddress: input.tokenOut?.address.toLowerCase() ?? '',
    account: input.account?.toLowerCase() ?? '',
  };
}

export function sameSwapAsyncContext(left: SwapAsyncContext, right: SwapAsyncContext): boolean {
  return (
    left.quoteKey === right.quoteKey &&
    left.tokenInAddress === right.tokenInAddress &&
    left.tokenOutAddress === right.tokenOutAddress &&
    left.account === right.account
  );
}

export function sameSwapTokenAccountContext(left: SwapAsyncContext, right: SwapAsyncContext): boolean {
  return (
    left.tokenInAddress === right.tokenInAddress &&
    left.tokenOutAddress === right.tokenOutAddress &&
    left.account === right.account
  );
}
