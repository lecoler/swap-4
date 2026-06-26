import { t } from '../../shared/i18n';
import { formatOnChainError, isUserRejectedError } from '../../shared/errors/onchain-error';
import { formatRouteFiOnchainError } from './onchain/errors';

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
  if (isUserRejectedError(error)) return t('swap.userRejected');
  if (error instanceof RouteFiError) {
    if (error.status === 429) return t('swap.rateLimited');
    const onchainMessage = formatRouteFiOnchainError(error);
    if (onchainMessage) return onchainMessage;
    return error.message;
  }
  const onchainMessage = formatRouteFiOnchainError(error);
  if (onchainMessage) return onchainMessage;
  return formatOnChainError(error);
}
