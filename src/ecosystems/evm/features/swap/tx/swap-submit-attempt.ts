export type SubmitAttemptPhase =
  | 'idle'
  | 'waitingDependencies'
  | 'buildingTransaction'
  | 'approveReady'
  | 'approving'
  | 'approvalPending'
  | 'swapReady'
  | 'batchSubmitting'
  | 'swapSubmitting'
  | 'failed';

export type SubmitAttemptState =
  | { phase: 'idle' }
  | {
      phase: Exclude<SubmitAttemptPhase, 'idle'>;
      sessionId: number;
      intentKey: string;
      startedAt: number;
    };

export const IDLE_SUBMIT_ATTEMPT: SubmitAttemptState = { phase: 'idle' };

export function isSubmitAttemptLoading(phase: SubmitAttemptPhase): boolean {
  return [
    'waitingDependencies',
    'buildingTransaction',
    'approving',
    'approvalPending',
    'batchSubmitting',
    'swapSubmitting',
  ].includes(phase);
}

export function shouldPauseQuoteForSubmitAttempt(phase: SubmitAttemptPhase): boolean {
  return [
    'buildingTransaction',
    'approving',
    'batchSubmitting',
    'swapSubmitting',
  ].includes(phase);
}

export function buildSubmitIntentKey(input: {
  chainId: number;
  account?: string;
  tokenIn?: string;
  tokenOut?: string;
  editedSide: 'pay' | 'receive';
  payAmount: string;
  receiveAmount: string;
  recipient?: string;
  approvalMode?: 'exact' | 'unlimited';
}): string {
  const activeAmount = input.editedSide === 'pay' ? input.payAmount : input.receiveAmount;
  const keyParts = [
    input.chainId,
    input.account?.toLowerCase() ?? '',
    input.tokenIn?.toLowerCase() ?? '',
    input.tokenOut?.toLowerCase() ?? '',
    input.editedSide,
    activeAmount.trim(),
    input.approvalMode ?? 'unlimited',
  ];
  if (input.recipient) keyParts.push(input.recipient.toLowerCase());
  return keyParts.join(':');
}
