import '../fixtures/swap-page-harness';
import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { parseUnits } from 'viem';
import { createQuoteSourceRegistry } from '../../src/ecosystems/evm/domains/quotes/quote-source-registry';
import { requestQuoteFromRegistry } from '../../src/ecosystems/evm/domains/quotes/quote-polling';
import { submitSwapTx, submitApproveTx } from '../../src/ecosystems/evm/domains/wallet/transactions';
import * as allowanceRuntime from '../../src/ecosystems/evm/domains/wallet/allowance';
import { getSwapAllowanceSnapshot, writeSwapAllowanceSnapshot } from '../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot';
import { buildErc20ApprovalTransaction } from '../../src/ecosystems/evm/domains/wallet/approval-transaction';
import { storeTokenSelection } from '../../src/ecosystems/evm/features/swap/core/token-selection';
import type { BuildTradeInput } from '../../src/ecosystems/evm/domains/trading/trade-adapter';
import type { FinalQuote } from '../../src/ecosystems/evm/domains/trading/types';
import { SwapSubmitAction } from '../../src/ecosystems/evm/features/swap/components/submit/SwapSubmitAction';
import { createProtectionSession } from '../../src/ecosystems/evm/features/swap/modes/create-protection-session';
import { registerTradeMode } from '../../src/ecosystems/evm/features/swap/modes/register-trade-mode';
import type { MarketDetailsContext, MarketDetailsProvider } from '../../src/ecosystems/evm/domains/trading/market-details';
import { SwapPage } from '../../src/ecosystems/evm/features/swap/page/SwapPage';
import { getSwapQuoteRegistry } from '../../src/ecosystems/evm/features/swap/modes/quote-registry';
import { advanceTimersAndFlush, approvalMetadata, bnb, usdt, createFetchMock, flushDynamicImports, flushEffects, handlerPricesMock, installSwapPageHarness, wallet } from '../fixtures/swap-page-harness';

describe('external mode through the real swap page', () => {
  installSwapPageHarness(56);

  it('keeps the price-impact warning visible while a current-amount background quote is provisional', async () => {
    handlerPricesMock.mockResolvedValue({ [bnb.address.toLowerCase()]: 300, [usdt.address.toLowerCase()]: 1 });
    let release: (() => void) | undefined;
    let refresh = false;
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) => {
      const amountIn = parseUnits(context.payAmount, context.inputToken.decimals), amountOut = amountIn * 240n;
      const result = { sourceId: 'external:risk' as const, requestKey: options.requestKey, routeLabel: 'fixture',
        routeTokens: [context.inputToken.address, context.outputToken.address], inputAmount: String(amountIn), outputAmount: String(amountOut), raw: {},
        amountQuoteConfirmed: true, presentation: { market: 'ordinary' as const, executionKind: 'onchain' as const, revision: 'fixture' },
        previewRequest: { chainId: 56, tokenIn: context.inputToken.address, tokenOut: context.outputToken.address,
          quoteSide: 'EXACT_INPUT' as const, slippageBps: 100, feeMode: 'FROM_INPUT' as const, amountIn: String(amountIn) },
        preview: { previewQuoteId: options.requestKey, quoteSide: 'EXACT_INPUT' as const, expectedAmountOut: String(amountOut) } };
      options.onProgress?.({ ...result, provisional: refresh });
      if (refresh) await new Promise<void>((resolve) => { release = resolve; });
      return result;
    });
    vi.stubGlobal('fetch', createFetchMock());
    const page = render(<SwapPage chainId={56} wallet={wallet} connectWallet={vi.fn()} onWalletChange={() => undefined} />);
    await flushEffects();fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    for (let i = 0;i < 35 && !/价格影响过高|价格影响极高/.test(page.container.textContent ?? '');i++) await advanceTimersAndFlush(100);
    expect(page.container.textContent).toMatch(/价格影响过高|价格影响极高/);
    refresh = true;
    for (let i = 0;i < 25 && !release;i++) await advanceTimersAndFlush(100);
    expect(release).toBeTypeOf('function');
    expect(page.container.textContent).toMatch(/价格影响过高|价格影响极高/);
    refresh = false;release?.();await advanceTimersAndFlush(100);
    expect(page.container.textContent).toMatch(/价格影响过高|价格影响极高/);
  });

  it('keeps rapid reversals on the current quote and ignores a late opposite-direction price-impact result', async () => {
    handlerPricesMock.mockResolvedValue({ [bnb.address.toLowerCase()]: 300, [usdt.address.toLowerCase()]: 1 });
    let release!:() => void;
    let deferSell = true;
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) => {
      const sell = context.inputToken.address.toLowerCase() === usdt.address.toLowerCase();
      const delayed = sell && deferSell;
      if (delayed) { deferSell = false;await new Promise<void>((resolve) => { release = resolve; }); }
      const amountIn = parseUnits(context.payAmount, context.inputToken.decimals);
      const amountOut = delayed ? 1n : sell ? amountIn / 300n : amountIn * 300n;
      const result = { sourceId: 'external:reverse' as const, requestKey: options.requestKey, routeLabel: 'fixture',
        routeTokens: [context.inputToken.address, context.outputToken.address], inputAmount: String(amountIn), outputAmount: String(amountOut), raw: {},
        presentation: { market: 'ordinary' as const, executionKind: 'onchain' as const, revision: 'fixture' },
        previewRequest: { chainId: 56, tokenIn: context.inputToken.address, tokenOut: context.outputToken.address,
          quoteSide: 'EXACT_INPUT' as const, slippageBps: 100, feeMode: 'FROM_INPUT' as const, amountIn: String(amountIn) },
        preview: { previewQuoteId: options.requestKey, quoteSide: 'EXACT_INPUT' as const, expectedAmountOut: String(amountOut) } };
      options.onProgress?.(result);
      return result;
    });
    vi.stubGlobal('fetch', createFetchMock());
    const page = render(<SwapPage chainId={56} wallet={wallet} connectWallet={vi.fn()} onWalletChange={() => undefined} />);
    await flushEffects();
    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    for (let i = 0;i < 30 && (screen.getByLabelText('接收') as HTMLInputElement).value !== '300';i++) await advanceTimersAndFlush(100);
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('300');
    fireEvent.click(screen.getByRole('button', { name: '切换代币' }));
    for (let i = 0;i < 30 && !release;i++) await advanceTimersAndFlush(100);
    expect(release).toBeTypeOf('function');
    fireEvent.click(screen.getByRole('button', { name: '切换代币' }));
    await advanceTimersAndFlush(300);
    release();
    await advanceTimersAndFlush(300);
    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('1');
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('300');
    expect(page.container.textContent).not.toMatch(/价格影响过高|价格影响极高|MARKET_SELECTION_REQUIRED|暂无流动性/);
    for (let i = 0;i < 6;i++) {
      fireEvent.click(screen.getByRole('button', { name: '切换代币' }));
      await advanceTimersAndFlush(200);
      expect(page.container.textContent).not.toMatch(/价格影响过高|价格影响极高|MARKET_SELECTION_REQUIRED|暂无流动性/);
    }
  });

  it('reads non-BSC launch details before any quote through the registered provider and the unchanged page', async () => {
    const load = vi.fn(async (context: MarketDetailsContext) => ({
      chainId: context.chainId, sourceId: 'external:details', revision: 'lens-v1', updatedAt: Date.now(), status: 'ready' as const,
      tokenAddresses: [context.tokenIn.address, context.tokenOut.address],
      details: [{ tokenAddress: context.tokenOut.address, progressRate: 0.01,
        raisedTokenAddress: context.tokenIn.address, raisedAmount: '0' }],
      pairTokens: [context.tokenOut, context.tokenIn],
      taxPolicy: { id: 'lens-v1', showPathTax: true, probeTransferTax: false, tokens: {
        [context.tokenIn.address.toLowerCase()]: { source: 'official' as const, sellTaxBps: 0 },
        [context.tokenOut.address.toLowerCase()]: { source: 'official' as const, buyTaxBps: 300 },
      } },
    }));
    const provider: MarketDetailsProvider = { bind: (context) => context.chainId !== 8453 ? undefined : ({
      id: 'market-v1', chainId: context.chainId, sourceId: 'external:details', revision: 'lens-v1',
      tokenAddresses: [context.tokenIn.address, context.tokenOut.address], load,
    }) };
    const source = registerTradeMode({ id: 'external:details', name: 'Details fixture', priority: 1,
      supports: vi.fn(() => true), quote: vi.fn(async () => { throw new Error('unexpected quote'); }),
    }, async () => ({ TradeButton: SwapSubmitAction, submit: async () => undefined }), provider);
    const quote = vi.spyOn(source, 'quote');
    vi.spyOn(getSwapQuoteRegistry(), 'list').mockResolvedValue([source]);
    vi.stubGlobal('fetch', createFetchMock());
    const page = render(<SwapPage chainId={8453} connectWallet={vi.fn()} onWalletChange={() => undefined} />);
    await flushEffects();
    await flushDynamicImports();
    for (let i = 0; i < 5 && !page.container.querySelector('.internal-progress-track'); i++) await advanceTimersAndFlush(100);
    expect(load).toHaveBeenCalledOnce();
    expect(load.mock.calls[0][0].chainId).toBe(8453);
    expect(source.supports).not.toHaveBeenCalled();
    expect(quote).not.toHaveBeenCalled();
    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('');
    fireEvent.click(page.container.querySelectorAll<HTMLButtonElement>('.token-button')[1]);
    await flushDynamicImports();
    await advanceTimersAndFlush(100);
    expect(screen.getByRole('tab', { name: '币对' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '关闭选择代币', exact: true }));
    // 沿用公共交互：未输入金额时详情收起，但读取已完成。
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) => ({
      sourceId: 'external:details', requestKey: options.requestKey, routeLabel: 'V4 fixture',
      routeTokens: [context.inputToken.address, context.outputToken.address], inputAmount: '1', outputAmount: '2', raw: {},
      presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'lens-v1' },
      preview: { previewQuoteId: options.requestKey, quoteSide: 'EXACT_INPUT', expectedAmountOut: '2' },
    }));
    vi.spyOn(getSwapQuoteRegistry(), 'get').mockResolvedValue(source);
    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    for (let i = 0; i < 20 && !page.container.querySelector('.internal-progress-track'); i++) await advanceTimersAndFlush(100);
    expect(page.container.querySelector('.internal-progress-track span')?.getAttribute('style')).toContain('width: 1%');
    expect(page.container.textContent).toContain('买3%');
    expect(page.container.querySelector('.trade-path-tax-help')).toBeTruthy();
    page.rerender(<SwapPage chainId={8453} wallet={{ ...wallet, chainId: 8453 }} connectWallet={vi.fn()} onWalletChange={() => undefined} />);
    await advanceTimersAndFlush(100);
    expect(load).toHaveBeenCalledOnce();
  });

  it.each(['native', 'erc20'] as const)('uses the real page, tax, slippage, authorization and wallet boundary for %s input', async (kind) => {
    const target = '0x2222222222222222222222222222222222222222' as const;
    let approved = kind === 'native';
    vi.spyOn(allowanceRuntime, 'readErc20Allowance').mockImplementation(async () => approved ? 2n ** 255n : 0n);
    if (kind === 'erc20') {
      storeTokenSelection(56, usdt, bnb);
      writeSwapAllowanceSnapshot({ chainId: 56, account: wallet.account, token: usdt.address, spender: target, allowance: 0n });
    }
    const buildFinalQuote = vi.fn(async (input: BuildTradeInput): Promise<FinalQuote> => {
      if (kind === 'native') return { finalQuoteId: 'external-final', needApprove: false, swapTx: { to: target, data: '0x1234' } };
      const snapshot = getSwapAllowanceSnapshot({ chainId: 56, account: wallet.account, token: usdt.address, spender: target });
      const approval = approvalMetadata(usdt, target, approved ? [] : [{ kind: 'approve', amount: 2n ** 255n }]);
      approval.snapshotRevision = snapshot.revision;
      approval.requiredAmount = BigInt(input.quote.inputAmount ?? '0');
      return {
        finalQuoteId: 'external-final',
        needApprove: !approved,
        approval,
        approveTx: approved ? undefined : buildErc20ApprovalTransaction(usdt.address, target, 2n ** 255n),
        swapTx: { to: target, data: '0x1234' },
      };
    });
    if (kind === 'erc20') vi.mocked(submitApproveTx).mockImplementationOnce(async () => {
      approved = true;
      return `0x${'1'.repeat(64)}`;
    });
    const simulate = vi.fn(async (request: { identity: string; }) => ({
      status: 'ready' as const,
      snapshot: {
        identity: request.identity,
        dynamicDeductionBps: 200,
        marketBufferBps: 100,
        accountAutoSlippageBps: 300,
        expiresAt: Date.now() + 15_000,
      },
    }));
    const source = registerTradeMode({
      id: 'external:fixture',
      name: 'External fixture',
      priority: 1,
      supports: () => true,
      quote: vi.fn(async (context, options) => {
        const inputAmount = (BigInt(context.payAmount || '1') * 10n ** 18n).toString();
        const outputAmount = (BigInt(inputAmount) * 2n).toString();
        return {
          sourceId: 'external:fixture' as const,
          requestKey: options.requestKey,
          inputAmount,
          outputAmount,
          routeLabel: 'External route',
          routeTokens: [context.inputToken.address, context.outputToken.address],
          raw: { opaque: true },
          presentation: {
            market: 'ordinary' as const,
            executionKind: 'onchain' as const,
            revision: 'fixture',
            approvalSpender: target,
          },
          preview: { previewQuoteId: options.requestKey, quoteSide: 'EXACT_INPUT' as const, expectedAmountOut: outputAmount,
            route: { label: 'External route', path: [context.inputToken.address, context.outputToken.address],
              advancedDetails: { routeHash: `0x${'a'.repeat(64)}` as const, poolHopCount: 1, legs: [{
                index: 0, protocolType: 99, protocolLabel: 'External fixture protocol', adapter: target,
                tokenIn: context.inputToken.address, tokenOut: context.outputToken.address,
                poolAddress: target, fee: '0.05%', poolHops: 1, decodeStatus: 'none' as const,
              }] },
            },
          },
        };
      }),
      execution: { buildFinalQuote },
    }, async () => ({
      TradeButton: SwapSubmitAction,
      protection: {
        quoteUsesEffectiveSlippage: true,
        executionKey: (quote) => quote.sourceId,
        createSession: () => createProtectionSession({
          request: (input) => input.quote && input.currentQuoteKey === input.executablePreviewKey
            ? { identity: input.quote.requestKey } : undefined,
          resolve: (request, state) => !request ? { status: 'ineligible' }
            : state.status === 'ready' && state.snapshot.identity === request.identity ? state
              : { status: 'pending', identity: request.identity },
          resolutionKey: (value) => value.status === 'ready' ? value.snapshot.identity : value.status,
          simulate,
          retryMs: 1_000,
        }),
      },
      submit: (context) => context.execute({
        tracking: {
          namespace: 'external:fixture', findPendingApproval: () => undefined, save: () => undefined, remove: () => undefined,
        },
      }),
    }));
    const quote = vi.spyOn(source, 'quote');
    const registry = createQuoteSourceRegistry([() => source]);
    vi.spyOn(getSwapQuoteRegistry(), 'get').mockImplementation(registry.get);
    vi.spyOn(getSwapQuoteRegistry(), 'select').mockImplementation(registry.select.bind(registry));
    const polling = await vi.importActual<typeof import('../../src/ecosystems/evm/domains/quotes/quote-polling')>(
      '../../src/ecosystems/evm/domains/quotes/quote-polling',
    );
    vi.mocked(requestQuoteFromRegistry).mockImplementation(polling.requestQuoteFromRegistry);
    vi.stubGlobal('fetch', createFetchMock());
    const critical = vi.fn();
    const page = render(<SwapPage chainId={56} wallet={wallet} connectWallet={vi.fn()} onWalletChange={() => undefined} onQuoteCriticalWindowChange={critical} />);
    await flushEffects();
    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    const initialAction = kind === 'erc20' ? /授权 USDT/ : '交易';
    for (let step = 0; step < 40 && (!screen.queryByText('3%')
      || critical.mock.lastCall?.[0] !== false || !screen.queryByRole('button', { name: initialAction })); step++) {
      await advanceTimersAndFlush(100);
    }
    expect(quote).toHaveBeenCalled();
    expect(simulate).toHaveBeenCalled();
    expect(critical).toHaveBeenLastCalledWith(false);
    expect(screen.getByText('3%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '详情', exact: true }));
    await flushDynamicImports();
    await advanceTimersAndFlush(100);
    expect(screen.getByText('高级路线详情')).toBeTruthy();
    expect(screen.getByText('External fixture protocol')).toBeTruthy();
    expect(screen.getByText('0.05%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '关闭', exact: true }));
    if (kind === 'erc20') {
      const approvalButton = screen.getByRole('button', { name: /授权 USDT/ });
      expect(approvalButton.hasAttribute('disabled')).toBe(false);
      fireEvent.click(approvalButton);
      for (let step = 0;step < 40 && !screen.queryByRole('button', { name: '交易', exact: true });step++) {
        await advanceTimersAndFlush(100);
      }
      expect(submitApproveTx).toHaveBeenCalledOnce();
      expect(submitSwapTx).not.toHaveBeenCalled();
    }
    const button = screen.getByRole('button', { name: '交易' });
    expect(button.hasAttribute('disabled')).toBe(false);
    fireEvent.click(button);
    await flushDynamicImports();
    await advanceTimersAndFlush(500);
    expect(buildFinalQuote).toHaveBeenCalled();
    expect(submitSwapTx).toHaveBeenCalledOnce();
    expect(vi.mocked(submitSwapTx).mock.calls[0][1].swapTx?.to).toBe(target);
    if (kind === 'native') {
      const normalQuote = quote.getMockImplementation()!;
      let finishOld!: () => void;
      const pending = new Promise<void>((resolve) => { finishOld = resolve; });
      let started = false;
      quote.mockImplementationOnce(async (...args) => {
        started = true;
        await pending;
        return normalQuote(...args);
      });
      fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
      for (let step = 0;step < 30 && !started;step++) await advanceTimersAndFlush(100);
      expect(started).toBe(true);
      page.rerender(<SwapPage chainId={56} wallet={{ ...wallet, account: target }} connectWallet={vi.fn()} onWalletChange={() => undefined} />);
      fireEvent.input(screen.getByLabelText('支付'), { target: { value: '3' } });
      for (let step = 0;step < 40 && (screen.getByLabelText('接收') as HTMLInputElement).value !== '6';step++) {
        await advanceTimersAndFlush(100);
      }
      expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('6');
      finishOld();
      await advanceTimersAndFlush(200);
      expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('6');
      expect(submitSwapTx).toHaveBeenCalledOnce();
    }
  });
});
