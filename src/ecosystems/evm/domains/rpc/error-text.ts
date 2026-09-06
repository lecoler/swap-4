export function collectErrorText(error: unknown, depth = 0): string {
  if (typeof error === 'string') return error;
  if (!error || typeof error !== 'object' || depth > 8) return '';
  const value = error as {
    cause?: unknown;
    details?: unknown;
    message?: unknown;
    name?: unknown;
    shortMessage?: unknown;
  };
  return [value.name, value.message, value.shortMessage, value.details, collectErrorText(value.cause, depth + 1)]
    .filter((item): item is string => typeof item === 'string')
    .join(' ')
    .toLowerCase();
}
