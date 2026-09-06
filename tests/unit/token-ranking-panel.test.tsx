import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { ActiveStaticTokenRankingItem } from '../../src/shared/static-data';
import { TokenRankingPanel } from '../../src/shared/token-ranking/TokenRankingPanel';

const item = {
  address: '0x55d398326f99059ff775485246999027b3197955',
  logoUrl: 'https://app.example/testResources/data/token-icons/56/token.png',
  symbol: 'USDT',
  status: 'launched',
  description: 'A detailed token description used by the summary entry and dialog.',
  visible: true,
  twitterUrls: ['https://x.com/tether_to'],
  telegramUrls: ['https://t.me/MuskSwapFinance'],
  qqGroups: ['1041887629'],
  otherUrls: ['https://example.com/usdt'],
} satisfies ActiveStaticTokenRankingItem;

describe('TokenRankingPanel', () => {
  it('renders the Musk lineup title and refreshes the list from the header', () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <TokenRankingPanel items={[item]} loading={false} onRetry={onRetry} onBuy={vi.fn()} />,
    );

    expect(screen.getByRole('heading', { level: 2, name: /Musk lineup|Musk节目单/ })).toBeTruthy();
    const refreshButton = screen.getByRole('button', { name: /Refresh Musk lineup|刷新Musk节目单/ });
    expect(refreshButton.querySelector('.token-ranking-refresh-icon')).toBeTruthy();
    fireEvent.click(refreshButton);
    expect(onRetry).toHaveBeenCalledOnce();

    rerender(<TokenRankingPanel items={[item]} loading onRetry={onRetry} onBuy={vi.fn()} />);
    const loadingButton = screen.getByRole('button', { name: /Refreshing Musk lineup|正在刷新Musk节目单/ });
    expect((loadingButton as HTMLButtonElement).disabled).toBe(true);
    expect(loadingButton.classList.contains('is-loading')).toBe(true);
  });

  it('shows the internal badge only for explicitly internal tokens', () => {
    const { container, rerender } = render(
      <TokenRankingPanel
        items={[{ ...item, isInternal: true }]}
        loading={false}
        onRetry={vi.fn()}
        onBuy={vi.fn()}
      />,
    );

    const badge = container.querySelector('.token-ranking-internal-badge');
    expect(badge?.textContent).toMatch(/Internal listing|内盘/);

    rerender(
      <TokenRankingPanel
        items={[{ ...item, isInternal: false }]}
        loading={false}
        onRetry={vi.fn()}
        onBuy={vi.fn()}
      />,
    );
    expect(container.querySelector('.token-ranking-internal-badge')).toBeNull();

    rerender(
      <TokenRankingPanel items={[item]} loading={false} onRetry={vi.fn()} onBuy={vi.fn()} />,
    );
    expect(container.querySelector('.token-ranking-internal-badge')).toBeNull();
  });

  it('renders loading, empty, and retryable error states', () => {
    const onRetry = vi.fn();
    const { rerender, container } = render(
      <TokenRankingPanel items={[]} loading onRetry={onRetry} onBuy={vi.fn()} />,
    );
    expect(container.querySelector('.token-ranking-loading .brand-loader')).toBeTruthy();

    rerender(<TokenRankingPanel items={[]} loading={false} onRetry={onRetry} onBuy={vi.fn()} />);
    expect(screen.getByText(/No ranked tokens yet|暂无上榜代币/)).toBeTruthy();

    rerender(<TokenRankingPanel items={[]} loading={false} error="Ranking unavailable" onRetry={onRetry} onBuy={vi.fn()} />);
    expect(screen.getByText('Ranking unavailable')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Retry|重试/ }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('keeps existing cards mounted during refresh and a failed refresh', () => {
    const onRetry = vi.fn();
    const { container, rerender } = render(<TokenRankingPanel items={[item]} loading={false} onRetry={onRetry} onBuy={vi.fn()} />);
    const card = container.querySelector('.token-ranking-card');
    rerender(<TokenRankingPanel items={[item]} loading onRetry={onRetry} onBuy={vi.fn()} />);
    expect(container.querySelector('.token-ranking-card')).toBe(card);
    expect(container.querySelector('.brand-loader')).toBeNull();
    rerender(<TokenRankingPanel items={[item]} loading={false} error="Refresh failed" onRetry={onRetry} onBuy={vi.fn()} />);
    expect(container.querySelector('.token-ranking-card')).toBe(card);
    expect(screen.getByText('Refresh failed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Retry|重试/ }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('renders only six cards per page and clamps pagination when the list shrinks', async () => {
    const items = Array.from({ length: 14 }, (_, i) => ({ ...item, address: `token-${i}`, symbol: `TOKEN${i}` }));
    const onBuy = vi.fn();
    const { container, rerender } = render(<TokenRankingPanel items={items} loading={false} onRetry={vi.fn()} onBuy={onBuy} />);
    expect(container.querySelectorAll('.token-ranking-card')).toHaveLength(6);
    const previous = screen.getByRole('button', { name: /Previous page|上一页/ }) as HTMLButtonElement;
    expect(previous.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Next page|下一页/ }));
    expect(screen.queryByRole('button', { name: /Buy TOKEN0 now|立即购买 TOKEN0/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Buy TOKEN6 now|立即购买 TOKEN6/ }));
    expect(onBuy).toHaveBeenCalledWith(items[6]);
    fireEvent.click(screen.getByRole('button', { name: /Next page|下一页/ }));
    expect(container.querySelectorAll('.token-ranking-card')).toHaveLength(2);
    expect((screen.getByRole('button', { name: /Next page|下一页/ }) as HTMLButtonElement).disabled).toBe(true);
    rerender(<TokenRankingPanel items={items.slice(0, 7)} loading={false} onRetry={vi.fn()} onBuy={onBuy} />);
    await waitFor(() => expect(container.querySelectorAll('.token-ranking-card')).toHaveLength(1));
    rerender(<TokenRankingPanel items={items} loading={false} onRetry={vi.fn()} onBuy={onBuy} />);
    expect(screen.getByRole('button', { name: /Buy TOKEN6 now|立即购买 TOKEN6/ })).toBeTruthy();
  });

  it('opens details only from the summary and keeps buy separate', async () => {
    const onBuy = vi.fn();
    const { container } = render(
      <TokenRankingPanel items={[item]} loading={false} onRetry={vi.fn()} onBuy={onBuy} />,
    );
    const card = container.querySelector('.token-ranking-card')!;
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(card);
    expect(screen.queryByRole('dialog')).toBeNull();

    const actions = card.querySelector('.token-ranking-card-actions');
    const summary = screen.getByRole('button', { name: /View USDT details|查看 USDT 详情/ });
    const buy = screen.getByRole('button', { name: /Buy USDT now|立即购买 USDT/ });
    expect(actions?.children[0]).toBe(summary);
    expect(actions?.children[1]).toBe(buy);
    expect(within(summary).getByText(item.description)).toBeTruthy();
    expect(summary.querySelector('.token-ranking-summary-compact')?.textContent).toMatch(/Details|详情/);
    expect(buy.querySelector('.token-ranking-buy-full')?.textContent).toMatch(/Buy now|立即购买/);
    expect(buy.querySelector('.token-ranking-buy-compact')?.textContent).toMatch(/^Purchase$|^购买$/);
    expect(buy.classList.contains('primary')).toBe(false);
    expect(card.querySelector('.token-ranking-status')).toBeTruthy();
    summary.focus();
    fireEvent.click(summary);
    const dialog = screen.getByRole('dialog', { name: /USDT details|USDT 详情/ });
    expect(dialog.style.getPropertyValue('--dialog-target-height')).toBe('470px');
    const inlineParent = dialog.parentElement;
    expect(inlineParent).not.toBe(document.body);
    expect(container.querySelector('.token-ranking-panel')?.contains(dialog)).toBe(false);
    await act(async () => {
      await import('../../src/shared/components/tooltip-portal');
      await Promise.resolve();
    });
    expect(screen.getByRole('dialog', { name: /USDT details|USDT 详情/ })).toBe(dialog);
    expect(dialog.parentElement).toBe(inlineParent);
    expect(card.contains(dialog)).toBe(false);
    expect(within(dialog).getByText(item.description)).toBeTruthy();
    const titleGroup = dialog.querySelector<HTMLElement>('.dialog-title-group')!;
    expect(within(titleGroup).getByRole('heading', { level: 2 }).textContent).toBe('USDT');
    expect(titleGroup.querySelector('.token-ranking-detail-logo')).toBeTruthy();
    expect(dialog.querySelector('.token-ranking-detail-token')).toBeNull();
    expect(dialog.querySelector('.token-ranking-detail-token-copy')).toBeNull();
    const cornerStatus = dialog.querySelector('.token-ranking-detail-status-badge');
    expect(cornerStatus?.textContent).toMatch(/Token launched|已开盘/);
    expect(cornerStatus?.classList.contains('token-ranking-status')).toBe(true);

    const infoCard = dialog.querySelector<HTMLElement>('.token-ranking-detail-info-card')!;
    expect(infoCard).toBeTruthy();
    expect(infoCard.style.minHeight).toBe('242px');
    expect(infoCard.querySelectorAll('.token-ranking-detail-info-row')).toHaveLength(5);
    expect(infoCard.querySelector('[data-kind="contract"] a')).toBeNull();
    expect(within(infoCard).getAllByRole('button')).toHaveLength(5);

    const xLink = within(infoCard).getByRole('link', { name: /Open Twitter \/ X|打开 Twitter \/ X/ });
    const telegramLink = within(infoCard).getByRole('link', { name: /Open Telegram|打开 Telegram/ });
    const qqLink = within(infoCard).getByRole('link', { name: /Open QQ group|打开 QQ群/ });
    const otherLink = within(infoCard).getByRole('link', { name: /Open Other link|打开 其他链接/ });
    expect(xLink.getAttribute('rel')).toBe('noopener noreferrer');
    expect(telegramLink.getAttribute('target')).toBe('_blank');
    expect(qqLink.getAttribute('href')).toMatch(/^tencent:\/\/groupwpa\/\?subcmd=all&param=/);
    expect(qqLink.getAttribute('target')).toBeNull();
    expect(otherLink.getAttribute('href')).toBe(item.otherUrls?.[0]);
    const xRow = infoCard.querySelector<HTMLElement>('[data-kind="x"]')!;
    const xActions = xRow.querySelector<HTMLElement>('.token-ranking-detail-info-actions')!;
    expect(xRow.querySelector('.token-ranking-detail-info-content')?.tagName).toBe('DIV');
    expect(xRow.querySelector('.token-ranking-detail-external')).toBeNull();
    expect(xActions.children[0]).toBe(xLink);
    expect(xLink.querySelector('.token-ranking-detail-open-icon')).toBeTruthy();
    expect(xActions.querySelector('.copy-icon-button')).toBeTruthy();
    expect(within(dialog).getByText('1041887629')).toBeTruthy();
    expect(
      dialog.querySelector('.token-ranking-description-panel')?.contains(within(dialog).getByText(item.description)),
    ).toBe(true);
    expect(dialog.querySelector('.token-ranking-description-panel h3')).toBeNull();

    fireEvent.click(within(dialog).getByRole('button', { name: /Close|关闭/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(summary);

    fireEvent.click(summary);
    await waitFor(() => expect(
      screen.getByRole('dialog', { name: /USDT details|USDT 详情/ }).parentElement,
    ).toBe(document.body));
    const portalDialog = screen.getByRole('dialog', { name: /USDT details|USDT 详情/ });
    expect(portalDialog).not.toBe(dialog);
    fireEvent.click(within(portalDialog).getByRole('button', { name: /Close|关闭/ }));
    expect(document.activeElement).toBe(summary);

    fireEvent.click(buy);
    expect(onBuy).toHaveBeenCalledWith(item);
  });

  it('normalizes preview whitespace and renders an inline expand hint without an arrow', async () => {
    const description = 'First line\r\nSecond   line\tThird line';
    render(
      <TokenRankingPanel
        items={[{ ...item, description }]}
        loading={false}
        onRetry={vi.fn()}
        onBuy={vi.fn()}
      />,
    );

    const summary = screen.getByRole('button', { name: /View USDT details|查看 USDT 详情/ });
    expect(summary.querySelector('.token-ranking-summary-copy')?.textContent)
      .toBe('First line Second line Third line');
    expect(summary.querySelector('.token-ranking-summary-expand')?.textContent)
      .toMatch(/^\.\.\.(Expand|展开)$/);
    expect(summary.querySelector('.chevron-icon')).toBeNull();

    fireEvent.click(summary);
    const dialog = await screen.findByRole('dialog', { name: /USDT details|USDT 详情/ });
    expect(dialog.querySelector('.token-ranking-description p')?.textContent).toBe(description);
  });

  it('updates v2 ranking text from locale state and falls back to English without reloading data', async () => {
    const localizedItem: ActiveStaticTokenRankingItem = {
      address: item.address,
      logoUrl: item.logoUrl,
      symbol: item.symbol,
      status: item.status,
      visible: item.visible,
      descriptionI18n: {
        'en-US': 'English ranking introduction',
        'ja-JP': '日本語のランキング紹介',
      },
    };
    const { rerender } = render(
      <TokenRankingPanel
        items={[localizedItem]}
        locale="ja-JP"
        loading={false}
        onRetry={vi.fn()}
        onBuy={vi.fn()}
      />,
    );

    expect(screen.getByText('日本語のランキング紹介')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /View USDT details|查看 USDT 详情|USDT.*詳細/ }));
    expect((await screen.findByRole('dialog')).textContent).toContain('日本語のランキング紹介');

    rerender(
      <TokenRankingPanel
        items={[localizedItem]}
        locale="ko-KR"
        loading={false}
        onRetry={vi.fn()}
        onBuy={vi.fn()}
      />,
    );
    expect(screen.getAllByText('English ranking introduction').length).toBeGreaterThanOrEqual(1);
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

  it('waits for the viewport and limits token image requests to two at a time', () => {
    const observers: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = [];
    const originalObserver = globalThis.IntersectionObserver;
    class MockIntersectionObserver {
      constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
        observers.push(callback);
      }
      observe() {}
      disconnect() {}
      unobserve() {}
      takeRecords() { return []; }
      root = null;
      rootMargin = '';
      thresholds = [];
    }
    globalThis.IntersectionObserver = MockIntersectionObserver as unknown as typeof IntersectionObserver;
    try {
      const items = [1, 2, 3].map((index) => ({
        ...item,
        address: `${item.address.slice(0, -1)}${index}`,
        symbol: `T${index}`,
        logoUrl: `https://cdn.example/token-${index}.png`,
      }));
      const { container } = render(
        <TokenRankingPanel items={items} loading={false} onRetry={vi.fn()} onBuy={vi.fn()} />,
      );
      expect(container.querySelectorAll('.token-ranking-logo')).toHaveLength(0);
      act(() => observers.forEach((callback) => callback([{ isIntersecting: true }])));
      expect(container.querySelectorAll('.token-ranking-logo')).toHaveLength(2);
      fireEvent.load(container.querySelector('.token-ranking-logo')!);
      expect(container.querySelectorAll('.token-ranking-logo')).toHaveLength(3);
    } finally {
      globalThis.IntersectionObserver = originalObserver;
    }
  });
});
