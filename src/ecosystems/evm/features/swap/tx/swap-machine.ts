import { t } from '../../../../../shared/i18n';

export type SwapStatus =
  | 'idle'
  | 'previewLoading'
  | 'previewReady'
  | 'finalLoading'
  | 'batchReady'
  | 'batchSubmitting'
  | 'approveReady'
  | 'approving'
  | 'approvalPending'
  | 'readyToSwap'
  | 'swapSubmitting'
  | 'needApprove'
  | 'quoteUnavailable'
  | 'launched'
  | 'tradingUnavailable'
  | 'rateLimited'
  | 'error';

export interface SwapMachineState {
  status: SwapStatus;
  message?: string;
}

export type SwapEvent =
  | { type: 'EDIT' }
  | { type: 'PREVIEW_START' }
  | { type: 'PREVIEW_OK' }
  | { type: 'FINAL_START' }
  | { type: 'FINAL_OK'; needApprove: boolean }
  | { type: 'RATE_LIMIT' }
  | { type: 'ERROR'; message: string }
  | { type: 'RESET' };

export function reduceSwapState(
  state: SwapMachineState,
  event: SwapEvent,
): SwapMachineState {
  switch (event.type) {
    case 'EDIT':
      return { status: 'idle' };
    case 'PREVIEW_START':
      return { status: 'previewLoading' };
    case 'PREVIEW_OK':
      return { status: 'previewReady' };
    case 'FINAL_START':
      return { status: 'finalLoading' };
    case 'FINAL_OK':
      return { status: event.needApprove ? 'needApprove' : 'readyToSwap' };
    case 'RATE_LIMIT':
      return { status: 'rateLimited', message: t('Too many requests. Try again later.') };
    case 'ERROR':
      return { status: 'error', message: event.message };
    case 'RESET':
      return { status: 'idle' };
    default:
      return state;
  }
}
