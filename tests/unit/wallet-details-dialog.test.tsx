import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { WalletDetailsDialog } from '../../src/ecosystems/evm/components/WalletDetailsDialog';

const wallet: WalletState = {
  walletId: 'metamask',
  account: '0x1111111111111111111111111111111111111111',
  chainId: 56,
  provider: {
    request: async <T = unknown>() => '0x1' as T,
  },
};

describe('WalletDetailsDialog', () => {
  it('shows wallet details and disconnects', () => {
    const onDisconnect = vi.fn();
    render(<WalletDetailsDialog open wallet={wallet} onClose={vi.fn()} onDisconnect={onDisconnect} />);

    expect(screen.getByText('钱包详情')).toBeTruthy();
    expect(screen.getByText('0x1111...1111')).toBeTruthy();
    expect(screen.getByRole('button', { name: '复制合约地址' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '断开钱包' }));

    expect(onDisconnect).toHaveBeenCalledOnce();
  });
});
