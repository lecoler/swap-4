import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { WalletDialogView } from '../../src/shared/components/WalletDialogView';
import { WalletDetailsDialogView } from '../../src/shared/components/WalletDetailsDialogView';
import { SwapPanelView } from '../../src/shared/components/swap';
import { Button } from '../../src/shared/components/Button';

describe('shared shell and swap UI views', () => {
  it('renders wallet options through a chain-neutral view model', () => {
    const onSelect = vi.fn();
    render(
      <WalletDialogView
        open
        options={[{ id: 'solana', label: 'Phantom', iconSrc: '/assets/chains/sol.svg', detected: true, description: 'Browser wallet' }]}
        onClose={vi.fn()}
        onSelect={onSelect}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Phantom/ }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'solana' }));
  });

  it('renders wallet details without EVM-only hash assumptions', () => {
    render(
      <WalletDetailsDialogView
        open
        wallet={{
          walletLabel: 'Phantom',
          address: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgZGH',
          compactAddress: '7xKX...gZGH',
          networkLabel: 'Solana',
        }}
        onClose={vi.fn()}
        onDisconnect={vi.fn()}
      />,
    );

    expect(screen.getByText('Phantom')).toBeTruthy();
    expect(screen.getByText('7xKX...gZGH')).toBeTruthy();
    expect(screen.getByText('Solana')).toBeTruthy();
  });

  it('renders a shared swap panel from neutral token view models', () => {
    const onToggleRanking = vi.fn();
    render(
      <SwapPanelView
        title="Swap tokens"
        pay={{
          label: 'Pay',
          name: 'pay',
          amount: '1',
          token: { id: 'sol', symbol: 'SOL' },
          onAmount: vi.fn(),
          onToken: vi.fn(),
        }}
        receive={{
          label: 'Receive',
          name: 'receive',
          amount: '100',
          token: { id: 'usdt', symbol: 'USDT' },
          onAmount: vi.fn(),
          onToken: vi.fn(),
        }}
        submitAction={(
          <Button className="swap-cta swap-cta-warning" variant="primary" size="lg" block ariaLabel="Swap">
            Swap
          </Button>
        )}
        rankingVisible
        onToggleRanking={onToggleRanking}
        onSwitchTokens={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Swap tokens' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /SOL/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'USDT' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Swap' }).className).toContain('swap-cta-warning');
    const rankingButton = screen.getByRole('button', { name: /Hide token rankings|隐藏代币榜单/ });
    expect(rankingButton.getAttribute('aria-pressed')).toBe('true');
    expect(rankingButton.querySelector('.swap-tool-icon-ranking')).toBeTruthy();
    fireEvent.click(rankingButton);
    expect(onToggleRanking).toHaveBeenCalledOnce();
  });

  it('marks the submit error banner for long calldata containment', () => {
    const calldata = `Execution reverted: 0x${'ab'.repeat(256)}`;
    render(
      <SwapPanelView
        title="Swap tokens"
        pay={{
          label: 'Pay',
          name: 'pay',
          amount: '1',
          token: { id: 'eth', symbol: 'ETH' },
          onAmount: vi.fn(),
          onToken: vi.fn(),
        }}
        receive={{
          label: 'Receive',
          name: 'receive',
          amount: '',
          token: { id: 'usdc', symbol: 'USDC' },
          onAmount: vi.fn(),
          onToken: vi.fn(),
        }}
        submitAction={<button type="button">Swap</button>}
        error={calldata}
        onSwitchTokens={vi.fn()}
      />,
    );

    const banner = screen.getByRole('alert');
    expect(banner.classList.contains('swap-submit-error')).toBe(true);
    expect(banner.textContent).toBe(calldata);
  });
});
