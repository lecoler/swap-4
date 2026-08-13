import { render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { WalletDialogView } from '../../src/shared/components/WalletDialogView';

describe('WalletDialogView', () => {
  it('uses the outlined theme action for network reselection', () => {
    render(
      <WalletDialogView
        open
        options={[]}
        onClose={vi.fn()}
        onReselectNetwork={vi.fn()}
        onSelect={vi.fn()}
      />,
    );

    const action = screen.getByRole('button', { name: /Reselect network|重新选择网络/ });
    expect(action.classList.contains('network-reselect-action')).toBe(true);
  });

  it('disables repeated wallet selection and exposes connection failures', () => {
    const onSelect = vi.fn();
    render(
      <WalletDialogView
        open
        options={[{
          id: 'metamask',
          label: 'MetaMask',
          iconSrc: '/metamask.svg',
          detected: true,
          description: 'Injected',
        }]}
        pendingOptionId="metamask"
        error="connection failed"
        onClose={vi.fn()}
        onSelect={onSelect}
      />,
    );

    expect((screen.getByRole('button', { name: /MetaMask/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toContain('connection failed');
    expect(screen.getByText(/Connecting|正在连接/)).toBeTruthy();
  });
});
