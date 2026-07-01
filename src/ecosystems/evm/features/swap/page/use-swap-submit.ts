import { useRef } from 'preact/hooks';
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
  inputRef.current = input;

  const submit = async () => {
    try {
      const runtime = await loadSwapSubmitRuntime();
      await runtime.runSwapSubmit(inputRef.current);
    } catch {
      inputRef.current.setError(t('Transaction module failed to load. Please retry.'));
    }
  };

  return { submit };
}
