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
});
