import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { TradeRecord } from '../../src/ecosystems/evm/domains/history/trade-history';
import { TradeHistoryDialog } from '../../src/ecosystems/evm/components/TradeHistoryDialog';

const record: TradeRecord = {
  id: 'tx_1',
  chainId: 56,
  wallet: '0x1111111111111111111111111111111111111111',
  status: 'submitted',
  tokenInSymbol: 'BNB',
  tokenOutSymbol: 'USDT',
  amountIn: '1',
  amountOut: '300',
  routeLabel: 'PancakeSwap V3',
  txHash: '0x2222222222222222222222222222222222222222222222222222222222222222',
  riskSeverity: 'low',
  createdAt: Date.UTC(2026, 5, 2, 12, 0, 0),
};

describe('TradeHistoryDialog', () => {
  it('renders empty state', () => {
    render(<TradeHistoryDialog open records={[]} onClose={vi.fn()} onClear={vi.fn()} />);

    expect(screen.getByText('当前没有历史记录')).toBeTruthy();
  });

  it('renders trade record details and copy action', () => {
    const { container } = render(<TradeHistoryDialog open records={[record]} onClose={vi.fn()} onClear={vi.fn()} />);

    expect(screen.getByText('1 BNB')).toBeTruthy();
    expect(screen.getByText('300 USDT')).toBeTruthy();
    expect(screen.queryByText('PancakeSwap V3')).toBeNull();
    expect(container.querySelector('.trade-history-route-meta img')?.getAttribute('src')).toBe('/assets/pools/pancakev3.webp');
    expect(screen.getByText('0x2222...22222222')).toBeTruthy();
    expect(screen.getByRole('link', { name: '在区块浏览器查看交易' }).getAttribute('href')).toBe(
      'https://bscscan.com/tx/0x2222222222222222222222222222222222222222222222222222222222222222',
    );
    expect(screen.getByRole('button', { name: '复制交易哈希' })).toBeTruthy();
    expect(container.querySelector('.trade-history-execution-price')).toBeNull();
  });

  it('renders a confirmed execution price immediately left of the pool type icon', () => {
    const { container } = render(
      <TradeHistoryDialog
        open
        records={[{
          ...record,
          status: 'success',
          executionPriceTokenSymbol: 'USDT',
          executionPriceSide: 'buy',
          executionPriceUsd: 0.998,
        }]}
        onClose={vi.fn()}
        onClear={vi.fn()}
      />,
    );

    const price = screen.getByText('USDT 买入价 $0.998');
    expect(price.classList.contains('trade-history-execution-price-buy')).toBe(true);
    const meta = container.querySelector('.trade-history-trade-meta');
    expect(meta?.children[0]?.classList.contains('trade-history-execution-price')).toBe(true);
    expect(meta?.children[1]?.classList.contains('trade-history-route-meta')).toBe(true);
  });

  it('renders the internal pool icon from the persisted route protocol', () => {
    const { container } = render(
      <TradeHistoryDialog
        open
        records={[{
          ...record,
          routeLabel: 'Internal Market',
          routeProtocols: ['FourMeme'],
        }]}
        onClose={vi.fn()}
        onClear={vi.fn()}
      />,
    );

    expect(container.querySelector('.trade-history-route-meta img')?.getAttribute('src'))
      .toBe('/assets/pools/fourmemev2.webp');
  });

  it('uses the sell semantic color class for a confirmed sell price', () => {
    render(
      <TradeHistoryDialog
        open
        records={[{
          ...record,
          status: 'success',
          executionPriceTokenSymbol: 'BNB',
          executionPriceSide: 'sell',
          executionPriceUsd: 300,
        }]}
        onClose={vi.fn()}
        onClear={vi.fn()}
      />,
    );

    const price = screen.getByText('BNB 卖出价 $300');
    expect(price.classList.contains('trade-history-execution-price-sell')).toBe(true);
  });

  it('omits invalid execution price data without hiding the transaction record', () => {
    const { container } = render(
      <TradeHistoryDialog
        open
        records={[{
          ...record,
          status: 'success',
          executionPriceTokenSymbol: 'USDT',
          executionPriceSide: 'buy',
          executionPriceUsd: Number.NaN,
        }]}
        onClose={vi.fn()}
        onClear={vi.fn()}
      />,
    );

    expect(screen.getByText('1 BNB')).toBeTruthy();
    expect(screen.getByText('300 USDT')).toBeTruthy();
    expect(container.querySelector('.trade-history-execution-price')).toBeNull();
  });

  it('shows and copies an expert RouteFi recipient when present', () => {
    const recipient = '0x4444444444444444444444444444444444444444';
    const { container } = render(
      <TradeHistoryDialog open records={[{ ...record, recipient }]} onClose={vi.fn()} onClear={vi.fn()} />,
    );
    const label = screen.getByText('接收地址: 0x4444...44444444');
    expect(label.getAttribute('title')).toBe(recipient);
    expect(label.parentElement?.classList.contains('tx-recipient-line')).toBe(true);
    expect(container.querySelector('.tx-recipient-line .copy-icon-root')).toBeTruthy();
    expect(screen.getByRole('button', { name: '复制接收地址' })).toBeTruthy();
  });

  it('normalizes wrapped tx hashes before building history explorer links', () => {
    const txHash = `0x${'c'.repeat(64)}` as const;

    render(
      <TradeHistoryDialog
        open
        records={[
          {
            ...record,
            id: 'tx_wrapped',
            txHash: { transactionHash: txHash } as unknown as `0x${string}`,
          },
        ]}
        onClose={vi.fn()}
        onClear={vi.fn()}
      />,
    );

    expect(screen.getByText(`${txHash.slice(0, 6)}...${txHash.slice(-8)}`)).toBeTruthy();
    expect(screen.getByRole('link', { name: '在区块浏览器查看交易' }).getAttribute('href')).toBe(
      `https://bscscan.com/tx/${txHash}`,
    );
  });

  it('renders generic chain action records', () => {
    const { container } = render(
      <TradeHistoryDialog
        open
        records={[
          {
            id: 'tx_2',
            chainId: 56,
            wallet: record.wallet,
            status: 'submitted',
            type: 'collect-yield',
            title: '领取收益',
            description: 'PancakeSwap V3',
            txHash: record.txHash,
            createdAt: record.createdAt,
          },
        ]}
        onClose={vi.fn()}
        onClear={vi.fn()}
      />,
    );

    expect(screen.getAllByText('领取收益').length).toBeGreaterThan(0);
    expect(screen.queryByText('PancakeSwap V3')).toBeNull();
    expect(container.querySelector('.trade-history-action-summary img')?.getAttribute('src')).toBe('/assets/pools/pancakev3.webp');
    expect(screen.getByText('0x2222...22222222')).toBeTruthy();
  });

  it('renders native wrap records with the wrap route label', () => {
    render(
      <TradeHistoryDialog
        open
        records={[
          {
            ...record,
            id: 'tx_wrap',
            type: 'wrap',
            title: '包装交易',
            tokenInSymbol: 'BNB',
            tokenOutSymbol: 'WBNB',
            amountIn: '1',
            amountOut: '1',
            routeLabel: '包装',
          },
        ]}
        onClose={vi.fn()}
        onClear={vi.fn()}
      />,
    );

    expect(screen.getByText('1 BNB')).toBeTruthy();
    expect(screen.getByText('1 WBNB')).toBeTruthy();
    expect(screen.getByText('包装')).toBeTruthy();
  });

  it('clears records from the header action', () => {
    const onClear = vi.fn();
    render(<TradeHistoryDialog open records={[record]} onClose={vi.fn()} onClear={onClear} />);

    fireEvent.click(screen.getByRole('button', { name: '清空记录' }));

    expect(onClear).toHaveBeenCalledOnce();
  });
});
