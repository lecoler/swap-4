import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'preact/test-utils';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { TokenSelector } from '../../src/ecosystems/evm/components/TokenSelector';
import { clearTokenBalanceCache, loadTokenBalances } from '../../src/ecosystems/evm/domains/wallet/token-balances';
import type { CustomTokenImportProbeResult } from '../../src/ecosystems/evm/domains/tokens/custom-token-import-probe';

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

const custom: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'W',
  name: 'W Custom',
  decimals: 18,
  imported: true,
};

function renderSelector(overrides: Partial<Parameters<typeof TokenSelector>[0]> = {}) {
  return render(
    <TokenSelector
      title="选择支付代币"
      open
      chainId={56}
      selectedToken={bnb}
      tokens={[bnb, usdt, custom]}
      onClose={vi.fn()}
      onSelect={vi.fn()}
      onImportToken={vi.fn()}
      onManage={vi.fn()}
      {...overrides}
    />,
  );
}

describe('TokenSelector', () => {
  beforeEach(() => clearTokenBalanceCache());

  it('renders search, common tokens, selected state, and manage action', () => {
    const { container } = renderSelector();

    expect(screen.getByLabelText('搜索名称或合约地址')).toBeTruthy();
    expect(screen.getByText('常用代币')).toBeTruthy();
    expect(screen.getByRole('button', { name: '管理代币' })).toBeTruthy();
    const listedSymbols = Array.from(container.querySelectorAll('.token-list .token-symbol-line strong')).map(
      (node) => node.textContent,
    );
    expect(listedSymbols[0]).toBe('BNB');
    expect(listedSymbols).toContain('USDT');
  });

  it('keeps common tokens in the full token list as a merged supplement', () => {
    const { container } = renderSelector({ tokens: [bnb, custom] });

    const listedSymbols = Array.from(container.querySelectorAll('.token-list .token-symbol-line strong')).map(
      (node) => node.textContent,
    );
    expect(listedSymbols).toContain('USDT');
    expect(listedSymbols.filter((symbol) => symbol === 'BNB')).toHaveLength(1);
  });

  it('shows the native token name instead of zero address and copy action', () => {
    const { container } = renderSelector();
    const nativeRow = container.querySelector('.token-list .token-row');

    expect(nativeRow?.textContent).toContain('Native Token');
    expect(nativeRow?.textContent).not.toContain('0x0000...00000000');
    expect(nativeRow?.querySelector('.copy-icon-button')).toBeNull();
  });

  it('filters tokens by query', () => {
    renderSelector();

    fireEvent.input(screen.getByLabelText('搜索名称或合约地址'), { target: { value: 'custom' } });

    expect(screen.getByText('W')).toBeTruthy();
    expect(screen.queryByText('USDT')).toBeNull();
  });

  it('keeps the manage entry point in the title bar', () => {
    const onManage = vi.fn();
    renderSelector({ onManage });

    fireEvent.click(screen.getByRole('button', { name: '管理代币' }));

    expect(onManage).toHaveBeenCalledOnce();
  });

  it('shows loading while wallet balances are pending', async () => {
    void loadTokenBalances('0x1111111111111111111111111111111111111111', [custom], {
      reader: vi.fn(() => new Promise<{ raw: bigint; formatted: string }>(() => undefined)),
    });
    renderSelector({
      walletAccount: '0x1111111111111111111111111111111111111111',
    });

    fireEvent.input(screen.getByLabelText('搜索名称或合约地址'), { target: { value: 'custom' } });

    await waitFor(() => expect(screen.getByRole('status', { name: '余额加载中' })).toBeTruthy());
  });

  it('shows formatted wallet balance after loading finishes', async () => {
    await loadTokenBalances('0x1111111111111111111111111111111111111111', [custom], {
      reader: vi.fn(async () => ({
        raw: 4200000000000000000n,
        formatted: '4.200000',
      })),
    });
    renderSelector({
      walletAccount: '0x1111111111111111111111111111111111111111',
    });

    fireEvent.input(screen.getByLabelText('搜索名称或合约地址'), { target: { value: 'custom' } });

    await waitFor(() => expect(screen.getByText('4.2')).toBeTruthy());
  });

  it('returns the cached raw balance with the selected token', async () => {
    const owner = '0x1111111111111111111111111111111111111111';
    const onSelect = vi.fn();
    await loadTokenBalances(owner, [custom], {
      reader: vi.fn(async () => ({
        raw: 4200000000000000000n,
        formatted: '4.200000',
      })),
    });
    const { container } = renderSelector({ walletAccount: owner, onSelect });
    const customRow = Array.from(container.querySelectorAll<HTMLButtonElement>('.token-list .token-row'))
      .find((row) => row.querySelector('strong')?.textContent === 'W');

    fireEvent.click(customRow as HTMLButtonElement);

    expect(onSelect).toHaveBeenCalledWith(custom, '4.200000');
  });

  it('shows an import candidate from address search', async () => {
    vi.useFakeTimers();
    const onImportToken = vi.fn();
    const onSelect = vi.fn();
    renderSelector({
      onImportToken,
      onSelect,
      resolveImportToken: vi.fn(async (): Promise<Token> => ({
        chainId: 56,
        address: '0x2222222222222222222222222222222222222222',
        symbol: 'NEW',
        name: 'New Token',
        decimals: 18,
      })),
    });

    fireEvent.input(screen.getByLabelText('搜索名称或合约地址'), {
      target: { value: '0x2222222222222222222222222222222222222222' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(screen.queryByText('未找到代币')).toBeNull();
    expect(screen.getByText('0x2222...22222222')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '导入' }));

    expect(onImportToken).toHaveBeenCalledOnce();
    expect(onSelect).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it('shows and forwards the connected-wallet balance returned by the import probe', async () => {
    vi.useFakeTimers();
    const onSelect = vi.fn();
    renderSelector({
      walletAccount: '0x1111111111111111111111111111111111111111',
      onSelect,
      resolveImportProbe: vi.fn(async (): Promise<CustomTokenImportProbeResult> => ({
        token: {
          chainId: 56,
          address: '0x2222222222222222222222222222222222222222',
          symbol: 'NEW',
          name: 'New Token',
          decimals: 6,
        },
        balance: { raw: 4_200_000n, formatted: '4.2' },
        poolKind: 'routefi',
        probedAt: Date.now(),
      })),
    });

    fireEvent.input(screen.getByLabelText('搜索名称或合约地址'), {
      target: { value: '0x2222222222222222222222222222222222222222' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(screen.getByText('4.2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '导入' }));

    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ symbol: 'NEW', imported: true }), '4.2');
    vi.useRealTimers();
  });
});
