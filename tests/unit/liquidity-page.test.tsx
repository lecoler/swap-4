import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearPriceCache } from '../../src/ecosystems/evm/domains/market/price-cache';
import { clearLiquidityAdapterRegistry, registerLiquidityAdapter } from '../../src/ecosystems/evm/features/liquidity/adapters/liquidity-adapter-registry';
import { LiquidityPage } from '../../src/ecosystems/evm/features/liquidity/page/LiquidityPage';
import { globalRefreshScheduler } from '../../src/shared/scheduler/global-refresh-scheduler';
import { clearTxNotifications, getTxNotifications } from '../../src/ecosystems/evm/domains/tx/tx-notifications';
import { storeSlippageBps } from '../../src/shared/settings/slippage';
import { readSwapApprovalMode } from '../../src/ecosystems/evm/domains/wallet/swap-approval-mode';

const handlerPricesMock = vi.hoisted(() => vi.fn());
const loadTokenBalancesMock = vi.hoisted(() => vi.fn());
const publicReadClientMock = vi.hoisted(() => ({
  readContract: vi.fn(),
  estimateGas: vi.fn(),
  waitForTransactionReceipt: vi.fn(),
}));

vi.mock('../../src/ecosystems/evm/domains/handler/handler-token-price-client', () => ({
  HandlerTokenPriceClient: class {
    getTokenPrices = handlerPricesMock;
  },
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/token-balances', () => ({
  loadTokenBalances: loadTokenBalancesMock,
  getTokenBalanceSnapshot: (_owner: string, tokens: Array<{ chainId: number; address: string }>) => ({
    balances: Object.fromEntries(tokens.map((token) => [
      `${token.chainId}:${token.address.toLowerCase()}`,
      { raw: 1000000000000000000000000n, formatted: '1000000' },
    ])),
    states: Object.fromEntries(tokens.map((token) => [`${token.chainId}:${token.address.toLowerCase()}`, 'fresh'])),
  }),
  subscribeTokenBalanceCache: () => () => undefined,
}));

vi.mock('../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({
  createPublicReadClient: vi.fn(() => publicReadClientMock),
  createPublicEstimateGasClient: vi.fn(() => publicReadClientMock),
}));

const WBNB_ADDRESS = '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';
const USDT_ADDRESS = '0x55d398326f99059ff775485246999027b3197955';

function mockHandlerPrices(prices: Record<string, number>) {
  handlerPricesMock.mockResolvedValue(Object.fromEntries(Object.entries(prices).map(([address, price]) => [address.toLowerCase(), price])));
}

async function selectBnbUsdtPair() {
  fireEvent.click(screen.getAllByRole('button', { name: '选择代币' })[0]);
  await waitFor(() => expect(screen.getAllByText('BNB').length).toBeGreaterThan(0));
  fireEvent.click(screen.getAllByText('BNB')[0]);
  fireEvent.click(screen.getByRole('button', { name: '选择代币' }));
  await waitFor(() => expect(screen.getAllByText('USDT').length).toBeGreaterThan(0));
  fireEvent.click(screen.getAllByText('USDT')[0]);
}

function queryPair() {
  fireEvent.click(screen.getByRole('button', { name: '查询' }));
}

function clickAddLiquidityTab() {
  fireEvent.click(screen.getByRole('tab', { name: '添加流动性' }));
}

async function openAddLiquidityTab() {
  clickAddLiquidityTab();
  await waitFor(() => expect(screen.queryByRole('status', { name: '加载中' })).toBeNull());
}

function openManageLiquidityTab() {
  fireEvent.click(screen.getByRole('tab', { name: '管理流动性' }));
}

function expectTextIncludes(text: string) {
  const normalize = (value: string) => value.replace(/\s/g, '');
  expect(normalize(document.body.textContent ?? '')).toContain(normalize(text));
}

describe('LiquidityPage', () => {
  beforeEach(() => {
    localStorage.clear();
    clearTxNotifications();
    clearPriceCache();
    handlerPricesMock.mockReset();
    loadTokenBalancesMock.mockReset();
    publicReadClientMock.estimateGas.mockReset().mockResolvedValue(100_000n);
    publicReadClientMock.readContract.mockReset();
    publicReadClientMock.readContract.mockResolvedValue((1n << 256n) - 1n);
    publicReadClientMock.waitForTransactionReceipt.mockReset();
    publicReadClientMock.waitForTransactionReceipt.mockResolvedValue({ status: 'success' });
    loadTokenBalancesMock.mockImplementation(async (_owner: string, tokens: Array<{ chainId: number; address: string }>) =>
      Object.fromEntries(
        tokens.map((token) => [
          `${token.chainId}:${token.address.toLowerCase()}`,
          { raw: 1000000000000000000000000n, formatted: '1000000' },
        ]),
      ),
    );
    mockHandlerPrices({});
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response('{}', { status: 200 });
      }),
    );
  });

  afterEach(() => {
    globalRefreshScheduler.clearTasks();
    clearLiquidityAdapterRegistry();
    vi.unstubAllGlobals();
  });

  it('reuses the shared token selector for token A and token B', async () => {
    render(<LiquidityPage chainId={56} />);

    expect(screen.getAllByAltText('PancakeSwap V2').length).toBeGreaterThan(0);
    expect(screen.getAllByText('V2').length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: '选择代币' })[0]);

    expect(await screen.findByRole('dialog', { name: '选择代币 A' })).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText('BNB').length).toBeGreaterThan(0));

    fireEvent.click(screen.getAllByText('BNB')[0]);
    expect(screen.getByRole('button', { name: 'BNB' })).toBeTruthy();
  });

  it('opens the shared settings dialog from the liquidity tab bar', async () => {
    const onThemeChange = vi.fn();
    render(<LiquidityPage chainId={56} themeMode="light" onThemeChange={onThemeChange} />);

    fireEvent.click(screen.getByRole('button', { name: '设置' }));

    expect(await screen.findByRole('dialog', { name: '设置' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: '深色模式' })).toBeTruthy();
    const gasSavingSwitch = screen.getByRole('switch', { name: '节省 Gas' });
    expect((gasSavingSwitch as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('当前钱包环境不支持')).toBeTruthy();
    expect(screen.getByRole('group', { name: '默认交易速度（GWEI）' })).toBeTruthy();
    expect(screen.getByRole('group', { name: '滑点上限' })).toBeTruthy();
    const preciseApprovalSwitch = screen.getByRole('switch', { name: '精准授权' });
    expect(preciseApprovalSwitch.getAttribute('aria-checked')).toBe('false');
    expect((screen.getByRole('button', { name: '连接钱包后查看' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('switch', { name: '深色模式' }));
    expect(onThemeChange).toHaveBeenCalledWith('dark');
  });

  it('persists the shared precise approval setting from the liquidity dialog', async () => {
    render(<LiquidityPage chainId={56} />);
    fireEvent.click(screen.getByRole('button', { name: '设置' }));

    const preciseApprovalSwitch = await screen.findByRole('switch', { name: '精准授权' });
    fireEvent.click(preciseApprovalSwitch);
    expect(preciseApprovalSwitch.getAttribute('aria-checked')).toBe('true');
    expect(readSwapApprovalMode()).toBe('exact');

    fireEvent.click(preciseApprovalSwitch);
    expect(preciseApprovalSwitch.getAttribute('aria-checked')).toBe('false');
    expect(readSwapApprovalMode()).toBe('unlimited');
  });

  it('shows the active slippage on the add panel and opens settings for editing', async () => {
    render(<LiquidityPage chainId={56} />);
    await openAddLiquidityTab();

    const slippageEntry = screen.getByRole('button', { name: '编辑滑点上限: 0.5%' });
    expect(slippageEntry.textContent).toContain('滑点上限');
    expect(slippageEntry.textContent).toContain('0.5%');

    fireEvent.click(slippageEntry);
    fireEvent.click(await screen.findByRole('button', { name: '5%' }));
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

    expect(screen.getByRole('button', { name: '编辑滑点上限: 5%' })).toBeTruthy();
  });

  it('highlights a high-risk slippage value on the add panel', async () => {
    storeSlippageBps(8000);
    render(<LiquidityPage chainId={56} />);
    await openAddLiquidityTab();

    expect(screen.getByRole('button', { name: '编辑滑点上限: 80%' }).classList).toContain('high-risk');
  });

  it('opens approval management from liquidity settings and returns to settings', async () => {
    const onBlockingModalChange = vi.fn();
    const provider = { request: vi.fn(async () => '0x3b9aca00') };
    render(
      <LiquidityPage
        chainId={56}
        wallet={{
          account: '0x1111111111111111111111111111111111111111',
          chainId: 56,
          walletId: 'injected',
          provider,
        } as never}
        onBlockingModalChange={onBlockingModalChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(await screen.findByRole('button', { name: '授权管理' }));

    expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull();
    expect(await screen.findByRole('dialog', { name: '授权管理' })).toBeTruthy();
    expect(onBlockingModalChange).toHaveBeenLastCalledWith(true);

    fireEvent.click(screen.getByRole('button', { name: '返回设置' }));

    expect(await screen.findByRole('dialog', { name: '设置' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: '授权管理' })).toBeNull();
  });

  it('swaps the previous token out when the other side selects the same token', async () => {
    render(<LiquidityPage chainId={56} />);

    fireEvent.click(screen.getAllByRole('button', { name: '选择代币' })[0]);
    await waitFor(() => expect(screen.getAllByText('BNB').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('BNB')[0]);

    fireEvent.click(screen.getByRole('button', { name: '选择代币' }));
    await waitFor(() => expect(screen.getAllByText('BNB').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('BNB')[0]);

    expect(screen.getByRole('button', { name: 'BNB' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '选择代币' })).toBeTruthy();
  });

  it('shows BNB Chain Uniswap V2/V3 DEX options', async () => {
    render(<LiquidityPage chainId={56} />);

    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));

    expect(await screen.findByRole('option', { name: 'Uniswap V2' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Uniswap V3' })).toBeTruthy();
  });

  it('shows only Uniswap V2/V3 on Base and defaults V3 to 0.3%', async () => {
    render(<LiquidityPage chainId={8453} />);

    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    const uniswapV2 = await screen.findByRole('option', { name: 'Uniswap V2' });
    const uniswapV3 = screen.getByRole('option', { name: 'Uniswap V3' });

    expect(uniswapV2).toBeTruthy();
    expect(uniswapV3).toBeTruthy();
    expect(screen.queryByRole('option', { name: /PancakeSwap|FST/ })).toBeNull();

    fireEvent.click(uniswapV3);
    const feeGroup = screen.getByRole('group', { name: '费率档位' });
    expect(within(feeGroup).getAllByRole('button').map((button) => button.textContent)).toEqual([
      '0.3%',
      '0.05%',
      '0.01%',
      '1%',
    ]);
    expect(screen.getByRole('button', { name: '0.3%' }).classList.contains('active')).toBe(true);
  });

  it('shows V3 fee tiers as external pill buttons', async () => {
    render(<LiquidityPage chainId={56} />);

    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));

    const feeGroup = screen.getByRole('group', { name: '费率档位' });
    const lowFeeButton = screen.getByRole('button', { name: '0.01%' });
    const mediumFeeButton = screen.getByRole('button', { name: '0.25%' });

    expect(feeGroup).toBeTruthy();
    expect(screen.queryByRole('button', { name: '费率档位' })).toBeNull();
    expect(lowFeeButton.classList.contains('active')).toBe(true);

    fireEvent.click(mediumFeeButton);

    expect(mediumFeeButton.classList.contains('active')).toBe(true);
  });

  it('does not expose abandoned V4 liquidity DEX options', async () => {
    render(<LiquidityPage chainId={56} />);

    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));

    expect(screen.queryByRole('option', { name: 'PancakeSwap Infinity' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'Uniswap V4' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'CL 0.0067%' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bin 0.0067%' })).toBeNull();
  });

  it('shows a lightweight loading state before rendering the add liquidity panel', async () => {
    render(<LiquidityPage chainId={56} />);

    clickAddLiquidityTab();

    expect(screen.getByRole('status', { name: '加载中' })).toBeTruthy();
    expect(screen.queryByText('加载中')).toBeNull();
    expect(await screen.findByRole('button', { name: '请选择代币' }, { timeout: 2_000 })).toBeTruthy();
  });

  it('loads the selected dex adapter only after both tokens are selected', async () => {
    const getPool = vi.fn(async () => ({
      status: 'exists' as const,
      poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
    }));
    registerLiquidityAdapter('pancake-v2', async () => ({
      dexType: 'pancake-v2',
      getPool,
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    fireEvent.click(screen.getAllByRole('button', { name: '选择代币' })[0]);
    await waitFor(() => expect(screen.getAllByText('BNB').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('BNB')[0]);
    expect(getPool).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '选择代币' }));
    await waitFor(() => expect(screen.getAllByText('USDT').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('USDT')[0]);

    expect(getPool).not.toHaveBeenCalled();
    queryPair();

    await waitFor(() => expect(getPool).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('tab', { name: '添加流动性' })).toBeTruthy();
    expect(screen.queryByText(/交易对已创建/)).toBeNull();
  });

  it('reads user position after an existing pair is found and wallet is connected', async () => {
    const getUserPosition = vi.fn(async () => ({
      hasPosition: true,
      lpBalance: '1000000000000000000',
      shareBps: 2500,
      withdrawable0: '1000000000000000000',
      withdrawable1: '2000000000000000000',
    }));
    registerLiquidityAdapter('pancake-v2', async () => ({
      dexType: 'pancake-v2',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: '0x0000000000000000000000000000000000000000' as const,
        token1: '0x55d398326f99059ff775485246999027b3197955' as const,
      })),
      getUserPosition,
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(
      <LiquidityPage
        chainId={56}
        wallet={{
          account: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          chainId: 56,
          walletId: 'injected',
          provider: { request: vi.fn(async () => '0x3b9aca00') },
        } as never}
      />,
    );
    await selectBnbUsdtPair();
    queryPair();

    await waitFor(() => expect(getUserPosition).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/LP 余额/)).toBeTruthy();
    expect(screen.getByText(/池子份额/)).toBeTruthy();
    expect(screen.getByText('可撤出 BNB')).toBeTruthy();
    expect(screen.getByText('可撤出 USDT')).toBeTruthy();
    expect(await screen.findByText('你将获得')).toBeTruthy();

    fireEvent.input(screen.getByLabelText('撤出比例'), { target: { value: '50' } });
    expect(screen.getByText('0.5')).toBeTruthy();
  });

  it('shows an add liquidity shortcut instead of the remove form when the wallet has no position', async () => {
    registerLiquidityAdapter('pancake-v2', async () => ({
      dexType: 'pancake-v2',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
      })),
      getUserPosition: vi.fn(async () => ({ hasPosition: false })),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(
      <LiquidityPage
        chainId={56}
        wallet={{
          account: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          chainId: 56,
          walletId: 'injected',
          provider: { request: vi.fn(async () => '0x3b9aca00') },
        } as never}
      />,
    );
    await selectBnbUsdtPair();
    queryPair();

    expect(await screen.findByText('当前钱包暂无该交易对仓位。')).toBeTruthy();
    expect(screen.queryByRole('slider', { name: '撤出比例' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '添加流动性' }));
    expect(screen.getByRole('tab', { name: '添加流动性' }).getAttribute('aria-selected')).toBe('true');
  });

  it('keeps add liquidity available for a missing V2 pair', async () => {
    registerLiquidityAdapter('pancake-v2', async () => ({
      dexType: 'pancake-v2',
      getPool: vi.fn(async () => ({ status: 'missing' as const })),
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    await selectBnbUsdtPair();
    await openAddLiquidityTab();

    expect(await screen.findByRole('button', { name: '请输入金额' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('status', { name: '正在查询交易对' })).toBeNull());
    const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    fireEvent.input(amountInputs[0], { target: { value: '1' } });
    fireEvent.input(amountInputs[1], { target: { value: '600' } });

    expect(screen.getByText('创建初始价格')).toBeTruthy();
    expect(screen.getByText('600 USDT')).toBeTruthy();
    expect(screen.getByText('0.001667 BNB')).toBeTruthy();

    openManageLiquidityTab();
    expect(screen.getByRole('button', { name: '查询' })).toBeTruthy();
  });

  it('auto-fills the counter token amount for an existing V2 pair', async () => {
    registerLiquidityAdapter('pancake-v2', async () => ({
      dexType: 'pancake-v2',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c' as const,
        token1: '0x55d398326f99059ff775485246999027b3197955' as const,
        reserve0: '100000000000000000000',
        reserve1: '60000000000000000000000',
      })),
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    await selectBnbUsdtPair();
    await openAddLiquidityTab();
    await waitFor(() => expect(screen.queryByRole('status', { name: '正在查询交易对' })).toBeNull());

    const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    fireEvent.input(amountInputs[0], { target: { value: '1' } });

    await waitFor(() => expect(amountInputs[1].value).toBe('600'));
  });

  it('passes the liquidity settings slippage to the V2 add transaction', async () => {
    const buildAddLiquidityTx = vi.fn(async () => ({
      to: '0x2222222222222222222222222222222222222222' as const,
      data: '0x1234' as const,
      description: 'add liquidity',
    }));
    registerLiquidityAdapter('pancake-v2', async () => ({
      dexType: 'pancake-v2',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: WBNB_ADDRESS as `0x${string}`,
        token1: USDT_ADDRESS as `0x${string}`,
        reserve0: '100000000000000000000',
        reserve1: '60000000000000000000000',
      })),
      getUserPosition: vi.fn(async () => ({ hasPosition: false })),
      buildAddLiquidityTx,
      buildRemoveLiquidityTx: vi.fn(),
    }));
    const provider = {
      request: vi.fn(async ({ method }: { method: string }) => {
        if (method === 'eth_chainId') return '0x38';
        if (method === 'eth_gasPrice') return '0x3b9aca00';
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
        if (method === 'eth_sendTransaction') return `0x${'c'.repeat(64)}`;
        return null;
      }),
    };

    render(
      <LiquidityPage
        chainId={56}
        wallet={{
          account: '0x1111111111111111111111111111111111111111',
          chainId: 56,
          walletId: 'injected',
          provider,
        } as never}
      />,
    );
    await selectBnbUsdtPair();
    await openAddLiquidityTab();
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(await screen.findByRole('button', { name: '5%' }));
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

    const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    fireEvent.input(amountInputs[0], { target: { value: '1' } });
    await waitFor(() => expect(amountInputs[1].value).toBe('600'));
    const submit = await screen.findByRole('button', { name: '添加流动性' });
    await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(submit);

    await waitFor(() => expect(buildAddLiquidityTx).toHaveBeenCalledWith(expect.objectContaining({ slippageBps: 500 })));
  });

  it('rechecks the latest ERC-20 balance before opening the wallet transaction', async () => {
    const buildAddLiquidityTx = vi.fn(async () => ({
      to: '0x2222222222222222222222222222222222222222' as const,
      data: '0x1234' as const,
      description: 'add liquidity',
    }));
    registerLiquidityAdapter('pancake-v2', async () => ({
      dexType: 'pancake-v2',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: WBNB_ADDRESS as `0x${string}`,
        token1: USDT_ADDRESS as `0x${string}`,
        reserve0: '100000000000000000000',
        reserve1: '60000000000000000000000',
      })),
      getUserPosition: vi.fn(async () => ({ hasPosition: false })),
      buildAddLiquidityTx,
      buildRemoveLiquidityTx: vi.fn(),
    }));
    publicReadClientMock.readContract.mockImplementation(async (request: { functionName: string }) => (
      request.functionName === 'balanceOf'
        ? 599999999999999999999n
        : (1n << 256n) - 1n
    ));
    const provider = { request: vi.fn() };

    render(
      <LiquidityPage
        chainId={56}
        wallet={{
          account: '0x1111111111111111111111111111111111111111',
          chainId: 56,
          walletId: 'injected',
          provider,
        } as never}
      />,
    );
    await selectBnbUsdtPair();
    await openAddLiquidityTab();
    const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    fireEvent.input(amountInputs[0], { target: { value: '1' } });
    await waitFor(() => expect(amountInputs[1].value).toBe('600'));
    fireEvent.click(await screen.findByRole('button', { name: '添加流动性' }));

    await waitFor(() => expect(document.body.textContent).toContain('余额不足'));
    expect(provider.request).not.toHaveBeenCalled();
    await waitFor(() => expect(loadTokenBalancesMock).toHaveBeenCalledWith(
      '0x1111111111111111111111111111111111111111',
      expect.any(Array),
      { force: true },
    ));
  });

  it('shows guarded add liquidity button states before submission', async () => {
    render(<LiquidityPage chainId={56} />);
    await openAddLiquidityTab();
    expect((screen.getByRole('button', { name: '请选择代币' }) as HTMLButtonElement).disabled).toBe(true);

    await selectBnbUsdtPair();
    expect(((await screen.findByRole('button', { name: '请输入金额' })) as HTMLButtonElement).disabled).toBe(true);

    const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    fireEvent.input(amountInputs[0], { target: { value: '0.0.1212' } });
    fireEvent.input(amountInputs[1], { target: { value: '1' } });
    expect((screen.getByRole('button', { name: '请输入有效金额' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.input(amountInputs[0], { target: { value: '1' } });
    expect((screen.getByRole('button', { name: '请连接钱包' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it.each([
    {
      receiptStatus: 'success' as const,
      expectedTab: '管理流动性',
      expectedNotificationStatus: 'success',
    },
    {
      receiptStatus: 'reverted' as const,
      expectedTab: '添加流动性',
      expectedNotificationStatus: 'failed',
    },
  ])(
    'switches tabs only when a new liquidity transaction receipt is $receiptStatus',
    async ({ receiptStatus, expectedTab, expectedNotificationStatus }) => {
      const txHash = `0x${'a'.repeat(64)}` as const;
      const buildAddLiquidityTx = vi.fn(async () => ({
        to: '0x2222222222222222222222222222222222222222' as const,
        data: '0x1234' as const,
        description: 'add liquidity',
      }));
      registerLiquidityAdapter('pancake-v2', async () => ({
        dexType: 'pancake-v2',
        getPool: vi.fn(async () => ({
          status: 'exists' as const,
          poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
          token0: WBNB_ADDRESS as `0x${string}`,
          token1: USDT_ADDRESS as `0x${string}`,
          reserve0: '100000000000000000000',
          reserve1: '60000000000000000000000',
        })),
        getUserPosition: vi.fn(async () => ({ hasPosition: false })),
        buildAddLiquidityTx,
        buildRemoveLiquidityTx: vi.fn(),
      }));
      let resolveReceipt: ((receipt: { status: 'success' | 'reverted' }) => void) | undefined;
      publicReadClientMock.waitForTransactionReceipt.mockImplementationOnce(
        () => new Promise<{ status: 'success' | 'reverted' }>((resolve) => {
          resolveReceipt = resolve;
        }),
      );
      const provider = {
        request: vi.fn(async ({ method }: { method: string }) => {
          if (method === 'eth_chainId') return '0x38';
          if (method === 'eth_gasPrice') return '0x3b9aca00';
          if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
          if (method === 'eth_sendTransaction') return txHash;
          return null;
        }),
      };

      render(
        <LiquidityPage
          chainId={56}
          wallet={{
            account: '0x1111111111111111111111111111111111111111',
            chainId: 56,
            walletId: 'injected',
            provider,
          } as never}
        />,
      );
      await selectBnbUsdtPair();
      await openAddLiquidityTab();
      await waitFor(() => expect(screen.queryByRole('status', { name: '正在查询交易对' })).toBeNull());

      const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
      fireEvent.input(amountInputs[0], { target: { value: '1' } });
      await waitFor(() => expect(amountInputs[1].value).toBe('600'));
      fireEvent.click(await screen.findByRole('button', { name: '添加流动性' }));

      await waitFor(() => expect(buildAddLiquidityTx).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(publicReadClientMock.waitForTransactionReceipt).toHaveBeenCalledWith({ hash: txHash }));
      expect(screen.getByRole('tab', { name: '添加流动性' }).getAttribute('aria-selected')).toBe('true');
      resolveReceipt?.({ status: receiptStatus });
      await waitFor(() => expect(getTxNotifications()[0]?.status).toBe(expectedNotificationStatus));
      expect(screen.getByRole('tab', { name: expectedTab }).getAttribute('aria-selected')).toBe('true');
    },
  );

  it('rechecks allowances before the final add transaction when an approval was revoked', async () => {
    const txHash = `0x${'b'.repeat(64)}` as const;
    const buildAddLiquidityTx = vi.fn(async () => ({
      to: '0x2222222222222222222222222222222222222222' as const,
      data: '0x1234' as const,
      description: 'add liquidity',
    }));
    registerLiquidityAdapter('pancake-v2', async () => ({
      dexType: 'pancake-v2',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: WBNB_ADDRESS as `0x${string}`,
        token1: USDT_ADDRESS as `0x${string}`,
        reserve0: '100000000000000000000',
        reserve1: '60000000000000000000000',
      })),
      getUserPosition: vi.fn(async () => ({ hasPosition: false })),
      buildAddLiquidityTx,
      buildRemoveLiquidityTx: vi.fn(),
    }));
    const allowanceValues = [0n, 0n, (1n << 256n) - 1n, 0n];
    publicReadClientMock.readContract.mockImplementation(async (request: { functionName: string }) => (
      request.functionName === 'balanceOf'
        ? (1n << 256n) - 1n
        : allowanceValues.shift() ?? 0n
    ));
    const provider = {
      request: vi.fn(async ({ method }: { method: string }) => {
        if (method === 'eth_chainId') return '0x38';
        if (method === 'eth_gasPrice') return '0x3b9aca00';
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
        if (method === 'eth_sendTransaction') return txHash;
        return null;
      }),
    };

    render(
      <LiquidityPage
        chainId={56}
        wallet={{
          account: '0x1111111111111111111111111111111111111111',
          chainId: 56,
          walletId: 'injected',
          provider,
        } as never}
      />,
    );
    await selectBnbUsdtPair();
    await openAddLiquidityTab();
    await waitFor(() => expect(screen.queryByRole('status', { name: '正在查询交易对' })).toBeNull());

    const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    fireEvent.input(amountInputs[0], { target: { value: '1' } });
    await waitFor(() => expect(amountInputs[1].value).toBe('600'));
    fireEvent.click(await screen.findByRole('button', { name: '添加流动性' }));
    fireEvent.click(await screen.findByRole('button', { name: '授权 USDT' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '确认添加流动性' })).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: '确认添加流动性' }));

    await waitFor(() => expect(screen.getByRole('button', { name: '授权 USDT' })).toBeTruthy());
    const sendCalls = provider.request.mock.calls.filter(([request]) => request.method === 'eth_sendTransaction');
    expect(sendCalls).toHaveLength(1);
    expect(buildAddLiquidityTx).toHaveBeenCalledTimes(1);
    expect(publicReadClientMock.readContract).toHaveBeenCalledTimes(8);
  });

  it('rebuilds the add transaction after approvals instead of reusing the old deadline snapshot', async () => {
    const buildAddLiquidityTx = vi.fn(async () => ({
      to: '0x2222222222222222222222222222222222222222' as const,
      data: buildAddLiquidityTx.mock.calls.length === 1 ? '0x1234' as const : '0x5678' as const,
      description: 'add liquidity',
    }));
    registerLiquidityAdapter('pancake-v2', async () => ({
      dexType: 'pancake-v2',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: WBNB_ADDRESS as `0x${string}`,
        token1: USDT_ADDRESS as `0x${string}`,
        reserve0: '100000000000000000000',
        reserve1: '60000000000000000000000',
      })),
      getUserPosition: vi.fn(async () => ({ hasPosition: false })),
      buildAddLiquidityTx,
      buildRemoveLiquidityTx: vi.fn(),
    }));
    const allowanceValues = [0n, 0n, (1n << 256n) - 1n, (1n << 256n) - 1n];
    publicReadClientMock.readContract.mockImplementation(async (request: { functionName: string }) => (
      request.functionName === 'balanceOf'
        ? (1n << 256n) - 1n
        : allowanceValues.shift() ?? 0n
    ));
    const provider = {
      request: vi.fn(async ({ method }: { method: string }) => {
        if (method === 'eth_chainId') return '0x38';
        if (method === 'eth_gasPrice') return '0x3b9aca00';
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
        if (method === 'eth_sendTransaction') return `0x${'e'.repeat(64)}`;
        return null;
      }),
    };

    render(
      <LiquidityPage
        chainId={56}
        wallet={{
          account: '0x1111111111111111111111111111111111111111',
          chainId: 56,
          walletId: 'injected',
          provider,
        } as never}
      />,
    );
    await selectBnbUsdtPair();
    await openAddLiquidityTab();
    const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    fireEvent.input(amountInputs[0], { target: { value: '1' } });
    await waitFor(() => expect(amountInputs[1].value).toBe('600'));

    fireEvent.click(await screen.findByRole('button', { name: '添加流动性' }));
    fireEvent.click(await screen.findByRole('button', { name: '授权 USDT' }));
    fireEvent.click(await screen.findByRole('button', { name: '确认添加流动性' }));

    await waitFor(() => expect(buildAddLiquidityTx).toHaveBeenCalledTimes(2));
    const sendCalls = provider.request.mock.calls.filter(([request]) => request.method === 'eth_sendTransaction');
    expect(sendCalls).toHaveLength(2);
    expect((sendCalls[1][0] as unknown as { params: Array<{ data: string }> }).params[0].data).toBe('0x5678');
  });

  it('keeps the add tab active and clears amounts when the pair changes', async () => {
    render(<LiquidityPage chainId={56} />);
    await selectBnbUsdtPair();
    await openAddLiquidityTab();

    const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    fireEvent.input(amountInputs[0], { target: { value: '1' } });
    expect(amountInputs[0].value).toBe('1');

    fireEvent.click(screen.getAllByRole('button', { name: 'USDT' })[0]);
    await waitFor(() => expect(screen.getAllByText('USDC').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('USDC')[0]);

    expect(screen.getByRole('tab', { name: '添加流动性' }).getAttribute('aria-selected')).toBe('true');
    const nextAmountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    expect(nextAmountInputs[0].value).toBe('');
    expect(nextAmountInputs[1].value).toBe('');
  });

  it('keeps the manage tab active and clears old query state when the pair changes', async () => {
    registerLiquidityAdapter('pancake-v2', async () => ({
      dexType: 'pancake-v2',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
      })),
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    await selectBnbUsdtPair();
    queryPair();
    await screen.findByText('连接钱包后可查看你的流动性仓位。');

    fireEvent.click(screen.getByRole('button', { name: 'USDT' }));
    await waitFor(() => expect(screen.getAllByText('USDC').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('USDC')[0]);

    expect(screen.getByRole('tab', { name: '管理流动性' }).getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByText('请选择代币 A 和代币 B 后查询交易对。')).toBeTruthy();
  });

  it('shows USD valuations in the add liquidity amount boxes', async () => {
    mockHandlerPrices({
      [WBNB_ADDRESS]: 600,
      [USDT_ADDRESS]: 1,
    });
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/simple/networks/bsc/token_price/')) {
        return new Response(
          JSON.stringify({
            data: {
              attributes: {
                token_prices: {
                  '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c': '600',
                  '0x55d398326f99059ff775485246999027b3197955': '1',
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    });
    registerLiquidityAdapter('pancake-v2', async () => ({
      dexType: 'pancake-v2',
      getPool: vi.fn(async () => ({ status: 'missing' as const })),
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    await selectBnbUsdtPair();
    await openAddLiquidityTab();
    const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    fireEvent.input(amountInputs[0], { target: { value: '2' } });
    fireEvent.input(amountInputs[1], { target: { value: '5' } });

    await waitFor(() => expect(document.body.textContent).toContain('$1200'));
    expect(document.body.textContent).toContain('$5');
  });

  it('asks for an initial price before adding liquidity to a missing V3 pool', async () => {
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({ status: 'missing' as const })),
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    await openAddLiquidityTab();

    await waitFor(() => expect(screen.getByText('初始价格')).toBeTruthy());
    expect(screen.getByText('1 USDT =')).toBeTruthy();
    expect(screen.getAllByText('BNB').length).toBeGreaterThan(0);
    expect(screen.getByText('该 V3 池还未创建。')).toBeTruthy();
    expect(screen.getByText('价格区间')).toBeTruthy();
    expect(screen.getAllByText('初始价格')).toHaveLength(1);
    expect(document.body.textContent).not.toContain('价格区间（1 USDT = ? BNB）');
    expect(document.body.textContent).not.toContain('请先设置初始兑换比例');
    expect(document.body.textContent).not.toContain('设置价格范围');
    expect(document.body.textContent).not.toContain('设置初始价格');
    expect(screen.getByRole('button', { name: '请输入金额' })).toBeTruthy();
  });

  it('switches the V3 initial price quote denominator without changing the canonical pool price', async () => {
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({ status: 'missing' as const })),
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    await openAddLiquidityTab();

    const directionButton = await screen.findByRole('button', { name: '切换汇率分母' });
    expect(directionButton.closest('.v3-simple-section-title')).toBeTruthy();
    fireEvent.click(directionButton);
    expect(screen.getByText('1 BNB =')).toBeTruthy();
    const invertedInput = screen.getByLabelText('初始价格（1 BNB = ? USDT）') as HTMLInputElement;
    fireEvent.input(invertedInput, { target: { value: '600' } });
    await waitFor(() => expect(invertedInput.value).toBe('600'));

    fireEvent.click(screen.getByRole('button', { name: '切换汇率分母' }));
    const canonicalInput = screen.getByLabelText('初始价格（1 USDT = ? BNB）') as HTMLInputElement;
    await waitFor(() => expect(canonicalInput.value).toBe('0.0016666667'));
  });

  it('fills the missing V3 pool initial price from market prices', async () => {
    mockHandlerPrices({
      [WBNB_ADDRESS]: 600,
      [USDT_ADDRESS]: 1,
    });
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/simple/networks/bsc/token_price/')) {
        return new Response(
          JSON.stringify({
            data: {
              attributes: {
                token_prices: {
                  '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c': '600',
                  '0x55d398326f99059ff775485246999027b3197955': '1',
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    });
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({ status: 'missing' as const })),
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    await openAddLiquidityTab();

    const marketButton = await screen.findByRole('button', { name: '使用市价' });
    await waitFor(() => expect((marketButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(marketButton);

    expect((screen.getByLabelText(/初始价格/) as HTMLInputElement).value).toBe('0.0016666667');
  });

  it('shows the V3 current pool price from current tick in the add range editor', async () => {
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: '0x0000000000000000000000000000000000000000' as const,
        token1: '0x55d398326f99059ff775485246999027b3197955' as const,
        currentTick: 0,
      })),
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    await openAddLiquidityTab();

    await waitFor(() => expectTextIncludes('当前价格1'));
  });

  it('reads V3 positions on the add tab so users can append liquidity to an existing position', async () => {
    const getUserPosition = vi.fn(async (input: { positionId?: string }) => ({
      hasPosition: true,
      positionIds: [input.positionId ?? '123'],
      selectedPosition: {
        positionId: input.positionId ?? '123',
        token0: USDT_ADDRESS as `0x${string}`,
        token1: WBNB_ADDRESS as `0x${string}`,
        fee: 2500,
        tickLower: -600,
        tickUpper: 600,
        liquidityRaw: '1000',
      },
      lpBalance: '1000',
      token0: USDT_ADDRESS as `0x${string}`,
      token1: WBNB_ADDRESS as `0x${string}`,
    }));
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: USDT_ADDRESS as `0x${string}`,
        token1: WBNB_ADDRESS as `0x${string}`,
        currentTick: 0,
      })),
      getUserPosition,
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(
      <LiquidityPage
        chainId={56}
        wallet={{ account: '0x1111111111111111111111111111111111111111', chainId: 56 } as never}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    await openAddLiquidityTab();

    await waitFor(() => expect(getUserPosition).toHaveBeenCalled());
    expect(getUserPosition).toHaveBeenCalledWith(
      expect.objectContaining({
        account: '0x1111111111111111111111111111111111111111',
        fee: 100,
      }),
    );
  });

  it('submits increaseLiquidity instead of mint when V3 add mode is increase', async () => {
    const buildIncreaseLiquidityTx = vi.fn(async () => ({
      to: '0x2222222222222222222222222222222222222222' as const,
      data: '0x1234' as const,
      value: 1000000000000000000n,
      description: 'increase liquidity',
    }));
    const buildAddLiquidityTx = vi.fn(async () => ({
      to: '0x3333333333333333333333333333333333333333' as const,
      data: '0x5678' as const,
      description: 'mint liquidity',
    }));
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: USDT_ADDRESS as `0x${string}`,
        token1: WBNB_ADDRESS as `0x${string}`,
        currentTick: 0,
      })),
      getUserPosition: vi.fn(async (input: { positionId?: string }) => ({
        hasPosition: true,
        positionIds: ['123'],
        selectedPosition: {
          positionId: input.positionId ?? '123',
          token0: USDT_ADDRESS as `0x${string}`,
          token1: WBNB_ADDRESS as `0x${string}`,
          fee: 100,
          tickLower: -600,
          tickUpper: 600,
          liquidityRaw: '1000',
        },
        lpBalance: '1000',
        token0: USDT_ADDRESS as `0x${string}`,
        token1: WBNB_ADDRESS as `0x${string}`,
      })),
      buildAddLiquidityTx,
      buildIncreaseLiquidityTx,
      buildRemoveLiquidityTx: vi.fn(),
    }));
    const provider = {
      request: vi.fn(async ({ method }: { method: string }) => {
        if (method === 'eth_chainId') return '0x38';
        if (method === 'eth_gasPrice') return '0x3b9aca00';
        if (method === 'eth_call') return `0x${'f'.repeat(64)}`;
        if (method === 'eth_estimateGas') throw new Error('Gas estimation must use the built-in RPC');
        if (method === 'eth_sendTransaction') return `0x${'d'.repeat(64)}`;
        if (method === 'wallet_getCapabilities') throw new Error('unsupported');
        return null;
      }),
    };

    render(
      <LiquidityPage
        chainId={56}
        wallet={{
          account: '0x1111111111111111111111111111111111111111',
          chainId: 56,
          walletId: 'injected',
          provider,
        } as never}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    await openAddLiquidityTab();
    fireEvent.click(await screen.findByRole('button', { name: '追加已有仓位' }));
    await waitFor(() => expect(document.body.textContent).toContain('#123'));

    const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    fireEvent.input(amountInputs[0], { target: { value: '1' } });
    await waitFor(() => expect(Number(amountInputs[1].value)).toBeGreaterThan(0));
    fireEvent.click(await screen.findByRole('button', { name: '继续添加流动性' }));

    await waitFor(() => expect(buildIncreaseLiquidityTx).toHaveBeenCalledWith(expect.objectContaining({ positionId: '123' })));
    expect(buildAddLiquidityTx).not.toHaveBeenCalled();
    await waitFor(() => expect(provider.request.mock.calls.some(([request]) => request.method === 'eth_sendTransaction')).toBe(true));
    await waitFor(() => expect(publicReadClientMock.waitForTransactionReceipt).toHaveBeenCalledWith({
      hash: `0x${'d'.repeat(64)}`,
    }));
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: '管理流动性' }).getAttribute('aria-selected')).toBe('true');
    });
  });

  it('opens the add tab in V3 increase mode from an existing manage position', async () => {
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: USDT_ADDRESS as `0x${string}`,
        token1: WBNB_ADDRESS as `0x${string}`,
        currentTick: 0,
      })),
      getUserPosition: vi.fn(async (input: { positionId?: string }) => ({
        hasPosition: true,
        positionIds: ['123'],
        selectedPosition: {
          positionId: input.positionId ?? '123',
          token0: USDT_ADDRESS as `0x${string}`,
          token1: WBNB_ADDRESS as `0x${string}`,
          fee: 100,
          tickLower: -600,
          tickUpper: 600,
          liquidityRaw: '1000',
        },
        lpBalance: '1000',
        token0: USDT_ADDRESS as `0x${string}`,
        token1: WBNB_ADDRESS as `0x${string}`,
        withdrawable0: '1000000000000000000',
        withdrawable1: '1000000000000000000',
      })),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(
      <LiquidityPage
        chainId={56}
        wallet={{ account: '0x1111111111111111111111111111111111111111', chainId: 56 } as never}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    queryPair();

    fireEvent.click(await screen.findByRole('button', { name: '继续添加流动性' }));

    expect(screen.getByRole('tab', { name: '添加流动性' }).getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(document.body.textContent).toContain('追加到仓位'));
    await waitFor(() => expect(document.body.textContent).toContain('#123'));
    expect((screen.getByRole('button', { name: '0.01%' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: '0.25%' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByRole('button', { name: 'BNB' }).every((element) => (element as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getAllByRole('button', { name: 'USDT' }).every((element) => (element as HTMLButtonElement).disabled)).toBe(true);
  });

  it('keeps all discovered V3 position ids after loading the selected position details', async () => {
    const getUserPosition = vi.fn(async (input: { positionId?: string }) => {
      if (!input.positionId) {
        return {
          hasPosition: true,
          positionIds: ['123', '456'],
          lpBalance: '30',
          token0: USDT_ADDRESS as `0x${string}`,
          token1: WBNB_ADDRESS as `0x${string}`,
          reserve0: '0',
          reserve1: '0',
          withdrawable0: '0',
          withdrawable1: '0',
        };
      }
      return {
        hasPosition: true,
        positionIds: [input.positionId],
        selectedPosition: {
          positionId: input.positionId,
          token0: USDT_ADDRESS as `0x${string}`,
          token1: WBNB_ADDRESS as `0x${string}`,
          fee: 100,
          tickLower: -600,
          tickUpper: 600,
          liquidityRaw: input.positionId === '123' ? '10' : '20',
        },
        lpBalance: input.positionId === '123' ? '10' : '20',
        token0: USDT_ADDRESS as `0x${string}`,
        token1: WBNB_ADDRESS as `0x${string}`,
        reserve0: '0',
        reserve1: '0',
        withdrawable0: '0',
        withdrawable1: '0',
      };
    });
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: USDT_ADDRESS as `0x${string}`,
        token1: WBNB_ADDRESS as `0x${string}`,
        currentTick: 0,
      })),
      getUserPosition,
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(
      <LiquidityPage
        chainId={56}
        wallet={{ account: '0x1111111111111111111111111111111111111111', chainId: 56 } as never}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    queryPair();

    await waitFor(() => expect(getUserPosition).toHaveBeenCalledWith(expect.objectContaining({ positionId: '123' })));
    await waitFor(() => expect(document.body.textContent).toContain('#123'));
    fireEvent.click(screen.getByRole('button', { name: '仓位' }));

    expect(screen.getByRole('option', { name: '#123' })).toBeTruthy();
    expect(screen.getByRole('option', { name: '#456' })).toBeTruthy();
  });

  it('defaults V3 add liquidity to system recommended range when current price exists', async () => {
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: '0x0000000000000000000000000000000000000000' as const,
        token1: '0x55d398326f99059ff775485246999027b3197955' as const,
        currentTick: 0,
      })),
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    await openAddLiquidityTab();

    const rangeGroupElement = await screen.findByRole('group', { name: '设置价格范围' });
    const rangeGroup = within(rangeGroupElement);
    const recommendedButton = rangeGroup.getByRole('button', { name: '50%' });
    await waitFor(() => expect(recommendedButton.classList.contains('active')).toBe(true));
    const narrowerButton = rangeGroup.getByRole('button', { name: '20%' });
    fireEvent.click(narrowerButton);
    await waitFor(() => expect(narrowerButton.classList.contains('active')).toBe(true));
    const customPercentInput = rangeGroup.getByLabelText('自定义百分比') as HTMLInputElement;
    fireEvent.input(customPercentInput, { target: { value: '35' } });
    await waitFor(() => expect(customPercentInput.value).toBe('35'));
    expect(document.body.textContent).toContain('上下 35%');
    fireEvent.input(customPercentInput, { target: { value: '100' } });
    await waitFor(() => expect(customPercentInput.value).toBe('100'));
    expect(document.body.textContent).toContain('上下 100%');
  });

  it('lets V3 users switch to full range without seeing tick controls', async () => {
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: '0x0000000000000000000000000000000000000000' as const,
        token1: '0x55d398326f99059ff775485246999027b3197955' as const,
        currentTick: 0,
      })),
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    await openAddLiquidityTab();

    fireEvent.click(await screen.findByRole('button', { name: '全区间' }));
    expect(screen.queryByText('协议价格刻度')).toBeNull();
  });

  it('immediately blocks blank, negative and reversed V3 manual ranges while preserving valid presets and advanced ticks', async () => {
    const buildAddLiquidityTx = vi.fn();
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({ status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: USDT_ADDRESS as `0x${string}`, token1: WBNB_ADDRESS as `0x${string}`, currentTick: -65000 })),
      getUserPosition: vi.fn(), buildAddLiquidityTx, buildRemoveLiquidityTx: vi.fn(),
    }));
    render(<LiquidityPage chainId={56} wallet={{ account: '0x1111111111111111111111111111111111111111', chainId: 56,
      walletId: 'metamask', provider: { request: vi.fn(async () => '0x3b9aca00') } } as never} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    await openAddLiquidityTab();
    await waitFor(() => expect(within(screen.getByRole('group', { name: '设置价格范围' })).getByRole('button', { name: '50%' }).classList.contains('active')).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: '全区间' }));
    const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    fireEvent.input(amountInputs[0], { target: { value: '0.001' } });
    await waitFor(() => expect(Number(amountInputs[1].value)).toBeGreaterThan(0));
    await waitFor(() => expect((screen.getByRole('button', { name: '添加流动性' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: '手动设置' }));
    const lower = screen.getByLabelText('最低价格') as HTMLInputElement;
    const upper = screen.getByLabelText('最高价格') as HTMLInputElement;
    const expectBlocked = () => {
      expect((screen.getByRole('button', { name: '请输入有效的价格区间。' }) as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getByRole('alert').textContent).toBe('请输入有效的价格区间。');
      expect(buildAddLiquidityTx).not.toHaveBeenCalled();
    };
    expect(lower.value).toBe('');
    expectBlocked();
    fireEvent.input(lower, { target: { value: '0.001' } });
    fireEvent.input(upper, { target: { value: '0.002' } });
    expect((screen.getByRole('button', { name: '添加流动性' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.input(lower, { target: { value: '' } });
    expectBlocked();
    expect(lower.getAttribute('aria-invalid')).toBe('true');
    fireEvent.input(lower, { target: { value: '-1' } });
    expectBlocked();
    fireEvent.input(lower, { target: { value: '0.002' } });
    fireEvent.input(upper, { target: { value: '0.001' } });
    expectBlocked();
    fireEvent.click(screen.getByText('协议价格刻度'));
    fireEvent.input(screen.getByLabelText('最低刻度'), { target: { value: '-66000' } });
    fireEvent.input(screen.getByLabelText('最高刻度'), { target: { value: '-64000' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect((screen.getByRole('button', { name: '添加流动性' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.input(screen.getByLabelText('自定义百分比'), { target: { value: '100' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect((screen.getByRole('button', { name: '添加流动性' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '全区间' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect((screen.getByRole('button', { name: '添加流动性' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('uses the compact simple add layout for V3 add liquidity only', async () => {
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: '0x0000000000000000000000000000000000000000' as const,
        token1: '0x55d398326f99059ff775485246999027b3197955' as const,
        currentTick: 0,
      })),
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    await openAddLiquidityTab();

    expect(document.querySelector('.liquidity-panel.simple-v3-add')).toBeTruthy();
  });

  it('keeps a missing V3 pool initial price empty until the user confirms it', async () => {
    mockHandlerPrices({
      [WBNB_ADDRESS]: 600,
      [USDT_ADDRESS]: 1,
    });
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/simple/networks/bsc/token_price/')) {
        return new Response(
          JSON.stringify({
            data: {
              attributes: {
                token_prices: {
                  '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c': '600',
                  '0x55d398326f99059ff775485246999027b3197955': '1',
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    });
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({ status: 'missing' as const })),
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    await openAddLiquidityTab();

    const initialPriceInput = (await screen.findByLabelText(/初始价格/)) as HTMLInputElement;
    await waitFor(() => expect((screen.getByRole('button', { name: '使用市价' }) as HTMLButtonElement).disabled).toBe(false));
    expect(initialPriceInput.value).toBe('');
    expect(screen.getByText('初始价格')).toBeTruthy();
    expect(screen.getByText('1 USDT =')).toBeTruthy();
    expect(screen.getAllByText('BNB').length).toBeGreaterThan(0);
    expect(screen.getByText('该 V3 池还未创建。')).toBeTruthy();
    expect(screen.getByText('价格区间')).toBeTruthy();
    expect(screen.getAllByText('初始价格')).toHaveLength(1);
    expect(document.body.textContent).not.toContain('价格区间（1 USDT = ? BNB）');
    expect(document.body.textContent).not.toContain('请先设置初始兑换比例');
    expect(document.body.textContent).not.toContain('设置价格范围');
    expect(screen.getByRole('button', { name: '使用市价' }).closest('.v3-simple-section-heading')).toBeTruthy();
    const rangeGroup = within(screen.getByRole('group', { name: '设置价格范围' }));
    for (const name of ['10%', '20%', '50%', '全区间', '手动设置']) {
      expect((rangeGroup.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    expect((rangeGroup.getByLabelText('自定义百分比') as HTMLInputElement).disabled).toBe(true);
    expect(document.body.textContent).not.toContain('设置初始价格');
  });

  it('uses the user-confirmed initial price for a missing V3 pool range and budget split', async () => {
    mockHandlerPrices({
      [WBNB_ADDRESS]: 600,
      [USDT_ADDRESS]: 1,
    });
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/simple/networks/bsc/token_price/')) {
        return new Response(
          JSON.stringify({
            data: {
              attributes: {
                token_prices: {
                  '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c': '600',
                  '0x55d398326f99059ff775485246999027b3197955': '1',
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    });
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({ status: 'missing' as const })),
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    await openAddLiquidityTab();

    const initialPriceInput = (await screen.findByLabelText(/初始价格/)) as HTMLInputElement;
    const rangeGroup = within(screen.getByRole('group', { name: '设置价格范围' }));
    const recommendedButton = rangeGroup.getByRole('button', { name: '50%' });
    expect((recommendedButton as HTMLButtonElement).disabled).toBe(true);
    fireEvent.input(initialPriceInput, { target: { value: '0.0016666667' } });
    await waitFor(() => expect((recommendedButton as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(recommendedButton);
    await waitFor(() => expect(recommendedButton.classList.contains('active')).toBe(true));

    const budgetInput = screen.getByLabelText('总投入金额') as HTMLInputElement;
    await waitFor(() => expect(budgetInput.disabled).toBe(false));
    fireEvent.input(budgetInput, { target: { value: '120' } });

    const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    await waitFor(() => expect(Number(amountInputs[0].value)).toBeGreaterThan(0));
    expect(Number(amountInputs[1].value)).toBeGreaterThan(0);
  });

  it('links V3 token amounts for a missing pool without USD prices after initial price is set', async () => {
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/simple/networks/bsc/token_price/')) {
        return new Response(JSON.stringify({ data: { attributes: { token_prices: {} } } }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    });
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({ status: 'missing' as const })),
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    await openAddLiquidityTab();

    fireEvent.input(await screen.findByLabelText(/初始价格/), { target: { value: '0.0016666667' } });
    const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    fireEvent.input(amountInputs[0], { target: { value: '1' } });

    await waitFor(() => expect(Number(amountInputs[1].value)).toBeGreaterThan(0));
    expect(screen.getByText('输入金额')).toBeTruthy();
    expect(screen.queryByLabelText('总投入金额')).toBeNull();
    expect(document.body.textContent).not.toContain('也可以直接输入任一代币数量');
  });

  it('auto-fills both token amounts from a V3 total budget', async () => {
    mockHandlerPrices({
      [WBNB_ADDRESS]: 1,
      [USDT_ADDRESS]: 1,
    });
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/simple/networks/bsc/token_price/')) {
        return new Response(
          JSON.stringify({
            data: {
              attributes: {
                token_prices: {
                  '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c': '1',
                  '0x55d398326f99059ff775485246999027b3197955': '1',
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    });
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: '0x55d398326f99059ff775485246999027b3197955' as const,
        token1: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c' as const,
        currentTick: 0,
      })),
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    await openAddLiquidityTab();
    await waitFor(() => expectTextIncludes('当前价格1'));

    expect(screen.getByText('输入金额')).toBeTruthy();
    const budgetInput = screen.getByLabelText('总投入金额');
    await waitFor(() => expect((budgetInput as HTMLInputElement).disabled).toBe(false));
    fireEvent.input(budgetInput, { target: { value: '100' } });

    const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    await waitFor(() => expect(Number(amountInputs[0].value)).toBeGreaterThan(0));
    expect(Number(amountInputs[1].value)).toBeGreaterThan(0);
  });

  it('keeps V3 total budget and token amounts linked when a token amount changes', async () => {
    mockHandlerPrices({
      [WBNB_ADDRESS]: 1,
      [USDT_ADDRESS]: 1,
    });
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/simple/networks/bsc/token_price/')) {
        return new Response(
          JSON.stringify({
            data: {
              attributes: {
                token_prices: {
                  '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c': '1',
                  '0x55d398326f99059ff775485246999027b3197955': '1',
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    });
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: '0x55d398326f99059ff775485246999027b3197955' as const,
        token1: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c' as const,
        currentTick: 0,
      })),
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    await openAddLiquidityTab();
    await waitFor(() => expectTextIncludes('当前价格1'));

    const budgetInput = screen.getByLabelText('总投入金额') as HTMLInputElement;
    await waitFor(() => expect(budgetInput.disabled).toBe(false));
    fireEvent.input(budgetInput, { target: { value: '100' } });
    const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    await waitFor(() => expect(Number(amountInputs[1].value)).toBeGreaterThan(0));

    fireEvent.input(amountInputs[0], { target: { value: '10' } });

    await waitFor(() => expect(Number(budgetInput.value)).toBeGreaterThan(0));
    expect(budgetInput.value).not.toBe('100');
    expect(Number(amountInputs[1].value)).toBeGreaterThan(0);
  });

  it('keeps the V3 remove form visible while selected position details refresh', async () => {
    let resolveSelectedPosition!: (value: {
      hasPosition: boolean;
      positionIds: string[];
      lpBalance: string;
      token0: `0x${string}`;
      token1: `0x${string}`;
      reserve0?: string;
      reserve1?: string;
      withdrawable0?: string;
      withdrawable1?: string;
    }) => void;
    const selectedPositionPromise = new Promise<{
      hasPosition: boolean;
      positionIds: string[];
      lpBalance: string;
      token0: `0x${string}`;
      token1: `0x${string}`;
      reserve0?: string;
      reserve1?: string;
      withdrawable0?: string;
      withdrawable1?: string;
    }>((resolve) => {
      resolveSelectedPosition = resolve;
    });
    const getUserPosition = vi.fn((input: { positionId?: string }) => {
      if (input.positionId) return selectedPositionPromise;
      return Promise.resolve({
        hasPosition: true,
        positionIds: ['123'],
        lpBalance: '1000',
        token0: '0x0000000000000000000000000000000000000000' as `0x${string}`,
        token1: '0x55d398326f99059ff775485246999027b3197955' as `0x${string}`,
        reserve0: '1000000000000000000',
        reserve1: '2500000000000000000',
        withdrawable0: '3000000000000000000',
        withdrawable1: '4000000000000000000',
      });
    });
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: '0x0000000000000000000000000000000000000000' as const,
        token1: '0x55d398326f99059ff775485246999027b3197955' as const,
      })),
      getUserPosition,
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(
      <LiquidityPage
        chainId={56}
        wallet={{ account: '0x1111111111111111111111111111111111111111', chainId: 56 } as never}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    queryPair();

    await waitFor(() => expect(getUserPosition).toHaveBeenCalledWith(expect.objectContaining({ positionId: '123' })));
    expect(screen.getByText(/LP 余额/)).toBeTruthy();
    expect(screen.getAllByText('正在读取仓位').length).toBeGreaterThan(0);
    expect(screen.getByText('可领取收益')).toBeTruthy();
    expectTextIncludes('BNB 1');
    expectTextIncludes('USDT 2.5');
    expect(screen.getByText('你将获得')).toBeTruthy();
    expectTextIncludes('BNB 3');
    expectTextIncludes('USDT 4');
    const collectFeesButton = screen.getByRole('button', { name: '领取收益' });
    expect(collectFeesButton.closest('.liquidity-claimable-card')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '领取手续费' })).toBeNull();
    const removePercentSlider = screen.getByRole('slider', { name: '撤出比例' });
    expect(removePercentSlider).toBeTruthy();
    fireEvent.input(removePercentSlider, { target: { value: '50' } });
    expectTextIncludes('BNB 1.5');
    expectTextIncludes('USDT 2');

    resolveSelectedPosition({
      hasPosition: true,
      positionIds: ['123'],
      lpBalance: '1000',
      token0: '0x0000000000000000000000000000000000000000',
      token1: '0x55d398326f99059ff775485246999027b3197955',
      reserve0: '1000000000000000000',
      reserve1: '2500000000000000000',
      withdrawable0: '3000000000000000000',
      withdrawable1: '4000000000000000000',
    });
    await waitFor(() => expect(screen.getByRole('button', { name: '撤出流动性' })).toBeTruthy());
  });

  it('keeps remove liquidity out of loading state while V3 collect yield is submitting', async () => {
    let resolveCollectTx!: (value: { to: `0x${string}`; data: `0x${string}`; description: string }) => void;
    const buildCollectFeesTx = vi.fn(
      () =>
        new Promise<{ to: `0x${string}`; data: `0x${string}`; description: string }>((resolve) => {
          resolveCollectTx = resolve;
        }),
    );
    const getUserPosition = vi.fn(async (input: { positionId?: string }) => ({
      hasPosition: true,
      positionIds: [input.positionId ?? '123'],
      lpBalance: '1000',
      token0: '0x0000000000000000000000000000000000000000' as `0x${string}`,
      token1: '0x55d398326f99059ff775485246999027b3197955' as `0x${string}`,
      reserve0: '1000000000000000000',
      reserve1: '0',
      withdrawable0: '3000000000000000000',
      withdrawable1: '4000000000000000000',
    }));
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: '0x0000000000000000000000000000000000000000' as const,
        token1: '0x55d398326f99059ff775485246999027b3197955' as const,
      })),
      getUserPosition,
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
      buildCollectFeesTx,
    }));

    render(
      <LiquidityPage
        chainId={56}
        wallet={{ account: '0x1111111111111111111111111111111111111111', chainId: 56 } as never}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    queryPair();

    await waitFor(() => expect(getUserPosition).toHaveBeenCalledWith(expect.objectContaining({ positionId: '123' })));
    const collectFeesButton = await screen.findByRole('button', { name: '领取收益' });
    fireEvent.click(collectFeesButton);

    await waitFor(() => expect(buildCollectFeesTx).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: /领取收益/ }).getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('button', { name: '撤出流动性' }).getAttribute('aria-busy')).toBeNull();

    resolveCollectTx({
      to: '0x2222222222222222222222222222222222222222',
      data: '0x',
      description: 'collect fees',
    });
  });

  it('disables V3 collect yield when there is no claimable yield', async () => {
    const buildCollectFeesTx = vi.fn();
    const getUserPosition = vi.fn(async (input: { positionId?: string }) => ({
      hasPosition: true,
      positionIds: [input.positionId ?? '123'],
      lpBalance: '1000',
      token0: '0x0000000000000000000000000000000000000000' as `0x${string}`,
      token1: '0x55d398326f99059ff775485246999027b3197955' as `0x${string}`,
      reserve0: '0',
      reserve1: '0',
      withdrawable0: '3000000000000000000',
      withdrawable1: '4000000000000000000',
    }));
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: '0x0000000000000000000000000000000000000000' as const,
        token1: '0x55d398326f99059ff775485246999027b3197955' as const,
      })),
      getUserPosition,
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
      buildCollectFeesTx,
    }));

    render(
      <LiquidityPage
        chainId={56}
        wallet={{ account: '0x1111111111111111111111111111111111111111', chainId: 56 } as never}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    queryPair();

    await waitFor(() => expect(getUserPosition).toHaveBeenCalledWith(expect.objectContaining({ positionId: '123' })));
    const collectFeesButton = await screen.findByRole('button', { name: '领取收益' });
    expect((collectFeesButton as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(collectFeesButton);
    expect(buildCollectFeesTx).not.toHaveBeenCalled();
  });

  it('refreshes liquidity data after V3 collect yield succeeds', async () => {
    const getPool = vi.fn(async () => ({
      status: 'exists' as const,
      poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
      token0: '0x0000000000000000000000000000000000000000' as const,
      token1: '0x55d398326f99059ff775485246999027b3197955' as const,
    }));
    const getUserPosition = vi.fn(async (input: { positionId?: string }) => ({
      hasPosition: true,
      positionIds: [input.positionId ?? '123'],
      lpBalance: '1000',
      token0: '0x0000000000000000000000000000000000000000' as `0x${string}`,
      token1: '0x55d398326f99059ff775485246999027b3197955' as `0x${string}`,
      reserve0: '1000000000000000000',
      reserve1: '0',
      withdrawable0: '3000000000000000000',
      withdrawable1: '4000000000000000000',
    }));
    const buildCollectFeesTx = vi.fn(async () => ({
      to: '0x2222222222222222222222222222222222222222' as const,
      data: '0x' as const,
      description: 'collect fees',
    }));
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool,
      getUserPosition,
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
      buildCollectFeesTx,
    }));
    const provider = {
      request: vi.fn(async ({ method }: { method: string }) => {
        if (method === 'eth_chainId') return '0x38';
        if (method === 'eth_sendTransaction') return `0x${'c'.repeat(64)}`;
        return null;
      }),
    };
    const onChainActionRecorded = vi.fn();

    render(
      <LiquidityPage
        chainId={56}
        wallet={{
          account: '0x1111111111111111111111111111111111111111',
          chainId: 56,
          walletId: 'injected',
          provider,
        } as never}
        onChainActionRecorded={onChainActionRecorded}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    queryPair();

    await waitFor(() => expect(getUserPosition).toHaveBeenCalledWith(expect.objectContaining({ positionId: '123' })));
    fireEvent.click(await screen.findByRole('button', { name: '领取收益' }));

    await waitFor(() => expect(provider.request.mock.calls.some(([request]) => request.method === 'eth_sendTransaction')).toBe(true));
    await waitFor(() => expect(getPool).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(getUserPosition.mock.calls.length).toBeGreaterThanOrEqual(3));
    expect(getTxNotifications()[0]).toMatchObject({
      title: '领取收益',
      txHash: `0x${'c'.repeat(64)}`,
      status: 'submitted',
    });
    expect(onChainActionRecorded).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'collect-yield',
        title: '领取收益',
        txHash: `0x${'c'.repeat(64)}`,
        status: 'submitted',
      }),
    );
  });

  it('does not refetch V3 positions when the same wallet account receives a new object reference', async () => {
    const getUserPosition = vi.fn(async (input: { positionId?: string }) => ({
      hasPosition: true,
      positionIds: [input.positionId ?? '123'],
      lpBalance: '1000',
      token0: '0x0000000000000000000000000000000000000000' as `0x${string}`,
      token1: '0x55d398326f99059ff775485246999027b3197955' as `0x${string}`,
    }));
    registerLiquidityAdapter('pancake-v3', async () => ({
      dexType: 'pancake-v3',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
        token0: '0x0000000000000000000000000000000000000000' as const,
        token1: '0x55d398326f99059ff775485246999027b3197955' as const,
      })),
      getUserPosition,
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    const wallet = { account: '0x1111111111111111111111111111111111111111', chainId: 56 };
    const { rerender } = render(<LiquidityPage chainId={56} wallet={wallet as never} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
    await selectBnbUsdtPair();
    queryPair();

    await waitFor(() => expect(getUserPosition).toHaveBeenCalledWith(expect.objectContaining({ positionId: '123' })));
    await waitFor(() => expect(getUserPosition).toHaveBeenCalledTimes(2));

    rerender(<LiquidityPage chainId={56} wallet={{ ...wallet } as never} />);
    await new Promise((resolve) => window.setTimeout(resolve, 20));

    expect(getUserPosition).toHaveBeenCalledTimes(2);
  });

  it('keeps abandoned V4 liquidity adapters out of the selector on every chain', async () => {
    const bscView = render(<LiquidityPage chainId={56} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));

    expect(screen.queryByRole('option', { name: 'PancakeSwap Infinity' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'Uniswap V4' })).toBeNull();

    bscView.unmount();

    render(<LiquidityPage chainId={1} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));

    expect(screen.queryByRole('option', { name: 'Uniswap V4' })).toBeNull();
  });
});
