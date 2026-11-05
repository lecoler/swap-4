/** A terminal quote failure invalidates even an already displayed preview. */
export class QuoteInvalidatedError extends Error {}

export function isQuoteInvalidatedError(error: unknown): boolean {
  for (let i = 0; i < 8 && error instanceof Error; i++, error = (error as Error & { cause?: unknown }).cause) {
    if (error instanceof QuoteInvalidatedError) return true;
  }
  return false;
}
