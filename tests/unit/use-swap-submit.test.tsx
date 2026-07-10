import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { useSwapSubmit } from '../../src/ecosystems/evm/features/swap/page/use-swap-submit';
import type { UseSwapSubmitInput } from '../../src/ecosystems/evm/features/swap/page/swap-submit-runtime';

const runSwapSubmitMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/features/swap/page/swap-submit-runtime', () => ({
  runSwapSubmit: runSwapSubmitMock,
}));

function Harness({ input }: { input: UseSwapSubmitInput }) {
  const { submit } = useSwapSubmit(input);
  return <button type="button" onClick={submit}>submit</button>;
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
});
