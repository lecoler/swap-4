import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { AppChain } from '../config/chains';
import { NetworkDialog } from '../components/NetworkDialog';

const chains: AppChain[] = [
  {
    id: 56,
    key: 'bsc',
    name: 'BNB Chain',
    geckoNetwork: 'bsc',
    feeConfigVersion: '7',
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    rpcUrls: ['https://bsc.example'],
  },
  {
    id: 8453,
    key: 'base',
    name: 'Base',
    geckoNetwork: 'base',
    feeConfigVersion: '1',
    nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://base.example'],
  },
];

describe('NetworkDialog', () => {
  it('renders the current chain and handles selection', () => {
    const onSelect = vi.fn();
    render(<NetworkDialog open chains={chains} chainId={56} onClose={vi.fn()} onSelect={onSelect} />);

    expect(screen.getByText('当前网络')).toBeTruthy();
    expect(screen.queryByText('当前网络会用于报价、余额读取和交易提交。')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Base/ }));

    expect(onSelect).toHaveBeenCalledWith(8453);
  });
});
