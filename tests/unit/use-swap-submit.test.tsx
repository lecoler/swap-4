import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { useSwapSubmit } from '../../src/ecosystems/evm/features/swap/page/use-swap-submit';
import type { UseSwapSubmitInput } from '../../src/ecosystems/evm/features/swap/page/swap-submit-runtime';
import type { HandlerTaxResult } from '../../src/ecosystems/evm/domains/handler/handler-tax';

const runSwapSubmitMock = vi.hoisted(() => vi.fn());
const waitForHandlerTaxMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/features/swap/page/swap-submit-runtime', () => ({
  runSwapSubmit: runSwapSubmitMock,
}));
vi.mock('../../src/ecosystems/evm/features/swap/page/handler-tax-runtime', () => ({
  waitForRouteFiPairHandlerTax: waitForHandlerTaxMock,
  waitForPendingRouteFiPairHandlerTax: vi.fn(),
}));

function Harness({ input }: { input: UseSwapSubmitInput }) {
  const { submit } = useSwapSubmit(input);
  return <button type="button" onClick={submit}>submit</button>;
}

function TaxWaitHarness() {
  const input = {
    quoteResult: { sourceId: 'routefi' },
    taxKey: 'tax-key',
    chainId: 56,
    editedSide: 'pay',
    payAmount: '1',
    receiveAmount: '2',
    currentQuoteKey: 'quote-key',
    executablePreviewKey: 'quote-key',
    isPreviewFresh: true,
    setStatus: vi.fn(),
    setError: vi.fn(),
  } as unknown as UseSwapSubmitInput;
  const { submit } = useSwapSubmit(input);
  return <button type="button" onClick={submit}>tax-submit</button>;
}

describe('useSwapSubmit', () => {
  it('synchronously blocks duplicate RouteFi submits and releases the lock in finally', async () => {
    let resolveFirst: (() => void) | undefined;
    runSwapSubmitMock.mockReset();
    runSwapSubmitMock.mockImplementationOnce(() => new Promise<void>((resolve) => {
      resolveFirst = resolve;
    }));
    runSwapSubmitMock.mockResolvedValueOnce(undefined);
    const input = {
      quoteResult: { sourceId: 'routefi' },
      setError: vi.fn(),
    } as unknown as UseSwapSubmitInput;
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
    expect(waitForHandlerTaxMock).toHaveBeenCalledWith('56::::routefi-init:tax-key');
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
});
