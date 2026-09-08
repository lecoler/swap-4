import { useEffect, useRef, useState } from 'preact/hooks';
import { ZERO_ADDRESS } from '../config/chains';
import type { Address, Token } from '../domains/trading/types';
import type { TradePresentation } from '../domains/trading/trade-adapter';
import type { TransferTaxView } from './trade-tax-breakdown';
import { getSwapRefreshIntervalMs } from '../config/quote-lifetime';

interface TransferTaxesState {
  identity: string;
  taxes: Record<string, TransferTaxView>;
  observedAt?: number;
}

function initialTransferState(identity: string, tokenIn?: Token, tokenOut?: Token): TransferTaxesState {
  const initial = (token: Token | undefined): TransferTaxView => token?.address.toLowerCase() === ZERO_ADDRESS
    ? { status: 'not-applicable' }
    : { status: 'idle' };
  return {
    identity,
    taxes: Object.fromEntries([tokenIn, tokenOut].filter((token): token is Token => Boolean(token))
      .map((token) => [token.address.toLowerCase(), initial(token)])),
  };
}

function loadingTransferState(identity: string, tokenIn: Token, tokenOut: Token): TransferTaxesState {
  const loading = (token: Token): TransferTaxView => token.address.toLowerCase() === ZERO_ADDRESS
    ? { status: 'not-applicable' }
    : { status: 'loading' };
  return {
    identity,
    taxes: Object.fromEntries([tokenIn, tokenOut].map((token) => [token.address.toLowerCase(), loading(token)])),
  };
}

function isTerminalTransferState(value: TransferTaxView): boolean {
  return value.status === 'ready'
    || value.status === 'unavailable'
    || value.status === 'not-applicable';
}

function hasFreshTransferTaxes(state: TransferTaxesState, intervalMs: number, now = Date.now()): boolean {
  return Boolean(
    state.observedAt !== undefined
    && now - state.observedAt < intervalMs
    && Object.values(state.taxes).every(isTerminalTransferState),
  );
}

export function buildTradeTransferTaxIdentity(input: {
  chainId?: number;
  account?: Address;
  presentation?: TradePresentation;
  scopeIdentity?: string;
  tokenIn?: Token;
  tokenOut?: Token;
}): string {
  return [
    input.chainId ?? '',
    input.presentation?.market ?? '',
    input.presentation?.revision ?? '',
    input.scopeIdentity ?? '',
    input.account?.toLowerCase() ?? '',
    ...[input.tokenIn?.address.toLowerCase() ?? '', input.tokenOut?.address.toLowerCase() ?? ''].sort(),
  ].join(':');
}

export function useTradeTransferTaxes(input: {
  enabled: boolean;
  chainId?: number;
  account?: Address;
  presentation?: TradePresentation;
  scopeIdentity?: string;
  tokenIn?: Token;
  tokenOut?: Token;
}): { identity: string; tokenIn: TransferTaxView; tokenOut: TransferTaxView; observedAt?: number } {
  const identity = buildTradeTransferTaxIdentity(input);
  const latestInputRef = useRef(input);
  latestInputRef.current = input;
  const [state, setState] = useState<TransferTaxesState>(() => initialTransferState(
    identity,
    input.tokenIn,
    input.tokenOut,
  ));
  const stateRef = useRef(state);
  stateRef.current = state;
  const [refreshRevision, setRefreshRevision] = useState(0);
  const intervalMs = getSwapRefreshIntervalMs(input.chainId ?? 56, 'dynamicTax');
  const canProbe = Boolean(input.enabled && input.account && input.presentation?.probeTransferTax
    && input.presentation.market === 'ordinary' && input.tokenIn && input.tokenOut);

  useEffect(() => {
    const current = latestInputRef.current;
    if (
      !current.enabled
      || !current.account
      || !current.presentation?.probeTransferTax
      || current.presentation.market !== 'ordinary'
      || !current.tokenIn
      || !current.tokenOut
    ) return undefined;
    const currentState = stateRef.current;
    if (currentState.identity === identity && hasFreshTransferTaxes(currentState, intervalMs)) return undefined;

    let active = true;
    const hasPreviousValues = currentState.identity === identity
      && Object.values(currentState.taxes).some((value) => value.status === 'ready' || value.status === 'unavailable');
    if (!hasPreviousValues) {
      setState(loadingTransferState(identity, current.tokenIn, current.tokenOut));
    }
    const probe = current.presentation.probeTransferTax;
    const tokens = [current.tokenIn, current.tokenOut];
    const probes = tokens.map(async (token) => {
      if (token.address.toLowerCase() === ZERO_ADDRESS) return { status: 'not-applicable' } as const;
      const bps = await probe(token, current.account!);
      return bps !== undefined
        ? { status: 'ready', transferTaxBps: bps } as const
        : { status: 'unavailable' } as const;
    });

    void Promise.allSettled(probes).then((results) => {
      if (!active || buildTradeTransferTaxIdentity(latestInputRef.current) !== identity) return;
      const resolve = (result: PromiseSettledResult<TransferTaxView>, previous?: TransferTaxView): TransferTaxView => {
        const next = result.status === 'fulfilled' ? result.value : { status: 'unavailable' } as const;
        return next.status === 'unavailable' && currentState.identity === identity && previous?.status === 'ready'
          ? previous : next;
      };
      setState({
        identity,
        taxes: Object.fromEntries(tokens.map((token, index) => {
          const address = token.address.toLowerCase();
          return [address, resolve(results[index]!, currentState.taxes[address])];
        })),
        observedAt: Date.now(),
      });
    });
    return () => {
      active = false;
    };
  }, [identity, canProbe, input.enabled, intervalMs, refreshRevision]);

  useEffect(() => {
    if (!canProbe || state.identity !== identity || state.observedAt === undefined) return;
    // 重新展开时已过期的证据由上面的测量 effect 立即刷新，不能再排一个零延迟重复请求。
    const delay = state.observedAt + intervalMs - Date.now();
    if (delay <= 0) return;
    const timer = setTimeout(() => setRefreshRevision((value) => value + 1),
      delay);
    return () => clearTimeout(timer);
  }, [canProbe, identity, intervalMs, state.identity, state.observedAt]);

  const visibleState = state.identity === identity
    ? state
    : initialTransferState(identity, input.tokenIn, input.tokenOut);
  const tokenTax = (token?: Token): TransferTaxView => token
    ? visibleState.taxes[token.address.toLowerCase()] ?? { status: 'idle' } : { status: 'idle' };
  return { identity, observedAt: visibleState.observedAt, tokenIn: tokenTax(input.tokenIn), tokenOut: tokenTax(input.tokenOut) };
}
