import { render, screen, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { TokenRiskComparisonDialogView } from '../../src/shared/components/swap';

describe('TokenRiskComparisonDialogView', () => {
  it('renders source tax rates in a separate tax section', () => {
    render(
      <TokenRiskComparisonDialogView
        open
        level="medium"
        label="Attention"
        sources={[
          {
            id: 'goplus',
            sourceLabel: 'GoPlus',
            level: 'medium',
            label: 'Attention',
            status: 'success',
            buyTax: '3%',
            sellTax: '3%',
            risks: [{ id: 'proxy', level: 'warn', label: '代理合约', value: 'Yes' }],
          },
          {
            id: 'rugcheck',
            sourceLabel: 'RugCheck',
            level: 'low',
            label: 'Low risk',
            status: 'success',
            buyTax: '0%',
            sellTax: '0%',
            risks: [{ id: 'proxy', level: 'safe', label: '代理合约', value: 'No' }],
          },
        ]}
        onClose={vi.fn()}
      />,
    );

    expect(screen.queryByText('税率')).toBeNull();
    const taxSection = screen.getByText('检测方').closest('.risk-tax-section');
    expect(taxSection).toBeTruthy();
    expect(within(taxSection as HTMLElement).getByText('检测方')).toBeTruthy();
    expect(within(taxSection as HTMLElement).getByText('买入税')).toBeTruthy();
    expect(within(taxSection as HTMLElement).getByText('卖出税')).toBeTruthy();
    expect(within(taxSection as HTMLElement).getByText('GoPlus')).toBeTruthy();
    expect(within(taxSection as HTMLElement).getByText('RugCheck')).toBeTruthy();
    expect(within(taxSection as HTMLElement).getAllByText('3%')).toHaveLength(2);
    expect(within(taxSection as HTMLElement).getAllByText('0%')).toHaveLength(2);

    const checkSection = screen.getByText('检测项').closest('.risk-check-section');
    expect(within(checkSection as HTMLElement).queryByText('买入税')).toBeNull();
    expect(within(checkSection as HTMLElement).queryByText('卖出税')).toBeNull();
  });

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
          {
            id: 'jupshield',
            sourceLabel: 'JupShield',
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
    expect(within(table).getByLabelText('JupShield')).toBeTruthy();
    expect(within(table).getByLabelText('GoPlus').querySelector('img')?.getAttribute('src')).toBe('/assets/risk/goplus.png');
    expect(within(table).getByLabelText('RugCheck').querySelector('img')?.getAttribute('src')).toBe('/assets/risk/rugcheck.webp');
    expect(within(table).getByLabelText('JupShield').querySelector('img')?.getAttribute('src')).toBe('/assets/risk/jupshield.png');

    const row = screen.getByText('代理合约').closest('.risk-check-matrix-row');
    expect(row).toBeTruthy();
    expect(within(row as HTMLElement).getByText('Yes')).toBeTruthy();
    expect(within(row as HTMLElement).getAllByText('-')).toHaveLength(2);
  });

  it('hides explicitly configured rows when every source has no value', () => {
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
    expect(screen.queryByText('是否存在增发功能')).toBeNull();
  });

  it('uses one risk warning label while retaining the severity color class', () => {
    render(
      <TokenRiskComparisonDialogView
        open
        level="high"
        label="High risk"
        token={{ symbol: 'RISK', address: '0xabc', compactAddress: '0xabc' }}
        sources={[]}
        onClose={vi.fn()}
      />,
    );

    const badge = document.querySelector('.risk-dialog-badge');
    expect(badge?.textContent).toBe('注意风险');
    expect(badge?.classList.contains('risk-dialog-badge-high')).toBe(true);
    expect(screen.queryByText('高风险')).toBeNull();
  });
});
