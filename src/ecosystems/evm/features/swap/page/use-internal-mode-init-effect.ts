import { useEffect, type Dispatch, type StateUpdater } from 'preact/hooks';
import { t } from '../../../../../shared/i18n';
import { ZERO_ADDRESS } from '../../../config/chains';
import type { Address, Token } from '../../../domains/trading/types';
import { isCommonToken } from '../../../domains/tokens/common-tokens';
import type { InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import {
  buildInternalQuoteIntentKey,
  buildInternalPoolSessionKey,
  type InternalNativeCapabilities,
  type InternalQuoteIntent,
} from '../../../domains/quotes/internal/internal-pool-types';
import {
  internalDirection,
  isInternalNativeAsset,
  resolveInternalExecutionRoute,
} from '../../../domains/quotes/internal/internal-execution';
import type { OpenFourRuntime } from '../../../domains/quotes/internal/openfour-mapper';
import type { CheeseRuntime } from '../../../domains/quotes/internal/cheese-quote-model';
import {
  registerInternalListingToken,
  resolveInternalListingToken,
} from '../../../domains/tokens/internal-listing-token';
import type { RefreshTaskHandle } from '../../../../../shared/scheduler/global-refresh-scheduler';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import type { SwapStatus } from '../tx/swap-status';
import { loadInternalMode } from './internal-mode-loaders';
import { sameTokenAddress } from './swap-address-helpers';
import {
  internalRaisedMatches,
  resolveDisplayedInternalRaisedAddress,
} from './swap-internal-mode-helpers';
import { isInternalSwapMode } from './swap-internal-mode-state';
import type {
  InternalModeInitState,
  InternalSettlementPreferenceState,
} from './swap-page-types';
import type { BscInternalAggregatorProfile } from '../../../domains/quotes/internal/aggregator/bsc-internal-aggregator-types';
import {
  isBscUnifiedV7Chain,
  resolveBscUnifiedV7DeploymentLane,
} from '../../../domains/unified/chains/bsc/profile';
import {
  bindBscUnifiedV7InternalIntent,
  resolveBscUnifiedV7ApprovalSpender,
} from '../../../domains/unified/chains/bsc/internal-intent';

export interface InternalModeInitEffectInput {
  activeInternalMatch?: InternalPoolMatch;
  activeSwapMode: SwapMode;
  chainId: number;
  quoteSide: 'exactIn' | 'exactOut';
  internalModeInitKey: string;
  owner?: Address;
  tokenIn?: Token;
  tokenOut?: Token;
  tokens: Token[];
  settlementPreferenceState?: InternalSettlementPreferenceState;
  activeAmountRef: { current: string };
  swapRefreshHandleRef: { current: RefreshTaskHandle | null };
  resetQuoteAfterTokenChange: () => void;
  setActiveInternalMatch: Dispatch<StateUpdater<InternalPoolMatch | undefined>>;
  setInternalModeInitState: Dispatch<StateUpdater<InternalModeInitState | undefined>>;
  setSettlementPreferenceState: Dispatch<StateUpdater<InternalSettlementPreferenceState | undefined>>;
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
        const [loadedMode, aggregateRuntime, allowanceRuntime, aggregatorProfile] = await Promise.all([
          loadInternalMode(mode),
          import('../../../domains/rpc/aggregate-read-plan'),
          import('./swap-internal-allowance'),
          import('../../../domains/quotes/internal/aggregator/bsc-internal-aggregator-config')
            .then((module) => module.loadBscInternalAggregatorProfile(input.chainId))
            .catch(() => undefined),
        ]);
        if (cancelled) return;
        const unifiedRuntime = isBscUnifiedV7Chain(input.chainId)
          && Boolean(aggregatorProfile?.enabled);
        const aggregatorIntentRuntime = aggregatorProfile?.enabled
          && (input.quoteSide === 'exactIn' || unifiedRuntime)
          ? await import('../../../domains/quotes/internal/aggregator/bsc-internal-aggregator-intent')
          : undefined;
        if (cancelled) return;
        const configuredApprovalSpender = aggregatorIntentRuntime && aggregatorProfile?.enabled
          ? aggregatorIntentRuntime.resolveBscInternalAggregatorApprovalSpender({
            profile: aggregatorProfile as BscInternalAggregatorProfile,
            kind: match.kind,
            direction: match.isSell ? 'sell' : 'buy',
          })
          : undefined;
        const aggregatorApprovalSpender = unifiedRuntime && configuredApprovalSpender
          ? resolveBscUnifiedV7ApprovalSpender({
            kind: match.kind,
            direction: match.isSell ? 'sell' : 'buy',
            configuredSpender: configuredApprovalSpender,
            executor: resolveBscUnifiedV7DeploymentLane('internal', input.quoteSide).executor,
          })
          : configuredApprovalSpender;
        let plan;
        if (loadedMode.kind === 'fourmeme') {
          plan = loadedMode.module.buildFourMemeInitPlan({
              chainId: input.chainId,
              match,
              owner: input.owner,
              inputTokenAddress: tokenIn.address,
              approvalSpender: aggregatorApprovalSpender,
            });
        } else if (loadedMode.kind === 'flap') {
          plan = loadedMode.module.buildFlapInitPlan({
                chainId: input.chainId,
                match,
                owner: input.owner,
                inputTokenAddress: tokenIn.address,
                approvalSpender: aggregatorApprovalSpender,
              });
        } else if (loadedMode.kind === 'openfour') {
          plan = loadedMode.module.buildOpenFourInitPlan({
                chainId: input.chainId,
                match,
                owner: input.owner,
                inputTokenAddress: tokenIn.address,
                approvalSpender: aggregatorApprovalSpender,
              });
        } else {
          plan = loadedMode.module.buildCheeseInitPlan({
            chainId: input.chainId,
            match,
            owner: input.owner,
            inputTokenAddress: tokenIn.address,
            approvalSpender: aggregatorApprovalSpender,
          });
        }
        const init = await aggregateRuntime.executeAggregateReadPlan({
          chainId: input.chainId,
          source: `${mode}:init`,
          plan,
        });
        if (cancelled) return;
        let openFourRuntime: OpenFourRuntime | undefined;
        let cheeseRuntime: CheeseRuntime | undefined;
        let actualRaisedAddress: Address | undefined;
        let capabilityRevision: string | undefined;
        let nativeCapabilities: InternalNativeCapabilities | undefined;
        if (mode === 'fourmeme') {
          const tokenInfo = init.values['fourmeme.tokenInfo'] as readonly unknown[] | undefined;
          actualRaisedAddress = tokenInfo?.[1] as Address | undefined;
          if (tokenInfo && loadedMode.kind === 'fourmeme') {
            capabilityRevision = loadedMode.module.buildFourMemeCapabilityRevision({
              chainId: input.chainId,
              match,
              tokenInfo: tokenInfo as Parameters<typeof loadedMode.module.buildFourMemeCapabilityRevision>[0]['tokenInfo'],
            });
          }
        }
        if (loadedMode.kind === 'flap') {
          const flapTokenInfo = loadedMode.module.getFlapTokenInfoFromValue(
            init.values['flap.getTokenV8Safe'],
          );
          if (flapTokenInfo.status !== 1) throw new Error('FLAP_NOT_TRADABLE');
          actualRaisedAddress = loadedMode.module.getFlapQuoteTokenAddressFromValue({
            match,
            value: init.values['flap.getTokenV8Safe'],
          });
          capabilityRevision = loadedMode.module.buildFlapCapabilityRevision({
            chainId: input.chainId,
            match,
            tokenInfo: flapTokenInfo,
          });
          const nativeRaised = isInternalNativeAsset(input.chainId, actualRaisedAddress);
          nativeCapabilities = {
            buy: nativeRaised || flapTokenInfo.nativeToQuoteSwapEnabled,
            sell: true,
            revision: capabilityRevision,
          };
        }
        if (loadedMode.kind === 'openfour') {
          const openFour = loadedMode.module.buildOpenFourInitContextFromAggregate(init.values);
          if (!openFour.runtime?.exists || !openFour.runtime.quoteAsset) throw new Error(t('The current pair is not an OpenFour internal pool.'));
          openFourRuntime = openFour.runtime;
          actualRaisedAddress = openFour.runtime.quoteAsset;
          capabilityRevision = loadedMode.module.buildOpenFourCapabilityRevision({
            chainId: input.chainId,
            match,
            runtime: openFour.runtime,
          });
          const nativeRaised = isInternalNativeAsset(input.chainId, actualRaisedAddress);
          nativeCapabilities = {
            buy: nativeRaised,
            sell: nativeRaised,
            revision: capabilityRevision,
          };
        }
        if (loadedMode.kind === 'cheese') {
          const cheese = loadedMode.module.buildCheeseInitContextFromAggregate({
            match,
            values: init.values,
          });
          cheeseRuntime = cheese.runtime;
          actualRaisedAddress = cheese.quoteTokenAddress;
          const { buildBscInternalAggregatorCheeseCapabilityRevision } = await import(
            '../../../domains/quotes/internal/aggregator/bsc-internal-aggregator-details',
          );
          capabilityRevision = buildBscInternalAggregatorCheeseCapabilityRevision({
            match,
            runtime: cheese.runtime,
          });
        }
        if (!actualRaisedAddress) throw new Error('INTERNAL_RAISED_TOKEN_MISSING');

        const sessionKey = buildInternalPoolSessionKey({
          chainId: input.chainId,
          kind: mode,
          mainTokenAddress: match.mainTokenAddress,
        });
        const hasSettlementSelection = mode === 'fourmeme' || mode === 'flap' || mode === 'openfour';
        const settlementPreference = hasSettlementSelection
          && input.settlementPreferenceState?.sessionKey === sessionKey
          ? input.settlementPreferenceState.preference
          : 'raised';
        if (mode === 'fourmeme') {
          nativeCapabilities = {
            buy: true,
            sell: true,
            revision: capabilityRevision ?? '',
          };
        }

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

        const displayedRaisedAddress = resolveDisplayedInternalRaisedAddress(
          mode,
          input.chainId,
          actualRaisedAddress,
          selectedRaisedToken,
        );
        const displayedRaisedToken = displayedRaisedAddress && sameTokenAddress(displayedRaisedAddress, raisedToken.address)
          ? raisedToken
          : displayedRaisedAddress
            ? await resolveInternalListingToken({
                chainId: input.chainId,
                address: displayedRaisedAddress,
                knownTokens: input.tokens,
              })
            : undefined;
        if (cancelled) return;
        if (displayedRaisedToken) addInternalListingToken(displayedRaisedToken);

        const nativeToken = hasSettlementSelection
          ? await resolveInternalListingToken({
              chainId: input.chainId,
              address: ZERO_ADDRESS as Address,
              knownTokens: input.tokens,
            })
          : undefined;
        if (cancelled) return;
        const direction = internalDirection(match.isSell);
        const directionNativeEnabled = direction === 'sell'
          ? nativeCapabilities?.sell === true
          : nativeCapabilities?.buy === true;
        const selectedNative = sameTokenAddress(selectedRaisedToken.address, ZERO_ADDRESS);
        const actualRaisedIsNative = isInternalNativeAsset(input.chainId, actualRaisedAddress);
        const preserveAggregatorNativeSelection = aggregatorProfile?.enabled === true
          && (input.quoteSide === 'exactIn' || unifiedRuntime)
          && selectedNative
          && !actualRaisedIsNative
          && directionNativeEnabled;
        const keepExplicitNative = hasSettlementSelection
          && selectedNative
          && directionNativeEnabled
          && (settlementPreference === 'native' || preserveAggregatorNativeSelection);
        const selectedActualRaised = internalRaisedMatches(
          mode,
          input.chainId,
          actualRaisedAddress,
          selectedRaisedToken,
        ) && (!actualRaisedIsNative || selectedNative);
        const aggregatorExactInputEnabled = Boolean(
          aggregatorProfile?.enabled
          && capabilityRevision
          && (mode !== 'openfour' || openFourRuntime?.antiSniperEnabled === false),
        );

        let aggregatorIntent: InternalModeInitState['aggregatorIntent'];
        if (
          aggregatorProfile?.enabled
          && aggregatorIntentRuntime
          && capabilityRevision
          && (input.quoteSide === 'exactIn' || unifiedRuntime)
        ) {
          try {
            aggregatorIntent = aggregatorIntentRuntime.buildBscInternalAggregatorIntent({
              profile: aggregatorProfile as BscInternalAggregatorProfile,
              match,
              inputToken: tokenIn,
              outputToken: tokenOut,
              actualRaisedTokenAddress: actualRaisedAddress,
              capabilityRevision,
              quoteSide: input.quoteSide,
              allowExactOutput: unifiedRuntime,
              openFourAntiSniperEnabled: openFourRuntime?.antiSniperEnabled,
            });
            if (aggregatorIntent && unifiedRuntime) {
              aggregatorIntent = bindBscUnifiedV7InternalIntent(aggregatorIntent, input.quoteSide);
            }
          } catch (aggregatorError) {
            if (!(aggregatorError instanceof Error)
              || aggregatorError.message !== 'BSC_INTERNAL_AGGREGATOR_OPENFOUR_PROOF_REQUIRED') {
              throw aggregatorError;
            }
          }
        }

        if (
          !selectedActualRaised
          && !keepExplicitNative
          && !aggregatorIntent
          && !(aggregatorExactInputEnabled && isCommonToken(selectedRaisedToken))
        ) {
          if (!cancelled && displayedRaisedToken) {
            input.resetQuoteAfterTokenChange();
            if (mode === 'cheese') input.setActiveInternalMatch(undefined);
            if (hasSettlementSelection) {
              input.setSettlementPreferenceState({ sessionKey, preference: 'raised' });
            }
            if (match.isSell) input.setTokenOut(displayedRaisedToken);
            else input.setTokenIn(displayedRaisedToken);
            return;
          }
        }

        // Normalize the visible settlement token before probing OpenFour's Vault.
        // A broken pool should still enter internal mode with its real quote asset,
        // then fail closed before any approval or transaction can be submitted.
        if (
          loadedMode.kind === 'openfour'
          && !match.isSell
          && input.owner
          && openFourRuntime?.token
          && openFourRuntime.vault
        ) {
          await loadedMode.module.assertOpenFourBuyTransferable({
            chainId: input.chainId,
            token: openFourRuntime.token,
            tokenSymbol: tokenOut.symbol,
            vault: openFourRuntime.vault,
            recipient: input.owner,
          });
          if (cancelled) return;
        }

        const normalizedMatch: InternalPoolMatch = {
          ...match,
          raisedTokenAddress: hasSettlementSelection
            ? actualRaisedAddress
            : resolveDisplayedInternalRaisedAddress(
                mode,
                input.chainId,
                actualRaisedAddress,
                selectedRaisedToken,
              ) ?? match.raisedTokenAddress,
        };
        allowanceRuntime.writeInternalInitAllowance({
          chainId: input.chainId,
          mode,
          token: tokenIn,
          owner: input.owner,
          resultItems: init.items,
          values: init.values,
          spenderOverride: aggregatorApprovalSpender,
        });

        const nextState: InternalModeInitState = {
          key: input.internalModeInitKey,
          match: normalizedMatch,
          raisedToken,
          actualRaisedTokenAddress: actualRaisedAddress,
          aggregatorExactInputEnabled,
          aggregatorRouteRequiresOrdinaryLeg: aggregatorExactInputEnabled && !selectedActualRaised,
        };
        if (aggregatorIntent) {
          nextState.aggregatorIntent = aggregatorIntent;
          nextState.aggregatorIntentKey = aggregatorIntentRuntime!.buildBscInternalAggregatorIntentKey(aggregatorIntent);
          const { createBscMarketDetailsBinding } = await import('../../../domains/quotes/internal/aggregator/bsc-market-details');
          if (cancelled) return;
          nextState.detailsBinding = createBscMarketDetailsBinding({ tokenIn, tokenOut, match: normalizedMatch, intent: aggregatorIntent, initialReads: init.values });
        }
        if (hasSettlementSelection && capabilityRevision && nativeCapabilities && displayedRaisedToken && nativeToken) {
          const useNativeSettlement = keepExplicitNative && !actualRaisedIsNative;
          const effectivePreference = useNativeSettlement ? 'native' : 'raised';
          const executionRoute = resolveInternalExecutionRoute({
            chainId: input.chainId,
            kind: mode,
            actualRaisedTokenAddress: actualRaisedAddress,
            settlementPreference: effectivePreference,
          });
          nextState.settlementPreference = effectivePreference;
          nextState.settlementToken = useNativeSettlement || actualRaisedIsNative
            ? nativeToken
            : displayedRaisedToken;
          nextState.direction = direction;
          nextState.executionRoute = executionRoute;
          nextState.nativeCapabilities = nativeCapabilities;
          nextState.sessionKey = sessionKey;
          nextState.capabilityRevision = capabilityRevision;
          const quoteIntent: InternalQuoteIntent = {
            kind: mode,
            mainTokenAddress: normalizedMatch.mainTokenAddress,
            actualRaisedTokenAddress: actualRaisedAddress,
            settlementPreference: effectivePreference,
            direction,
            executionRoute,
            sessionKey,
            capabilityRevision,
          };
          nextState.quoteIntent = quoteIntent;
          nextState.quoteIntentKey = buildInternalQuoteIntentKey(quoteIntent);
          nextState.nativeToken = nativeToken;
          if (
            input.settlementPreferenceState?.sessionKey !== sessionKey
            || input.settlementPreferenceState.preference !== effectivePreference
          ) {
            input.setSettlementPreferenceState({ sessionKey, preference: effectivePreference });
          }
        }
        if (mode === 'openfour') nextState.openFourRuntime = openFourRuntime;
        if (mode === 'cheese') nextState.cheeseRuntime = cheeseRuntime;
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
    input.quoteSide,
    input.settlementPreferenceState,
    input.swapRefreshHandleRef,
    input.tokenIn,
    input.tokenOut,
    input.tokens,
  ]);
}
