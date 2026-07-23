import { t } from '../../../../shared/i18n';
import { formatOnChainError, isUserRejectedError } from '../../../../shared/errors/onchain-error';
import { formatRouteFiOnchainError } from './onchain/errors';
import { isRetryableRouteFiRpcError } from './onchain/rpc-error-policy';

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
  if (isUserRejectedError(error)) return t('User cancelled');
  if (error instanceof RouteFiError) {
    if (error.status === 429) return t('Too many requests. Try again later.');
    const onchainMessage = formatRouteFiOnchainError(error);
    if (onchainMessage) return onchainMessage;
    if (isRetryableRouteFiRpcError(error)) {
      return t('The RPC node is temporarily unavailable. Switching nodes and retrying.');
    }
    return formatOnChainError(error);
  }
  const onchainMessage = formatRouteFiOnchainError(error);
  if (onchainMessage) return onchainMessage;
  if (isRetryableRouteFiRpcError(error)) {
    return t('The RPC node is temporarily unavailable. Switching nodes and retrying.');
  }
  return formatOnChainError(error);
}
