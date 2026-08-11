import { describe, expect, it } from 'vitest';
import { FeeMode } from '../../src/ecosystems/evm/domains/routefi/onchain/fee-mode';
import { routeFiVenueKey } from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';
import {
  bufferRouteFiGasLimit,
  resolveRouteFiSubmissionBounds,
  resolveRouteFiSubmitSlippageBps,
  routeHasFstSwapVenue,
} from '../../src/ecosystems/evm/domains/routefi/onchain/submit-policy';
import type { QuoteParams, RouteFiOnchainQuoteResult, RouteFiOnchainRoute } from '../../src/ecosystems/evm/domains/routefi/onchain/types';

const tokenIn = '0x1111111111111111111111111111111111111111' as const;
const tokenOut = '0x2222222222222222222222222222222222222222' as const;
const zeroBytes32 = `0x${'0'.repeat(64)}` as `0x${string}`;

function route(venue: string): RouteFiOnchainRoute {
  return {
    legs: [{
      protocolType: 0,
      venueKey: routeFiVenueKey(venue),
      adapter: '0x3333333333333333333333333333333333333333',
      tokenIn,
      tokenOut,
      pool: '0x4444444444444444444444444444444444444444',
      fee: 0,
      adapterData: '0x',
      poolHops: 1,
    }],
    poolHopCount: 1,
    routeHash: zeroBytes32,
  };
}

function quote(routeValue: RouteFiOnchainRoute): RouteFiOnchainQuoteResult {
  return {
    ok: true,
    route: routeValue,
    amountIn: 1_000n,
    amountOut: 1_000n,
    amountOutMin: 990n,
    requiredAmountIn: 1_000n,
    maxAmountIn: 1_050n,
    feeAmount: 0n,
    feeToken: tokenIn,
    candidateCount: 1n,
    failedCandidateCount: 0n,
    reason: zeroBytes32,
  };
}

describe('RouteFi submit policy', () => {
  it('adds 1000 bps only when a route contains formal FST_SWAP venue', () => {
    expect(routeHasFstSwapVenue(route('FST_SWAP'))).toBe(true);
    expect(resolveRouteFiSubmitSlippageBps(route('FST_SWAP'), 100)).toBe(1_100);
    expect(resolveRouteFiSubmitSlippageBps(route('PANCAKE_V2'), 100)).toBe(100);
  });

  it('does not use token symbols or UNIV aliases to trigger submit haircut', () => {
    expect(routeHasFstSwapVenue(route('FIST'))).toBe(false);
    expect(routeHasFstSwapVenue(route('UNIV2'))).toBe(false);
  });

  it('recomputes exact-input minOut from amountOut with additive slippage', () => {
    const params: QuoteParams = { tokenIn, tokenOut, amountIn: 1_000n, amountOut: 0n, feeMode: FeeMode.FROM_INPUT };
    expect(resolveRouteFiSubmissionBounds({ params, quote: quote(route('FST_SWAP')), baseSlippageBps: 100 })).toEqual({
      amountOutMin: 890n,
      maxAmountIn: 1_050n,
      requiredInput: 1_000n,
    });
  });

  it('keeps exact-output maxAmountIn unchanged even when the route contains FST_SWAP', () => {
    const params: QuoteParams = { tokenIn, tokenOut, amountIn: 0n, amountOut: 1_000n, feeMode: FeeMode.FROM_OUTPUT };
    expect(resolveRouteFiSubmissionBounds({ params, quote: quote(route('FST_SWAP')), baseSlippageBps: 100 })).toEqual({
      amountOutMin: 990n,
      maxAmountIn: 1_050n,
      requiredInput: 1_050n,
    });
  });

  it('uses the original requested output as a hard minOut for compensated Exact Input', () => {
    const params: QuoteParams = { tokenIn, tokenOut, amountIn: 1_050n, amountOut: 0n, feeMode: FeeMode.FROM_INPUT };
    expect(resolveRouteFiSubmissionBounds({
      params,
      quote: quote(route('FST_SWAP')),
      baseSlippageBps: 3_800,
      exactOutputCompatibility: {
        mode: 'tax-compensated-exact-input',
        requestedAmountOut: 970n,
        grossAmountOut: 1_000n,
        taxBps: 300,
        marketSlippageBps: 100,
      },
    })).toEqual({
      amountOutMin: 970n,
      maxAmountIn: 1_050n,
      requiredInput: 1_050n,
    });
  });

  it('rejects a compensated snapshot whose gross amount does not match its tax evidence', () => {
    const params: QuoteParams = { tokenIn, tokenOut, amountIn: 1_050n, amountOut: 0n, feeMode: FeeMode.FROM_INPUT };
    expect(() => resolveRouteFiSubmissionBounds({
      params,
      quote: quote(route('PANCAKE_V2')),
      exactOutputCompatibility: {
        mode: 'tax-compensated-exact-input',
        requestedAmountOut: 970n,
        grossAmountOut: 999n,
        taxBps: 300,
        marketSlippageBps: 100,
      },
    })).toThrow('ROUTEFI_EXACT_OUTPUT_COMPATIBILITY_INVALID');
  });

  it('recomputes non-FST exact-input minOut locally instead of trusting the contract field', () => {
    const params: QuoteParams = { tokenIn, tokenOut, amountIn: 1_000n, amountOut: 0n, feeMode: FeeMode.FROM_INPUT };
    const result = quote(route('PANCAKE_V2'));
    result.amountOutMin = 900n;
    expect(resolveRouteFiSubmissionBounds({ params, quote: result, baseSlippageBps: 100 })).toEqual({
      amountOutMin: 990n,
      maxAmountIn: 1_050n,
      requiredInput: 1_000n,
    });
  });

  it('buffers estimated gas by 120 percent with ceil rounding', () => {
    expect(bufferRouteFiGasLimit(100_001n)).toBe(120_002n);
  });

  it('rejects a submit slippage at or above 10000 bps', () => {
    expect(() => resolveRouteFiSubmitSlippageBps(route('FST_SWAP'), 9_000)).toThrow('ROUTEFI_SUBMIT_SLIPPAGE_TOO_HIGH');
  });

  it('requires explicit base slippage for every RouteFi exact-input route', () => {
    const exactIn: QuoteParams = { tokenIn, tokenOut, amountIn: 1_000n, amountOut: 0n, feeMode: FeeMode.FROM_INPUT };
    const exactOut: QuoteParams = { tokenIn, tokenOut, amountIn: 0n, amountOut: 1_000n, feeMode: FeeMode.FROM_OUTPUT };
    const fstQuote = quote(route('FST_SWAP'));
    expect(() => resolveRouteFiSubmissionBounds({ params: exactIn, quote: fstQuote })).toThrow('ROUTEFI_SUBMIT_SLIPPAGE_REQUIRED');
    expect(() => resolveRouteFiSubmissionBounds({
      params: exactIn,
      quote: quote(route('PANCAKE_V2')),
    })).toThrow('ROUTEFI_SUBMIT_SLIPPAGE_REQUIRED');
    expect(resolveRouteFiSubmissionBounds({ params: exactOut, quote: fstQuote }).maxAmountIn).toBe(1_050n);
  });
});
