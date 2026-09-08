import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/preact';
import { afterEach, expect, it, vi } from 'vitest';
import { useLazyComponentResource } from '../../src/shared/hooks/useLazyComponent';
import { LazyContentFallback } from '../../src/shared/components/LazyContentFallback';

afterEach(() => { cleanup(); vi.useRealTimers(); });

it('stops after one automatic retry and lets the user recover the visible content', async () => {
  vi.useFakeTimers();
  const Loaded = () => <p>loaded feature</p>;
  const loader = vi.fn().mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(Loaded);
  function Content() {
    const resource = useLazyComponentResource(true, loader);
    const Component = resource.Component;
    return Component ? <Component /> : <LazyContentFallback failed={resource.status === 'error'} onRetry={resource.retry} />;
  }
  render(<Content />);
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(loader).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
  expect(loader).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: /Retry|重试/ }));
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(screen.getByText('loaded feature')).toBeTruthy();
});

it('does not publish a late module after its content identity changes', async () => {
  const Old = () => null;
  const New = () => null;
  let complete!: (value: typeof Old) => void;
  const oldLoader = () => new Promise<typeof Old>((resolve) => { complete = resolve; });
  const newLoader = () => Promise.resolve(New);
  const view = renderHook((loader) => useLazyComponentResource(true, loader), { initialProps: oldLoader });
  view.rerender(newLoader);
  await waitFor(() => expect(view.result.current.Component).toBe(New));
  await act(async () => complete(Old));
  expect(view.result.current.Component).toBe(New);
});
