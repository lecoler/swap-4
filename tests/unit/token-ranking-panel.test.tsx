import { fireEvent, render, screen, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { TokenRankingPanel } from '../../src/shared/token-ranking/TokenRankingPanel';
import type { ActiveStaticTokenRankingItem } from '../../src/shared/static-data';

const item: ActiveStaticTokenRankingItem = {
  address: '0x55d398326f99059ff775485246999027b3197955',
  logoUrl: 'https://app.example/testResources/data/token-icons/56/token.png',
  symbol: 'USDT',
  status: 'launched',
  description: 'A detailed token description used by the summary entry and dialog.',
  visible: true,
  twitterUrls: ['https://x.com/tether_to'],
  telegramUrls: ['https://t.me/MuskSwapFinance'],
  qqGroups: ['1041887629'],
};

describe('TokenRankingPanel', () => {
  it('renders loading, empty, and retryable error states', () => {
    const onRetry = vi.fn();
    const { rerender, container } = render(
      <TokenRankingPanel items={[]} loading onRetry={onRetry} onBuy={vi.fn()} />,
    );
    expect(container.querySelector('.token-ranking-skeleton')).toBeTruthy();

    rerender(<TokenRankingPanel items={[]} loading={false} onRetry={onRetry} onBuy={vi.fn()} />);
    expect(screen.getByText(/No ranked tokens yet|暂无上榜代币/)).toBeTruthy();

    rerender(<TokenRankingPanel items={[]} loading={false} error="Ranking unavailable" onRetry={onRetry} onBuy={vi.fn()} />);
    expect(screen.getByText('Ranking unavailable')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Retry|重试/ }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('opens details only from the summary and keeps buy separate', () => {
    const onBuy = vi.fn();
    const { container } = render(
      <TokenRankingPanel items={[item]} loading={false} onRetry={vi.fn()} onBuy={onBuy} />,
    );
    const card = container.querySelector('.token-ranking-card')!;
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(card);
    expect(screen.queryByRole('dialog')).toBeNull();

    const summary = screen.getByRole('button', { name: /View USDT details|查看 USDT 详情/ });
    summary.focus();
    fireEvent.click(summary);
    const dialog = screen.getByRole('dialog', { name: /USDT details|USDT 详情/ });
    expect(within(dialog).getByText(item.description)).toBeTruthy();
    expect(within(dialog).getByRole('link', { name: 'Twitter / X' }).getAttribute('rel')).toBe('noopener noreferrer');
    expect(within(dialog).getByRole('link', { name: 'Telegram' }).getAttribute('target')).toBe('_blank');
    expect(within(dialog).getByText('1041887629')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: /Close|关闭/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(summary);

    fireEvent.click(screen.getByRole('button', { name: /Buy USDT now|立即购买 USDT/ }));
    expect(onBuy).toHaveBeenCalledWith(item);
  });

  it('falls back to a token avatar and a defensive details label', () => {
    render(
      <TokenRankingPanel
        items={[{ ...item, description: '' }]}
        loading={false}
        onRetry={vi.fn()}
        onBuy={vi.fn()}
      />,
    );
    const image = screen.getByRole('img', { name: 'USDT' }) as HTMLImageElement;
    fireEvent.error(image);
    expect(image.src).toContain('/assets/fallback/token.svg');
    expect(screen.getByText(/View token details|查看代币详情/)).toBeTruthy();
  });
});
