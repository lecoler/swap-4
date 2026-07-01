import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { summarizeTokenRisk } from '../../src/ecosystems/evm/domains/risk/token-risk';
import { TokenRiskDialog } from '../../src/ecosystems/evm/components/TokenRiskDialog';

const token: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

describe('TokenRiskDialog', () => {
  it('renders tax and risk checks with tooltip descriptions', () => {
    const risk = summarizeTokenRisk({
      buy_tax: '0.03',
      sell_tax: '0.04',
      external_call: '1',
      is_open_source: '1',
    });

    render(<TokenRiskDialog open token={token} risk={risk} onClose={vi.fn()} />);

    expect(screen.getByText('风险检测')).toBeTruthy();
    expect(screen.getByText('3%')).toBeTruthy();
    expect(screen.getByText('4%')).toBeTruthy();
    expect(screen.getByText('是否有外部调用风险')).toBeTruthy();
    expect(screen.queryByText(/外部调用或由合约依赖外部合约调用/)).toBeNull();

    const helpButton = screen.getByRole('button', { name: '是否有外部调用风险说明' });
    expect(helpButton.querySelector('.help-circle-icon')).toBeTruthy();

    fireEvent.mouseEnter(helpButton);

    expect(screen.getByRole('tooltip').textContent).toContain('外部调用或由合约依赖外部合约调用');
  });

  it('shows native token risk copy without the check table', () => {
    render(
      <TokenRiskDialog
        open
        token={{ ...token, address: '0x0000000000000000000000000000000000000000', symbol: 'BNB' }}
        risk={{ severity: 'low', flags: [], trusted: true, raw: null, items: [] }}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText('原生币，无 ERC20 合约风险。')).toBeTruthy();
    expect(screen.queryByText('税率')).toBeNull();
  });
});
