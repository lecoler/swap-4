import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { AppChain } from '../config/chains';
import { APP_ROUTES } from '../app/routes';
import { AppHeader } from '../layout/AppHeader';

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
];

describe('AppHeader', () => {
  it('renders a language dropdown and changes locale', () => {
    const onLocaleChange = vi.fn();
    render(
      <AppHeader
        activeRoute={APP_ROUTES[0]}
        chains={chains}
        chainId={56}
        wallets={[]}
        themeMode="system"
        locale="zh-CN"
        onOpenNetwork={vi.fn()}
        onConnect={vi.fn()}
        onThemeChange={vi.fn()}
        onLocaleChange={onLocaleChange}
      />,
    );

    fireEvent.change(screen.getByLabelText('语言'), { target: { value: 'zh-TW' } });

    expect(onLocaleChange).toHaveBeenCalledWith('zh-TW');
  });

  it('uses icon chevrons instead of text chevrons', () => {
    render(
      <AppHeader
        activeRoute={APP_ROUTES[0]}
        chains={chains}
        chainId={56}
        wallets={[]}
        themeMode="system"
        locale="zh-CN"
        onOpenNetwork={vi.fn()}
        onConnect={vi.fn()}
        onThemeChange={vi.fn()}
        onLocaleChange={vi.fn()}
      />,
    );

    expect(document.querySelectorAll('.chevron-icon').length).toBeGreaterThan(0);
    expect(screen.queryByText('⌄')).toBeNull();
  });
});
