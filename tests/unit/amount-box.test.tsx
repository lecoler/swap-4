import { fireEvent, render } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { AmountBox } from '../../src/ecosystems/evm/components/AmountBox';

describe('AmountBox', () => {
  const integerToken = {
    chainId: 56,
    address: '0x1111111111111111111111111111111111111111' as const,
    symbol: 'INT',
    decimals: 0,
  };

  it('does not show the USD placeholder before the user enters an amount', () => {
    const { container } = render(
      <AmountBox label="支付" amount="" balance="1" onAmount={vi.fn()} onToken={vi.fn()} />,
    );

    expect(container.querySelectorAll('.amount-meta')).toHaveLength(1);
    expect(container.textContent).not.toContain('--');
  });

  it('keeps the USD unavailable placeholder after an amount is entered', () => {
    const { container } = render(
      <AmountBox label="支付" amount="1" balance="1" onAmount={vi.fn()} onToken={vi.fn()} />,
    );

    expect(container.querySelector('.amount-footer')).toBeTruthy();
    expect(container.textContent).toContain('--');
    expect(container.querySelector('.risk-indicator')).toBeNull();
  });

  it('shows formatted price impact next to the USD valuation', () => {
    const { container } = render(
      <AmountBox
        label="接收"
        amount="153.4624"
        balance="0"
        usd={99.68}
        priceImpactBps={50}
        onAmount={vi.fn()}
        onToken={vi.fn()}
      />,
    );

    expect(container.querySelector('.amount-footer')?.textContent).toContain('$99.68(-0.5%)');
    expect(container.querySelector('.amount-impact-low')).toBeTruthy();
  });

  it('shows token risk in the USD footer without changing the amount meta row', () => {
    const { container } = render(
      <AmountBox
        label="支付"
        amount="1"
        balance="1"
        risk={{ severity: 'medium', flags: ['注意'], trusted: false, items: [] }}
        onAmount={vi.fn()}
        onToken={vi.fn()}
      />,
    );

    expect(container.querySelectorAll('.amount-meta')).toHaveLength(1);
    expect(container.querySelector('.risk-indicator-medium')).toBeTruthy();
    expect(container.textContent).toContain('风险检测');
  });

  it('shows the quote loading spinner beside the label instead of the balance', () => {
    const { container } = render(
      <AmountBox label="支付" amount="1" balance="1" loading onAmount={vi.fn()} onToken={vi.fn()} />,
    );

    expect(container.querySelector('.amount-row .input-spinner')).toBeNull();
    expect(container.querySelector('.amount-label-line .input-spinner')).toBeTruthy();
    expect(container.querySelector('.amount-balance .input-spinner')).toBeNull();
  });

  it('renders the shared wallet-logo balance action for liquidity amount fields', () => {
    const onClick = vi.fn();
    const { container, getByRole } = render(
      <AmountBox
        label="USDT"
        amount=""
        balance="20"
        balanceAction={{
          iconSrc: '/assets/wallets/metamask.png',
          label: '将 USDT 添加到 MetaMask',
          onClick,
        }}
        onAmount={vi.fn()}
        onToken={vi.fn()}
      />,
    );

    const button = getByRole('button', { name: '将 USDT 添加到 MetaMask' });
    expect(container.querySelector('.amount-balance-tools')?.firstElementChild).toBe(button);
    expect(button.querySelector('img')?.getAttribute('src')).toBe('/assets/wallets/metamask.png');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('hides quick amount buttons when no quick callback is provided', () => {
    const { container } = render(
      <AmountBox label="接收" amount="1" balance="1" onAmount={vi.fn()} onToken={vi.fn()} />,
    );

    expect(container.querySelector('.quick-row')).toBeNull();
  });

  it('marks amount input readonly when exact output is disabled by the caller', () => {
    const { getByLabelText } = render(
      <AmountBox label="接收" amount="" balance="1" readonly onAmount={vi.fn()} onToken={vi.fn()} />,
    );

    expect((getByLabelText('接收') as HTMLInputElement).readOnly).toBe(true);
  });

  it('sets stable id and name attributes on the amount input', () => {
    const { getByLabelText } = render(
      <AmountBox label="支付" name="swap-pay-amount" amount="" balance="1" onAmount={vi.fn()} onToken={vi.fn()} />,
    );

    const input = getByLabelText('支付') as HTMLInputElement;
    expect(input.id).toBe('swap-pay-amount');
    expect(input.name).toBe('swap-pay-amount');
  });

  it('shows quick amount buttons only when a quick callback is provided', () => {
    const onQuick = vi.fn();
    const { getByText } = render(
      <AmountBox label="支付" amount="1" balance="1" onAmount={vi.fn()} onToken={vi.fn()} onQuick={onQuick} />,
    );

    fireEvent.click(getByText('75%'));

    expect(onQuick).toHaveBeenCalledWith(75);
  });

  it('rejects fractional edits for integer-only liquidity tokens with visible feedback', () => {
    const onAmount = vi.fn();
    const onIssue = vi.fn();
    const { container, getByRole, getByText } = render(
      <AmountBox
        label="INT"
        amount="1"
        balance="10"
        token={integerToken}
        onAmount={onAmount}
        onIssue={onIssue}
        onToken={vi.fn()}
      />,
    );
    const input = getByRole('textbox', { name: 'INT' }) as HTMLInputElement;

    fireEvent.input(input, { target: { value: '1.' } });

    expect(input.value).toBe('1.');
    expect(getByText('该代币仅支持整数数量')).toBeTruthy();
    expect(container.querySelector('.amount-footer .amount-input-feedback')).toBeTruthy();
    expect(onAmount).not.toHaveBeenCalled();
    expect(onIssue).toHaveBeenLastCalledWith(true);
  });

  it('lets users shorten a generated full-precision amount without publishing invalid drafts', () => {
    const onAmount = vi.fn();
    const onIssue = vi.fn();
    const onQuick = vi.fn();
    const amount = '0.308641972808641972';
    const { getByRole, getByText, queryByText } = render(
      <AmountBox
        label="BNB"
        amount={amount}
        balance="1.234567891234567890"
        token={{
          chainId: 56,
          address: '0x0000000000000000000000000000000000000000',
          symbol: 'BNB',
          decimals: 18,
        }}
        onAmount={onAmount}
        onIssue={onIssue}
        onQuick={onQuick}
        onToken={vi.fn()}
      />,
    );
    const input = getByRole('textbox', { name: 'BNB' }) as HTMLInputElement;

    fireEvent.input(input, { target: { value: '0.30864197280864197' } });
    expect(input.value).toBe('0.30864197280864197');
    expect(getByText('小数部分最多支持 9 个有效数字')).toBeTruthy();
    expect(onAmount).not.toHaveBeenCalled();

    fireEvent.input(input, { target: { value: '0.308641972' } });
    expect(input.value).toBe('0.308641972');
    expect(queryByText('小数部分最多支持 9 个有效数字')).toBeNull();
    expect(onAmount).toHaveBeenCalledWith('0.308641972');
    expect(onIssue).toHaveBeenLastCalledWith(false);

    fireEvent.input(input, { target: { value: '0.3086419728' } });
    fireEvent.click(getByRole('button', { name: '25%' }));
    expect(input.value).toBe(amount);
    expect(onQuick).toHaveBeenCalledWith(25);
  });
});
