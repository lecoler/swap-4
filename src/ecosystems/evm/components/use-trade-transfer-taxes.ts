import { useEffect, useRef, useState } from 'preact/hooks';
import { ZERO_ADDRESS } from '../config/chains';
import type { Address, Token } from '../domains/trading/types';
import type { TradePresentation } from '../domains/trading/trade-adapter';
import type { TransferTaxView } from './trade-tax-breakdown';

interface TransferTaxesState {
  identity: string;
  tokenIn: TransferTaxView;
  tokenOut: TransferTaxView;
  observedAt?: number;
}

const TRANSFER_TAX_VIEW_MAX_AGE_MS = 15_000;

function initialTransferState(identity: string, tokenIn?: Token, tokenOut?: Token): TransferTaxesState {
  const initial = (token: Token | undefined): TransferTaxView => token?.address.toLowerCase() === ZERO_ADDRESS
    ? { status: 'not-applicable' }
    : { status: 'idle' };
  return {
    identity,
    tokenIn: initial(tokenIn),
    tokenOut: initial(tokenOut),
  };
}

function loadingTransferState(identity: string, tokenIn: Token, tokenOut: Token): TransferTaxesState {
  const loading = (token: Token): TransferTaxView => token.address.toLowerCase() === ZERO_ADDRESS
    ? { status: 'not-applicable' }
    : { status: 'loading' };
  return {
    identity,
    tokenIn: loading(tokenIn),
    tokenOut: loading(tokenOut),
  };
}

function isTerminalTransferState(value: TransferTaxView): boolean {
  return value.status === 'ready'
    || value.status === 'unavailable'
    || value.status === 'not-applicable';
}

function hasFreshTransferTaxes(state: TransferTaxesState, now = Date.now()): boolean {
  return Boolean(
    state.observedAt
    && now - state.observedAt <= TRANSFER_TAX_VIEW_MAX_AGE_MS
    && isTerminalTransferState(state.tokenIn)
    && isTerminalTransferState(state.tokenOut),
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
    input.presentation?.revision ?? '',
    input.scopeIdentity ?? '',
    input.account?.toLowerCase() ?? '',
    input.tokenIn?.address.toLowerCase() ?? '',
    input.tokenOut?.address.toLowerCase() ?? '',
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
}): TransferTaxesState {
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

  useEffect(() => {
    setState(initialTransferState(identity, input.tokenIn, input.tokenOut));
  }, [identity, input.tokenIn?.address, input.tokenOut?.address]);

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
    if (currentState.identity === identity && hasFreshTransferTaxes(currentState)) return undefined;

    let active = true;
    const hasPreviousValues = currentState.identity === identity
      && (isTerminalTransferState(currentState.tokenIn) || isTerminalTransferState(currentState.tokenOut));
    if (!hasPreviousValues) {
      setState(loadingTransferState(identity, current.tokenIn, current.tokenOut));
    }
    const probe = current.presentation.probeTransferTax;
    const probes = [current.tokenIn, current.tokenOut].map(async (token) => {
      if (token.address.toLowerCase() === ZERO_ADDRESS) return { status: 'not-applicable' } as const;
      const bps = await probe(token, current.account!);
      return bps !== undefined
        ? { status: 'ready', transferTaxBps: bps } as const
        : { status: 'unavailable' } as const;
    });

    void Promise.allSettled(probes).then((results) => {
      if (!active || buildTradeTransferTaxIdentity(latestInputRef.current) !== identity) return;
      const resolve = (result: PromiseSettledResult<TransferTaxView>): TransferTaxView => (
        result.status === 'fulfilled' ? result.value : { status: 'unavailable' }
      );
      setState({
        identity,
        tokenIn: resolve(results[0]!),
        tokenOut: resolve(results[1]!),
        observedAt: Date.now(),
      });
    });
    return () => {
      active = false;
    };
  }, [identity, input.enabled]);

  return state.identity === identity
    ? state
    : initialTransferState(identity, input.tokenIn, input.tokenOut);
}
