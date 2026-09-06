import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import * as staticData from '../../src/shared/static-data';
import { TokenRankingPanel } from '../../src/shared/token-ranking/TokenRankingPanel';

describe('ranking render isolation', () => {
  it('reuses card work across unrelated updates while calling the latest purchase handler', () => {
    const summaries = vi.spyOn(staticData, 'resolveTokenRankingDescription');
    const items: staticData.ActiveStaticTokenRankingItem[] = Array.from({ length: 16 }, (_, i) => ({
      address: `ranking-fixture-${i}`, symbol: `T${i}`, description: 'Token description', logoUrl: '',
      status: 'launched', visible: true,
    }));
    const initialBuy = vi.fn();
    const latestBuy = vi.fn();
    const { rerender } = render(<TokenRankingPanel items={items} loading={false} onRetry={vi.fn()} onBuy={initialBuy} />);
    for (let tick = 0; tick < 20; tick++) {
      rerender(<TokenRankingPanel items={items} loading={false} onRetry={vi.fn()} onBuy={latestBuy} />);
    }
    expect(summaries).toHaveBeenCalledTimes(16);
    fireEvent.click(screen.getByRole('button', { name: /Buy T0 now|立即购买 T0/ }));
    expect(latestBuy).toHaveBeenCalledWith(items[0]);
    expect(initialBuy).not.toHaveBeenCalled();
    rerender(<TokenRankingPanel items={items.map((item) => ({ ...item, description: 'Updated', descriptionI18n: undefined }))} loading={false} onRetry={vi.fn()} onBuy={latestBuy} />);
    expect(summaries).toHaveBeenCalledTimes(32);
    expect(screen.getAllByText('Updated')).toHaveLength(16);
    rerender(<TokenRankingPanel items={items} locale="zh-CN" loading={false} onRetry={vi.fn()} onBuy={latestBuy} />);
    expect(summaries).toHaveBeenCalledTimes(48);
    summaries.mockRestore();
  });
});
