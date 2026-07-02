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
  it('uses the shared network selector but only exposes selectable EVM networks', () => {
    const onSelect = vi.fn();
    render(<NetworkDialog open chains={chains} chainId={56} onClose={vi.fn()} onSelect={onSelect} />);

    const [bscNetwork] = getSelectableNetworks().filter((network) => network.networkKind === 'evm');
    expect(screen.getByRole('dialog', { name: /Select network|选择网络/ })).toBeTruthy();
    expect(screen.getByText('当前网络')).toBeTruthy();
    const bscButton = screen.getByRole('button', { name: /BSC/ });
    expect(bscButton.querySelector('img')?.getAttribute('src')).toBe(bscNetwork.iconSrc);
    expect(screen.queryByRole('button', { name: /Solana/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /BASE/ })).toBeNull();

    fireEvent.click(bscButton);

    expect(onSelect).toHaveBeenCalledWith(56);
  });
});
