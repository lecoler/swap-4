import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import {
  summarizeHoneypotRiskSource,
  summarizeTokenRisk,
  summarizeTokenRiskSources,
} from '../../src/ecosystems/evm/domains/risk/token-risk';
import { TokenRiskDialog } from '../../src/ecosystems/evm/components/TokenRiskDialog';

const token: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

describe('TokenRiskDialog', () => {
  it('renders tax and risk checks with tooltip descriptions', async () => {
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

    expect((await screen.findByRole('tooltip')).textContent).toContain('外部调用或由合约依赖外部合约调用');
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

  it('renders Honeypot as a second EVM risk source', () => {
    const risk = summarizeTokenRiskSources([
      summarizeTokenRisk({ is_honeypot: '0', is_open_source: '1', buy_tax: '0.03', sell_tax: '0.04' }).sources![0],
      summarizeHoneypotRiskSource({
        token: { totalHolders: 123 },
        summary: { risk: 'high', riskLevel: 70 },
        simulationSuccess: true,
        honeypotResult: { isHoneypot: false },
        simulationResult: { buyTax: 5, sellTax: 8, transferTax: 1 },
        holderAnalysis: { highTaxWallets: '1' },
        contractCode: { openSource: true, rootOpenSource: true, isProxy: true, hasProxyCalls: true },
      }),
    ]);

    render(<TokenRiskDialog open token={token} risk={risk} onClose={vi.fn()} />);

    expect(screen.getByLabelText('GoPlus').querySelector('img')?.getAttribute('src')).toBe('/assets/risk/goplus.png');
    expect(screen.getByLabelText('Honeypot').querySelector('img')?.getAttribute('src')).toBe('/assets/risk/honeypot.webp');
    expect(screen.getByText('转账税')).toBeTruthy();
    expect(screen.getByText('高税钱包')).toBeTruthy();
  });

  it.each([
    ['Arbitrum One', 42161],
    ['X Layer', 196],
  ])('does not render Honeypot risk on %s', (_networkName, chainId) => {
    const risk = summarizeTokenRiskSources([
      summarizeTokenRisk({ is_honeypot: '0', is_open_source: '1' }).sources![0],
      summarizeHoneypotRiskSource({
        summary: { risk: 'low', riskLevel: 1 },
        honeypotResult: { isHoneypot: false },
      }),
    ]);

    render(
      <TokenRiskDialog
        open
        token={{ ...token, chainId }}
        risk={risk}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByLabelText('GoPlus')).toBeTruthy();
    expect(screen.queryByLabelText('Honeypot')).toBeNull();
  });
});
