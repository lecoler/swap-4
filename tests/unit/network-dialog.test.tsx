import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { AppChain } from '../../src/ecosystems/evm/config/chains';
import { NetworkDialog } from '../../src/ecosystems/evm/components/NetworkDialog';
import { getSelectableNetworks } from '../../src/config/networks';

const chains: AppChain[] = [
  {
    id: 56,
    key: 'bsc',
    name: 'BSC',
    geckoNetwork: 'bsc',
    feeConfigVersion: '7',
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
  },
  {
    id: 8453,
    key: 'base',
    name: 'BASE',
    geckoNetwork: 'base',
    feeConfigVersion: '1',
    nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
  },
];

describe('NetworkDialog', () => {
  it('temporarily exposes only BSC and hides other configured chains', () => {
    const onSelect = vi.fn();
    render(<NetworkDialog open chains={chains} chainId={56} onClose={vi.fn()} onSelect={onSelect} />);

    const [bscNetwork] = getSelectableNetworks().filter((network) => network.networkKind === 'evm');
    expect(screen.getByText('当前网络')).toBeTruthy();
    expect(screen.queryByText('当前网络会用于报价、余额读取和交易提交。')).toBeNull();
    const bscButton = screen.getByRole('button', { name: /BSC/ });
    expect(bscButton.querySelector('img')?.getAttribute('src')).toBe(bscNetwork.iconSrc);
    expect(screen.queryByRole('button', { name: /BASE/ })).toBeNull();

    fireEvent.click(bscButton);

    expect(onSelect).toHaveBeenCalledWith(56);
  });
});
