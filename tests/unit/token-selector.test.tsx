import { getAddress } from 'viem';
import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'preact/test-utils';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { TokenSelector } from '../../src/ecosystems/evm/components/TokenSelector';
import { getTokenSelectorBalanceTokens } from '../../src/ecosystems/evm/components/TokenSelectorWithBalances';
import { BSC_UNIFIED_HOT_TOKENS } from '../../src/ecosystems/evm/domains/unified/chains/bsc/hot-tokens';
import { ROBINHOOD_HOT_TOKENS } from '../../src/ecosystems/evm/config/profiles/robinhood/tokens';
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

function invalidateChecksum(address: string): string {
  const characters = [...address];
  const index = characters.findIndex((character, characterIndex) => (
    characterIndex >= 2 && /[a-fA-F]/.test(character)
  ));
  if (index < 0) throw new Error('Test address must contain a hexadecimal letter.');
  characters[index] = characters[index] === characters[index]?.toLowerCase()
    ? characters[index]?.toUpperCase()
    : characters[index]?.toLowerCase();
  return characters.join('');
}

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

  it('shows Robinhood hot tokens with local avatars and includes them in balance loading', () => {
    const onSelect = vi.fn();
    renderSelector({ chainId: 4663, selectedToken: undefined, tokens: [], onSelect });
    fireEvent.click(screen.getByRole('tab', { name: '热门代币' }));
    for (const token of ROBINHOOD_HOT_TOKENS) {
      const button = screen.getByRole('button', { name: token.symbol.repeat(2), exact: true });
      expect(button.querySelector('.token-avatar-image')?.getAttribute('src')).toBe(token.logoUrl);
    }
    fireEvent.click(screen.getByRole('button', { name: 'METAMETA', exact: true }));
    expect(onSelect.mock.calls[0]?.[0].address.toLowerCase()).toBe(ROBINHOOD_HOT_TOKENS[0].address);
    const balanceTokens = getTokenSelectorBalanceTokens(4663, [ROBINHOOD_HOT_TOKENS[0]]);
    for (const token of ROBINHOOD_HOT_TOKENS) {
      expect(balanceTokens.filter((candidate) => candidate.address.toLowerCase() === token.address)).toHaveLength(1);
    }
    expect(getTokenSelectorBalanceTokens(56, []).some((token) => token.address === ROBINHOOD_HOT_TOKENS[0].address)).toBe(false);
  });

  it('renders search, common tokens, selected state, and manage action', () => {
    const { container } = renderSelector();

    expect(screen.getByLabelText('搜索名称或合约地址')).toBeTruthy();
    expect(screen.getByText('常用代币')).toBeTruthy();
    expect(screen.getByRole('button', { name: '管理代币' })).toBeTruthy();
    const listedSymbols = Array.from(container.querySelectorAll('.token-list .token-symbol-line strong')).map(
      (node) => node.textContent,
    );
    expect(listedSymbols[0]).toBe('BNB');
    expect(listedSymbols).toContain('BNB');
    expect(listedSymbols).toContain('USDT');
  });

  it('shows the internal listing badge for a contract-discovered token', () => {
    renderSelector({
      tokens: [
        bnb,
        usdt,
        {
          chainId: 56,
          address: '0x02fca66c1d1afb4e2a7884261eb00f63598a7436',
          symbol: 'NVDAB',
          name: 'NVIDIA xStock',
          decimals: 18,
          internalListing: true,
        },
      ],
    });

    expect(screen.getByText('内盘')).toBeTruthy();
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
    const nativeRow = Array.from(container.querySelectorAll('.token-list .token-row'))
      .find((row) => row.querySelector('strong')?.textContent === 'BNB');

    expect(nativeRow?.textContent).toContain('Native Token');
    expect(nativeRow?.textContent).not.toContain('0x0000...00000000');
    expect(nativeRow?.querySelector('.copy-icon-button')).toBeNull();
  });

  it('keeps hot tokens in the full list and uses the local FIST avatar', () => {
    const { container } = renderSelector({ tokens: [bnb, usdt] });
    const listedSymbols = Array.from(container.querySelectorAll('.token-list .token-symbol-line strong')).map(
      (node) => node.textContent,
    );

    expect(listedSymbols).toContain('1Piece');
    expect(listedSymbols).toContain('FIST');

    fireEvent.click(screen.getByRole('tab', { name: '热门代币' }));
    const fistButton = screen.getByRole('button', { name: 'FISTFIST' });
    expect(fistButton.querySelector('.token-avatar-image')?.getAttribute('src')).toBe('/assets/tokens/56/fist.webp');
  });

  it('prefetches every BSC hot token balance when the selector opens', () => {
    const balanceTokens = getTokenSelectorBalanceTokens(56, [bnb, usdt]);
    const addresses = balanceTokens.map((token) => token.address.toLowerCase());
    const uniqueAddresses = new Set(addresses);

    expect(uniqueAddresses.size).toBe(addresses.length);
    expect(addresses.slice(0, BSC_UNIFIED_HOT_TOKENS.length)).toEqual(
      BSC_UNIFIED_HOT_TOKENS.map((token) => token.address),
    );
    for (const token of BSC_UNIFIED_HOT_TOKENS) {
      expect(addresses).toContain(token.address);
    }
    expect(getTokenSelectorBalanceTokens(1, [bnb]).map((token) => token.address.toLowerCase()))
      .not.toContain(BSC_UNIFIED_HOT_TOKENS[0]!.address);
  });

  it('内盘币对标签位于自定义右侧，默认显示主币、募集币与常用代币入口', () => {
    const mainToken: Token = {
      chainId: 56,
      address: '0x2222222222222222222222222222222222222222',
      symbol: 'MAIN',
      decimals: 18,
    };
    const { container } = renderSelector({
      selectedToken: usdt,
      tokens: [custom, usdt, mainToken, bnb],
      pairTokens: [mainToken, usdt, mainToken],
    });

    const pairTab = screen.getByRole('tab', { name: '币对' });
    expect(pairTab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      '常用代币',
      '热门代币',
      '全部代币',
      '自定义',
      '币对',
    ]);
    expect(screen.getByText('常用代币')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^BNB/ })).toBeTruthy();
    expect(Array.from(container.querySelectorAll('.token-list .token-symbol-line strong')).map(
      (node) => node.textContent,
    )).toEqual(['USDT', 'MAIN']);

    fireEvent.input(screen.getByLabelText('搜索名称或合约地址'), { target: { value: 'custom' } });

    expect(screen.queryByRole('tab')).toBeNull();
    expect(container.querySelector('.token-list .token-symbol-line strong')?.textContent).toBe('W');

    fireEvent.input(screen.getByLabelText('搜索名称或合约地址'), { target: { value: '' } });
    expect(screen.getByRole('tab', { name: '全部代币' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('常用代币')).toBeTruthy();
    expect(Array.from(container.querySelectorAll('.token-list .token-symbol-line strong')).map(
      (node) => node.textContent,
    )).toContain('W');
  });

  it('币对异步就绪时不覆盖用户已经选择的全部代币标签', () => {
    const mainToken: Token = {
      chainId: 56,
      address: '0x2222222222222222222222222222222222222222',
      symbol: 'MAIN',
      decimals: 18,
    };
    const rendered = renderSelector({ pairTokens: undefined });

    fireEvent.click(screen.getByRole('tab', { name: '全部代币' }));
    rendered.rerender(
      <TokenSelector
        title="选择支付代币"
        open
        chainId={56}
        selectedToken={bnb}
        tokens={[bnb, usdt, custom, mainToken]}
        pairTokens={[mainToken, usdt]}
        onClose={vi.fn()}
        onSelect={vi.fn()}
        onImportToken={vi.fn()}
        onManage={vi.fn()}
      />,
    );

    expect(screen.getByRole('tab', { name: '全部代币' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: '币对' }).getAttribute('aria-selected')).toBe('false');
  });

  it('只在当前标签范围内置顶已选择代币', () => {
    const mainToken: Token = {
      chainId: 56,
      address: '0x2222222222222222222222222222222222222222',
      symbol: 'MAIN',
      decimals: 18,
    };
    const { container } = renderSelector({
      selectedToken: custom,
      tokens: [bnb, usdt, custom, mainToken],
      pairTokens: [mainToken, usdt],
    });

    expect(Array.from(container.querySelectorAll('.token-list .token-symbol-line strong')).map(
      (node) => node.textContent,
    )).toEqual(['MAIN', 'USDT']);

    fireEvent.click(screen.getByRole('tab', { name: '全部代币' }));
    expect(container.querySelector('.token-list .token-symbol-line strong')?.textContent).toBe('W');

    fireEvent.click(screen.getByRole('tab', { name: '自定义' }));
    expect(container.querySelector('.token-list .token-symbol-line strong')?.textContent).toBe('W');
  });

  it('shows, exposes, and copies the checksum address without changing token identity', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const checksumAddress = getAddress(usdt.address);
    renderSelector();

    fireEvent.input(screen.getByLabelText('搜索名称或合约地址'), { target: { value: 'USDT' } });

    const addressText = screen.getByTitle(checksumAddress);
    expect(addressText.textContent).toBe('0x55d3...B3197955');
    fireEvent.click(screen.getByRole('button', { name: '复制合约地址' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(checksumAddress));
  });

  it('filters tokens by query', () => {
    renderSelector();

    fireEvent.input(screen.getByLabelText('搜索名称或合约地址'), { target: { value: 'custom' } });

    expect(screen.getByText('W')).toBeTruthy();
    expect(screen.queryByText('USDT')).toBeNull();
  });

  it('filters the main token list by custom tokens while keeping search global', () => {
    const { container } = renderSelector();
    const allTab = screen.getByRole('tab', { name: '全部代币' });
    const customTab = screen.getByRole('tab', { name: '自定义' });

    expect(allTab.getAttribute('aria-selected')).toBe('true');
    expect(allTab.getAttribute('tabindex')).toBe('0');
    expect(customTab.getAttribute('aria-selected')).toBe('false');

    fireEvent.click(customTab);

    const customSymbols = Array.from(container.querySelectorAll('.token-list .token-symbol-line strong')).map(
      (node) => node.textContent,
    );
    expect(customSymbols).toEqual(['W']);
    expect(customTab.getAttribute('aria-selected')).toBe('true');
    expect(customTab.getAttribute('tabindex')).toBe('0');

    fireEvent.input(screen.getByLabelText('搜索名称或合约地址'), { target: { value: 'USDT' } });

    expect(screen.queryByRole('tab')).toBeNull();
    expect(container.querySelector('.token-list .token-symbol-line strong')?.textContent).toBe('USDT');
  });

  it('shows the custom-token empty state when no imported tokens exist', () => {
    renderSelector({ tokens: [bnb, usdt] });

    fireEvent.click(screen.getByRole('tab', { name: '自定义' }));

    expect(screen.getByText('暂无自定义代币')).toBeTruthy();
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

  it('does not present an unscheduled or failed balance as permanently loading', () => {
    renderSelector({ walletAccount: '0x1111111111111111111111111111111111111111' });

    fireEvent.input(screen.getByLabelText('搜索名称或合约地址'), { target: { value: 'custom' } });

    expect(screen.queryByRole('status', { name: '余额加载中' })).toBeNull();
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
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(onImportToken).toHaveBeenCalledOnce();
    expect(onSelect).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it('keeps the selector open and reports a quota error when import persistence fails', async () => {
    vi.useFakeTimers();
    const onSelect = vi.fn();
    renderSelector({
      onSelect,
      onImportToken: vi.fn(() => ({ ok: false as const, reason: 'quota' as const })),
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
    fireEvent.click(screen.getByRole('button', { name: '导入' }));
    expect(screen.getByRole('button', { name: '正在保存...' })).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByRole('alert').textContent).toContain('浏览器存储空间已满');
    expect(onSelect).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('normalizes a lowercase import address before resolving and persisting it', async () => {
    vi.useFakeTimers();
    const checksumAddress = getAddress(usdt.address);
    const onImportToken = vi.fn();
    const resolveImportToken = vi.fn(async (
      chainId: number,
      address: `0x${string}`,
    ): Promise<Token> => ({
      chainId,
      address,
      symbol: 'NEW',
      name: 'New Token',
      decimals: 18,
    }));
    renderSelector({
      chainId: 999,
      selectedToken: undefined,
      tokens: [],
      onImportToken,
      resolveImportToken,
    });

    fireEvent.input(screen.getByLabelText('搜索名称或合约地址'), {
      target: { value: usdt.address },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(resolveImportToken).toHaveBeenCalledWith(
      999,
      checksumAddress,
      expect.objectContaining({ knownTokens: [] }),
    );
    expect(screen.getByTitle(checksumAddress).textContent).toBe('0x55d3...B3197955');
    fireEvent.click(screen.getByRole('button', { name: '导入' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(onImportToken).toHaveBeenCalledWith(expect.objectContaining({ address: checksumAddress }));
    vi.useRealTimers();
  });

  it('rejects an unknown mixed-case address with an invalid checksum before probing', async () => {
    vi.useFakeTimers();
    const resolveImportToken = vi.fn();
    const invalidAddress = invalidateChecksum(getAddress(usdt.address));
    renderSelector({
      chainId: 999,
      selectedToken: undefined,
      tokens: [],
      resolveImportToken,
    });

    fireEvent.input(screen.getByLabelText('搜索名称或合约地址'), {
      target: { value: invalidAddress },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(screen.getByText('地址校验和无效。')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '导入' })).toBeNull();
    expect(resolveImportToken).not.toHaveBeenCalled();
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
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ symbol: 'NEW', imported: true }), '4.2');
    vi.useRealTimers();
  });
});
