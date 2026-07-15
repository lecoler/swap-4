import { useEffect, useState } from 'preact/hooks';
import { requestDelayedRefreshIdleCallback } from '../scheduler/global-refresh-scheduler';
import { FIRST_SCREEN_IDLE_MIN_DELAY_MS } from '../scheduler/idle-timing';

const FIRST_SCREEN_IDLE_TIMEOUT_MS = 1_800;
const FIRST_SCREEN_IDLE_FALLBACK_DELAY_MS = 1_200;

export function useFirstScreenIdleReady(): boolean {
  const [ready, setReady] = useState(false);

  useEffect(() => requestDelayedRefreshIdleCallback(
    () => setReady(true),
    FIRST_SCREEN_IDLE_TIMEOUT_MS,
    FIRST_SCREEN_IDLE_FALLBACK_DELAY_MS,
    FIRST_SCREEN_IDLE_MIN_DELAY_MS,
    'first-screen-secondary-runtime',
  ), []);

  return ready;
}
