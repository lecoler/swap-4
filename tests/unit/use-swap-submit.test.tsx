import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { HandlerTaxResult } from '../../src/ecosystems/evm/domains/handler/handler-tax';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import {
  handlerTaxSubmitContextKey,
  prepareHandlerTaxSubmit,
} from '../../src/ecosystems/evm/features/swap/page/swap-handler-tax-submit';
import { buildExpectedSwapSubmitQuoteKey } from '../../src/ecosystems/evm/features/swap/page/swap-submit-quote-key';
import type { UseSwapSubmitInput } from '../../src/ecosystems/evm/features/swap/page/swap-submit-runtime';
import { useSwapSubmit } from '../../src/ecosystems/evm/features/swap/page/use-swap-submit';
import type { SubmitAttemptController } from '../../src/ecosystems/evm/features/swap/page/use-swap-submit-attempt';

const runSwapSubmitMock = vi.hoisted(() => vi.fn());
const preloadSwapSubmitDependenciesMock = vi.hoisted(() => vi.fn(async () => undefined));
const waitForHandlerTaxMock = vi.hoisted(() => vi.fn());

const bnb: Token = {
  chainId: 8453,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'ETH',
  decimals: 18,
};
const usdt: Token = {
  chainId: 8453,
  address: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
  symbol: 'USDC',
  decimals: 18,
};

function taxQuoteKey(slippageBps: number): string {
  return buildExpectedSwapSubmitQuoteKey({
    chainId: 8453,
    editedSide: 'pay',
    payAmount: '1',
    receiveAmount: '2',
    slippageBps,
    tokenIn: bnb,
    tokenOut: usdt,
  });
}

function readyRouteFiInput(overrides: Partial<UseSwapSubmitInput> = {}): UseSwapSubmitInput {
  const quoteKey = taxQuoteKey(100);
  return {
    activeSwapMode: 'routefi',
    chainId: 8453,
    editedSide: 'pay',
    payAmount: '1',
    receiveAmount: '2',
    slippageBps: 100,
    tokenIn: bnb,
    tokenOut: usdt,
    wallet: {} as UseSwapSubmitInput['wallet'],
    currentQuoteKey: quoteKey,
    executablePreviewKey: quoteKey,
    preview: { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT' },
    quoteResult: { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' }, sourceId: 'routefi', requestKey: quoteKey },
    setError: vi.fn(),
    setStatus: vi.fn(),
    requestExecutableQuoteRefresh: vi.fn(),
    ...overrides,
  } as unknown as UseSwapSubmitInput;
}

vi.mock('../../src/ecosystems/evm/features/swap/page/swap-submit-runtime', () => ({
  preloadSwapSubmitDependencies: preloadSwapSubmitDependenciesMock,
  runSwapSubmit: runSwapSubmitMock,
}));
vi.mock('../../src/ecosystems/evm/features/swap/page/handler-tax-runtime', () => ({
  waitForRouteFiPairHandlerTax: waitForHandlerTaxMock,
}));

function Harness({ input }: { input: UseSwapSubmitInput }) {
  const { submit } = useSwapSubmit(input);
  return <button type="button" onClick={submit}>submit</button>;
}

function PreloadHarness({ input }: { input: UseSwapSubmitInput }) {
  const { preload } = useSwapSubmit(input);
  return <button type="button" onClick={() => void preload()}>preload</button>;
}

function TaxWaitHarness() {
  const currentHandlerTaxDetails: HandlerTaxResult = {
    status: 'success',
    buyTaxBps: 500,
    sellTaxBps: 500,
    transferTaxBps: 0,
    failedStage: 0,
    statusBits: 7,
    freshness: 'fresh',
    readiness: 'trusted-exact',
  };
  const quoteKey = taxQuoteKey(600);
  const input = {
    taxKey: 'tax-key',
    chainId: 8453,
    editedSide: 'pay',
    payAmount: '1',
    receiveAmount: '2',
    slippageBps: 600,
    tokenIn: bnb,
    tokenOut: usdt,
    currentQuoteKey: quoteKey,
    executablePreviewKey: quoteKey,
    currentHandlerTaxDetails,
    wallet: {} as UseSwapSubmitInput['wallet'],
    preview: { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT' },
    requestExecutableQuoteRefresh: vi.fn(),
    quoteResult: { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' }, sourceId: 'routefi', requestKey: quoteKey },
    isPreviewFresh: true,
    setStatus: vi.fn(),
    setError: vi.fn(),
  } as unknown as UseSwapSubmitInput;
  const { submit } = useSwapSubmit(input);
  return <button type="button" onClick={submit}>tax-submit</button>;
}

describe('useSwapSubmit', () => {
  it('preloads only the RouteFi submit path for a RouteFi quote', async () => {
    preloadSwapSubmitDependenciesMock.mockClear();
    render(<PreloadHarness input={readyRouteFiInput()} />);

    fireEvent.click(screen.getByText('preload'));

    await waitFor(() => expect(preloadSwapSubmitDependenciesMock).toHaveBeenCalledWith('routefi'));
  });

  it('preloads only the standard submit path for an internal quote', async () => {
    preloadSwapSubmitDependenciesMock.mockClear();
    const quoteKey = taxQuoteKey(100);
    const input = readyRouteFiInput({
      activeSwapMode: 'fourmeme',
      quoteResult: {
        sourceId: 'fourmeme',
        requestKey: quoteKey,
      } as UseSwapSubmitInput['quoteResult'],
    });
    render(<PreloadHarness input={input} />);

    fireEvent.click(screen.getByText('preload'));

    await waitFor(() => expect(preloadSwapSubmitDependenciesMock).toHaveBeenCalledWith('fourmeme'));
  });

  it('synchronously blocks duplicate RouteFi submits and releases the lock in finally', async () => {
    let resolveFirst: (() => void) | undefined;
    runSwapSubmitMock.mockReset();
    runSwapSubmitMock.mockImplementationOnce(() => new Promise<void>((resolve) => {
      resolveFirst = resolve;
    }));
    runSwapSubmitMock.mockResolvedValueOnce(undefined);
    const input = readyRouteFiInput();
    render(<Harness input={input} />);

    fireEvent.click(screen.getByText('submit'));
    fireEvent.click(screen.getByText('submit'));
    await waitFor(() => expect(runSwapSubmitMock).toHaveBeenCalledTimes(1));

    resolveFirst?.();
    await waitFor(() => expect(resolveFirst).toBeDefined());
    await Promise.resolve();
    fireEvent.click(screen.getByText('submit'));
    await waitFor(() => expect(runSwapSubmitMock).toHaveBeenCalledTimes(2));
  });

  it('starts the submit attempt in the click event before async submit work', async () => {
    runSwapSubmitMock.mockReset();
    runSwapSubmitMock.mockResolvedValue(undefined);
    const setStatus = vi.fn();
    const start = vi.fn(() => 1);
    const input = readyRouteFiInput({ setStatus });
    function AttemptHarness() {
      const { submit } = useSwapSubmit(input, {
        state: { phase: 'idle' },
        current: { current: { phase: 'idle' } },
        start,
        transition: vi.fn(),
        complete: vi.fn(),
      });
      return <button type="button" onClick={submit}>attempt-submit</button>;
    }
    render(<AttemptHarness />);

    fireEvent.click(screen.getByText('attempt-submit'));

    expect(start).toHaveBeenCalledTimes(1);
    expect(setStatus).not.toHaveBeenCalled();
    await waitFor(() => expect(runSwapSubmitMock).toHaveBeenCalledTimes(1));
  });

  it('does not enter transaction building when the prepared balance is insufficient', async () => {
    runSwapSubmitMock.mockReset();
    const setStatus = vi.fn();
    const input = readyRouteFiInput({
      balanceReady: true,
      payBalance: '0',
      setStatus,
    });
    render(<Harness input={input} />);

    fireEvent.click(screen.getByText('submit'));

    await waitFor(() => expect(setStatus).toHaveBeenCalledWith('previewReady'));
    expect(runSwapSubmitMock).not.toHaveBeenCalled();
  });

  it('continues the first submit after a token change while the RouteFi quote is still pending', async () => {
    runSwapSubmitMock.mockReset();
    runSwapSubmitMock.mockResolvedValue(undefined);
    const setStatus = vi.fn();
    const requestExecutableQuoteRefresh = vi.fn((expectedQuoteKey?: string) => {
      input.currentQuoteKey = expectedQuoteKey ?? '';
      input.executablePreviewKey = expectedQuoteKey ?? '';
      input.preview = { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT' };
      input.quoteResult = { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' }, sourceId: 'routefi', requestKey: expectedQuoteKey } as UseSwapSubmitInput['quoteResult'];
    });
    const input = {
      activeSwapMode: 'routefi',
      chainId: 8453,
      editedSide: 'pay',
      payAmount: '1',
      receiveAmount: '2',
      slippageBps: 100,
      tokenIn: bnb,
      tokenOut: usdt,
      wallet: {} as UseSwapSubmitInput['wallet'],
      currentQuoteKey: '',
      executablePreviewKey: '',
      currentHandlerTaxDetails: null,
      quoteResult: undefined,
      taxKey: undefined,
      setError: vi.fn(),
      setStatus,
      requestExecutableQuoteRefresh,
    } as unknown as UseSwapSubmitInput;
    render(<Harness input={input} />);

    fireEvent.click(screen.getByText('submit'));

    await waitFor(() => expect(requestExecutableQuoteRefresh).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(runSwapSubmitMock).toHaveBeenCalledTimes(1));
  });

  it('waits for refreshed account protection before retrying a RouteFi submit', async () => {
    runSwapSubmitMock.mockReset();
    const input = readyRouteFiInput({
      accountProtectionRequired: true,
      accountProtectionReady: true,
      accountProtectionIdentity: 'current-account-output',
      latestAccountAwareOutputIdentityRef: { current: 'current-account-output' },
    });
    runSwapSubmitMock
      .mockImplementationOnce(async (runtimeInput: UseSwapSubmitInput) => {
        input.accountProtectionReady = false;
        runtimeInput.setStatus('previewLoading');
      })
      .mockResolvedValueOnce(undefined);
    render(<Harness input={input} />);

    fireEvent.click(screen.getByText('submit'));

    await waitFor(() => expect(runSwapSubmitMock).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => window.setTimeout(resolve, 40));
    expect(runSwapSubmitMock).toHaveBeenCalledTimes(1);

    input.accountProtectionReady = true;
    await waitFor(() => expect(runSwapSubmitMock).toHaveBeenCalledTimes(2));
  });

  it('starts a fresh quote wait window after a confirmed approval', async () => {
    let now = 1_000;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      runSwapSubmitMock.mockReset();
      const quoteKey = taxQuoteKey(100);
      const setStatus = vi.fn();
      const setError = vi.fn();
      const requestExecutableQuoteRefresh = vi.fn((expectedQuoteKey?: string) => {
        input.currentQuoteKey = expectedQuoteKey ?? '';
        input.executablePreviewKey = expectedQuoteKey ?? '';
        input.preview = { previewQuoteId: 'refreshed', quoteSide: 'EXACT_INPUT' };
        input.quoteResult = { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' },
          sourceId: 'routefi',
          requestKey: expectedQuoteKey,
        } as UseSwapSubmitInput['quoteResult'];
        input.allowanceReady = true;
        input.finalQuote = {
          finalQuoteId: 'post-approval-ready',
          needApprove: false,
          swapTx: { to: usdt.address, data: '0x1234' },
        };
      });
      const input = readyRouteFiInput({
        setStatus,
        setError,
        requestExecutableQuoteRefresh,
      });
      runSwapSubmitMock.mockImplementationOnce(async (runtimeInput: UseSwapSubmitInput) => {
        runtimeInput.setStatus('approving');
        now = 20_000;
        input.currentQuoteKey = '';
        input.executablePreviewKey = '';
        input.preview = undefined;
        input.quoteResult = undefined;
        runtimeInput.setStatus('previewLoading');
      });
      render(<Harness input={input} />);

      fireEvent.click(screen.getByText('submit'));

      await waitFor(() => expect(requestExecutableQuoteRefresh).toHaveBeenCalledWith(quoteKey));
      await waitFor(() => expect(setStatus).toHaveBeenCalledWith('readyToSwap'));
      expect(setError).not.toHaveBeenCalledWith('最新报价更新超时，请重试。');
      expect(runSwapSubmitMock).toHaveBeenCalledTimes(1);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('does not finish the post-approval session before the refreshed allowance decision exists', async () => {
    runSwapSubmitMock.mockReset();
    const quoteKey = taxQuoteKey(100);
    const setStatus = vi.fn();
    const requestExecutableQuoteRefresh = vi.fn((expectedQuoteKey?: string) => {
      input.currentQuoteKey = expectedQuoteKey ?? '';
      input.executablePreviewKey = expectedQuoteKey ?? '';
      input.preview = { previewQuoteId: 'refreshed', quoteSide: 'EXACT_INPUT' };
      input.quoteResult = { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' },
        sourceId: 'routefi',
        requestKey: expectedQuoteKey,
      } as UseSwapSubmitInput['quoteResult'];
      input.allowanceReady = true;
    });
    const input = readyRouteFiInput({
      setStatus,
      requestExecutableQuoteRefresh,
    });
    runSwapSubmitMock.mockImplementationOnce(async (runtimeInput: UseSwapSubmitInput) => {
      runtimeInput.setStatus('approvalPending');
      input.currentQuoteKey = '';
      input.executablePreviewKey = '';
      input.preview = undefined;
      input.quoteResult = undefined;
      input.finalQuote = undefined;
      runtimeInput.setStatus('previewLoading');
    });
    render(<Harness input={input} />);

    fireEvent.click(screen.getByText('submit'));

    await waitFor(() => expect(requestExecutableQuoteRefresh).toHaveBeenCalledWith(quoteKey));
    expect(setStatus).not.toHaveBeenCalledWith('readyToSwap');

    input.finalQuote = {
      finalQuoteId: 'post-approval-ready',
      needApprove: false,
      swapTx: { to: usdt.address, data: '0x1234' },
    };

    await waitFor(() => expect(setStatus).toHaveBeenCalledWith('readyToSwap'));
    expect(runSwapSubmitMock).toHaveBeenCalledTimes(1);
  });

  it('completes a confirmed internal approval without entering RouteFi quote readiness', async () => {
    runSwapSubmitMock.mockReset();
    const quoteKey = taxQuoteKey(100);
    const setStatus = vi.fn();
    const requestExecutableQuoteRefresh = vi.fn();
    const input = readyRouteFiInput({
      activeSwapMode: 'fourmeme',
      quoteResult: {
        sourceId: 'fourmeme',
        requestKey: quoteKey,
      } as UseSwapSubmitInput['quoteResult'],
      setStatus,
      requestExecutableQuoteRefresh,
    });
    runSwapSubmitMock.mockImplementationOnce(async (runtimeInput: UseSwapSubmitInput) => {
      runtimeInput.setStatus('approvalPending');
      runtimeInput.setStatus('readyToSwap');
    });
    const complete = vi.fn();
    const attempt: SubmitAttemptController = {
      state: { phase: 'waitingDependencies', intent: 'approve', sessionId: 1, intentKey: 'four', startedAt: 1 },
      current: { current: { phase: 'waitingDependencies', intent: 'approve', sessionId: 1, intentKey: 'four', startedAt: 1 } },
      start: vi.fn(() => 1),
      transition: vi.fn(),
      complete,
    };
    function InternalAttemptHarness() {
      const { submit } = useSwapSubmit(input, attempt);
      return <button type="button" onClick={() => submit('approve')}>internal-submit</button>;
    }
    render(<InternalAttemptHarness />);

    fireEvent.click(screen.getByText('internal-submit'));

    await waitFor(() => expect(setStatus).toHaveBeenCalledWith('readyToSwap'));
    await waitFor(() => expect(complete).toHaveBeenCalledWith(1));
    expect(requestExecutableQuoteRefresh).not.toHaveBeenCalled();
    expect(runSwapSubmitMock).toHaveBeenCalledTimes(1);
  });

  it('releases an internal submit attempt while its post-approval aggregator quote refreshes', async () => {
    runSwapSubmitMock.mockReset();
    const quoteKey = taxQuoteKey(100);
    const setStatus = vi.fn();
    const requestExecutableQuoteRefresh = vi.fn();
    const input = readyRouteFiInput({
      activeSwapMode: 'fourmeme',
      quoteResult: {
        sourceId: 'fourmeme',
        requestKey: quoteKey,
      } as UseSwapSubmitInput['quoteResult'],
      setStatus,
      requestExecutableQuoteRefresh,
    });
    runSwapSubmitMock.mockImplementationOnce(async (runtimeInput: UseSwapSubmitInput) => {
      runtimeInput.setStatus('approvalPending');
      runtimeInput.setStatus('previewLoading');
      runtimeInput.requestExecutableQuoteRefresh(runtimeInput.currentQuoteKey);
    });
    const complete = vi.fn();
    const attempt: SubmitAttemptController = {
      state: { phase: 'waitingDependencies', intent: 'approve', sessionId: 2, intentKey: 'aggregate', startedAt: 1 },
      current: { current: { phase: 'waitingDependencies', intent: 'approve', sessionId: 2, intentKey: 'aggregate', startedAt: 1 } },
      start: vi.fn(() => 2),
      transition: vi.fn(),
      complete,
    };
    function AggregatorAttemptHarness() {
      const { submit } = useSwapSubmit(input, attempt);
      return <button type="button" onClick={() => submit('approve')}>aggregator-approval</button>;
    }
    render(<AggregatorAttemptHarness />);

    fireEvent.click(screen.getByText('aggregator-approval'));

    await waitFor(() => expect(requestExecutableQuoteRefresh).toHaveBeenCalledWith(quoteKey));
    await waitFor(() => expect(complete).toHaveBeenCalledWith(2));
    expect(setStatus).toHaveBeenLastCalledWith('previewLoading');
    expect(runSwapSubmitMock).toHaveBeenCalledTimes(1);
  });

  it('waits for the selection tax promise and then continues the same submit once', async () => {
    const trustedTax: HandlerTaxResult = {
      status: 'success',
      buyTaxBps: 500,
      sellTaxBps: 500,
      transferTaxBps: 0,
      failedStage: 0,
      statusBits: 7,
      freshness: 'fresh',
      readiness: 'trusted-exact',
    };
    runSwapSubmitMock.mockReset();
    runSwapSubmitMock.mockResolvedValue(undefined);
    waitForHandlerTaxMock.mockReset();
    waitForHandlerTaxMock.mockReturnValue(Promise.resolve(trustedTax));
    render(<TaxWaitHarness />);

    fireEvent.click(screen.getByText('tax-submit'));

    await waitFor(() => expect(waitForHandlerTaxMock).toHaveBeenCalledTimes(1));
    expect(waitForHandlerTaxMock).toHaveBeenCalledWith(
      `8453::${bnb.address}:${usdt.address}:routefi-init:tax-key`,
    );
    await waitFor(() => expect(runSwapSubmitMock).toHaveBeenCalledTimes(1));
  });

  it('queues a fast submit until the selection tax request is registered', async () => {
    const trustedTax: HandlerTaxResult = {
      status: 'success',
      buyTaxBps: 500,
      sellTaxBps: 500,
      transferTaxBps: 0,
      failedStage: 0,
      statusBits: 7,
      freshness: 'fresh',
      readiness: 'trusted-exact',
    };
    runSwapSubmitMock.mockReset();
    runSwapSubmitMock.mockResolvedValue(undefined);
    waitForHandlerTaxMock.mockReset();
    waitForHandlerTaxMock
      .mockReturnValueOnce(undefined)
      .mockReturnValue(Promise.resolve(trustedTax));
    render(<TaxWaitHarness />);

    fireEvent.click(screen.getByText('tax-submit'));

    await waitFor(() => expect(waitForHandlerTaxMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(runSwapSubmitMock).toHaveBeenCalledTimes(1));
  });

  it('accepts a matching executable quote even when its display cache freshness expired', async () => {
    const trustedTax: HandlerTaxResult = {
      status: 'success',
      buyTaxBps: 500,
      sellTaxBps: 500,
      transferTaxBps: 0,
      failedStage: 0,
      statusBits: 7,
      freshness: 'fresh',
      readiness: 'trusted-exact',
    };
    waitForHandlerTaxMock.mockReset();
    waitForHandlerTaxMock.mockReturnValue(Promise.resolve(trustedTax));
    const quoteKey = taxQuoteKey(600);
    const input = {
      taxKey: 'tax-key',
      chainId: 8453,
      editedSide: 'pay',
      payAmount: '1',
      receiveAmount: '2',
      slippageBps: 600,
      tokenIn: bnb,
      tokenOut: usdt,
      currentQuoteKey: quoteKey,
      executablePreviewKey: quoteKey,
      currentHandlerTaxDetails: trustedTax,
      preview: { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT' },
      quoteResult: { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' }, sourceId: 'routefi', requestKey: quoteKey },
      isPreviewFresh: false,
      setStatus: vi.fn(),
      setError: vi.fn(),
      requestExecutableQuoteRefresh: vi.fn(),
    } as unknown as UseSwapSubmitInput;

    await expect(prepareHandlerTaxSubmit(() => input)).resolves.toBe(true);

    expect(input.requestExecutableQuoteRefresh).not.toHaveBeenCalled();
    expect(input.setError).not.toHaveBeenCalled();
  });

  it('continues with the current fallback slippage after tax measurement completes unavailable', async () => {
    const unavailableTax: HandlerTaxResult = {
      status: 'unavailable',
      buyTaxBps: null,
      sellTaxBps: null,
      transferTaxBps: null,
      failedStage: 0,
      statusBits: 0,
      freshness: 'fresh',
    };
    waitForHandlerTaxMock.mockReset();
    waitForHandlerTaxMock.mockReturnValue(Promise.resolve(unavailableTax));
    const fallbackQuoteKey = taxQuoteKey(100);
    const input = {
      taxKey: 'tax-key',
      chainId: 8453,
      editedSide: 'pay',
      payAmount: '1',
      receiveAmount: '2',
      slippageBps: 100,
      tokenIn: bnb,
      tokenOut: usdt,
      currentQuoteKey: fallbackQuoteKey,
      executablePreviewKey: fallbackQuoteKey,
      currentHandlerTaxDetails: unavailableTax,
      preview: { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT' },
      quoteResult: { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' }, sourceId: 'routefi', requestKey: fallbackQuoteKey },
      setStatus: vi.fn(),
      setError: vi.fn(),
      requestExecutableQuoteRefresh: vi.fn(),
    } as unknown as UseSwapSubmitInput;

    await expect(prepareHandlerTaxSubmit(() => input)).resolves.toBe(true);

    expect(waitForHandlerTaxMock).toHaveBeenCalledTimes(1);
    expect(input.requestExecutableQuoteRefresh).not.toHaveBeenCalled();
    expect(input.setError).not.toHaveBeenCalled();
  });

  it('refreshes the live slippage quote once and continues without repeating the tax check', async () => {
    const trustedTax: HandlerTaxResult = {
      status: 'success',
      buyTaxBps: 500,
      sellTaxBps: 500,
      transferTaxBps: 0,
      failedStage: 0,
      statusBits: 7,
      freshness: 'fresh',
      readiness: 'trusted-exact',
    };
    waitForHandlerTaxMock.mockReset();
    waitForHandlerTaxMock.mockReturnValue(Promise.resolve(trustedTax));
    const requestExecutableQuoteRefresh = vi.fn();
    const previousTax = { ...trustedTax, buyTaxBps: 0 };
    const previousQuoteKey = taxQuoteKey(100);
    const input = {
      taxKey: 'tax-key',
      chainId: 8453,
      editedSide: 'pay',
      payAmount: '1',
      receiveAmount: '2',
      slippageBps: 100,
      tokenIn: bnb,
      tokenOut: usdt,
      currentQuoteKey: previousQuoteKey,
      executablePreviewKey: previousQuoteKey,
      currentHandlerTaxDetails: previousTax,
      preview: { previewQuoteId: 'preview', quoteSide: 'EXACT_INPUT' },
      quoteResult: { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' }, sourceId: 'routefi', requestKey: previousQuoteKey },
      setStatus: vi.fn(),
      setError: vi.fn(),
      requestExecutableQuoteRefresh,
    } as unknown as UseSwapSubmitInput;
    window.setTimeout(() => {
      input.currentHandlerTaxDetails = trustedTax;
      input.slippageBps = 600;
    }, 0);
    requestExecutableQuoteRefresh.mockImplementation((expectedQuoteKey?: string) => {
      input.currentQuoteKey = expectedQuoteKey ?? '';
      input.executablePreviewKey = expectedQuoteKey ?? '';
      input.quoteResult = { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' }, sourceId: 'routefi', requestKey: expectedQuoteKey } as UseSwapSubmitInput['quoteResult'];
    });

    await expect(prepareHandlerTaxSubmit(() => input)).resolves.toBe(true);

    expect(waitForHandlerTaxMock).toHaveBeenCalledTimes(1);
    expect(requestExecutableQuoteRefresh).toHaveBeenCalledTimes(1);
  });

  it('keeps the submit context stable when only the passive estimated amount changes', () => {
    const base = {
      chainId: 8453,
      editedSide: 'pay',
      payAmount: '1',
      receiveAmount: '2',
    } as unknown as UseSwapSubmitInput;
    const refreshed = { ...base, receiveAmount: '2.5' } as UseSwapSubmitInput;

    expect(handlerTaxSubmitContextKey(refreshed)).toBe(handlerTaxSubmitContextKey(base));
  });
});
