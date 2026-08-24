import { useCallback, useRef } from 'preact/hooks';
import { t } from '../../../../../shared/i18n';
import type { SwapSubmitPreloadMode, UseSwapSubmitInput } from './swap-submit-runtime';
import type { SubmitAttemptController } from './use-swap-submit-attempt';
import type { SwapSubmitIntent } from '../tx/swap-submit-attempt';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';

let submitRuntimePromise: Promise<typeof import('./swap-submit-runtime')> | undefined;

function loadSwapSubmitRuntime() {
  submitRuntimePromise ??= import('./swap-submit-runtime').catch((error) => {
    submitRuntimePromise = undefined;
    throw error;
  });
  return submitRuntimePromise;
}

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
    const mode: SwapSubmitPreloadMode = isUnifiedSwapRuntime(currentInput.chainId)
      && sourceId !== 'native-wrap'
      ? 'unified'
      : sourceId === 'unified-v7'
      || (!sourceId && currentInput.activeSwapMode === 'unified')
      ? 'unified'
      : sourceId === 'routefi'
        || (!sourceId && currentInput.activeSwapMode === 'routefi')
        ? 'routefi'
        : 'standard';
    const runtimePromise = loadSwapSubmitRuntime();
    const controllerPromise = import('./swap-submit-controller');
    const dependenciesPromise = runtimePromise.then((runtime) => runtime.preloadSwapSubmitDependencies(mode));
    await Promise.all([controllerPromise, dependenciesPromise]);
  }, []);

  const submit = async (intentOrEvent?: SwapSubmitIntent | Event) => {
    const intent = typeof intentOrEvent === 'string' ? intentOrEvent : 'swap';
    if (submitInFlightRef.current) return;
    submitInFlightRef.current = true;
    const sessionId = attemptController.start(intent);
    const deadline = Date.now() + 15_000;
    try {
      const controller = await import('./swap-submit-controller');
      await controller.runSwapSubmitController(() => ({ ...inputRef.current, submitIntent: intent }), {
        sessionId,
        deadline,
        transition: attemptController.transition,
        complete: attemptController.complete,
      });
    } catch {
      attemptController.transition(sessionId, 'failed');
      inputRef.current.setStatus('previewReady');
      inputRef.current.setError(t('Transaction module failed to load. Please retry.'));
    } finally {
      submitInFlightRef.current = false;
    }
  };

  return { submit, preload };
}
