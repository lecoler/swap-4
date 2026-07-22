import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { SelectableNetwork } from '../../src/config/networks';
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
    expectedBlockTimeMs: 450,
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
  },
  {
    id: 8453,
    key: 'base',
    name: 'Base',
    geckoNetwork: 'base',
    feeConfigVersion: '1',
    expectedBlockTimeMs: 2_000,
    nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
  },
];

describe('NetworkDialog', () => {
  it('uses the shared network selector with selectable EVM and Solana networks', () => {
    const onSelect = vi.fn();
    render(<NetworkDialog open chains={chains} chainId={56} onClose={vi.fn()} onSelect={onSelect} />);

    const [bscNetwork, baseNetwork] = getSelectableNetworks().filter((network) => network.networkKind === 'evm');
    expect(screen.getByRole('dialog', { name: /Select network|选择网络/ })).toBeTruthy();
    expect(screen.getByText('当前网络')).toBeTruthy();
    const bscButton = screen.getByRole('button', { name: /BSC/ });
    expect(bscButton.querySelector('img')?.getAttribute('src')).toBe(bscNetwork.iconSrc);
    expect(screen.getByRole('button', { name: /Solana/ })).toBeTruthy();
    const baseButton = screen.getByRole('button', { name: /Base/ });
    expect(baseButton.querySelector('img')?.getAttribute('src')).toBe(baseNetwork.iconSrc);

    fireEvent.click(bscButton);

    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ networkKind: 'evm', chainId: 56 }));

    fireEvent.click(baseButton);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ networkKind: 'evm', chainId: 8453 }));
  });

  it('emits Solana for app-level network switching', () => {
    const onSelect = vi.fn<(network: SelectableNetwork) => void>();
    render(<NetworkDialog open chains={chains} chainId={56} onClose={vi.fn()} onSelect={onSelect} />);

    fireEvent.click(screen.getByRole('button', { name: /Solana/ }));

    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ networkKind: 'solana', key: 'solana' }));
  });
});
