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
});
