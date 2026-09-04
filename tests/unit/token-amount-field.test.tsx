import { fireEvent, render, waitFor } from '@testing-library/preact';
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

  it('places the connected wallet logo action before the balance icon and value', () => {
    const onAddToken = vi.fn();
    const { container, getByRole } = render(
      <TokenAmountField
        label="Receive"
        name="receive"
        amount=""
        balance="12.5"
        token={{ id: 'usdt', symbol: 'USDT' }}
        balanceAction={{
          iconSrc: '/assets/wallets/tokenpocket.png',
          label: '将 USDT 添加到 TokenPocket',
          onClick: onAddToken,
        }}
        onAmount={vi.fn()}
        onToken={vi.fn()}
      />,
    );

    const action = getByRole('button', { name: '将 USDT 添加到 TokenPocket' });
    const tools = container.querySelector('.amount-balance-tools')!;
    expect(tools.firstElementChild).toBe(action);
    expect(action.querySelector('img')?.getAttribute('src')).toBe('/assets/wallets/tokenpocket.png');
    expect(action.nextElementSibling?.classList.contains('amount-balance')).toBe(true);
    expect(action.nextElementSibling?.querySelector('.balance-icon')).toBeTruthy();
    expect(action.nextElementSibling?.querySelector('.amount-balance-value')?.textContent).toBe('12.5');

    fireEvent.click(action);
    expect(onAddToken).toHaveBeenCalledOnce();
  });

  it('draws the connected-wallet busy ring with a real fixed-size element', () => {
    const { container, getByRole } = render(
      <TokenAmountField
        label="Receive"
        name="receive"
        amount=""
        balance="12.5"
        balanceAction={{
          iconSrc: '/assets/wallets/tokenpocket.png',
          label: '正在将 USDT 添加到 TokenPocket',
          busy: true,
          onClick: vi.fn(),
        }}
        onAmount={vi.fn()}
        onToken={vi.fn()}
      />,
    );

    const action = getByRole('button', { name: '正在将 USDT 添加到 TokenPocket' });
    expect((action as HTMLButtonElement).disabled).toBe(true);
    expect(action.getAttribute('aria-busy')).toBe('true');
    expect(action.querySelector('img')).toBeTruthy();
    expect(container.querySelector('.amount-wallet-action-spinner')).toBeTruthy();
  });

  it('renders a field hint and ignores readonly amount input events', () => {
    const onAmount = vi.fn();
    const { container, getByText } = render(
      <TokenAmountField
        label="Pay"
        name="pay"
        amount="1"
        balance="1"
        hint="Full balance action"
        readonly
        onAmount={onAmount}
        onToken={vi.fn()}
      />,
    );

    fireEvent.input(container.querySelector('input[name="pay"]')!, { target: { value: '2' } });

    expect(getByText('Full balance action')).toBeTruthy();
    expect(onAmount).not.toHaveBeenCalled();
  });

  it('normalizes valid decimal drafts before publishing an amount change', () => {
    const onAmount = vi.fn();
    const { getByRole } = render(
      <TokenAmountField
        label="Pay"
        name="pay"
        amount=""
        balance="1"
        token={{ id: 'usdt', symbol: 'USDT', decimals: 6 }}
        onAmount={onAmount}
        onToken={vi.fn()}
      />,
    );
    const input = getByRole('textbox', { name: 'Pay' }) as HTMLInputElement;

    fireEvent.input(input, { target: { value: '00012.123456' } });

    expect(input.value).toBe('12.123456');
    expect(onAmount).toHaveBeenCalledOnce();
    expect(onAmount).toHaveBeenCalledWith('12.123456');
  });

  it('accepts tiny high-precision amounts when the fractional part has at most 9 significant digits', () => {
    const onAmount = vi.fn();
    const { getByRole } = render(
      <TokenAmountField
        label="Pay"
        name="pay"
        amount=""
        balance="1"
        token={{ id: 'token', symbol: 'TOKEN', decimals: 18 }}
        onAmount={onAmount}
        onToken={vi.fn()}
      />,
    );

    fireEvent.input(getByRole('textbox', { name: 'Pay' }), {
      target: { value: '0.000000000516388494' },
    });

    expect(onAmount).toHaveBeenCalledWith('0.000000000516388494');
  });

  it('shows integer-only feedback in the footer center and reports an invalid edit', async () => {
    const onAmount = vi.fn();
    const onIssue = vi.fn();
    const { container, getByRole, getByText } = render(
      <TokenAmountField
        label="Pay"
        name="pay"
        amount="1"
        balance="10"
        usdText="$1.00"
        risk={{ level: 'low', label: '风险检测' }}
        token={{ id: 'integer-token', symbol: 'INT', decimals: 0 }}
        onAmount={onAmount}
        onIssue={onIssue}
        onToken={vi.fn()}
      />,
    );
    const input = getByRole('textbox', { name: 'Pay' }) as HTMLInputElement;

    fireEvent.input(input, { target: { value: '1.' } });

    expect(input.value).toBe('1.');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    await waitFor(() => expect(getByText('该代币仅支持整数数量').className).toBe('amount-input-feedback'));
    expect(container.querySelector('.amount-footer .amount-valuation')?.textContent).toBe('$1.00');
    expect(container.querySelector('.amount-footer .risk-indicator')?.textContent).toContain('风险检测');
    expect(onAmount).not.toHaveBeenCalled();
    expect(onIssue).toHaveBeenLastCalledWith(true);
  });

  it('keeps a full-precision quick amount editable until it reaches the manual limit', async () => {
    const onAmount = vi.fn();
    const onIssue = vi.fn();
    const { getByRole, queryByText } = render(
      <TokenAmountField
        label="Pay"
        name="pay"
        amount="0.308641972808641972"
        balance="1.234567891234567890"
        token={{ id: 'bnb', symbol: 'BNB', decimals: 18 }}
        onAmount={onAmount}
        onIssue={onIssue}
        onToken={vi.fn()}
      />,
    );
    const input = getByRole('textbox', { name: 'Pay' }) as HTMLInputElement;
    const invalidDrafts = [
      '0.30864197280864197',
      '0.3086419728086419',
      '0.308641972808641',
      '0.30864197280864',
      '0.3086419728086',
      '0.308641972808',
      '0.30864197280',
      '0.3086419728',
    ];

    for (const draft of invalidDrafts) {
      fireEvent.input(input, { target: { value: draft } });
      await waitFor(() => expect(input.value).toBe(draft));
      expect(onAmount).not.toHaveBeenCalled();
    }
    expect(queryByText('小数部分最多支持 9 个有效数字')).toBeTruthy();

    fireEvent.input(input, { target: { value: '0.308641972' } });

    await waitFor(() => expect(input.value).toBe('0.308641972'));
    expect(onAmount).toHaveBeenCalledOnce();
    expect(onAmount).toHaveBeenCalledWith('0.308641972');
    expect(onIssue).toHaveBeenLastCalledWith(false);
    expect(queryByText('小数部分最多支持 9 个有效数字')).toBeNull();
  });

  it('clears an invalid local draft when the same quick percentage is clicked again', async () => {
    const onIssue = vi.fn();
    const onQuick = vi.fn();
    const amount = '0.308641972808641972';
    const { getByRole } = render(
      <TokenAmountField
        label="Pay"
        name="pay"
        amount={amount}
        balance="1.234567891234567890"
        token={{ id: 'bnb', symbol: 'BNB', decimals: 18 }}
        onAmount={vi.fn()}
        onIssue={onIssue}
        onQuick={onQuick}
        onToken={vi.fn()}
      />,
    );
    const input = getByRole('textbox', { name: 'Pay' }) as HTMLInputElement;

    fireEvent.input(input, { target: { value: '0.30864197280864197' } });
    await waitFor(() => expect(input.value).toBe('0.30864197280864197'));
    fireEvent.click(getByRole('button', { name: '25%' }));

    expect(input.value).toBe(amount);
    expect(onQuick).toHaveBeenCalledWith(25);
    expect(onIssue).toHaveBeenLastCalledWith(false);
  });

  it('distinguishes token precision from the 9-significant-digit product limit', async () => {
    const onIssue = vi.fn();
    const { getByRole, getByText, rerender } = render(
      <TokenAmountField
        label="Pay"
        name="pay"
        amount="1"
        balance="10"
        token={{ id: 'usdt', symbol: 'USDT', decimals: 6 }}
        onAmount={vi.fn()}
        onIssue={onIssue}
        onToken={vi.fn()}
      />,
    );

    fireEvent.input(getByRole('textbox', { name: 'Pay' }), { target: { value: '1.1234567' } });
    await waitFor(() => expect(getByText('最多支持 6 位小数')).toBeTruthy());

    rerender(
      <TokenAmountField
        label="Pay"
        name="pay"
        amount="1"
        balance="10"
        token={{ id: 'token', symbol: 'TOKEN', decimals: 18 }}
        onAmount={vi.fn()}
        onIssue={onIssue}
        onToken={vi.fn()}
      />,
    );
    fireEvent.input(getByRole('textbox', { name: 'Pay' }), { target: { value: '1.1234567890' } });
    await waitFor(() => expect(getByText('小数部分最多支持 9 个有效数字')).toBeTruthy());
  });

  it('rejects invalid decimal drafts and does not publish duplicate normalized values', () => {
    const onAmount = vi.fn();
    const { getByRole } = render(
      <TokenAmountField
        label="Pay"
        name="pay"
        amount="12.3"
        balance="20"
        token={{ id: 'usdt', symbol: 'USDT', decimals: 6 }}
        onAmount={onAmount}
        onIssue={vi.fn()}
        onToken={vi.fn()}
      />,
    );
    const input = getByRole('textbox', { name: 'Pay' }) as HTMLInputElement;

    for (const value of ['12.3e2', '-12.3', '12.3.4', '12.3 USD']) {
      fireEvent.input(input, { target: { value } });
      expect(input.value).toBe('12.3');
    }
    fireEvent.input(input, { target: { value: '00012.3' } });

    expect(input.value).toBe('12.3');
    expect(onAmount).not.toHaveBeenCalled();
  });

  it('reports amount pointer intent for quote warmup', () => {
    const onAmountIntent = vi.fn();
    const { getByRole } = render(
      <TokenAmountField
        label="Pay"
        name="pay"
        amount=""
        balance="1"
        onAmount={vi.fn()}
        onAmountIntent={onAmountIntent}
        onToken={vi.fn()}
      />,
    );

    fireEvent.pointerDown(getByRole('textbox', { name: 'Pay' }));

    expect(onAmountIntent).toHaveBeenCalledOnce();
  });

  it('reports keyboard focus intent for quote warmup', () => {
    const onAmountIntent = vi.fn();
    const { getByRole } = render(
      <TokenAmountField
        label="Pay"
        name="pay"
        amount=""
        balance="1"
        onAmount={vi.fn()}
        onAmountIntent={onAmountIntent}
        onToken={vi.fn()}
      />,
    );

    fireEvent.focus(getByRole('textbox', { name: 'Pay' }));

    expect(onAmountIntent).toHaveBeenCalledOnce();
  });

  it('reports token selection intent for pointer, focus, and click fallback paths', () => {
    const onTokenIntent = vi.fn();
    const onToken = vi.fn();
    const { getByRole } = render(
      <TokenAmountField
        label="Pay"
        name="pay"
        amount=""
        balance="1"
        token={{ id: 'bnb', symbol: 'BNB' }}
        onAmount={vi.fn()}
        onToken={onToken}
        onTokenIntent={onTokenIntent}
      />,
    );
    const button = getByRole('button', { name: 'BNB' });

    fireEvent.pointerDown(button, { pointerType: 'touch' });
    fireEvent.click(button);

    expect(onTokenIntent).toHaveBeenCalledTimes(2);
    expect(onToken).toHaveBeenCalledOnce();
  });
});
