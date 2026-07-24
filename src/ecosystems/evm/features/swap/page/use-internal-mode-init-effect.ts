import { useEffect, type Dispatch, type StateUpdater } from 'preact/hooks';
import { getChain, ZERO_ADDRESS } from '../../../config/chains';
import { t } from '../../../../../shared/i18n';
import type { Address, Token } from '../../../domains/routefi/types';
import type { InternalPoolKind, InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import type { OpenFourRuntime } from '../../../domains/quotes/internal/openfour-mapper';
import type { RefreshTaskHandle } from '../../../../../shared/scheduler/global-refresh-scheduler';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import type { SwapStatus } from '../tx/swap-machine';
import { loadInternalMode } from './internal-mode-loaders';
import { sameTokenAddress } from './swap-address-helpers';
import {
  internalRaisedMatches,
  isInternalSwapMode,
  resolveDisplayedInternalRaisedAddress,
} from './swap-internal-mode-helpers';
import type { InternalModeInitState } from './swap-page-types';

async function resolveRaisedToken(
  chainId: number,
  kind: InternalPoolKind,
  address: string,
  tokens: Token[],
): Promise<Token | undefined> {
  const existing = tokens.find((token) => sameTokenAddress(token.address, address));
  if (existing) return existing;
  const { findInternalRaisedToken } = await import('../../../domains/quotes/internal/internal-raised-tokens');
  const raised = findInternalRaisedToken(kind, address);
  if (!raised) {
    if (kind !== 'openfour' || sameTokenAddress(address, ZERO_ADDRESS)) return undefined;
    try {
      const { resolveTokenMetadata } = await import('../../../domains/tokens/token-metadata');
      return await resolveTokenMetadata(chainId, address, { knownTokens: tokens });
    } catch {
      return undefined;
    }
  }
  const chain = getChain(chainId);
  return {
    chainId,
    address: raised.address,
    symbol: raised.symbol,
    name: sameTokenAddress(raised.address, ZERO_ADDRESS) ? chain.nativeCurrency.name : raised.symbol,
    decimals: raised.decimals,
  };
}

export interface InternalModeInitEffectInput {
  activeInternalMatch?: InternalPoolMatch;
  activeSwapMode: SwapMode;
  chainId: number;
  internalModeInitKey: string;
  owner?: Address;
  tokenIn?: Token;
  tokenOut?: Token;
  tokens: Token[];
  activeAmountRef: { current: string };
  swapRefreshHandleRef: { current: RefreshTaskHandle | null };
  resetQuoteAfterTokenChange: () => void;
  setActiveInternalMatch: Dispatch<StateUpdater<InternalPoolMatch | undefined>>;
  setInternalModeInitState: Dispatch<StateUpdater<InternalModeInitState | undefined>>;
  setQuoteBlockingMessage: Dispatch<StateUpdater<string>>;
  setStatus: Dispatch<StateUpdater<SwapStatus>>;
  setTokenIn: Dispatch<StateUpdater<Token | undefined>>;
  setTokenOut: Dispatch<StateUpdater<Token | undefined>>;
  setTokens: Dispatch<StateUpdater<Token[]>>;
}

export function useInternalModeInitEffect(input: InternalModeInitEffectInput): void {
  useEffect(() => {
    if (!input.internalModeInitKey || !input.activeInternalMatch || !isInternalSwapMode(input.activeSwapMode) || !input.tokenIn || !input.tokenOut) {
      if (!isInternalSwapMode(input.activeSwapMode)) input.setInternalModeInitState(undefined);
      return undefined;
    }

    let cancelled = false;
    input.setInternalModeInitState(undefined);
    const mode = input.activeSwapMode;
    const match = input.activeInternalMatch;
    const tokenIn = input.tokenIn;
    const tokenOut = input.tokenOut;

    const runInternalInit = async () => {
      try {
        const [loadedMode, aggregateRuntime, allowanceRuntime] = await Promise.all([
          loadInternalMode(mode),
          import('../../../domains/rpc/aggregate-read-plan'),
          import('./swap-internal-allowance'),
        ]);
        if (cancelled) return;
        const plan = loadedMode.kind === 'fourmeme'
          ? loadedMode.module.buildFourMemeInitPlan({
              chainId: input.chainId,
              match,
              owner: input.owner,
              inputTokenAddress: tokenIn.address,
            })
          : loadedMode.kind === 'flap'
            ? loadedMode.module.buildFlapInitPlan({
                chainId: input.chainId,
                match,
                owner: input.owner,
                inputTokenAddress: tokenIn.address,
              })
            : loadedMode.module.buildOpenFourInitPlan({
                chainId: input.chainId,
                match,
                owner: input.owner,
                inputTokenAddress: tokenIn.address,
              });
        const init = await aggregateRuntime.executeAggregateReadPlan({
          chainId: input.chainId,
          source: `${mode}:init`,
          plan,
        });
        if (cancelled) return;
        let flapQuoteTokenAddress: Address | undefined;
        let openFourRuntime: OpenFourRuntime | undefined;
        let actualRaisedAddress: Address | undefined;
        if (mode === 'fourmeme') {
          const tokenInfo = init.values['fourmeme.tokenInfo'] as readonly unknown[] | undefined;
          actualRaisedAddress = tokenInfo?.[1] as Address | undefined;
        }
        if (loadedMode.kind === 'flap') {
          flapQuoteTokenAddress = loadedMode.module.getFlapQuoteTokenAddressFromValue({
            match,
            value: init.values['flap.getTokenV7'],
          });
          actualRaisedAddress = flapQuoteTokenAddress;
        }
        if (loadedMode.kind === 'openfour') {
          const openFour = loadedMode.module.buildOpenFourInitContextFromAggregate(init.values);
          if (!openFour.runtime?.exists || !openFour.runtime.quoteAsset) throw new Error(t('The current pair is not an OpenFour internal pool.'));
          openFourRuntime = openFour.runtime;
          actualRaisedAddress = openFour.runtime.quoteAsset;
        }

        const selectedRaisedToken = match.isSell ? tokenOut : tokenIn;
        if (actualRaisedAddress && !internalRaisedMatches(input.chainId, actualRaisedAddress, selectedRaisedToken)) {
          const displayedRaisedAddress = resolveDisplayedInternalRaisedAddress(input.chainId, actualRaisedAddress, selectedRaisedToken);
          const raisedToken = displayedRaisedAddress
            ? await resolveRaisedToken(input.chainId, mode, displayedRaisedAddress, input.tokens)
            : undefined;
          if (!cancelled && raisedToken) {
            input.resetQuoteAfterTokenChange();
            input.setTokens((current) =>
              current.some((token) => sameTokenAddress(token.address, raisedToken.address)) ? current : [...current, raisedToken],
            );
            if (match.isSell) input.setTokenOut(raisedToken);
            else input.setTokenIn(raisedToken);
            return;
          }
        }

        const normalizedMatch: InternalPoolMatch = {
          ...match,
          raisedTokenAddress: resolveDisplayedInternalRaisedAddress(input.chainId, actualRaisedAddress, selectedRaisedToken) ?? match.raisedTokenAddress,
        };
        allowanceRuntime.writeInternalInitAllowance({
          chainId: input.chainId,
          mode,
          token: tokenIn,
          owner: input.owner,
          resultItems: init.items,
          values: init.values,
        });

        const nextState: InternalModeInitState = { key: input.internalModeInitKey, match: normalizedMatch };
        if (mode === 'flap') nextState.flapQuoteTokenAddress = flapQuoteTokenAddress;
        if (mode === 'openfour') nextState.openFourRuntime = openFourRuntime;
        if (
          input.activeInternalMatch?.kind !== normalizedMatch.kind ||
          !sameTokenAddress(input.activeInternalMatch?.mainTokenAddress, normalizedMatch.mainTokenAddress) ||
          !sameTokenAddress(input.activeInternalMatch?.raisedTokenAddress, normalizedMatch.raisedTokenAddress) ||
          input.activeInternalMatch?.isSell !== normalizedMatch.isSell
        ) {
          input.setActiveInternalMatch(normalizedMatch);
        }
        input.setInternalModeInitState(nextState);
        if (input.activeAmountRef.current && input.swapRefreshHandleRef.current) {
          input.swapRefreshHandleRef.current.runNow();
        }
      } catch (initError) {
        if (cancelled) return;
        const { friendlyError } = await import('../../../domains/routefi/errors');
        if (cancelled) return;
        input.setInternalModeInitState(undefined);
        input.setQuoteBlockingMessage(friendlyError(initError));
        input.setStatus('quoteUnavailable');
      }
    };

    void runInternalInit();
    return () => {
      cancelled = true;
    };
  }, [
    input.activeInternalMatch,
    input.activeSwapMode,
    input.activeAmountRef,
    input.chainId,
    input.internalModeInitKey,
    input.owner,
    input.swapRefreshHandleRef,
    input.tokenIn,
    input.tokenOut,
    input.tokens,
  ]);
}
