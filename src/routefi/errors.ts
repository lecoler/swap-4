import { t } from '../i18n';

export class RouteFiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'RouteFiError';
  }
}

export function friendlyError(error: unknown): string {
  if (error instanceof RouteFiError) {
    if (error.status === 429) return t('swap.rateLimited');
    if (error.code === 'NO_ROUTE') return t('swap.noRoute');
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return t('swap.unknownError');
}
