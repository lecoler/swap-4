import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UseSwapSubmitInput } from '../../src/ecosystems/evm/features/swap/page/swap-submit-runtime';
import { runSwapSubmitController } from '../../src/ecosystems/evm/features/swap/page/swap-submit-controller';

const runSwapSubmitMock = vi.hoisted(() => vi.fn());
const prepareRouteFiQuoteSubmitMock = vi.hoisted(() => vi.fn(async () => true));
const preparePostApprovalRouteFiSubmitMock = vi.hoisted(() => vi.fn(async () => true));
const waitForExistingSubmitReadinessMock = vi.hoisted(() => vi.fn(async () => true));

vi.mock('../../src/ecosystems/evm/features/swap/page/swap-submit-runtime', () => ({
  runSwapSubmit: runSwapSubmitMock,
}));

vi.mock('../../src/ecosystems/evm/features/swap/page/swap-onchain-submit-readiness', () => ({
  ONCHAIN_SUBMIT_WAIT_MS: 15_000,
  preparePostApprovalOnchainSubmit: preparePostApprovalRouteFiSubmitMock,
  prepareOnchainQuoteSubmit: prepareRouteFiQuoteSubmitMock,
}));

vi.mock('../../src/ecosystems/evm/features/swap/page/swap-submit-readiness', () => ({
  waitForExistingSubmitReadiness: waitForExistingSubmitReadinessMock,
}));

vi.mock('../../src/ecosystems/evm/features/swap/modes/quote-registry', () => ({
  getSwapQuoteRegistry: () => ({ get: async () => ({ loadMode: async () => ({}) }) }),
}));

describe('RouteFi swap submit controller recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prepareRouteFiQuoteSubmitMock.mockResolvedValue(true);
    preparePostApprovalRouteFiSubmitMock.mockResolvedValue(true);
    waitForExistingSubmitReadinessMock.mockResolvedValue(true);
  });

  it('waits for a refreshed executable quote and retries the runtime only once', async () => {
    const input = {
      activeSwapMode: 'routefi',
      finalQuote: { needApprove: false },
      quoteResult: { sourceId: 'routefi', presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' } },
      setStatus: vi.fn(),
      status: 'previewReady',
      taxKey: undefined,
      wallet: { account: '0x1111111111111111111111111111111111111111' },
    } as unknown as UseSwapSubmitInput;
    input.setStatus = vi.fn((next) => {
      input.status = typeof next === 'function' ? next(input.status) : next;
    });
    runSwapSubmitMock
      .mockImplementationOnce(async (runtimeInput: UseSwapSubmitInput) => {
        runtimeInput.setStatus('previewLoading');
        return 'quote-retry';
      })
      .mockImplementationOnce(async (runtimeInput: UseSwapSubmitInput) => {
        runtimeInput.setStatus('readyToSwap');
        return undefined;
      });
    const transition = vi.fn();
    const complete = vi.fn();

    await runSwapSubmitController(() => input, {
      sessionId: 7,
      deadline: Date.now() + 15_000,
      transition,
      complete,
    });

    expect(runSwapSubmitMock).toHaveBeenCalledTimes(2);
    expect(runSwapSubmitMock.mock.calls[0]?.[0]).toMatchObject({
      onchainQuoteRecoveryAttempt: 0,
    });
    expect(runSwapSubmitMock.mock.calls[1]?.[0]).toMatchObject({
      onchainQuoteRecoveryAttempt: 1,
    });
    expect(prepareRouteFiQuoteSubmitMock).toHaveBeenCalledTimes(2);
    expect(waitForExistingSubmitReadinessMock).toHaveBeenCalledTimes(2);
    expect(transition).toHaveBeenCalledWith(7, 'waitingDependencies');
    expect(complete).toHaveBeenCalledWith(7);
  });

  it.each([false, true])('ends the submit intent after reported quote recovery (during retry=%s)', async (duringRetry) => {
    const input = {
      activeSwapMode: 'external:swap-aggregator', chainId: 56,
      quoteResult: { sourceId: 'external:swap-aggregator',
        presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' } },
      status: 'previewReady', wallet: { account: '0x1111111111111111111111111111111111111111' },
    } as unknown as UseSwapSubmitInput;
    input.setStatus = vi.fn((next) => {
      input.status = typeof next === 'function' ? next(input.status) : next;
    });
    if (duringRetry) runSwapSubmitMock.mockImplementationOnce(async (runtimeInput: UseSwapSubmitInput) => {
      runtimeInput.setStatus('previewLoading');
      return 'quote-retry';
    });
    runSwapSubmitMock.mockImplementationOnce(async (runtimeInput: UseSwapSubmitInput) => {
      runtimeInput.setStatus('previewLoading');
      return 'requote-requested';
    });
    const complete = vi.fn();
    const transition = vi.fn();
    await runSwapSubmitController(() => input, { sessionId: 11, deadline: Date.now() + 15_000, complete, transition });

    expect(runSwapSubmitMock).toHaveBeenCalledTimes(duringRetry ? 2 : 1);
    expect(prepareRouteFiQuoteSubmitMock).toHaveBeenCalledTimes(duringRetry ? 2 : 1);
    expect(complete).toHaveBeenCalledExactlyOnceWith(11);
    expect(transition).not.toHaveBeenCalledWith(11, 'failed');
    expect(input.status).toBe('previewLoading');
  });

  it('does not block a Unified V7 submit on an in-flight tax measurement', async () => {
    const input = {
      activeSwapMode: 'routefi',
      finalQuote: { needApprove: false },
      quoteResult: { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' },
        sourceId: 'unified-v7',
        raw: { kind: 'unified-single-plan-v7' },
      },
      setStatus: vi.fn(),
      status: 'previewReady',
      taxKey: 'pending-tax-key',
      wallet: { account: '0x1111111111111111111111111111111111111111' },
    } as unknown as UseSwapSubmitInput;
    input.setStatus = vi.fn((next) => {
      input.status = typeof next === 'function' ? next(input.status) : next;
    });
    runSwapSubmitMock.mockImplementationOnce(async (runtimeInput: UseSwapSubmitInput) => {
      runtimeInput.setStatus('error');
      return undefined;
    });

    await runSwapSubmitController(() => input, {
      sessionId: 8,
      deadline: Date.now() + 15_000,
      transition: vi.fn(),
      complete: vi.fn(),
    });

    expect(prepareRouteFiQuoteSubmitMock).toHaveBeenCalledOnce();
    expect(runSwapSubmitMock).toHaveBeenCalledOnce();
    expect(runSwapSubmitMock.mock.calls[0]?.[0].recoverHandlerTaxAfterGasFailure).toBeUndefined();
  });

  it('waits for executable readiness for a BSC aggregator internal preview', async () => {
    const input = {
      activeSwapMode: 'external:swap-aggregator',
      chainId: 56,
      finalQuote: undefined,
      quoteResult: {
        sourceId: 'external:swap-aggregator',
        presentation: { market: 'internal', executionKind: 'onchain', revision: 'fixture' },
      },
      setStatus: vi.fn(),
      status: 'previewReady',
      taxKey: 'pending-tax-key',
      wallet: { account: '0x1111111111111111111111111111111111111111' },
    } as unknown as UseSwapSubmitInput;
    input.setStatus = vi.fn((next) => {
      input.status = typeof next === 'function' ? next(input.status) : next;
    });
    runSwapSubmitMock.mockImplementationOnce(async (runtimeInput: UseSwapSubmitInput) => {
      runtimeInput.setStatus('readyToSwap');
      return undefined;
    });

    await runSwapSubmitController(() => input, {
      sessionId: 9,
      deadline: Date.now() + 15_000,
      transition: vi.fn(),
      complete: vi.fn(),
    });

    expect(prepareRouteFiQuoteSubmitMock).toHaveBeenCalledOnce();
    expect(runSwapSubmitMock).toHaveBeenCalledOnce();
    expect(runSwapSubmitMock.mock.calls[0]?.[0]).toMatchObject({
      onchainQuoteRecoveryAttempt: 0,
    });
  });

  it('keeps the approval intent across passive quote updates and releases it after the active amount changes', async () => {
    const input = { activeSwapMode: 'routefi', chainId: 56, editedSide: 'pay', payAmount: '1', receiveAmount: '100',
      tokenIn: { address: '0x2222222222222222222222222222222222222222' },
      tokenOut: { address: '0x3333333333333333333333333333333333333333' },
      quoteResult: { sourceId: 'routefi', presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' } },
      setStatus: vi.fn(), status: 'approveReady', wallet: { account: '0x1111111111111111111111111111111111111111' },
    } as unknown as UseSwapSubmitInput;
    runSwapSubmitMock.mockImplementationOnce(async (runtimeInput: UseSwapSubmitInput) => {
      expect(runtimeInput.isSubmitContextCurrent?.()).toBe(true);
      input.currentQuoteKey = 'automatic-slippage-refresh';input.receiveAmount = '110';input.slippageBps = 130;
      expect(runtimeInput.isSubmitContextCurrent?.()).toBe(true);
      input.payAmount = '2';
      expect(runtimeInput.isSubmitContextCurrent?.()).toBe(false);
      runtimeInput.setStatus('approvalPending');
    });
    const complete = vi.fn();

    await runSwapSubmitController(() => input, { sessionId: 10, deadline: Date.now() + 15_000,
      transition: vi.fn(), complete });

    expect(complete).toHaveBeenCalledWith(10);
    expect(preparePostApprovalRouteFiSubmitMock).not.toHaveBeenCalled();
    expect(runSwapSubmitMock).toHaveBeenCalledOnce();
  });
});
