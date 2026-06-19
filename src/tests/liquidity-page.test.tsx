import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetGeckoTerminalClientState } from '../market/geckoterminal';
import { clearPriceCache } from '../market/price-cache';
import { clearLiquidityAdapterRegistry, registerLiquidityAdapter } from '../liquidity/adapters/liquidity-adapter-registry';
import { LiquidityPage } from '../pages/liquidity/LiquidityPage';
import { clearTxNotifications, getTxNotifications } from '../tx/tx-notifications';

async function selectBnbUsdtPair() {
  fireEvent.click(screen.getAllByRole('button', { name: '选择代币' })[0]);
  await waitFor(() => expect(screen.getAllByText('BNB').length).toBeGreaterThan(0));
  fireEvent.click(screen.getAllByText('BNB')[0]);
  fireEvent.click(screen.getByRole('button', { name: '选择代币' }));
  await waitFor(() => expect(screen.getAllByText('USDT').length).toBeGreaterThan(0));
  fireEvent.click(screen.getAllByText('USDT')[0]);
}

async function selectEthUsdcPair() {
  fireEvent.click(screen.getAllByRole('button', { name: '选择代币' })[0]);
  await waitFor(() => expect(screen.getAllByText('ETH').length).toBeGreaterThan(0));
  fireEvent.click(screen.getAllByText('ETH')[0]);
  fireEvent.click(screen.getByRole('button', { name: '选择代币' }));
  await waitFor(() => expect(screen.getAllByText('USDC').length).toBeGreaterThan(0));
  fireEvent.click(screen.getAllByText('USDC')[0]);
}

function queryPair() {
  fireEvent.click(screen.getByRole('button', { name: '查询' }));
}

function clickAddLiquidityTab() {
  fireEvent.click(screen.getByRole('tab', { name: '添加流动性' }));
}

async function openAddLiquidityTab() {
  clickAddLiquidityTab();
  await waitFor(() => expect(screen.queryByText('加载中')).toBeNull());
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
    resetGeckoTerminalClientState();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/v1/tokens')) {
          return new Response(JSON.stringify({ tokens: [] }), { status: 200 });
        }
        return new Response('{}', { status: 200 });
      }),
    );
  });

  afterEach(() => {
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
    fireEvent.click(screen.getByRole('switch', { name: '深色模式' }));
    expect(onThemeChange).toHaveBeenCalledWith('dark');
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

  it('shows V4 fee tiers as selectable pill buttons', async () => {
    render(<LiquidityPage chainId={56} />);

    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap Infinity' }));

    const feeGroup = screen.getByRole('group', { name: '费率档位' });
    const clButton = screen.getByRole('button', { name: 'CL 0.0067%' });
    const binButton = screen.getByRole('button', { name: 'Bin 0.0067%' });

    expect(feeGroup).toBeTruthy();
    expect(screen.queryByRole('button', { name: '费率档位' })).toBeNull();
    expect(clButton.classList.contains('active')).toBe(true);

    fireEvent.click(binButton);

    expect(binButton.classList.contains('active')).toBe(true);
  });

  it('shows a lightweight loading state before rendering the add liquidity panel', async () => {
    render(<LiquidityPage chainId={56} />);

    clickAddLiquidityTab();

    expect(screen.getByText('加载中')).toBeTruthy();
    expect(await screen.findByRole('button', { name: '请选择代币' })).toBeTruthy();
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
          provider: {},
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
    expect(screen.getByText('你将获得')).toBeTruthy();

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
          provider: {},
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
    await waitFor(() => expect(screen.queryByText('正在查询交易对')).toBeNull());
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
    await waitFor(() => expect(screen.queryByText('正在查询交易对')).toBeNull());

    const amountInputs = document.querySelectorAll<HTMLInputElement>('.amount-input');
    fireEvent.input(amountInputs[0], { target: { value: '1' } });

    await waitFor(() => expect(amountInputs[1].value).toBe('600'));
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
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v1/tokens')) {
        return new Response(JSON.stringify({ tokens: [] }), { status: 200 });
      }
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
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v1/tokens')) return new Response(JSON.stringify({ tokens: [] }), { status: 200 });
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
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v1/tokens')) return new Response(JSON.stringify({ tokens: [] }), { status: 200 });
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
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v1/tokens')) return new Response(JSON.stringify({ tokens: [] }), { status: 200 });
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
      if (url.includes('/v1/tokens')) return new Response(JSON.stringify({ tokens: [] }), { status: 200 });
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
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v1/tokens')) return new Response(JSON.stringify({ tokens: [] }), { status: 200 });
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
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v1/tokens')) return new Response(JSON.stringify({ tokens: [] }), { status: 200 });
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

  it('queries Pancake Infinity V4 with the selected pool kind and shows initialization inputs for missing pools', async () => {
    const getPool = vi.fn(async () => ({ status: 'missing' as const }));
    registerLiquidityAdapter('pancake-v4', async () => ({
      dexType: 'pancake-v4',
      getPool,
      getUserPosition: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={56} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap Infinity' }));
    await selectBnbUsdtPair();
    await openAddLiquidityTab();

    await waitFor(() => expect(getPool).toHaveBeenCalledTimes(1));
    expect(getPool).toHaveBeenCalledWith(expect.objectContaining({ dexType: 'pancake-v4', poolKind: 'CL', fee: 67 }));
    expectTextIncludes('起始价格（1 BNB = ? USDT）');
    expect(screen.getByRole('button', { name: '请输入金额' })).toBeTruthy();
  });

  it('exposes Ethereum Uniswap V4 missing-pool initialization without Pancake Bin controls', async () => {
    const getPool = vi.fn(async () => ({ status: 'missing' as const }));
    registerLiquidityAdapter('uniswap-v4', async () => ({
      dexType: 'uniswap-v4',
      getPool,
      getUserPosition: vi.fn(),
      buildInitializePoolTx: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
    }));

    render(<LiquidityPage chainId={1} />);
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Uniswap V4' }));
    await selectEthUsdcPair();
    await openAddLiquidityTab();

    await waitFor(() => expect(getPool).toHaveBeenCalledTimes(1));
    expect(getPool).toHaveBeenCalledWith(expect.objectContaining({ dexType: 'uniswap-v4', fee: 100 }));
    expectTextIncludes('起始价格（1 ETH = ? USDC）');
    expect(screen.queryByText('Bin Token IDs')).toBeNull();
  });

  it('shows a manual CL position id input for Pancake Infinity V4 management', async () => {
    const getUserPosition = vi.fn(async () => ({
      hasPosition: true,
      positionIds: ['123'],
      lpBalance: '1000',
    }));
    const buildCollectFeesTx = vi.fn(async () => ({
      to: '0x2222222222222222222222222222222222222222' as `0x${string}`,
      data: '0x' as `0x${string}`,
      description: 'collect fees',
    }));
    registerLiquidityAdapter('pancake-v4', async () => ({
      dexType: 'pancake-v4',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolId: '0x1111111111111111111111111111111111111111111111111111111111111111' as `0x${string}`,
        token0: '0x0000000000000000000000000000000000000000' as `0x${string}`,
        token1: '0x55d398326f99059ff775485246999027b3197955' as `0x${string}`,
        totalSupply: '10000',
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
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap Infinity' }));
    await selectBnbUsdtPair();
    queryPair();

    expect(await screen.findByText('V4 CL 仓位需要输入 NFT ID 后读取。')).toBeTruthy();
    const positionInput = screen.getByPlaceholderText('仓位 ID');
    fireEvent.input(positionInput, { target: { value: '123' } });

    await waitFor(() => expect(getUserPosition).toHaveBeenCalledWith(expect.objectContaining({ positionId: '123' })));
    fireEvent.input(screen.getByRole('slider', { name: '撤出比例' }), { target: { value: '50' } });
    expect(screen.getAllByText('50%').length).toBeGreaterThan(0);
    expect(screen.getByText('你将获得')).toBeTruthy();
    expectTextIncludes('BNB --');
    expectTextIncludes('USDT --');
    expect(screen.getByRole('button', { name: '领取手续费' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '销毁空仓位' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '领取手续费' }));
    await waitFor(() => expect(buildCollectFeesTx).toHaveBeenCalledWith(expect.objectContaining({ positionId: '123' })));
  });

  it('shows manual Uniswap V4 CL position management after a position id is entered', async () => {
    const getUserPosition = vi.fn(async () => ({
      hasPosition: true,
      positionIds: ['456'],
      lpBalance: '0',
    }));
    registerLiquidityAdapter('uniswap-v4', async () => ({
      dexType: 'uniswap-v4',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolId: '0x1111111111111111111111111111111111111111111111111111111111111111' as `0x${string}`,
        token0: '0x0000000000000000000000000000000000000000' as `0x${string}`,
        token1: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' as `0x${string}`,
        totalSupply: '10000',
      })),
      getUserPosition,
      buildInitializePoolTx: vi.fn(),
      buildAddLiquidityTx: vi.fn(),
      buildRemoveLiquidityTx: vi.fn(),
      buildCollectFeesTx: vi.fn(),
      buildBurnPositionTx: vi.fn(),
    }));

    render(
      <LiquidityPage
        chainId={1}
        wallet={{ account: '0x1111111111111111111111111111111111111111', chainId: 1 } as never}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Uniswap V4' }));
    await selectEthUsdcPair();
    queryPair();

    expect(await screen.findByText('V4 CL 仓位需要输入 NFT ID 后读取。')).toBeTruthy();
    fireEvent.input(screen.getByPlaceholderText('仓位 ID'), { target: { value: '456' } });

    await waitFor(() => expect(getUserPosition).toHaveBeenCalledWith(expect.objectContaining({ positionId: '456' })));
    expect(screen.getByRole('button', { name: '领取手续费' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '销毁空仓位' })).toBeNull();
  });

  it('reads Pancake Infinity Bin positions from explicit token ids', async () => {
    const getUserPosition = vi.fn(async () => ({
      hasPosition: true,
      positionIds: ['8388607', '8388608'],
      lpBalance: '4000',
      binIds: ['8388607', '8388608'],
      binAmounts: ['1000', '3000'],
    }));
    registerLiquidityAdapter('pancake-v4', async () => ({
      dexType: 'pancake-v4',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolId: '0x1111111111111111111111111111111111111111111111111111111111111111' as `0x${string}`,
        token0: '0x0000000000000000000000000000000000000000' as `0x${string}`,
        token1: '0x55d398326f99059ff775485246999027b3197955' as `0x${string}`,
        activeId: 8388608,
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
    fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap Infinity' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Bin 0.0067%' }));
    await selectBnbUsdtPair();
    queryPair();

    expect(await screen.findByText('输入添加流动性时获得的 Bin tokenIds，多个 ID 用英文逗号分隔。')).toBeTruthy();
    fireEvent.input(screen.getByPlaceholderText('8388607,8388608'), { target: { value: '8388607,8388608' } });

    await waitFor(() =>
      expect(getUserPosition).toHaveBeenCalledWith(expect.objectContaining({ binIds: ['8388607', '8388608'] })),
    );
  });
});
