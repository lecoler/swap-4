import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearLiquidityAdapterRegistry, registerLiquidityAdapter } from '../liquidity/adapters/liquidity-adapter-registry';
import { LiquidityPage } from '../pages/liquidity/LiquidityPage';

describe('LiquidityPage', () => {
  beforeEach(() => {
    localStorage.clear();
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

    expect(screen.getAllByText('PancakeSwap V2').length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: '选择代币' })[0]);

    expect(await screen.findByRole('dialog', { name: '选择代币 A' })).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText('BNB').length).toBeGreaterThan(0));

    fireEvent.click(screen.getAllByText('BNB')[0]);
    expect(screen.getByRole('button', { name: 'BNB' })).toBeTruthy();
  });

  it('shows BNB Chain Uniswap V2/V3 DEX options', async () => {
    render(<LiquidityPage chainId={56} />);

    fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));

    expect(await screen.findByRole('option', { name: 'Uniswap V2' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Uniswap V3' })).toBeTruthy();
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

    await waitFor(() => expect(getPool).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/交易对已创建/)).toBeTruthy();
  });

  it('reads user position after an existing pair is found and wallet is connected', async () => {
    const getUserPosition = vi.fn(async () => ({
      hasPosition: true,
      lpBalance: '1000000000000000000',
      shareBps: 2500,
    }));
    registerLiquidityAdapter('pancake-v2', async () => ({
      dexType: 'pancake-v2',
      getPool: vi.fn(async () => ({
        status: 'exists' as const,
        poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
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
    fireEvent.click(screen.getAllByRole('button', { name: '选择代币' })[0]);
    await waitFor(() => expect(screen.getAllByText('BNB').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('BNB')[0]);
    fireEvent.click(screen.getByRole('button', { name: '选择代币' }));
    await waitFor(() => expect(screen.getAllByText('USDT').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('USDT')[0]);

    await waitFor(() => expect(getUserPosition).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/LP 余额/)).toBeTruthy();
    expect(screen.getByText(/池子份额/)).toBeTruthy();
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
    fireEvent.click(screen.getAllByRole('button', { name: '选择代币' })[0]);
    await waitFor(() => expect(screen.getAllByText('BNB').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('BNB')[0]);
    fireEvent.click(screen.getByRole('button', { name: '选择代币' }));
    await waitFor(() => expect(screen.getAllByText('USDT').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('USDT')[0]);

    expect(await screen.findByText('可通过添加流动性创建新交易对。')).toBeTruthy();
    expect(screen.getByRole('button', { name: '请先连接钱包' })).toBeTruthy();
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
    fireEvent.click(screen.getAllByRole('button', { name: '选择代币' })[0]);
    await waitFor(() => expect(screen.getAllByText('BNB').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('BNB')[0]);
    fireEvent.click(screen.getByRole('button', { name: '选择代币' }));
    await waitFor(() => expect(screen.getAllByText('USDT').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('USDT')[0]);

    expect(await screen.findByText('该 V3 池子尚未初始化，请先填写初始价格后添加流动性。')).toBeTruthy();
    expect(screen.getByText('初始价格（1 USDT = ? BNB）')).toBeTruthy();
    expect(screen.getByRole('button', { name: '请先连接钱包' })).toBeTruthy();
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
    fireEvent.click(screen.getAllByRole('button', { name: '选择代币' })[0]);
    await waitFor(() => expect(screen.getAllByText('BNB').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('BNB')[0]);
    fireEvent.click(screen.getByRole('button', { name: '选择代币' }));
    await waitFor(() => expect(screen.getAllByText('USDT').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('USDT')[0]);

    await waitFor(() => expect(getPool).toHaveBeenCalledTimes(1));
    expect(getPool).toHaveBeenCalledWith(expect.objectContaining({ dexType: 'pancake-v4', poolKind: 'CL', fee: 67 }));
    expect(await screen.findByText('该 V4 池子尚未初始化，填写初始参数后可先初始化池子再添加流动性。')).toBeTruthy();
    expect(screen.getByText('初始价格（1 BNB = ? USDT）')).toBeTruthy();
    expect(screen.getByRole('button', { name: '请先连接钱包' })).toBeTruthy();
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
    fireEvent.click(screen.getAllByRole('button', { name: '选择代币' })[0]);
    await waitFor(() => expect(screen.getAllByText('ETH').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('ETH')[0]);
    fireEvent.click(screen.getByRole('button', { name: '选择代币' }));
    await waitFor(() => expect(screen.getAllByText('USDC').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('USDC')[0]);

    await waitFor(() => expect(getPool).toHaveBeenCalledTimes(1));
    expect(getPool).toHaveBeenCalledWith(expect.objectContaining({ dexType: 'uniswap-v4', fee: 100 }));
    expect(await screen.findByText('该 V4 池子尚未初始化，填写初始参数后可先初始化池子再添加流动性。')).toBeTruthy();
    expect(screen.getByText('初始价格（1 ETH = ? USDC）')).toBeTruthy();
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
    fireEvent.click(screen.getAllByRole('button', { name: '选择代币' })[0]);
    await waitFor(() => expect(screen.getAllByText('BNB').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('BNB')[0]);
    fireEvent.click(screen.getByRole('button', { name: '选择代币' }));
    await waitFor(() => expect(screen.getAllByText('USDT').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('USDT')[0]);

    expect(await screen.findByText('V4 CL 仓位需要输入 NFT ID 后读取。')).toBeTruthy();
    const positionInput = screen.getByPlaceholderText('仓位 ID');
    fireEvent.input(positionInput, { target: { value: '123' } });

    await waitFor(() => expect(getUserPosition).toHaveBeenCalledWith(expect.objectContaining({ positionId: '123' })));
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
    fireEvent.click(screen.getAllByRole('button', { name: '选择代币' })[0]);
    await waitFor(() => expect(screen.getAllByText('ETH').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('ETH')[0]);
    fireEvent.click(screen.getByRole('button', { name: '选择代币' }));
    await waitFor(() => expect(screen.getAllByText('USDC').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('USDC')[0]);

    expect(await screen.findByText('V4 CL 仓位需要输入 NFT ID 后读取。')).toBeTruthy();
    fireEvent.input(screen.getByPlaceholderText('仓位 ID'), { target: { value: '456' } });

    await waitFor(() => expect(getUserPosition).toHaveBeenCalledWith(expect.objectContaining({ positionId: '456' })));
    expect(screen.getByRole('button', { name: '领取手续费' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '销毁空仓位' })).toBeTruthy();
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
    fireEvent.click(screen.getByRole('button', { name: '费率档位' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Bin 0.0067%' }));
    fireEvent.click(screen.getAllByRole('button', { name: '选择代币' })[0]);
    await waitFor(() => expect(screen.getAllByText('BNB').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('BNB')[0]);
    fireEvent.click(screen.getByRole('button', { name: '选择代币' }));
    await waitFor(() => expect(screen.getAllByText('USDT').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('USDT')[0]);

    expect(await screen.findByText('输入添加流动性时获得的 Bin tokenIds，多个 ID 用英文逗号分隔。')).toBeTruthy();
    fireEvent.input(screen.getByPlaceholderText('8388607,8388608'), { target: { value: '8388607,8388608' } });

    await waitFor(() =>
      expect(getUserPosition).toHaveBeenCalledWith(expect.objectContaining({ binIds: ['8388607', '8388608'] })),
    );
  });
});
