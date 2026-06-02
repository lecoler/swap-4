import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { RiskStatusCard } from '../ui/RiskStatusCard';

describe('RiskStatusCard', () => {
  it('shows a low risk summary', () => {
    render(<RiskStatusCard risk={{ severity: 'low', flags: ['未发现主要风险标记'], trusted: false }} />);

    expect(screen.getByText('未发现主要风险')).toBeTruthy();
    expect(screen.getByText('GoPlus')).toBeTruthy();
  });

  it('shows unavailable state when third-party data is missing', () => {
    render(<RiskStatusCard />);

    expect(screen.getByText('风险数据不可用')).toBeTruthy();
  });

  it('expands details with tax and flags', () => {
    render(
      <RiskStatusCard
        risk={{
          severity: 'medium',
          flags: ['可增发'],
          buyTax: '1%',
          sellTax: '2%',
          trusted: false,
        }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '查看风险详情' }));

    expect(screen.getByText('买入税')).toBeTruthy();
    expect(screen.getByText('1%')).toBeTruthy();
    expect(screen.getByText('卖出税')).toBeTruthy();
    expect(screen.getByText('2%')).toBeTruthy();
    expect(screen.getByText('可增发')).toBeTruthy();
  });
});
