import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { TxToast } from '../../src/ecosystems/evm/components/TxToast';
import { clearTxNotifications, notifyTxSubmitted } from '../../src/ecosystems/evm/domains/tx/tx-notifications';

describe('TxToast', () => {
  afterEach(() => {
    clearTxNotifications();
  });

  it('renders transaction hash links and supports dismissing notifications', async () => {
    const { container } = render(<TxToast />);

    await act(async () => {
      notifyTxSubmitted({
        id: 'tx_1',
        chainId: 56,
        title: '领取收益',
        description: 'PancakeSwap V3',
        txHash: `0x${'a'.repeat(64)}`,
      });
    });

    expect(await screen.findByRole('region', { name: '链上交易提示' })).toBeTruthy();
    expect(screen.getByText('领取收益')).toBeTruthy();
    expect(screen.getByText('BSC')).toBeTruthy();
    expect(container.querySelector('.tx-toast-chain .asset-icon')?.getAttribute('src')).toBe('/assets/chains/bnb.png');
    expect(screen.queryByText('PancakeSwap V3')).toBeNull();
    expect(container.querySelector('.tx-toast-description img')?.getAttribute('src')).toBe('/assets/pools/pancakev3.jpeg');
    const link = screen.getByRole('link', { name: '在区块浏览器查看交易' }) as HTMLAnchorElement;
    expect(link.href).toContain(`https://bscscan.com/tx/0x${'a'.repeat(64)}`);

    fireEvent.click(screen.getByRole('button', { name: '关闭交易提示' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: '链上交易提示' })).toBeNull());
  });

  it('normalizes wrapped transaction hashes before building explorer links', async () => {
    const txHash = `0x${'c'.repeat(64)}` as const;
    render(<TxToast />);

    await act(async () => {
      notifyTxSubmitted({
        id: 'tx_wrapped',
        chainId: 56,
        title: 'Swap Transaction',
        txHash: { hash: txHash } as unknown as `0x${string}`,
      });
    });

    expect(await screen.findByText(`${txHash.slice(0, 6)}...${txHash.slice(-8)}`)).toBeTruthy();
    expect(screen.getByRole('link', { name: '在区块浏览器查看交易' }).getAttribute('href')).toBe(
      `https://bscscan.com/tx/${txHash}`,
    );
  });

  it('compacts and aligns an expert recipient while retaining the full copy value', async () => {
    const recipient = '0x4444444444444444444444444444444444444444';
    const { container } = render(<TxToast />);

    await act(async () => {
      notifyTxSubmitted({
        id: 'tx_recipient',
        chainId: 56,
        title: 'Swap Transaction',
        recipient,
      });
    });

    const label = await screen.findByText('接收地址: 0x4444...44444444');
    expect(label.getAttribute('title')).toBe(recipient);
    expect(label.parentElement?.classList.contains('tx-recipient-line')).toBe(true);
    expect(container.querySelector('.tx-recipient-line .copy-icon-root')).toBeTruthy();
    expect(screen.getByRole('button', { name: '复制接收地址' })).toBeTruthy();
  });
});
