import { describe, expect, it } from 'vitest';
import { deriveQuoteDisplayState } from '../swap/quote-display';

describe('quote display state', () => {
  it('is idle without an active amount', () => {
    expect(
      deriveQuoteDisplayState({
        hasActiveAmount: false,
        hasPreview: false,
        hasEstimate: false,
        isPreviewExecutable: false,
        isLoading: false,
        hasError: false,
      }).mode,
    ).toBe('idle');
  });

  it('marks local estimates as not submittable', () => {
    const state = deriveQuoteDisplayState({
      hasActiveAmount: true,
      hasPreview: false,
      hasEstimate: true,
      isPreviewExecutable: false,
      isLoading: false,
      hasError: false,
    });

    expect(state.mode).toBe('estimated');
    expect(state.canSubmit).toBe(false);
  });

  it('shows a spinner while confirming an estimate', () => {
    const state = deriveQuoteDisplayState({
      hasActiveAmount: true,
      hasPreview: false,
      hasEstimate: true,
      isPreviewExecutable: false,
      isLoading: true,
      hasError: false,
    });

    expect(state.mode).toBe('confirming');
    expect(state.showInputSpinner).toBe(true);
  });

  it('allows submit only when the preview is executable', () => {
    const state = deriveQuoteDisplayState({
      hasActiveAmount: true,
      hasPreview: true,
      hasEstimate: false,
      isPreviewExecutable: true,
      isLoading: false,
      hasError: false,
    });

    expect(state.mode).toBe('confirmed');
    expect(state.canSubmit).toBe(true);
  });
});
