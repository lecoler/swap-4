import { decodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { WETH9_ABI, buildNativeWrapFinalQuote } from '../../src/ecosystems/evm/domains/quotes/native-wrap/native-wrap-final-quote';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const account = '0x1111111111111111111111111111111111111111' as const;
const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
const wbnb: Token = { chainId: 56, address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', symbol: 'WBNB', decimals: 18 };

describe('buildNativeWrapFinalQuote', () => {
  it('builds WBNB deposit transaction for BNB wrap', async () => {
    const finalQuote = await buildNativeWrapFinalQuote({
      chainId: 56,
      inputToken: bnb,
      outputToken: wbnb,
      inputAmount: '1000000000000000000',
      account,
      now: () => 1_000,
    });

    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.approveTx).toBeUndefined();
    expect(finalQuote.swapTx.to.toLowerCase()).toBe(wbnb.address.toLowerCase());
    expect(finalQuote.swapTx.value).toBe('1000000000000000000');
    expect(decodeFunctionData({ abi: WETH9_ABI, data: finalQuote.swapTx.data }).functionName).toBe('deposit');
  });

  it('builds WBNB withdraw transaction for unwrap', async () => {
    const finalQuote = await buildNativeWrapFinalQuote({
      chainId: 56,
      inputToken: wbnb,
      outputToken: bnb,
      inputAmount: '2500000000000000000',
      account,
      now: () => 1_000,
    });

    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.swapTx.value).toBe('0');
    const decoded = decodeFunctionData({ abi: WETH9_ABI, data: finalQuote.swapTx.data });
    expect(decoded.functionName).toBe('withdraw');
    expect(decoded.args?.[0]).toBe(2500000000000000000n);
  });
});
