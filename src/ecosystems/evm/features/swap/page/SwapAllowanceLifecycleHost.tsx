import { useEffect, useMemo } from 'preact/hooks';
import { SWAP_REFRESH_POLICY } from '../../../config/quote-lifetime';
import type { TradeRecord } from '../../../domains/history/trade-history';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import {
  accountAwareOutputResolutionKey,
  buildAccountAwareOutputRequest,
  resolveAccountAwareOutputState,
  type AccountAwareOutputRequest,
  type AccountAwareOutputResolution,
  type AccountAwareOutputState,
} from '../../../domains/routefi/onchain/account-aware-output';
import type { Address, Token } from '../../../domains/trading/types';
import type {
  SwapAllowanceContext,
  SwapAllowanceSnapshot,
} from '../../../domains/wallet/swap-allowance-snapshot';
import { buildSwapAllowanceContextKey } from '../../../domains/wallet/swap-allowance-model';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { useSwapAllowanceLifecycle } from './use-swap-allowance-lifecycle';
import { useSwapApprovalTracking } from './use-swap-approval-tracking';
import { useTradeSimulation } from './use-trade-simulation';

export function SwapAllowanceLifecycleHost(props: {
  context?: SwapAllowanceContext;
  enabled: boolean;
  gasSavingEnabled: boolean;
  wallet?: WalletState;
  onSnapshot: (snapshot: SwapAllowanceSnapshot) => void;
  onExplicitInvalidation: () => void;
  onTradeRecorded?: (record: TradeRecord) => void;
  accountOutput: {
    scopeKey: string;
    freshnessRevision: number;
    state: AccountAwareOutputState;
    enabled: boolean;
    chainId: number;
    walletChainId?: number;
    account?: Address;
    recipient?: Address;
    editedSide: 'pay' | 'receive';
    currentQuoteKey: string;
    executablePreviewKey: string;
    quote?: QuoteResult;
    inputToken?: Token;
    outputToken?: Token;
    balanceReady: boolean;
    balanceSufficient: boolean;
    allowanceSnapshot?: SwapAllowanceSnapshot;
  };
  onAccountOutput: (value: {
    scopeKey: string;
    quote?: QuoteResult;
    request?: AccountAwareOutputRequest;
    resolution: AccountAwareOutputResolution;
    resolutionKey: string;
  }) => void;
  onAccountState: (state: AccountAwareOutputState) => void;
}) {
  const accountOutput = props.accountOutput;
  const currentAllowanceSnapshot = accountOutput.allowanceSnapshot
    && props.context
    && buildSwapAllowanceContextKey(accountOutput.allowanceSnapshot) === buildSwapAllowanceContextKey(props.context)
    ? accountOutput.allowanceSnapshot
    : undefined;
  const request = useMemo(() => buildAccountAwareOutputRequest({
    enabled: accountOutput.enabled,
    chainId: accountOutput.chainId,
    walletChainId: accountOutput.walletChainId,
    account: accountOutput.account,
    recipient: accountOutput.recipient,
    editedSide: accountOutput.editedSide,
    currentQuoteKey: accountOutput.currentQuoteKey,
    executablePreviewKey: accountOutput.executablePreviewKey,
    quote: accountOutput.quote,
    inputToken: accountOutput.inputToken,
    outputToken: accountOutput.outputToken,
    balanceReady: accountOutput.balanceReady,
    balanceSufficient: accountOutput.balanceSufficient,
    allowanceContextKey: props.context ? buildSwapAllowanceContextKey(props.context) : undefined,
    allowanceSnapshot: currentAllowanceSnapshot,
  }), [
    accountOutput.account,
    accountOutput.balanceReady,
    accountOutput.balanceSufficient,
    accountOutput.chainId,
    accountOutput.currentQuoteKey,
    accountOutput.editedSide,
    accountOutput.enabled,
    accountOutput.executablePreviewKey,
    accountOutput.inputToken,
    accountOutput.outputToken,
    accountOutput.quote,
    accountOutput.recipient,
    accountOutput.walletChainId,
    currentAllowanceSnapshot,
    props.context,
  ]);
  const resolution = useMemo(
    () => resolveAccountAwareOutputState(request, accountOutput.state),
    [accountOutput.freshnessRevision, accountOutput.state, request],
  );
  const resolutionKey = accountAwareOutputResolutionKey(resolution);
  useTradeSimulation({
    identity: request?.allowanceReady && request.allowanceSufficient && resolution.status === 'pending'
      ? request.identity : '',
    request,
    lastKnownGood: resolution.status === 'pending' ? resolution.lastKnownGood : undefined,
    retryMs: SWAP_REFRESH_POLICY.simulationRetryMs,
    simulate: async (request) => {
      const { simulateAccountAwareOutput } = await import('../../../domains/routefi/onchain/account-aware-output-simulation');
      return simulateAccountAwareOutput(request);
    },
    onState: props.onAccountState,
  });
  useEffect(() => {
    props.onAccountOutput({
      scopeKey: accountOutput.scopeKey,
      quote: accountOutput.quote,
      request,
      resolution,
      resolutionKey,
    });
  }, [accountOutput.quote, accountOutput.scopeKey, props.onAccountOutput, request, resolution, resolutionKey]);
  useSwapAllowanceLifecycle({
    context: props.context,
    enabled: props.enabled,
    gasSavingEnabled: props.gasSavingEnabled,
    onSnapshot: props.onSnapshot,
    onExplicitInvalidation: props.onExplicitInvalidation,
  });
  useSwapApprovalTracking({
    wallet: props.wallet,
    onTradeRecorded: props.onTradeRecorded,
  });
  return null;
}
