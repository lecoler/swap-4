import { fireEvent, render } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { TokenAmountField } from '../../src/shared/components/swap';

describe('TokenAmountField', () => {
  it('uses the shared token select button classes and markup', () => {
    const onToken = vi.fn();
    const { container, getByRole } = render(
      <TokenAmountField
        label="Pay"
        name="pay"
        amount=""
        balance="1"
        token={{
          id: 'usdt',
          symbol: 'USDT',
          avatar: <span class="token-avatar sm" />,
        }}
        onAmount={vi.fn()}
        onToken={onToken}
      />,
    );

    const button = getByRole('button', { name: 'USDT' });
    expect(button.className).toBe('token-button');
    expect(container.querySelector('.token-button-symbol')?.textContent).toBe('USDT');

    fireEvent.click(button);
    expect(onToken).toHaveBeenCalled();
  });

  it('uses the global inline loading component for quote refresh state', () => {
    const { container } = render(
      <TokenAmountField
        label="Receive"
        name="receive"
        amount="1"
        balance="1"
        refreshing
        onAmount={vi.fn()}
        onToken={vi.fn()}
      />,
    );

    expect(container.querySelector('.amount-refresh-loading .loading-inline')?.getAttribute('aria-label')).toBe('报价确认中');
    expect(container.querySelector('.amount-label-line .input-spinner')).toBeNull();
  });
});
