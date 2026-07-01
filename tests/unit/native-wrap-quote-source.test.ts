import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { NativeWrapQuoteSource } from '../../src/ecosystems/evm/domains/quotes/native-wrap/native-wrap-quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
const wbnb: Token = { chainId: 56, address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', symbol: 'WBNB', decimals: 18 };
const usdt: Token = { chainId: 56, address: '0x55d398326f99059ff775485246999027b3197955', symbol: 'USDT', decimals: 18 };

describe('NativeWrapQuoteSource', () => {
  it('quotes BNB to WBNB as 1:1 exact input without RouteFi', async () => {
    const source = new NativeWrapQuoteSource();
    const result = await source.quote(
      { chainId: 56, inputToken: bnb, outputToken: wbnb, payAmount: '1.5', receiveAmount: '', quoteSide: 'exactIn', slippageBps: 100, feeMode: 'FROM_INPUT' },
      { requestKey: 'wrap-1' },
    );

    expect(result.sourceId).toBe('native-wrap');
    expect(result.inputAmount).toBe('1500000000000000000');
    expect(result.outputAmount).toBe('1500000000000000000');
    expect(result.preview?.expectedAmountOut).toBe('1500000000000000000');
    expect(result.preview?.amountOutMin).toBe('1500000000000000000');
    expect(result.preview?.route?.protocols).toBeUndefined();
    expect(result.routeLabel).toBe('Wrap BNB');
  });

  it('quotes WBNB to BNB as 1:1 exact output', async () => {
    const source = new NativeWrapQuoteSource();
    const result = await source.quote(
      { chainId: 56, inputToken: wbnb, outputToken: bnb, payAmount: '', receiveAmount: '2', quoteSide: 'exactOut', slippageBps: 100, feeMode: 'FROM_OUTPUT' },
      { requestKey: 'unwrap-1' },
    );

    expect(result.inputAmount).toBe('2000000000000000000');
    expect(result.outputAmount).toBe('2000000000000000000');
    expect(result.preview?.maxAmountIn).toBe('2000000000000000000');
    expect(result.routeLabel).toBe('Unwrap WBNB');
  });

  it('does not support unrelated pairs', () => {
    const source = new NativeWrapQuoteSource();
    expect(source.supports({ chainId: 56, inputToken: bnb, outputToken: usdt, payAmount: '1', receiveAmount: '', quoteSide: 'exactIn', slippageBps: 100, feeMode: 'FROM_INPUT' })).toBe(false);
  });
});
