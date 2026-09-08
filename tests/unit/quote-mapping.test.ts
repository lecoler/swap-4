import { describe, expect, it } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { buildFinalQuoteRequest, buildPreviewRequest } from '../../src/ecosystems/evm/features/swap/quote/quote-mapping';

const usdc: Token = {
  chainId: 1,
  address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 6,
};

const eth: Token = {
  chainId: 1,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'ETH',
  name: 'Ether',
  decimals: 18,
};

describe('quote mapping', () => {
  it('builds exact input preview request', () => {
    const request = buildPreviewRequest({
      chainId: 1,
      tokenIn: usdc,
      tokenOut: eth,
      payAmount: '10',
      receiveAmount: '',
      quoteSide: 'EXACT_INPUT',
      slippageBps: 50,
      feeMode: 'FROM_INPUT',
      feeConfigVersion: '7',
    });

    expect(request.amountIn).toBe('10000000');
    expect(request.amountOut).toBeUndefined();
  });

  it('builds exact output preview request', () => {
    const request = buildPreviewRequest({
      chainId: 1,
      tokenIn: usdc,
      tokenOut: eth,
      payAmount: '',
      receiveAmount: '0.1',
      quoteSide: 'EXACT_OUTPUT',
      slippageBps: 50,
      feeMode: 'FROM_INPUT',
      feeConfigVersion: '7',
    });

    expect(request.amountOut).toBe('100000000000000000');
    expect(request.amountIn).toBeUndefined();
  });

  it('maps exact output final quote to max input and requested output', () => {
    const previewRequest = buildPreviewRequest({
      chainId: 1,
      tokenIn: usdc,
      tokenOut: eth,
      payAmount: '',
      receiveAmount: '0.1',
      quoteSide: 'EXACT_OUTPUT',
      slippageBps: 50,
      feeMode: 'FROM_INPUT',
      feeConfigVersion: '7',
    });

    const finalRequest = buildFinalQuoteRequest(
      previewRequest,
      {
        previewQuoteId: 'pq_1',
        routeSnapshotKey: 'rs_1',
        quoteSide: 'EXACT_OUTPUT',
        maxAmountIn: '205000000',
        requestedAmountOut: '100000000000000000',
      },
      '0x1111111111111111111111111111111111111111',
    );

    expect(finalRequest.amountIn).toBe('205000000');
    expect(finalRequest.amountOut).toBeUndefined();
    expect(finalRequest.amountOutMin).toBe('100000000000000000');
    expect(finalRequest.user).toBe('0x1111111111111111111111111111111111111111');
    expect(finalRequest.recipient).toBe('0x1111111111111111111111111111111111111111');
    expect(finalRequest.feeConfigVersion).toBe('7');
    expect(finalRequest.nonce).toMatch(/^\d+$/);
    expect(Number(finalRequest.deadline)).toBeGreaterThan(Math.floor(Date.now() / 1000));
  });
});
