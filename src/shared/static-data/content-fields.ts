import type { StaticLocalizedText } from './types';

export function readNonEmptyText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

export function parseLocalizedText(value: unknown): StaticLocalizedText | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return Object.fromEntries(Object.entries(value).flatMap(([locale, text]) => {
    const valid = readNonEmptyText(text);
    return valid === undefined ? [] : [[locale, valid]];
  }));
}

// Descriptive metadata, never a selector for a different content parser.
export function parseContentMetadata(input: Record<string, unknown>): {
  schemaVersion?: number;
  defaultLocale?: string;
} {
  return {
    ...(typeof input.schemaVersion === 'number' && Number.isInteger(input.schemaVersion) && input.schemaVersion > 0
      ? { schemaVersion: input.schemaVersion } : {}),
    ...(typeof input.defaultLocale === 'string' ? { defaultLocale: input.defaultLocale } : {}),
  };
}
