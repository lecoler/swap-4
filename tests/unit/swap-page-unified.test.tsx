import '../fixtures/swap-page-harness';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { requestQuoteFromRegistry } from '../../src/ecosystems/evm/domains/quotes/quote-polling';
import { buildRouteFiOnchainFinalQuote } from '../../src/ecosystems/evm/domains/routefi/onchain/final-quote';
import type { FinalQuote } from '../../src/ecosystems/evm/domains/trading/types';
import {
  executeAggregateReadPlan,
} from '../../src/ecosystems/evm/domains/rpc/aggregate-read-plan';
import { saveCustomToken } from '../../src/ecosystems/evm/domains/tokens/custom-tokens';
import { BSC_UNIFIED_HOT_TOKENS } from '../../src/ecosystems/evm/domains/unified/chains/bsc/hot-tokens';
import { BSC_UNIFIED_V7_PROFILE } from '../../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import { buildUnifiedV7FinalQuote } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/final-quote';
import * as dynamicSimulation from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/dynamic-slippage-simulation';
import { isUnifiedV7RawQuote } from '../../src/ecosystems/evm/domains/unified/core/types';
import type { UnifiedDynamicSlippageRequest } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/dynamic-slippage';
import { getSwapAllowanceSnapshot, writeSwapAllowanceSnapshot } from '../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot';
import * as allowanceRuntime from '../../src/ecosystems/evm/domains/wallet/allowance';
import { submitApproveTx, submitSwapTx, waitForSubmittedTxReceipt } from '../../src/ecosystems/evm/domains/wallet/transactions';
import { storeTokenSelection } from '../../src/ecosystems/evm/features/swap/core/token-selection';
import { SwapPage } from '../../src/ecosystems/evm/features/swap/page/SwapPage';
import { storeExpertModeEnabled } from '../../src/ecosystems/evm/features/swap/page/expert-mode';
import { initialTokenList } from '../../src/ecosystems/evm/features/swap/page/swap-selection-helpers';
import type { ActiveStaticTokenRankingItem } from '../../src/shared/static-data';
import { advanceSelectionOrchestratorFallback, advanceTimersAndFlush, allowancePreloadRuntimeMock, approvalMetadata, bnb, createFetchMock, defaultFinalQuote, flushDynamicImports, flushEffects, handlerPoolTypesMock, installSwapPageHarness, mockAggregateReadPlan, mockInternalFinalQuote, mockQuoteResult, taxedToken, tokenA, tokenRankingRuntimeMock, usdc, usdt, wallet } from '../fixtures/swap-page-harness';

describe('SwapPage BSC Unified', () => {
  installSwapPageHarness(56);

  it('keeps a new amount entered immediately after changing internal settlement tokens', async () => {
    saveCustomToken(taxedToken);
    storeTokenSelection(56, usdt, taxedToken);
    handlerPoolTypesMock.detect.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: 'fourmeme',
    });
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, usdc, taxedToken]));
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    fireEvent.click(screen.getByRole('button', { name: 'USDT' }));
    const dialog = await screen.findByRole('dialog', { name: '选择支付代币' });
    await flushDynamicImports();
    await advanceTimersAndFlush(0);
    fireEvent.click(within(dialog).getAllByRole('button', { name: /BNB/ })[0]);
    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '0.001' } });
    await advanceTimersAndFlush(200);
    await advanceSelectionOrchestratorFallback();

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('0.001');
  });

  it('preloads the Unified fixed-spender allowance before a non-common token pool is classified', async () => {
    saveCustomToken(tokenA);
    storeTokenSelection(56, tokenA, usdt);
    vi.stubGlobal('fetch', createFetchMock([tokenA, usdt]));

    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await flushDynamicImports();

    expect(allowancePreloadRuntimeMock.preload).toHaveBeenCalledWith({
      chainId: 56,
      owner: wallet.account,
      token: tokenA.address,
      quoteSide: 'exactIn',
      unifiedMode: 'standard',
    });
    expect(handlerPoolTypesMock.detect).not.toHaveBeenCalled();
  });

  it('reuses allowance and cached routes across quick amounts while best-route discovery stays silent', async () => {
    const measurement = (request: UnifiedDynamicSlippageRequest, taxBps: number) => {
      const raw = request.quote.raw;
      if (!isUnifiedV7RawQuote(raw) || !('amountIn' in raw.request)) throw new Error('expected exact-input Unified fixture');
      return { status: 'ready' as const, snapshot: {
        schemaVersion: 1 as const, identity: request.identity, scopeKey: request.scopeKey,
        chainId: request.chainId, account: request.account, recipient: request.recipient,
        quoteFacade: raw.quoteFacade, executor: raw.executor, tokenIn: raw.request.tokenIn, tokenOut: raw.request.tokenOut,
        amountIn: raw.request.amountIn.toString(), routeHash: raw.executionPlan.mainRoute.routeHash,
        profileRevision: raw.profileRevision, abiAdapterRevision: raw.abiAdapterRevision,
        allowanceContextKey: request.allowanceContextKey, allowanceRevision: request.allowanceRevision,
        diagnosticPlanHash: raw.executionPlan.planHash, quotedAmountOut: request.quote.outputAmount!,
        simulatedAmountOut: (BigInt(request.quote.outputAmount!) * BigInt(10_000 - taxBps) / 10_000n).toString(),
        dynamicDeductionBps: taxBps, marketBufferBps: 100, accountAutoSlippageBps: taxBps + 100,
        createdAt: Date.now(), expiresAt: Date.now() + 15_000,
      } };
    };
    const simulate = vi.spyOn(dynamicSimulation, 'simulateUnifiedDynamicSlippage')
      .mockImplementation(async (request) => measurement(request, 350));
    const readAllowance = vi.spyOn(allowanceRuntime, 'readErc20Allowance').mockResolvedValue(2n ** 256n - 1n);
    writeSwapAllowanceSnapshot({ chainId: 56, account: wallet.account, token: usdt.address,
      spender: BSC_UNIFIED_V7_PROFILE.executor, allowance: 2n ** 256n - 1n });
    storeTokenSelection(56, usdt, bnb);
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt]));
    vi.mocked(buildUnifiedV7FinalQuote).mockResolvedValue(defaultFinalQuote);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceSelectionOrchestratorFallback();
    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await flushDynamicImports();
    await advanceTimersAndFlush(200);
    expect(buildUnifiedV7FinalQuote).toHaveBeenCalled();
    await advanceTimersAndFlush(200);
    expect(simulate).toHaveBeenCalled();
    expect(buildUnifiedV7FinalQuote).toHaveBeenLastCalledWith(expect.objectContaining({ baseSlippageBps: 450 }));

    expect(allowancePreloadRuntimeMock.preload).toHaveBeenCalledWith(expect.objectContaining({ token: usdt.address }));
    const initialReads = readAllowance.mock.calls.length;
    const retainedTradeButton = screen.getByRole('button', { name: '交易', exact: true });

    let cachedTax = 350;
    for (const [label, amount] of [['25%', '2.5'], ['50%', '5'], ['75%', '7.5'], ['MAX', '10']]) {
      let finishQuote!: () => void;
      const quoteWait = new Promise<void>((resolve) => { finishQuote = resolve; });
      let finishPreparation!: () => void;
      const preparationWait = new Promise<void>((resolve) => { finishPreparation = resolve; });
      let finishDiscovery!: () => void;
      const discoveryWait = new Promise<void>((resolve) => { finishDiscovery = resolve; });
      let discoveryCompleted = false;
      let finishTax!: () => void;
      const taxWait = new Promise<void>((resolve) => { finishTax = resolve; });
      let taxCompleted = false;
      simulate.mockImplementation(async (request) => {
        await taxWait;
        taxCompleted = true;
        return measurement(request, cachedTax + 25);
      });
      vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) => {
        await quoteWait;
        // The cached route is repriced for the current amount before full discovery completes.
        options.onProgress?.({ ...mockQuoteResult(context, options.requestKey), provisional: true });
        await discoveryWait;
        discoveryCompleted = true;
        return mockQuoteResult(context, options.requestKey);
      });
      vi.mocked(buildUnifiedV7FinalQuote).mockImplementation(async () => {
        await preparationWait;
        return defaultFinalQuote;
      });

      fireEvent.click(screen.getByRole('button', { name: label, exact: true }));
      await advanceTimersAndFlush(200);
      expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe(amount);
      expect(screen.queryByRole('button', { name: '检查授权中' })).toBeNull();
      expect(screen.queryByRole('button', { name: '正在寻找最优交易路径' })).toBeNull();
      const pendingTrade = screen.getByRole('button', { name: '交易', exact: true }) as HTMLButtonElement;
      expect(pendingTrade).toBe(retainedTradeButton);
      expect(pendingTrade.disabled).toBe(false);
      expect(pendingTrade.querySelector('.loading-inline')).toBeNull();

      await act(async () => { finishQuote(); });
      await flushDynamicImports();
      await advanceTimersAndFlush(0);
      expect(screen.queryByRole('button', { name: '检查授权中' })).toBeNull();
      expect(screen.queryByLabelText('报价确认中')).toBeNull();
      expect(screen.queryByRole('button', { name: '准备交易中' })).toBeNull();
      expect(screen.getByRole('button', { name: '交易', exact: true })).toBe(retainedTradeButton);
      expect((screen.getByRole('button', { name: '交易', exact: true }) as HTMLButtonElement).disabled).toBe(false);

      await act(async () => { finishPreparation(); });
      await flushDynamicImports();
      await advanceTimersAndFlush(0);
      expect(screen.queryByRole('button', { name: '检查授权中' })).toBeNull();
      expect(screen.queryByRole('button', { name: '正在寻找最优交易路径' })).toBeNull();
      expect((screen.getByRole('button', { name: '交易', exact: true }) as HTMLButtonElement).disabled).toBe(false);
      expect(discoveryCompleted).toBe(false);
      expect(taxCompleted).toBe(false);
      expect(buildUnifiedV7FinalQuote).toHaveBeenLastCalledWith(expect.objectContaining({ baseSlippageBps: cachedTax + 100 }));
      expect(readAllowance).toHaveBeenCalledTimes(initialReads);
      await act(async () => { finishDiscovery(); });
      await flushDynamicImports();
      await advanceTimersAndFlush(0);
      expect(discoveryCompleted).toBe(true);
      expect((screen.getByRole('button', { name: '交易', exact: true }) as HTMLButtonElement).disabled).toBe(false);
      if (label === 'MAX') {
        fireEvent.click(screen.getByRole('button', { name: '交易', exact: true }));
        await flushDynamicImports();
        await advanceTimersAndFlush(200);
        expect(taxCompleted).toBe(false);
        expect(submitSwapTx).toHaveBeenCalledOnce();
        expect(buildUnifiedV7FinalQuote).toHaveBeenLastCalledWith(expect.objectContaining({
          quote: expect.objectContaining({ inputAmount: '10000000000000000000' }),
          baseSlippageBps: cachedTax + 100,
        }));
      }
      await act(async () => { finishTax(); });
      await flushDynamicImports();
      await advanceTimersAndFlush(200);
      await advanceTimersAndFlush(200);
      cachedTax += 25;
      expect(taxCompleted).toBe(true);
    }
    expect(submitApproveTx).not.toHaveBeenCalled();
    expect(submitSwapTx).toHaveBeenCalledOnce();
  });

  it('shows the approve button proactively for internal quotes when gas saving is off', async () => {
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_internal_approval',
      needApprove: true,
      approval: approvalMetadata(taxedToken, '0x3333333333333333333333333333333333333333'),
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockInternalFinalQuote(approvalFinalQuote);
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) => ({
      ...mockQuoteResult(context, options.requestKey),
      sourceId: 'unified-v7',
      routeLabel: 'FourMeme',
      internalDetails: {
        kind: 'fourmeme',
        progressRate: 30,
        status: 0,
      },
    }));
    saveCustomToken(taxedToken);
    storeTokenSelection(56, taxedToken, usdt);
    handlerPoolTypesMock.detect.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: 'fourmeme',
    });
    const fetcher = createFetchMock([bnb, usdt, taxedToken]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceSelectionOrchestratorFallback();
    vi.mocked(buildRouteFiOnchainFinalQuote).mockClear();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);

    expect(buildUnifiedV7FinalQuote).toHaveBeenCalled();
    expect(screen.getByText('授权 TAX')).toBeTruthy();
    expect(buildRouteFiOnchainFinalQuote).not.toHaveBeenCalled();
  });

  it('keeps an internal approval labeled as pending while its receipt is still on-chain', async () => {
    const internalSpender = BSC_UNIFIED_V7_PROFILE.executor;
    if (!internalSpender) throw new Error('BSC FourMeme contract must be configured for this test');
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_internal_approval_pending',
      needApprove: true,
      approval: approvalMetadata(taxedToken, internalSpender),
      approveTx: {
        to: taxedToken.address,
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockInternalFinalQuote(approvalFinalQuote);
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) => ({
      ...mockQuoteResult(context, options.requestKey),
      sourceId: 'unified-v7',
      routeLabel: 'FourMeme',
      internalDetails: {
        kind: 'fourmeme',
        progressRate: 30,
        status: 0,
      },
    }));
    let resolveReceipt: ((receipt: { status: 'success' }) => void) | undefined;
    vi.mocked(waitForSubmittedTxReceipt).mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveReceipt = resolve;
      }),
    );
    saveCustomToken(taxedToken);
    storeTokenSelection(56, taxedToken, usdt);
    handlerPoolTypesMock.detect.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: 'fourmeme',
    });
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, taxedToken]));
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);
    fireEvent.click(screen.getByRole('button', { name: '授权 TAX' }));
    await advanceTimersAndFlush(100);
    await flushDynamicImports();
    await flushEffects();

    await advanceTimersAndFlush(100);
    await flushDynamicImports();
    expect(waitForSubmittedTxReceipt).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: '授权已提交，等待确认' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '检查授权中' })).toBeNull();

    await act(async () => {
      resolveReceipt?.({ status: 'success' });
    });
    await flushEffects();
  });

  it('restores the internal approval action when the wallet cancels before broadcasting', async () => {
    const internalSpender = BSC_UNIFIED_V7_PROFILE.executor;
    if (!internalSpender) throw new Error('BSC FourMeme contract must be configured for this test');
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_internal_approval_cancelled',
      needApprove: true,
      approval: approvalMetadata(taxedToken, internalSpender),
      approveTx: {
        to: taxedToken.address,
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockInternalFinalQuote(approvalFinalQuote);
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) => ({
      ...mockQuoteResult(context, options.requestKey),
      sourceId: 'unified-v7',
      routeLabel: 'FourMeme',
      internalDetails: {
        kind: 'fourmeme',
        progressRate: 30,
        status: 0,
      },
    }));
    vi.mocked(submitApproveTx).mockRejectedValueOnce({
      code: -32603,
      message: 'Internal JSON-RPC error.',
      data: {
        originalError: {
          code: 4001,
          message: 'Request cancelled by user',
        },
      },
    });
    saveCustomToken(taxedToken);
    storeTokenSelection(56, taxedToken, usdt);
    handlerPoolTypesMock.detect.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: 'fourmeme',
    });
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, taxedToken]));
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);
    fireEvent.click(screen.getByRole('button', { name: '授权 TAX' }));
    await advanceTimersAndFlush(100);
    await flushDynamicImports();
    await flushEffects();
    await advanceTimersAndFlush(0);
    await advanceTimersAndFlush(100);
    await flushDynamicImports();
    expect(submitApproveTx).toHaveBeenCalledOnce();
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);

    const approvalButton = screen.getByRole('button', { name: '授权 TAX' }) as HTMLButtonElement;
    expect(approvalButton.disabled).toBe(false);
    expect(screen.queryByRole('button', { name: '授权已提交，等待确认' })).toBeNull();
  });

  it('submits an internal trade after a cancelled precise approval is disabled', async () => {
    vi.spyOn(dynamicSimulation, 'simulateUnifiedDynamicSlippage').mockImplementation(async (request) => ({
      status: 'unavailable', identity: request.identity, retryAt: Date.now() + 15_000,
    }));
    const internalSpender = BSC_UNIFIED_V7_PROFILE.executor;
    if (!internalSpender) throw new Error('BSC FourMeme contract must be configured for this test');
    const exactApproval = approvalMetadata(taxedToken, internalSpender);
    exactApproval.mode = 'exact';
    exactApproval.decision.plan.reason = 'exceeds-precision-range';
    exactApproval.decision.plan.currentAllowance = 2n;
    const exactFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_internal_precise_cancelled',
      needApprove: true,
      approval: exactApproval,
      approveTx: {
        to: taxedToken.address,
        data: '0x1234',
      },
      swapTx: {
        to: internalSpender,
        data: '0x5678',
      },
    };
    const unlimitedApproval = approvalMetadata(taxedToken, internalSpender, []);
    unlimitedApproval.decision.plan.currentAllowance = 2n;
    const unlimitedFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_internal_unlimited_satisfied',
      needApprove: false,
      approval: unlimitedApproval,
      swapTx: {
        to: internalSpender,
        data: '0x5678',
      },
    };
    vi.mocked(buildUnifiedV7FinalQuote).mockImplementation(async (options) => {
      const context = { chainId: 56, account: options.account, token: options.inputToken.address, spender: internalSpender };
      const snapshot = getSwapAllowanceSnapshot(context);
      if (snapshot.status !== 'ready' || snapshot.allowance !== 2n ** 255n) {
        writeSwapAllowanceSnapshot({ ...context, allowance: 2n ** 255n });
      }
      return options.approvalMode === 'exact' ? exactFinalQuote : unlimitedFinalQuote;
    });
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) => ({
      ...mockQuoteResult(context, options.requestKey),
      sourceId: 'unified-v7',
      routeLabel: 'FourMeme',
      internalDetails: {
        kind: 'fourmeme',
        progressRate: 30,
        status: 0,
      },
    }));
    vi.mocked(submitApproveTx).mockRejectedValueOnce({
      code: 4001,
      message: 'User rejected the request.',
    });
    saveCustomToken(taxedToken);
    storeTokenSelection(56, taxedToken, usdt);
    handlerPoolTypesMock.detect.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: 'fourmeme',
    });
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, taxedToken]));
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const preciseApprovalSwitch = await screen.findByRole('switch', { name: '精准授权' });
    fireEvent.click(preciseApprovalSwitch);
    expect(preciseApprovalSwitch.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);
    expect(buildUnifiedV7FinalQuote).toHaveBeenCalledWith(expect.objectContaining({ approvalMode: 'exact' }));
    window.dispatchEvent(new Event('blur'));
    fireEvent.click(screen.getByRole('button', { name: /授权 TAX/ }));
    await advanceTimersAndFlush(200);
    await flushDynamicImports();
    await flushEffects();
    await advanceTimersAndFlush(0);
    await advanceTimersAndFlush(100);
    expect(submitApproveTx).toHaveBeenCalledOnce();
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);
    expect((screen.getByRole('button', { name: /授权 TAX/ }) as HTMLButtonElement).disabled).toBe(false);
    window.dispatchEvent(new Event('focus'));
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(screen.getByRole('switch', { name: '精准授权' }));
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));
    await flushEffects();
    await advanceTimersAndFlush(0);

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: '输入金额' })).toBeTruthy();
    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);

    const tradeButton = screen.getByRole('button', { name: /交易/ }) as HTMLButtonElement;
    expect(tradeButton.disabled).toBe(false);
    fireEvent.click(tradeButton);
    await advanceTimersAndFlush(200);
    await flushDynamicImports();
    await flushEffects();
    await advanceTimersAndFlush(15_100);

    expect(screen.queryByText('交易准备超时，请重试。')).toBeNull();
    expect(buildUnifiedV7FinalQuote).toHaveBeenCalledWith(expect.objectContaining({ approvalMode: 'unlimited' }));
    expect(submitApproveTx).toHaveBeenCalledOnce();
    expect(submitSwapTx).toHaveBeenCalledOnce();
  });

  it('restores the internal trade action when the wallet cancels before broadcasting', async () => {
    vi.spyOn(dynamicSimulation, 'simulateUnifiedDynamicSlippage').mockImplementation(async (request) => ({
      status: 'unavailable', identity: request.identity, retryAt: Date.now() + 15_000,
    }));
    const internalSpender = BSC_UNIFIED_V7_PROFILE.executor;
    if (!internalSpender) throw new Error('BSC FourMeme contract must be configured for this test');
    mockInternalFinalQuote(defaultFinalQuote);
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) => ({
      ...mockQuoteResult(context, options.requestKey),
      sourceId: 'unified-v7',
      routeLabel: 'FourMeme',
      internalDetails: {
        kind: 'fourmeme',
        progressRate: 30,
        status: 0,
      },
    }));
    vi.mocked(executeAggregateReadPlan).mockImplementation(async (input) => {
      const result = await mockAggregateReadPlan(input);
      for (const [id, item] of Object.entries(result.items)) {
        if (!id.startsWith('allowance.')) continue;
        item.value = 10n ** 30n;
        result.values[id] = 10n ** 30n;
      }
      return result;
    });
    vi.mocked(submitSwapTx).mockRejectedValueOnce({
      code: -32603,
      message: 'Internal JSON-RPC error.',
      data: {
        originalError: {
          code: 4001,
          message: 'Request cancelled by user',
        },
      },
    });
    saveCustomToken(taxedToken);
    storeTokenSelection(56, usdt, taxedToken);
    handlerPoolTypesMock.detect.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: 'fourmeme',
    });
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, taxedToken]));
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);
    fireEvent.click(screen.getByRole('button', { name: /^交易$|^以.+滑点执行交易$/ }));
    await advanceTimersAndFlush(100);
    await flushDynamicImports();
    await flushEffects();
    await advanceTimersAndFlush(0);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);

    expect(submitSwapTx).toHaveBeenCalledOnce();
    const tradeButton = screen.getByRole('button', { name: /^交易$|^以.+滑点执行交易$/ }) as HTMLButtonElement;
    expect(tradeButton.disabled).toBe(false);
    expect(screen.queryByRole('button', { name: '交易提交中' })).toBeNull();
  });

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

  it('disables the recipient address setting while an internal pool is active', async () => {
    storeExpertModeEnabled(true);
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
    fireEvent.click(screen.getByRole('button', { name: '设置' }));

    const expertModeSwitch = await screen.findByRole('switch', { name: '接收地址' });
    expect((expertModeSwitch as HTMLButtonElement).disabled).toBe(true);
    expect(expertModeSwitch.getAttribute('aria-checked')).toBe('false');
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
    fireEvent.click(within(dialog).getByRole('tab', { name: '热门代币' }));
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
