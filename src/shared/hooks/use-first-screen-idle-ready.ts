import { useEffect, useState } from 'preact/hooks';
import { FIRST_SCREEN_IDLE_MIN_DELAY_MS } from '../scheduler/idle-timing';

const FIRST_SCREEN_IDLE_TIMEOUT_MS = 1_800;
const FIRST_SCREEN_IDLE_FALLBACK_DELAY_MS = 1_200;

function requestFirstScreenIdleReady(callback: () => void): () => void {
  let cancelled = false;
  let idleReady = false;
  let delayReady = false;
  let idleHandle: number | undefined;
  let fallbackHandle: number | undefined;

  const runIfReady = () => {
    if (cancelled || !idleReady || !delayReady) return;
    cancelled = true;
    callback();
  };
  const delayHandle = window.setTimeout(() => {
    delayReady = true;
    runIfReady();
  }, FIRST_SCREEN_IDLE_MIN_DELAY_MS);

  if (typeof window.requestIdleCallback === 'function') {
    idleHandle = window.requestIdleCallback(() => {
      idleReady = true;
      runIfReady();
    }, { timeout: FIRST_SCREEN_IDLE_TIMEOUT_MS });
  } else {
    fallbackHandle = window.setTimeout(() => {
      idleReady = true;
      runIfReady();
    }, FIRST_SCREEN_IDLE_FALLBACK_DELAY_MS);
  }

  return () => {
    if (cancelled) return;
    cancelled = true;
    window.clearTimeout(delayHandle);
    if (idleHandle !== undefined) window.cancelIdleCallback?.(idleHandle);
    if (fallbackHandle !== undefined) window.clearTimeout(fallbackHandle);
  };
}

export function useFirstScreenIdleReady(): boolean {
  const [ready, setReady] = useState(false);

  useEffect(() => requestFirstScreenIdleReady(() => setReady(true)), []);

  return ready;
}
