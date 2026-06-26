import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { AppChain } from '../../src/config/chains';
import { NetworkDialog } from '../../src/components/NetworkDialog';

const chains: AppChain[] = [
  {
    id: 56,
    key: 'bsc',
    name: 'BSC',
    geckoNetwork: 'bsc',
    feeConfigVersion: '7',
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    rpcUrls: ['https://bsc.example'],
  },
  {
    id: 8453,
    key: 'base',
    name: 'BASE',
    geckoNetwork: 'base',
    feeConfigVersion: '1',
    nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://base.example'],
  },
];

describe('NetworkDialog', () => {
  it('temporarily exposes only BSC and hides other configured chains', () => {
    const onSelect = vi.fn();
    render(<NetworkDialog open chains={chains} chainId={56} onClose={vi.fn()} onSelect={onSelect} />);

    expect(screen.getByText('当前网络')).toBeTruthy();
    expect(screen.queryByText('当前网络会用于报价、余额读取和交易提交。')).toBeNull();
    expect(screen.getByRole('button', { name: /BSC/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /BASE/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /BSC/ }));

    expect(onSelect).toHaveBeenCalledWith(56);
  });
});
