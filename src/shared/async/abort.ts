/** Supported old WebViews have AbortController but may lack AbortSignal.throwIfAborted. */
export function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Operation cancelled', 'AbortError');
}
