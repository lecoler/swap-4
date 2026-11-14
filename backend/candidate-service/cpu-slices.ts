import { setImmediate as yieldToIO } from 'node:timers/promises';

/** Slice bookkeeping, not network requests. No admission queue or batching
 * delay; every item is retained, and cancellation stops superseded work. */
export async function forEachSlice<T>(items: readonly T[], consume: (batch: readonly T[]) => void | Promise<void>, signal?: AbortSignal, batchSize=64) {
  let started = performance.now();
  for (let offset = 0; offset < items.length; offset += batchSize) {
    signal?.throwIfAborted();
    await consume(items.slice(offset, offset + batchSize));
    if (performance.now() - started >= 4) {
      await yieldToIO();signal?.throwIfAborted();started = performance.now();
    }
  }
}
