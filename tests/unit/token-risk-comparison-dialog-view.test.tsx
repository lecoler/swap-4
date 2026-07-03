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
    expect(within(table).getByLabelText('GoPlus').querySelector('img')?.getAttribute('src')).toContain('data:image/png;base64');
    expect(within(table).getByLabelText('RugCheck').querySelector('img')?.getAttribute('src')).toBe('https://rugcheck.xyz/favicon.jpg');

    const row = screen.getByText('代理合约').closest('.risk-check-matrix-row');
    expect(row).toBeTruthy();
    expect(within(row as HTMLElement).getByText('Yes')).toBeTruthy();
    expect(within(row as HTMLElement).getByText('-')).toBeTruthy();
  });

  it('keeps explicitly configured rows visible when a source has no value', () => {
    render(
      <TokenRiskComparisonDialogView
        open
        level="low"
        label="Low risk"
        sources={[
          {
            id: 'goplus',
            sourceLabel: 'GoPlus',
            level: 'low',
            label: 'Low risk',
            status: 'success',
            risks: [{ id: 'transferable', rowKey: 'tokenCanTransfer', level: 'safe', label: '代币是否能转账', value: 'Yes' }],
          },
          {
            id: 'tokenSolanaSecurity2',
            sourceLabel: 'tokenSolanaSecurity2',
            level: 'low',
            label: 'Low risk',
            status: 'success',
            risks: [],
          },
        ]}
        fixedRows={[
          { id: 'tokenCanTransfer', label: '代币是否能转账' },
          { id: 'mintFunction', label: '是否存在增发功能' },
        ]}
        onClose={vi.fn()}
      />,
    );

    const transferRow = screen.getByText('代币是否能转账').closest('.risk-check-matrix-row');
    expect(transferRow).toBeTruthy();
    expect(within(transferRow as HTMLElement).getByText('Yes')).toBeTruthy();
    expect(within(transferRow as HTMLElement).getByText('-')).toBeTruthy();
    expect(screen.getByText('是否存在增发功能')).toBeTruthy();
  });
});
