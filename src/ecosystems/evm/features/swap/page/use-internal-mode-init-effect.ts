import { useEffect, type Dispatch, type StateUpdater } from 'preact/hooks';
import { ZERO_ADDRESS } from '../../../config/chains';
import { t } from '../../../../../shared/i18n';
import type { Address, Token } from '../../../domains/routefi/types';
import type {
  InternalPoolMatch,
  InternalTradeExecution,
} from '../../../domains/quotes/internal/internal-pool-types';
import type { OpenFourRuntime } from '../../../domains/quotes/internal/openfour-mapper';
import {
  registerInternalListingToken,
  resolveInternalListingToken,
} from '../../../domains/tokens/internal-listing-token';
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
        let flapNativeToQuoteSwapEnabled = false;
        let openFourRuntime: OpenFourRuntime | undefined;
        let actualRaisedAddress: Address | undefined;
        if (mode === 'fourmeme') {
          const tokenInfo = init.values['fourmeme.tokenInfo'] as readonly unknown[] | undefined;
          actualRaisedAddress = tokenInfo?.[1] as Address | undefined;
        }
        if (loadedMode.kind === 'flap') {
          const flapRuntime = loadedMode.module.getFlapInitContextFromValue({
            match,
            value: init.values['flap.getTokenV7'],
          });
          actualRaisedAddress = flapRuntime.quoteTokenAddress;
          flapNativeToQuoteSwapEnabled = flapRuntime.nativeToQuoteSwapEnabled;
        }
        if (loadedMode.kind === 'openfour') {
          const openFour = loadedMode.module.buildOpenFourInitContextFromAggregate(init.values);
          if (!openFour.runtime?.exists || !openFour.runtime.quoteAsset) throw new Error(t('The current pair is not an OpenFour internal pool.'));
          openFourRuntime = openFour.runtime;
          actualRaisedAddress = openFour.runtime.quoteAsset;
        }
        if (!actualRaisedAddress) throw new Error('INTERNAL_RAISED_TOKEN_MISSING');

        const selectedRaisedToken = match.isSell ? tokenOut : tokenIn;
        const raisedToken = await resolveInternalListingToken({
          chainId: input.chainId,
          address: actualRaisedAddress,
          knownTokens: input.tokens,
        });
        if (cancelled) return;
        const addInternalListingToken = (token: Token) => {
          if (!token.internalListing) return;
          registerInternalListingToken(token);
          input.setTokens((current) =>
            current.some((item) =>
              item.chainId === token.chainId && sameTokenAddress(item.address, token.address))
              ? current
              : [...current, token],
          );
        };
        addInternalListingToken(raisedToken);

        const nativeBuyEnabled = !match.isSell
          && sameTokenAddress(tokenIn.address, ZERO_ADDRESS)
          && !internalRaisedMatches(input.chainId, actualRaisedAddress, selectedRaisedToken)
          && (
            mode === 'fourmeme'
            || (mode === 'flap' && flapNativeToQuoteSwapEnabled)
          );
        if (!nativeBuyEnabled && !internalRaisedMatches(input.chainId, actualRaisedAddress, selectedRaisedToken)) {
          const displayedRaisedAddress = resolveDisplayedInternalRaisedAddress(input.chainId, actualRaisedAddress, selectedRaisedToken);
          const displayedRaisedToken = displayedRaisedAddress && sameTokenAddress(displayedRaisedAddress, raisedToken.address)
            ? raisedToken
            : displayedRaisedAddress
              ? await resolveInternalListingToken({
                  chainId: input.chainId,
                  address: displayedRaisedAddress,
                  knownTokens: input.tokens,
                })
              : undefined;
          if (!cancelled && displayedRaisedToken) {
            input.resetQuoteAfterTokenChange();
            addInternalListingToken(displayedRaisedToken);
            if (match.isSell) input.setTokenOut(displayedRaisedToken);
            else input.setTokenIn(displayedRaisedToken);
            return;
          }
        }

        const execution: InternalTradeExecution = nativeBuyEnabled ? 'native-buy' : 'direct';
        const normalizedMatch: InternalPoolMatch = {
          ...match,
          raisedTokenAddress: nativeBuyEnabled
            ? actualRaisedAddress.toLowerCase() as Address
            : resolveDisplayedInternalRaisedAddress(input.chainId, actualRaisedAddress, selectedRaisedToken) ?? match.raisedTokenAddress,
        };
        allowanceRuntime.writeInternalInitAllowance({
          chainId: input.chainId,
          mode,
          token: tokenIn,
          owner: input.owner,
          resultItems: init.items,
          values: init.values,
        });

        const nextState: InternalModeInitState = {
          key: input.internalModeInitKey,
          match: normalizedMatch,
          execution,
          raisedToken,
        };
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
