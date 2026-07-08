import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { TxToastView } from '../../src/shared/components/TxToastView';
import { TradeHistoryDialogView } from '../../src/shared/components/TradeHistoryDialogView';

const solanaSignature =
  '5UfgJ6n5X3cYyE4r9Qk6G3qN5Y8m5D2vP9x4N3b7W8c1A2s3D4f5G6h7J8k9L0m1N2p3Q4r5S6t7U8v9W0x';

describe('shared tx UI', () => {
  it('renders a Solana signature toast without requiring an EVM hash', () => {
    const onDismiss = vi.fn();
    render(
      <TxToastView
        notifications={[
          {
            id: 'sol_tx_1',
            status: 'submitted',
            title: 'Solana swap submitted',
            description: <span>Jupiter</span>,
            chainLabel: 'Solana',
            chainIconSrc: '/assets/chains/sol.svg',
            txId: solanaSignature,
            explorerUrl: `https://solscan.io/tx/${solanaSignature}`,
            explorerIconSrc: '/assets/chains/solscan-logo.png',
          },
        ]}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByRole('region', { name: '链上交易提示' })).toBeTruthy();
    expect(screen.getByText('Solana swap submitted')).toBeTruthy();
    expect(document.querySelector('.tx-toast-chain .asset-icon')?.getAttribute('src')).toBe('/assets/chains/sol.svg');
    expect(screen.getByText(`${solanaSignature.slice(0, 6)}...${solanaSignature.slice(-8)}`)).toBeTruthy();
    expect(screen.getByRole('link', { name: '在区块浏览器查看交易' }).getAttribute('href')).toBe(
      `https://solscan.io/tx/${solanaSignature}`,
    );
    expect(document.querySelector('.tx-hash-link .explorer-link-icon')?.getAttribute('src')).toBe(
      '/assets/chains/solscan-logo.png',
    );

    fireEvent.click(screen.getByRole('button', { name: '关闭交易提示' }));
    expect(onDismiss).toHaveBeenCalledWith('sol_tx_1');
  });

  it('marks failed transaction toasts with the failed status class', () => {
    render(
      <TxToastView
        notifications={[
          {
            id: 'failed_tx',
            status: 'failed',
            title: 'Failed',
          },
        ]}
        onDismiss={vi.fn()}
      />,
    );

    expect(document.querySelector('.status-pill.tx-toast-status-failed')?.textContent).toBe('失败');
  });

  it('does not repeat the status label as a toast title', () => {
    render(
      <TxToastView
        notifications={[
          {
            id: 'cancelled_tx',
            status: 'failed',
            title: '失败',
            description: '用户已取消',
          },
        ]}
        onDismiss={vi.fn()}
      />,
    );

    expect(document.querySelector('.tx-toast-title')).toBeNull();
    expect(screen.getByText('用户已取消')).toBeTruthy();
  });

  it('normalizes wrapped transaction ids before compacting and copying', () => {
    const txHash = `0x${'b'.repeat(64)}`;

    render(
      <TxToastView
        notifications={[
          {
            id: 'wrapped_tx',
            status: 'submitted',
            title: 'Submitted',
            txId: { hash: txHash } as unknown as string,
            explorerUrl: `https://bscscan.com/tx/${txHash}`,
          },
        ]}
        onDismiss={vi.fn()}
      />,
    );

    expect(screen.getByText(`${txHash.slice(0, 6)}...${txHash.slice(-8)}`)).toBeTruthy();
    expect(screen.getByRole('button', { name: '复制交易哈希' }).getAttribute('data-copied')).toBe('false');
  });

  it('does not crash when a transaction toast receives an invalid tx id value', () => {
    render(
      <TxToastView
        notifications={[
          {
            id: 'invalid_tx',
            status: 'submitted',
            title: 'Submitted',
            txId: { value: 'not-a-runtime-tx-id' } as unknown as string,
          },
        ]}
        onDismiss={vi.fn()}
      />,
    );

    expect(screen.getByRole('region', { name: '链上交易提示' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '复制交易哈希' })).toBeNull();
  });

  it('renders Solana history records with generic tx ids and explorer links', () => {
    const onClear = vi.fn();
    render(
      <TradeHistoryDialogView
        open
        records={[
          {
            id: 'sol_history_1',
            status: 'success',
            createdAt: Date.UTC(2026, 5, 2, 12, 0, 0),
            tokenInSymbol: 'SOL',
            tokenOutSymbol: 'USDT',
            amountIn: '1',
            amountOut: '140',
            routeLabel: 'Jupiter',
            chainLabel: 'Solana',
            chainIconSrc: '/assets/chains/sol.svg',
            txId: solanaSignature,
            explorerUrl: `https://solscan.io/tx/${solanaSignature}`,
            explorerIconSrc: '/assets/chains/solscan-logo.png',
          },
        ]}
        onClose={vi.fn()}
        onClear={onClear}
      />,
    );

    expect(screen.getByText('1 SOL')).toBeTruthy();
    expect(screen.getByText('140 USDT')).toBeTruthy();
    expect(screen.getByText('Solana')).toBeTruthy();
    expect(screen.getByText('Jupiter')).toBeTruthy();
    expect(document.querySelector('.trade-history-meta .asset-icon')?.getAttribute('src')).toBe('/assets/chains/sol.svg');
    expect(screen.getByRole('link', { name: '在区块浏览器查看交易' }).getAttribute('href')).toBe(
      `https://solscan.io/tx/${solanaSignature}`,
    );
    expect(document.querySelector('.trade-history-hash .explorer-link-icon')?.getAttribute('src')).toBe(
      '/assets/chains/solscan-logo.png',
    );

    fireEvent.click(screen.getByRole('button', { name: '清空记录' }));
    expect(onClear).toHaveBeenCalledOnce();
  });
});
