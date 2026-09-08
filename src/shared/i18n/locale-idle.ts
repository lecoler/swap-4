export function requestLocaleLoadIdleCallback(task: () => void): () => void {
  if (typeof window === 'undefined') {
    task();
    return () => undefined;
  }

  if ('requestIdleCallback' in window && typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(task, { timeout: 1_000 });
    return () => window.cancelIdleCallback?.(id);
  }

  const id = window.setTimeout(task, 0);
  return () => window.clearTimeout(id);
}
