import { prepareOnchainTransaction } from '../../wallet/onchain-submit-precheck';
import type { PrepareOnchainTransactionInput } from '../../wallet/onchain-submit-precheck';

export {
  OnchainSubmitPrecheckError as RouteFiSubmitPrecheckError,
} from '../../wallet/onchain-submit-precheck';
export type {
  OnchainEstimateGasInput as RouteFiEstimateGasInput,
  OnchainSubmitPrecheckStage as RouteFiSubmitPrecheckStage,
  OnchainSubmitPublicClient as RouteFiSubmitPublicClient,
  PrepareOnchainTransactionInput as PrepareRouteFiTransactionInput,
} from '../../wallet/onchain-submit-precheck';

export function prepareRouteFiTransaction(input: PrepareOnchainTransactionInput) {
  return prepareOnchainTransaction({ ...input, logScope: 'routefi-submit' });
}
