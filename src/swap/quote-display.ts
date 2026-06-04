export type QuoteDisplayMode = 'idle' | 'estimated' | 'confirming' | 'confirmed' | 'stale' | 'error';

export interface QuoteDisplayState {
  mode: QuoteDisplayMode;
  canSubmit: boolean;
  showInputSpinner: boolean;
}

export interface QuoteDisplayInput {
  hasActiveAmount: boolean;
  hasPreview: boolean;
  hasEstimate: boolean;
  isPreviewExecutable: boolean;
  isLoading: boolean;
  hasError: boolean;
}

export function deriveQuoteDisplayState(input: QuoteDisplayInput): QuoteDisplayState {
  if (!input.hasActiveAmount) return { mode: 'idle', canSubmit: false, showInputSpinner: false };
  if (input.hasError && !input.hasPreview && !input.hasEstimate) {
    return { mode: 'error', canSubmit: false, showInputSpinner: false };
  }
  if (input.isPreviewExecutable) {
    return { mode: 'confirmed', canSubmit: true, showInputSpinner: false };
  }
  if (input.isLoading && input.hasEstimate) {
    return {
      mode: 'confirming',
      canSubmit: false,
      showInputSpinner: true,
    };
  }
  if (input.hasEstimate) {
    return {
      mode: 'estimated',
      canSubmit: false,
      showInputSpinner: false,
    };
  }
  if (input.hasPreview) {
    return {
      mode: 'stale',
      canSubmit: false,
      showInputSpinner: input.isLoading,
    };
  }
  return {
    mode: input.isLoading ? 'confirming' : 'idle',
    canSubmit: false,
    showInputSpinner: input.isLoading,
  };
}
