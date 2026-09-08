import { friendlyError } from '../../../../domains/routefi/errors';
import { getRouteFiOnchainErrorCode } from '../../../../domains/routefi/onchain/errors';
import { executionFailure } from '../failure';

export function describeRouteFiFailure(error: unknown) {
  const code = getRouteFiOnchainErrorCode(error);
  return {
    ...executionFailure(error, code),
    message: friendlyError(error),
    diagnostic: code === 'TOKEN_TO_TOKEN_NOT_ALLOWED' ? { event: `routefi:${code}`, code } : undefined,
  };
}
