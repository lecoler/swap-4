import { createLazyModuleLoader } from '../../../../../shared/async/lazy-module';
import { useCallback, useRef } from 'preact/hooks';
import { t } from '../../../../../shared/i18n';
import type { UseSwapSubmitInput } from './swap-submit-runtime';
import type { SubmitAttemptController } from './use-swap-submit-attempt';
import type { SwapSubmitIntent } from '../tx/swap-submit-attempt';
import { guardSwapSubmitContext, SwapSubmitContextChanged } from './swap-submit-context';

const loadSwapSubmitRuntime = /* @__PURE__ */ createLazyModuleLoader(() => import('./swap-submit-runtime'));

const NOOP_ATTEMPT: Pick<SubmitAttemptController, 'start' | 'transition' | 'complete'> = {
  start: () => 0,
  transition: () => undefined,
  complete: () => undefined,
};

export function useSwapSubmit(input: UseSwapSubmitInput, attempt?: SubmitAttemptController) {
  const attemptController = attempt ?? NOOP_ATTEMPT;
  const inputRef = useRef(input);
  const submitInFlightRef = useRef(false);
  inputRef.current = input;

  const preload = useCallback(async () => {
    const currentInput = inputRef.current;
    const sourceId = currentInput.quoteResult?.sourceId;
    const runtimePromise = loadSwapSubmitRuntime();
    const controllerPromise = import('./swap-submit-controller');
    const dependenciesPromise = runtimePromise.then((runtime) => runtime.preloadSwapSubmitDependencies(sourceId));
    await Promise.all([controllerPromise, dependenciesPromise]);
  }, []);

  const submit = async (intentOrEvent?: SwapSubmitIntent | Event) => {
    const intent = typeof intentOrEvent === 'string' ? intentOrEvent : 'swap';
    if (submitInFlightRef.current) return;
    submitInFlightRef.current = true;
    const sessionId = attemptController.start(intent);
    const deadline = Date.now() + 15_000;
    const getCurrent = guardSwapSubmitContext(() => ({ ...inputRef.current, submitIntent: intent }));
    try {
      const controller = await import('./swap-submit-controller');
      getCurrent();
      await controller.runSwapSubmitController(getCurrent, {
        sessionId,
        deadline,
        transition: attemptController.transition,
        complete: attemptController.complete,
      });
    } catch (error) {
      if (error instanceof SwapSubmitContextChanged) {
        attemptController.complete(sessionId);
        return;
      }
      attemptController.transition(sessionId, 'failed');
      inputRef.current.setStatus('previewReady');
      inputRef.current.setError(t('Transaction module failed to load. Please retry.'));
    } finally {
      submitInFlightRef.current = false;
    }
  };

  return { submit, preload };
}
