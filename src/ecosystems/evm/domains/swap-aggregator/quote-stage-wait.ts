/** Wait for the next source stage without allowing a slow HTTP source to hold
 * a usable quote past its lifetime. Exactly one iterator read stays in flight. */
export async function waitForQuoteStage<T>(next: Promise<T>, options: {
  signal?: AbortSignal;
  active: () => void;
  refreshIn: () => number | undefined;
  refresh: () => Promise<void>;
}): Promise<T> {
  // Cancellation can win before the first race; still observe the iterator's
  // eventual rejection while its caller closes the subscription.
  void next.catch(() => undefined);
  const refreshDue = Symbol('refresh');
  for (;;) {
    options.active();
    const delay = options.refreshIn();
    if (delay === undefined) return next;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abort: (() => void) | undefined;
    try {
      const result = await Promise.race([next, new Promise<typeof refreshDue>((resolve, reject) => {
        timer = setTimeout(() => resolve(refreshDue), Math.max(0, delay));
        abort = () => reject(new DOMException('Quote cancelled', 'AbortError'));
        options.signal?.addEventListener('abort', abort, { once: true });
        if (options.signal?.aborted) abort();
      })]);
      options.active();
      if (result !== refreshDue) return result;
    } finally {
      clearTimeout(timer);
      if (abort) options.signal?.removeEventListener('abort', abort);
    }
    try { await options.refresh(); } catch (error) {
      options.active();
      // One failed maintenance read must not create a retry loop. The next
      // source stage can still recover, subject to the normal quote expiry.
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      return next;
    }
  }
}
