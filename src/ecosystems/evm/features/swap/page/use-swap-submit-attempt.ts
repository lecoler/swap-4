import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import {
  buildSubmitIntentKey,
  IDLE_SUBMIT_ATTEMPT,
  type SubmitAttemptPhase,
  type SubmitAttemptState,
  type SwapSubmitIntent,
} from '../tx/swap-submit-attempt';

export interface SubmitAttemptController {
  state: SubmitAttemptState;
  current: { current: SubmitAttemptState };
  start: (intent: SwapSubmitIntent) => number;
  ready: (intent: SwapSubmitIntent, phase: 'approveReady' | 'swapReady') => void;
  transition: (sessionId: number, phase: Exclude<SubmitAttemptPhase, 'idle'>) => void;
  complete: (sessionId: number) => void;
}

export function useSwapSubmitAttempt(input: Parameters<typeof buildSubmitIntentKey>[0]): SubmitAttemptController {
  const [state, setState] = useState<SubmitAttemptState>(IDLE_SUBMIT_ATTEMPT);
  const current = useRef<SubmitAttemptState>(IDLE_SUBMIT_ATTEMPT);
  const nextSessionId = useRef(0);

  const write = useCallback((next: SubmitAttemptState) => {
    current.current = next;
    setState(next);
  }, []);

  const start = useCallback((intent: SwapSubmitIntent) => {
    const intentKey = buildSubmitIntentKey(input, intent);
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
      intent,
      sessionId,
      intentKey,
      startedAt: Date.now(),
    });
    return sessionId;
  }, [input, write]);

  const transition = useCallback((sessionId: number, phase: Exclude<SubmitAttemptPhase, 'idle'>) => {
    const existing = current.current;
    if (existing.phase === 'idle' || existing.sessionId !== sessionId) return;
    write({ ...existing, phase });
  }, [write]);

  const ready = useCallback((intent: SwapSubmitIntent, phase: 'approveReady' | 'swapReady') => {
    const intentKey = buildSubmitIntentKey(input, intent);
    const existing = current.current;
    if (existing.phase !== 'idle' && existing.intentKey === intentKey) {
      write({ ...existing, phase });
      return;
    }
    const sessionId = ++nextSessionId.current;
    write({
      phase,
      intent,
      sessionId,
      intentKey,
      startedAt: Date.now(),
    });
  }, [input, write]);

  const complete = useCallback((sessionId: number) => {
    const existing = current.current;
    if (existing.phase !== 'idle' && existing.sessionId === sessionId) write(IDLE_SUBMIT_ATTEMPT);
  }, [write]);

  useEffect(() => {
    const existing = current.current;
    if (
      existing.phase !== 'idle'
      && existing.intentKey !== buildSubmitIntentKey(input, existing.intent)
    ) {
      write(IDLE_SUBMIT_ATTEMPT);
    }
  }, [input, write]);

  return { state, current, start, ready, transition, complete };
}
