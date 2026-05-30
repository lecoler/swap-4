import { describe, expect, it } from 'vitest';
import type { FinalQuote } from '../routefi/types';
import { submitFinalQuote } from '../wallet/transactions';
import type { Eip1193Provider, WalletState } from '../wallet/wallet-types';

describe('wallet transactions', () => {
  it('waits for approval before submitting swap', async () => {
    const order: string[] = [];
    const provider: Eip1193Provider = {
      request: async <T = unknown>({ method }: { method: string }) => {
        if (method === 'eth_chainId') return '0x38' as T;
        if (method === 'eth_sendTransaction') {
          order.push('send');
          return `0x${'a'.repeat(64)}` as T;
        }
        return null as T;
      },
    };
    const wallet: WalletState = {
      provider,
      walletId: 'metamask',
      account: '0x1111111111111111111111111111111111111111',
      chainId: 56,
    };
    const quote: FinalQuote = {
      finalQuoteId: 'fq',
      needApprove: true,
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };

    await submitFinalQuote(wallet, quote, async () => {
      order.push('wait');
    });

    expect(order).toEqual(['send', 'wait', 'send']);
  });
});
