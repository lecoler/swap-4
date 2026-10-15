import '../fixtures/swap-page-harness';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { requestQuoteFromRegistry } from '../../src/ecosystems/evm/domains/quotes/quote-polling';
import { saveCustomToken } from '../../src/ecosystems/evm/domains/tokens/custom-tokens';
import { BSC_UNIFIED_HOT_TOKENS } from '../../src/ecosystems/evm/domains/unified/chains/bsc/hot-tokens';
import { submitSwapTx } from '../../src/ecosystems/evm/domains/wallet/transactions';
import { storeTokenSelection } from '../../src/ecosystems/evm/features/swap/core/token-selection';
import { SwapPage } from '../../src/ecosystems/evm/features/swap/page/SwapPage';
import { initialTokenList } from '../../src/ecosystems/evm/features/swap/page/swap-selection-helpers';
import type { ActiveStaticTokenRankingItem } from '../../src/shared/static-data';
import { advanceSelectionOrchestratorFallback, advanceTimersAndFlush, bnb, createFetchMock, flushDynamicImports, flushEffects, handlerPoolTypesMock, installSwapPageHarness, taxedToken, tokenRankingRuntimeMock, usdc, usdt, wallet } from '../fixtures/swap-page-harness';

describe('SwapPage BSC Unified', () => {
  installSwapPageHarness(56);

  it('keeps the internal token and raised token on opposite sides during rapid switches', async () => {
    saveCustomToken(taxedToken);
    storeTokenSelection(56, taxedToken, usdt);
    handlerPoolTypesMock.detect.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: 'fourmeme',
    });
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, taxedToken]));
    const { container } = render(
      <SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />,
    );
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    expect(container.querySelector('[data-swap-mode]')?.getAttribute('data-swap-mode')).toBe('fourmeme');
    const switchButton = screen.getByRole('button', { name: '切换代币' });
    for (let index = 0; index < 6; index += 1) {
      fireEvent.click(switchButton);
      await flushEffects();
      await flushDynamicImports();
      await flushEffects();
      const symbols = Array.from(container.querySelectorAll('.token-button-symbol'))
        .map((element) => element.textContent);
      expect(symbols).toEqual(index % 2 === 0 ? ['USDT', 'TAX'] : ['TAX', 'USDT']);
    }
  });

  it('loads BSC rankings and keeps the upper common token for quick purchase without submitting', async () => {
    const tokenListRuntime = await import('../../src/ecosystems/evm/features/swap/page/swap-token-list-runtime');
    const refreshTokenList = vi.spyOn(tokenListRuntime, 'refreshIfChanged').mockResolvedValue(initialTokenList(56));
    const rankedUsd1: ActiveStaticTokenRankingItem = {
      address: '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d',
      logoUrl: '/usd1.png',
      symbol: 'USD1',
      status: 'launched',
      description: 'USD1 ranking entry',
      visible: true,
    };
    tokenRankingRuntimeMock.load.mockResolvedValue([rankedUsd1]);
    storeTokenSelection(56, usdt, usdc);
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    expect(tokenRankingRuntimeMock.load).not.toHaveBeenCalled();
    await advanceTimersAndFlush(1_200);
    await advanceTimersAndFlush(1_600);
    await advanceTimersAndFlush(300);

    await waitFor(() => expect(tokenRankingRuntimeMock.load).toHaveBeenCalledWith(expect.objectContaining({ chainId: 56 })));
    expect(refreshTokenList).toHaveBeenCalledWith(56, expect.any(Array), expect.any(AbortSignal));
    tokenRankingRuntimeMock.load.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /刷新Musk节目单|Refresh Musk lineup/ }));
    await waitFor(() => expect(tokenRankingRuntimeMock.load).toHaveBeenCalledWith(expect.objectContaining({
      chainId: 56,
      refreshPayload: true,
    })));
    fireEvent.click(await screen.findByRole('button', { name: /Buy USD1 now|立即购买 USD1/ }));

    expect(screen.getByRole('button', { name: 'USDT' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'USD1' })).toBeTruthy();
    expect((screen.getByLabelText(/支付|Pay/) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/接收|Receive/) as HTMLInputElement).value).toBe('');
    expect(submitSwapTx).not.toHaveBeenCalled();
    await flushDynamicImports();
    await flushEffects();
  });

  it('clamps a preserved exact-input amount to the newly selected pay token precision', async () => {
    const fist = BSC_UNIFIED_HOT_TOKENS.find((token) => token.symbol === 'FIST');
    if (!fist) throw new Error('expected the BSC FIST token fixture');
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '0.002186302' } });
    await advanceTimersAndFlush(200);
    vi.mocked(requestQuoteFromRegistry).mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'BNB' }));
    const dialog = await screen.findByRole('dialog', { name: '选择支付代币' });
    fireEvent.click(await within(dialog).findByRole('tab', { name: '热门代币' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'FISTFIST' }));
    await flushEffects();

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('0.002186');
    await advanceSelectionOrchestratorFallback();
    await advanceTimersAndFlush(200);

    expect(vi.mocked(requestQuoteFromRegistry).mock.calls.some(([, context]) =>
      context.inputToken.address.toLowerCase() === fist.address.toLowerCase()
      && context.payAmount === '0.002186')).toBe(true);
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).not.toBe('');
    expect(screen.queryByRole('button', { name: '正在寻找最优交易路径' })).toBeNull();
  });

  it('clamps a preserved exact-output amount to the newly selected receive token precision', async () => {
    const fist = BSC_UNIFIED_HOT_TOKENS.find((token) => token.symbol === 'FIST');
    if (!fist) throw new Error('expected the BSC FIST token fixture');
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('接收'), { target: { value: '0.123456789' } });
    await advanceTimersAndFlush(200);
    vi.mocked(requestQuoteFromRegistry).mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'USDT' }));
    const dialog = await screen.findByRole('dialog', { name: '选择接收代币' });
    fireEvent.click(within(dialog).getByRole('tab', { name: '热门代币' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'FISTFIST' }));
    await flushEffects();

    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('0.123456');
    await advanceSelectionOrchestratorFallback();
    await advanceTimersAndFlush(200);

    expect(vi.mocked(requestQuoteFromRegistry).mock.calls.some(([, context]) =>
      context.outputToken.address.toLowerCase() === fist.address.toLowerCase()
      && context.receiveAmount === '0.123456')).toBe(true);
    expect(Number((screen.getByLabelText('支付') as HTMLInputElement).value)).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: '正在寻找最优交易路径' })).toBeNull();
  });
});
