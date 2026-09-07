import { useEffect, useRef, useState } from 'preact/hooks';
import { ZERO_ADDRESS } from '../config/chains';
import type { Address, Token } from '../domains/trading/types';
import type { UnifiedV7RawQuote } from '../domains/unified/core/types';
import type { UnifiedTransferTaxView } from './unified-tax-breakdown';

interface TransferTaxesState {
  identity: string;
  tokenIn: UnifiedTransferTaxView;
  tokenOut: UnifiedTransferTaxView;
  observedAt?: number;
}

const TRANSFER_TAX_VIEW_MAX_AGE_MS = 15_000;

function initialTransferState(identity: string, tokenIn?: Token, tokenOut?: Token): TransferTaxesState {
  const initial = (token: Token | undefined): UnifiedTransferTaxView => token?.address.toLowerCase() === ZERO_ADDRESS
    ? { status: 'not-applicable' }
    : { status: 'idle' };
  return {
    identity,
    tokenIn: initial(tokenIn),
    tokenOut: initial(tokenOut),
  };
}

function loadingTransferState(identity: string, tokenIn: Token, tokenOut: Token): TransferTaxesState {
  const loading = (token: Token): UnifiedTransferTaxView => token.address.toLowerCase() === ZERO_ADDRESS
    ? { status: 'not-applicable' }
    : { status: 'loading' };
  return {
    identity,
    tokenIn: loading(tokenIn),
    tokenOut: loading(tokenOut),
  };
}

function isTerminalTransferState(value: UnifiedTransferTaxView): boolean {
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

export function buildUnifiedTransferTaxIdentity(input: {
  chainId?: number;
  account?: Address;
  raw?: UnifiedV7RawQuote;
  tokenIn?: Token;
  tokenOut?: Token;
}): string {
  return [
    input.chainId ?? '',
    input.raw?.profileRevision ?? '',
    input.raw?.abiAdapterRevision ?? '',
    input.raw?.quoteFacade.toLowerCase() ?? '',
    input.raw?.executor.toLowerCase() ?? '',
    input.account?.toLowerCase() ?? '',
    input.tokenIn?.address.toLowerCase() ?? '',
    input.tokenOut?.address.toLowerCase() ?? '',
  ].join(':');
}

export function useUnifiedTransferTaxes(input: {
  enabled: boolean;
  chainId?: number;
  account?: Address;
  raw?: UnifiedV7RawQuote;
  tokenIn?: Token;
  tokenOut?: Token;
}): TransferTaxesState {
  const identity = buildUnifiedTransferTaxIdentity(input);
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
      || current.chainId !== 56
      || !current.account
      || !current.raw
      || current.raw.mode === 'internal'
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
    const clientPromise = import('../domains/unified/chains/bsc/tax-simulator-client');
    const probes = [current.tokenIn, current.tokenOut].map(async (token) => {
      if (token.address.toLowerCase() === ZERO_ADDRESS) return { status: 'not-applicable' } as const;
      const { simulateBscUnifiedTransferTax } = await clientPromise;
      const evidence = await simulateBscUnifiedTransferTax({
        raw: current.raw!,
        token,
        recipient: current.account!,
        account: current.account,
      });
      return evidence
        ? { status: 'ready', transferTaxBps: evidence.transferTaxBps } as const
        : { status: 'unavailable' } as const;
    });

    void Promise.allSettled(probes).then((results) => {
      if (!active || buildUnifiedTransferTaxIdentity(latestInputRef.current) !== identity) return;
      const resolve = (result: PromiseSettledResult<UnifiedTransferTaxView>): UnifiedTransferTaxView => (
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
