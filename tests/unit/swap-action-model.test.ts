import { describe, expect, it } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { resolveSwapAction } from '../../src/ecosystems/evm/features/swap/tx/swap-action-model';

const token: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'TEST',
  decimals: 18,
};

const text = {
  submit: 'Swap',
  finalLoading: 'Preparing trade',
  needApprove: 'Approve and Swap',
  batchSubmitting: 'Submitting batch',
  approve: 'Approve TEST',
  approving: 'Approving',
  approvalPending: 'Approval pending',
  ready: 'Confirm Swap',
  swapSubmitting: 'Submitting swap',
  selectToken: 'Select token',
  inputAmount: 'Enter amount',
  invalidAmount: 'Invalid amount',
  insufficientBalance: 'Insufficient balance',
  balanceLoading: 'Loading balance',
  allowanceLoading: 'Checking allowance',
  gasPriceLoading: 'Preparing gas',
  capabilityLoading: 'Checking wallet',
  connectWallet: 'Connect wallet',
  routeSearching: 'Finding route',
  quoteUnavailable: 'No quote',
  launched: 'Launched',
  tradingUnavailable: 'Unavailable',
};

describe('resolveSwapAction', () => {
  it('gives an active submit session priority over legacy quote status', () => {
    const action = resolveSwapAction({
      status: 'quoteUnavailable',
      submitAttemptPhase: 'waitingDependencies',
      tokenIn: token,
      tokenOut: token,
      payAmount: '1',
      walletConnected: true,
      text,
    });
    expect(action).toMatchObject({ kind: 'preparing', loading: true });
  });

  it('turns pending readiness into clickable submit intent', () => {
    const action = resolveSwapAction({
      status: 'previewReady',
      submitAttemptPhase: 'idle',
      tokenIn: token,
      tokenOut: token,
      payAmount: '1',
      payBalance: '10',
      walletConnected: true,
      balanceReady: false,
      allowanceReady: false,
      gasPriceReady: false,
      capabilityReady: false,
      text,
    });
    expect(action).toMatchObject({ kind: 'submitIntent', disabled: false });
  });
});
