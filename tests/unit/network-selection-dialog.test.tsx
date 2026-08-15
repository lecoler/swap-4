import { fireEvent, render, screen } from '@testing-library/preact';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { SelectableNetwork } from '../../src/config/networks';
import { NetworkSelectionDialog } from '../../src/shared/components/NetworkSelectionDialog';

const networks: SelectableNetwork[] = [
  { networkKind: 'evm', key: 'bsc', name: 'BSC', chainId: 56, iconSrc: '/assets/shared/bnb.png' },
  { networkKind: 'solana', key: 'solana', name: 'Solana', iconSrc: '/assets/chains/sol.svg' },
];

const componentCss = readFileSync(resolve(process.cwd(), 'src/styles/components.css'), 'utf8');

describe('NetworkSelectionDialog', () => {
  it('keeps long mobile network lists in a dedicated touch scroll container', () => {
    expect(componentCss).toMatch(
      /\.network-kind-dialog\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/s,
    );
    expect(componentCss).toMatch(
      /\.network-selection-body\s*\{[^}]*-webkit-overflow-scrolling:\s*touch;[^}]*flex:\s*1 1 auto;[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto;/s,
    );
  });

  it('renders global network options and calls onSelect', () => {
    const onSelect = vi.fn();
    render(<NetworkSelectionDialog open networks={networks} onClose={vi.fn()} onSelect={onSelect} />);

    fireEvent.click(screen.getByRole('button', { name: /BSC/ }));

    expect(screen.getByRole('dialog', { name: /Select network|选择网络/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Solana/ })).toBeTruthy();
    expect(document.querySelector('.network-selection-list .chevron-icon')).toBeNull();
    expect(onSelect).toHaveBeenCalledWith(networks[0]);
  });

  it('supports selected state and close action for wrappers', () => {
    const onClose = vi.fn();
    render(
      <NetworkSelectionDialog
        open
        networks={networks}
        selectedKey="bsc"
        selectedLabel="Current network"
        onClose={onClose}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByText('Current network')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Close|关闭/ }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('prepends the unsupported current wallet network with a warning icon', () => {
    render(
      <NetworkSelectionDialog
        open
        networks={networks}
        unsupportedCurrentNetwork={{ chainId: 1, name: 'Ethereum' }}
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
    expect(items[0]?.querySelector('.network-warning-icon [data-shape="triangle"]')).toBeTruthy();
    const status = items[0]?.querySelector('.unsupported-network-status');
    expect(Array.from(status?.children ?? []).map((item) => item.textContent)).toEqual([
      '当前网络',
      '暂不支持',
    ]);
    expect(items[0]?.querySelector('.network-kind-copy')?.textContent).not.toContain('暂不支持');
  });

  it('preloads a network on pointer or keyboard intent before selection', () => {
    const onPreload = vi.fn();
    render(
      <NetworkSelectionDialog
        open
        networks={networks}
        onClose={vi.fn()}
        onPreload={onPreload}
        onSelect={vi.fn()}
      />,
    );
    const bscButton = screen.getByRole('button', { name: /BSC/ });

    fireEvent.pointerEnter(bscButton);
    fireEvent.focus(bscButton);
    fireEvent.pointerDown(bscButton);

    expect(onPreload).toHaveBeenCalledTimes(3);
    expect(onPreload).toHaveBeenNthCalledWith(1, networks[0]);
  });

  it('loads stable network icons while a disabled startup probe is in progress', () => {
    render(
      <NetworkSelectionDialog
        open
        networks={networks}
        disabled
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: /Select network|选择网络/ });
    const icons = [...dialog.querySelectorAll<HTMLImageElement>('img.network-kind-icon')];
    expect(icons).toHaveLength(networks.length);
    expect(icons.map((icon) => icon.getAttribute('src'))).toEqual(networks.map((network) => network.iconSrc));
    for (const icon of icons) {
      expect(icon.getAttribute('width')).toBe('32');
      expect(icon.getAttribute('height')).toBe('32');
      expect(icon.getAttribute('decoding')).toBe('async');
      expect(icon.getAttribute('loading')).toBe('eager');
    }
  });

  it('keeps shared dialog keyboard and backdrop close behavior', () => {
    const onClose = vi.fn();
    render(<NetworkSelectionDialog open networks={networks} onClose={onClose} onSelect={vi.fn()} />);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('dialog', { name: /Select network|选择网络/ }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
