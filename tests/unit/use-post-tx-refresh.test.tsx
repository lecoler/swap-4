import { fireEvent, render, waitFor } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { usePostTxRefresh } from '../../src/ecosystems/evm/features/swap/page/use-post-tx-refresh';
import { globalRefreshScheduler } from '../../src/shared/scheduler/global-refresh-scheduler';

vi.mock('../../src/ecosystems/evm/domains/wallet/transactions', () => ({
  waitForSubmittedTxReceipt: vi.fn(async () => ({ status: 'success' })),
}));

vi.mock('../../src/ecosystems/evm/features/swap/page/post-tx-refresh-runtime', () => ({
  buildPostTxRefreshSnapshot: vi.fn(({ wallet, tokenIn, tokenOut }) => ({ wallet, tokenIn, tokenOut })),
  executePostTxRefresh: vi.fn(async () => undefined),
}));

const wallet = {
  account: '0x1111111111111111111111111111111111111111',
  chainId: 56,
} as unknown as WalletState;

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};

function Harness(props: { onForceBalanceRefresh: (account: `0x${string}`, tokens: Token[]) => void }) {
  const { triggerPostTxRefresh } = usePostTxRefresh({
    chainId: 56,
    walletAccount: wallet.account,
    tokenIn: bnb,
    tokenOut: usdt,
    selectionPoolKinds: {},
    onBalances: vi.fn(),
    onPrices: vi.fn(),
    onFallbackBalanceRefresh: vi.fn(),
    onForceBalanceRefresh: props.onForceBalanceRefresh,
  });

  return (
    <button
      type="button"
      onClick={() => triggerPostTxRefresh(wallet, `0x${'3'.repeat(64)}` as `0x${string}`)}
    >
      refresh
    </button>
  );
}

describe('usePostTxRefresh', () => {
  afterEach(() => globalRefreshScheduler.clearTasks());

  it('forces the submitted pair balance cache refresh after a successful receipt', async () => {
    const onForceBalanceRefresh = vi.fn();
    render(<Harness onForceBalanceRefresh={onForceBalanceRefresh} />);

    fireEvent.click(document.querySelector('button') as HTMLButtonElement);

    await waitFor(() => expect(onForceBalanceRefresh).toHaveBeenCalledWith(wallet.account, [bnb, usdt]));
  });
});
