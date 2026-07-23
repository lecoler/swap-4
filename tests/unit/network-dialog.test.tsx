import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { SelectableNetwork } from '../../src/config/networks';
import type { AppChain } from '../../src/ecosystems/evm/config/chains';
import { NetworkDialog } from '../../src/ecosystems/evm/components/NetworkDialog';
import { getSelectableNetworks } from '../../src/config/networks';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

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

  it('places the supported wallet network first and marks it as current', () => {
    const walletNetwork: Pick<WalletState, 'chainId' | 'provider'> = {
      chainId: 8453,
      provider: { request: async <T = unknown>() => '0x2105' as T },
    };

    render(
      <NetworkDialog
        open
        chains={chains}
        chainId={56}
        walletNetwork={walletNetwork}
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />,
    );

    const items = document.querySelectorAll<HTMLButtonElement>('.network-selection-item');
    expect(items[0]?.textContent).toContain('Base');
    expect(items[0]?.textContent).toContain('当前网络');
  });

  it('places an unsupported wallet network first with its reported name and chain id', () => {
    const provider = {
      chainName: 'Ethereum',
      request: async <T = unknown>() => '0x1' as T,
    };

    render(
      <NetworkDialog
        open
        chains={chains}
        chainId={56}
        walletNetwork={{ chainId: 1, provider }}
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />,
    );

    const items = document.querySelectorAll<HTMLButtonElement>('.network-selection-item');
    expect(items[0]?.disabled).toBe(true);
    expect(items[0]?.textContent).toContain('Ethereum');
    expect(items[0]?.textContent).toContain('Chain ID 1');
    expect(items[0]?.textContent).toContain('当前网络');
    expect(items[0]?.textContent).toContain('暂不支持');
    expect(items[0]?.querySelector('.network-warning-icon')).toBeTruthy();
  });
});
