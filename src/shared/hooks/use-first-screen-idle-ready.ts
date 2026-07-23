import { useEffect, useRef, useState } from 'preact/hooks';
import { FIRST_SCREEN_IDLE_MIN_DELAY_MS } from '../scheduler/idle-timing';

const FIRST_SCREEN_IDLE_TIMEOUT_MS = 1_800;
const FIRST_SCREEN_IDLE_FALLBACK_DELAY_MS = 1_200;

function requestFirstScreenIdleReady(callback: () => void, minDelayMs: number): () => void {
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
  }, minDelayMs);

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

export function useFirstScreenIdleReady(
  enabled = true,
  minDelayMs = FIRST_SCREEN_IDLE_MIN_DELAY_MS,
): boolean {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setReady(false);
      return undefined;
    }
    return requestFirstScreenIdleReady(() => setReady(true), minDelayMs);
  }, [enabled, minDelayMs]);

  return ready;
}

export function useNearViewportReady<T extends HTMLElement = HTMLElement>(
  enabled: boolean,
  rootMargin = '400px 0px',
) {
  const targetRef = useRef<T>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setReady(false);
      return undefined;
    }
    if (ready) return undefined;
    if (typeof IntersectionObserver === 'undefined' || !targetRef.current) {
      setReady(true);
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      setReady(true);
      observer.disconnect();
    }, { rootMargin });
    observer.observe(targetRef.current);
    return () => observer.disconnect();
  }, [enabled, ready, rootMargin]);

  return { targetRef, ready };
}
