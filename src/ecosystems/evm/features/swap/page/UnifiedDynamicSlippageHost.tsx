import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Address, Token } from '../../../domains/routefi/types';
import {
  buildUnifiedDynamicSlippageRequest,
  resolveUnifiedDynamicSlippageState,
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
  onOutput: (value: {
    scopeKey: string;
    quote?: QuoteResult;
    request?: UnifiedDynamicSlippageRequest;
    resolution: UnifiedDynamicSlippageResolution;
    resolutionKey: string;
  }) => void;
}) {
  const [freshnessRevision, setFreshnessRevision] = useState(0);
  useEffect(() => {
    const deadline = props.state.status === 'ready'
      ? props.state.snapshot.expiresAt
      : props.state.status === 'unavailable' || props.state.status === 'blocked'
        ? props.state.retryAt
        : undefined;
    if (!deadline) return undefined;
    const timeout = window.setTimeout(
      () => setFreshnessRevision((revision) => revision + 1),
      Math.max(0, deadline - Date.now() + 1),
    );
    return () => window.clearTimeout(timeout);
  }, [props.state]);
  const lastQuotedScopeRef = useRef('');
  if (props.quote) lastQuotedScopeRef.current = props.scopeKey;
  const currentAllowanceSnapshot = props.allowanceSnapshot
    && props.context
    && buildSwapAllowanceContextKey(props.allowanceSnapshot) === buildSwapAllowanceContextKey(props.context)
    ? props.allowanceSnapshot
    : undefined;
  const request = useMemo(() => buildUnifiedDynamicSlippageRequest({
    enabled: props.enabled,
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
    props.walletChainId,
  ]);
  const resolution = useMemo(
    () => resolveUnifiedDynamicSlippageState(request, props.state),
    [freshnessRevision, props.state, request],
  );
  const resolutionKey = unifiedDynamicSlippageResolutionKey(resolution);
  const lastEmissionRef = useRef('');
  useEffect(() => {
    // Unified 保护值变化会触发同一路线重新询价。报价对象在新 plan 写入前会
    // 短暂为空；相同 scope 期间保留最近派生结果，避免有效滑点在 seed/实际值间振荡。
    if (!props.quote && props.scopeKey === lastQuotedScopeRef.current) return;
    const emissionKey = `${props.scopeKey}:${request?.identity ?? ''}:${resolutionKey}`;
    if (lastEmissionRef.current === emissionKey) return;
    lastEmissionRef.current = emissionKey;
    props.onOutput({
      scopeKey: props.scopeKey,
      quote: props.quote,
      request,
      resolution,
      resolutionKey,
    });
  }, [props.onOutput, props.quote, props.scopeKey, request, resolution, resolutionKey]);
  return null;
}
