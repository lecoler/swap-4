import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import {
  buildSubmitIntentKey,
  IDLE_SUBMIT_ATTEMPT,
  type SubmitAttemptPhase,
  type SubmitAttemptState,
} from '../tx/swap-submit-attempt';

export interface SubmitAttemptController {
  state: SubmitAttemptState;
  current: { current: SubmitAttemptState };
  start: () => number;
  ready: (phase: 'approveReady' | 'swapReady') => void;
  transition: (sessionId: number, phase: Exclude<SubmitAttemptPhase, 'idle'>) => void;
  complete: (sessionId: number) => void;
}

export function useSwapSubmitAttempt(input: Parameters<typeof buildSubmitIntentKey>[0]): SubmitAttemptController {
  const intentKey = buildSubmitIntentKey(input);
  const [state, setState] = useState<SubmitAttemptState>(IDLE_SUBMIT_ATTEMPT);
  const current = useRef<SubmitAttemptState>(IDLE_SUBMIT_ATTEMPT);
  const nextSessionId = useRef(0);

  const write = useCallback((next: SubmitAttemptState) => {
    current.current = next;
    setState(next);
  }, []);

  const start = useCallback(() => {
    const existing = current.current;
    if (
      existing.phase !== 'idle'
      && existing.phase !== 'failed'
      && existing.intentKey === intentKey
    ) {
      write({ ...existing, phase: 'waitingDependencies' });
      return existing.sessionId;
    }
    const sessionId = ++nextSessionId.current;
    write({
      phase: 'waitingDependencies',
      sessionId,
      intentKey,
      startedAt: Date.now(),
    });
    return sessionId;
  }, [intentKey, write]);

  const transition = useCallback((sessionId: number, phase: Exclude<SubmitAttemptPhase, 'idle'>) => {
    const existing = current.current;
    if (existing.phase === 'idle' || existing.sessionId !== sessionId) return;
    write({ ...existing, phase });
  }, [write]);

  const ready = useCallback((phase: 'approveReady' | 'swapReady') => {
    const existing = current.current;
    if (existing.phase !== 'idle' && existing.intentKey === intentKey) {
      write({ ...existing, phase });
      return;
    }
    const sessionId = ++nextSessionId.current;
    write({
      phase,
      sessionId,
      intentKey,
      startedAt: Date.now(),
    });
  }, [intentKey, write]);

  const complete = useCallback((sessionId: number) => {
    const existing = current.current;
    if (existing.phase !== 'idle' && existing.sessionId === sessionId) write(IDLE_SUBMIT_ATTEMPT);
  }, [write]);

  useEffect(() => {
    const existing = current.current;
    if (existing.phase !== 'idle' && existing.intentKey !== intentKey) write(IDLE_SUBMIT_ATTEMPT);
  }, [intentKey, write]);

  return { state, current, start, ready, transition, complete };
}
