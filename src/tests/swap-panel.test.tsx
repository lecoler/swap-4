import { render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { SwapPanel } from '../components/SwapPanel';
import type { Token } from '../routefi/types';

const token: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'MOMO',
  decimals: 18,
};

describe('SwapPanel', () => {
  it('shows quote blocking message on the submit button without duplicating the error banner', () => {
    const { container } = render(
      <SwapPanel
        chainId={56}
        tokenIn={token}
        tokenOut={token}
        payAmount="1"
        receiveAmount=""
        walletConnected
        status="quoteUnavailable"
        quoteBlockingMessage="暂无可用流动性。"
        error="暂无可用流动性。"
        onOpenChart={vi.fn()}
        onPayAmount={vi.fn()}
        onReceiveAmount={vi.fn()}
        onSelectPayToken={vi.fn()}
        onSelectReceiveToken={vi.fn()}
        onSwitchTokens={vi.fn()}
        onSettings={vi.fn()}
        onQuickAmount={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    const button = screen.getByRole('button', { name: '暂无可用流动性。' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(container.querySelector('.error')).toBeNull();
  });
});
