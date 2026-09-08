import { formatUnifiedContractError } from '../../../../domains/unified/core/contract-error';
import { executionFailure } from '../failure';

export function describeUnifiedFailure(error: unknown) {
  const failure = executionFailure(error);
  return { ...failure, message: formatUnifiedContractError(error) ?? failure.message };
}
