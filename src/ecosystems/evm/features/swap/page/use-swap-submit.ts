import { useCallback, useRef } from 'preact/hooks';
import { t } from '../../../../../shared/i18n';
import type { UseSwapSubmitInput } from './swap-submit-runtime';

let submitRuntimePromise: Promise<typeof import('./swap-submit-runtime')> | undefined;

function loadSwapSubmitRuntime() {
  submitRuntimePromise ??= import('./swap-submit-runtime').catch((error) => {
    submitRuntimePromise = undefined;
    throw error;
  });
  return submitRuntimePromise;
}

export function useSwapSubmit(input: UseSwapSubmitInput) {
  const inputRef = useRef(input);
  const routeFiSubmitInFlightRef = useRef(false);
  inputRef.current = input;

  const preload = useCallback(async () => {
    const runtime = await loadSwapSubmitRuntime();
    await runtime.preloadSwapSubmitDependencies();
  }, []);

  const submit = async () => {
    const routeFiSubmit = inputRef.current.quoteResult
      ? inputRef.current.quoteResult.sourceId === 'routefi'
      : inputRef.current.activeSwapMode === 'routefi';
    if (routeFiSubmit && routeFiSubmitInFlightRef.current) return;
    if (routeFiSubmit) {
      routeFiSubmitInFlightRef.current = true;
      inputRef.current.setStatus('finalLoading');
    }
    try {
      const controller = await import('./swap-submit-controller');
      await controller.runSwapSubmitController(() => inputRef.current);
    } catch {
      inputRef.current.setStatus('previewReady');
      inputRef.current.setError(t('Transaction module failed to load. Please retry.'));
    } finally {
      if (routeFiSubmit) routeFiSubmitInFlightRef.current = false;
    }
  };

  return { submit, preload };
}
