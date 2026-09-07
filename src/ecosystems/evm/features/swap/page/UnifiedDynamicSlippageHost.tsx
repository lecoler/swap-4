import { useTradeSimulation, useTradeSimulationExpiry } from './use-trade-simulation';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Address, Token } from '../../../domains/trading/types';
import {
  buildUnifiedDynamicSlippageRequest,
  resolveUnifiedDynamicSlippageState,
  stabilizeUnifiedDynamicSlippageOutcome,
  UNIFIED_DYNAMIC_RETRY_MS,
  unifiedDynamicSlippageResolutionKey,
  type UnifiedDynamicSlippageRequest,
  type UnifiedDynamicSlippageResolution,
  type UnifiedDynamicSlippageState,
} from '../../../domains/unified/versions/single-plan-v7/dynamic-slippage';
import { buildSwapAllowanceContextKey } from '../../../domains/wallet/swap-allowance-model';
import type {
  SwapAllowanceContext,
  SwapAllowanceSnapshot,
} from '../../../domains/wallet/swap-allowance-snapshot';

export function UnifiedDynamicSlippageHost(props: {
  context?: SwapAllowanceContext;
  scopeKey: string;
  state: UnifiedDynamicSlippageState;
  enabled: boolean;
  autoProtectionEnabled: boolean;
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
  onState: (state: UnifiedDynamicSlippageState) => void;
  onOutput: (value: {
    scopeKey: string;
    quote?: QuoteResult;
    request?: UnifiedDynamicSlippageRequest;
    resolution: UnifiedDynamicSlippageResolution;
    resolutionKey: string;
  }) => void;
}) {
  const freshnessRevision = useTradeSimulationExpiry(props.state);
  const lastQuotedScopeRef = useRef('');
  if (props.quote) lastQuotedScopeRef.current = props.scopeKey;
  const currentAllowanceSnapshot = props.allowanceSnapshot
    && props.context
    && buildSwapAllowanceContextKey(props.allowanceSnapshot) === buildSwapAllowanceContextKey(props.context)
    ? props.allowanceSnapshot
    : undefined;
  const request = useMemo(() => buildUnifiedDynamicSlippageRequest({
    enabled: props.enabled,
    scopeKey: props.scopeKey,
    chainId: props.chainId,
    walletChainId: props.walletChainId,
    account: props.account,
    recipient: props.recipient,
    editedSide: props.editedSide,
    currentQuoteKey: props.currentQuoteKey,
    executablePreviewKey: props.executablePreviewKey,
    quote: props.quote,
    inputToken: props.inputToken,
    outputToken: props.outputToken,
    balanceReady: props.balanceReady,
    balanceSufficient: props.balanceSufficient,
    allowanceContextKey: props.context ? buildSwapAllowanceContextKey(props.context) : undefined,
    allowanceSnapshot: currentAllowanceSnapshot,
  }), [
    currentAllowanceSnapshot,
    props.account,
    props.balanceReady,
    props.balanceSufficient,
    props.chainId,
    props.context,
    props.currentQuoteKey,
    props.editedSide,
    props.enabled,
    props.executablePreviewKey,
    props.inputToken,
    props.outputToken,
    props.quote,
    props.recipient,
    props.scopeKey,
    props.walletChainId,
  ]);
  const retainedRequestRef = useRef<{
    scopeKey: string;
    request?: UnifiedDynamicSlippageRequest;
  }>({ scopeKey: '' });
  if (request) {
    retainedRequestRef.current = { scopeKey: props.scopeKey, request };
  } else {
    const canRetainDuringQuoteRefresh = props.enabled
      && props.walletChainId === props.chainId
      && Boolean(props.account && props.inputToken && props.outputToken)
      && props.balanceReady
      && props.balanceSufficient;
    if (!canRetainDuringQuoteRefresh || retainedRequestRef.current.scopeKey !== props.scopeKey) {
      retainedRequestRef.current = { scopeKey: props.scopeKey };
    }
  }
  const effectiveRequest = request ?? retainedRequestRef.current.request;
  const resolution = useMemo(
    () => resolveUnifiedDynamicSlippageState(effectiveRequest, props.state),
    [effectiveRequest, freshnessRevision, props.state],
  );
  const resolutionKey = unifiedDynamicSlippageResolutionKey(resolution);
  const backgroundMeasurementIdentity = !props.autoProtectionEnabled
    && effectiveRequest
    && resolution.status === 'pending'
    ? effectiveRequest.identity
    : '';
  useTradeSimulation({
    identity: backgroundMeasurementIdentity,
    request: effectiveRequest,
    lastKnownGood: resolution.status === 'pending' ? resolution.lastKnownGood : undefined,
    retryMs: UNIFIED_DYNAMIC_RETRY_MS,
    simulate: async (request) => {
      const { simulateUnifiedDynamicSlippage } = await import('../../../domains/unified/versions/single-plan-v7/dynamic-slippage-simulation');
      return simulateUnifiedDynamicSlippage(request);
    },
    stabilize: stabilizeUnifiedDynamicSlippageOutcome,
    onState: props.onState,
  });
  const lastEmissionRef = useRef('');
  useEffect(() => {
    // Unified 保护值变化会触发同一路线重新询价。报价对象在新 plan 写入前会
    // 短暂为空；相同 scope 期间保留最近派生结果，避免有效滑点在 seed/实际值间振荡。
    if (!props.quote && props.scopeKey === lastQuotedScopeRef.current) return;
    const emissionKey = `${props.scopeKey}:${effectiveRequest?.identity ?? ''}:${resolutionKey}`;
    if (lastEmissionRef.current === emissionKey) return;
    lastEmissionRef.current = emissionKey;
    props.onOutput({
      scopeKey: props.scopeKey,
      quote: props.quote,
      request: effectiveRequest,
      resolution,
      resolutionKey,
    });
  }, [effectiveRequest, props.onOutput, props.quote, props.scopeKey, resolution, resolutionKey]);
  return null;
}
