import { render, screen, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { TokenRiskComparisonDialogView } from '../../src/shared/components/swap';

describe('TokenRiskComparisonDialogView', () => {
  it('renders fixed risk rows with each source result in columns', () => {
    render(
      <TokenRiskComparisonDialogView
        open
        level="medium"
        label="Attention"
        token={{ symbol: 'ABC', address: '0xabc', compactAddress: '0xabc' }}
        sources={[
          {
            id: 'goplus',
            sourceLabel: 'GoPlus',
            level: 'medium',
            label: 'Attention',
            status: 'success',
            risks: [{ id: 'proxy', level: 'warn', label: '代理合约', value: 'Yes' }],
          },
          {
            id: 'rugcheck',
            sourceLabel: 'RugCheck',
            level: 'low',
            label: 'Low risk',
            status: 'success',
            risks: [],
          },
        ]}
        onClose={vi.fn()}
      />,
    );

    const table = screen.getByRole('table');
    expect(within(table).getByText('检测项')).toBeTruthy();
    expect(within(table).getByLabelText('GoPlus')).toBeTruthy();
    expect(within(table).getByLabelText('RugCheck')).toBeTruthy();

    const row = screen.getByText('代理合约').closest('.risk-check-matrix-row');
    expect(row).toBeTruthy();
    expect(within(row as HTMLElement).getByText('Yes')).toBeTruthy();
    expect(within(row as HTMLElement).getByText('-')).toBeTruthy();
  });
});
