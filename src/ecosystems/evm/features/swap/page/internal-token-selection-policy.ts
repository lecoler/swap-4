import { ZERO_ADDRESS } from '../../../config/chains';
import { isCommonToken } from '../../../domains/tokens/common-tokens';
import type { Token } from '../../../domains/routefi/types';
import { limitDecimalPlaces } from '../../../../../shared/amount';
import type { EditedSide } from '../core/quote-mode';
import { applySwapTokenPairSelection } from '../core/swap-token-pair-policy';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import { internalRaisedMatches } from './swap-internal-mode-helpers';
import { sameTokenAddress } from './swap-address-helpers';
import type { InternalModeInitState } from './swap-page-types';

export type InternalTokenSelectionDecision =
  | {
      handled: true;
      token: Token;
      preference: 'raised' | 'native';
    }
  | {
      handled: false;
      clearPreference: boolean;
    };

export function resolveInternalTokenSelection(input: {
  chainId: number;
  activeSwapMode: SwapMode;
  initState?: InternalModeInitState;
  side: EditedSide;
  selectedToken: Token;
  tokenIn?: Token;
  tokenOut?: Token;
}): InternalTokenSelectionDecision {
  const state = input.initState;
  if (
    state?.aggregatorIntent
    && state.match.kind === input.activeSwapMode
    && !state.match.isSell
  ) {
    const displayedMain = input.tokenOut;
    if (!sameTokenAddress(displayedMain?.address, state.match.mainTokenAddress)) {
      return { handled: false, clearPreference: true };
    }
    if (input.side === 'receive') {
      return {
        handled: false,
        clearPreference: !sameTokenAddress(input.selectedToken.address, state.match.mainTokenAddress),
      };
    }
    if (
      isCommonToken(input.selectedToken)
      || internalRaisedMatches(
        state.match.kind,
        input.chainId,
        state.aggregatorIntent.actualRaisedTokenAddress,
        input.selectedToken,
      )
    ) {
      const selectedNative = sameTokenAddress(input.selectedToken.address, ZERO_ADDRESS);
      const actualRaisedIsNative = sameTokenAddress(
        state.aggregatorIntent.actualRaisedTokenAddress,
        ZERO_ADDRESS,
      );
      return {
        handled: true,
        token: input.selectedToken,
        preference: selectedNative && !actualRaisedIsNative && state.nativeCapabilities?.buy
          ? 'native'
          : 'raised',
      };
    }
  }
  if (
    !state
    || (
      input.activeSwapMode !== 'fourmeme'
      && input.activeSwapMode !== 'flap'
      && input.activeSwapMode !== 'openfour'
    )
    || state.match.kind !== input.activeSwapMode
    || !state.sessionKey
    || !state.actualRaisedTokenAddress
    || !state.nativeCapabilities
  ) return { handled: false, clearPreference: false };

  const mainSide: EditedSide = state.match.isSell ? 'pay' : 'receive';
  const displayedMain = mainSide === 'pay' ? input.tokenIn : input.tokenOut;
  if (!sameTokenAddress(displayedMain?.address, state.match.mainTokenAddress)) {
    return { handled: false, clearPreference: true };
  }
  if (input.side === mainSide) {
    return {
      handled: false,
      clearPreference: !sameTokenAddress(input.selectedToken.address, state.match.mainTokenAddress),
    };
  }

  if (internalRaisedMatches(
    state.match.kind,
    input.chainId,
    state.actualRaisedTokenAddress,
    input.selectedToken,
  )) {
    return {
      handled: true,
      token: state.executionRoute === 'native-direct' && state.nativeToken
        ? state.nativeToken
        : input.selectedToken,
      preference: 'raised',
    };
  }

  const nativeEnabled = state.direction === 'sell'
    ? state.nativeCapabilities.sell
    : state.nativeCapabilities.buy;
  const isNative = sameTokenAddress(input.selectedToken.address, ZERO_ADDRESS);
  if (isNative || isCommonToken(input.selectedToken)) {
    if (nativeEnabled && state.nativeToken) {
      return {
        handled: true,
        token: state.nativeToken,
        preference: state.executionRoute === 'native-direct' ? 'raised' : 'native',
      };
    }
    return { handled: true, token: state.raisedToken, preference: 'raised' };
  }

  return { handled: false, clearPreference: true };
}

export function resolveInternalTokenSelectionAction(input: {
  chainId: number;
  activeSwapMode: SwapMode;
  initState?: InternalModeInitState;
  side: EditedSide;
  selectedToken: Token;
  tokenIn?: Token;
  tokenOut?: Token;
  availableTokens: readonly Token[];
  editedSide: EditedSide;
  payAmount: string;
  receiveAmount: string;
}) {
  const internalSelection = resolveInternalTokenSelection(input);
  const effectiveToken = internalSelection.handled ? internalSelection.token : input.selectedToken;
  const nextPair = applySwapTokenPairSelection({
    chainId: input.chainId,
    current: { first: input.tokenIn, second: input.tokenOut },
    side: input.side === 'pay' ? 'first' : 'second',
    selectedToken: effectiveToken,
    availableTokens: input.availableTokens,
    additionalAnchorAddresses: input.initState?.actualRaisedTokenAddress
      ? [input.initState.actualRaisedTokenAddress]
      : undefined,
  });
  const pairChanged = !sameTokenAddress(input.tokenIn?.address, nextPair.first?.address)
    || !sameTokenAddress(input.tokenOut?.address, nextPair.second?.address);
  const bothSidesChanged = !sameTokenAddress(input.tokenIn?.address, nextPair.first?.address)
    && !sameTokenAddress(input.tokenOut?.address, nextPair.second?.address);
  const clearAmounts = nextPair.autoReplacedOpposite
    || bothSidesChanged;

  return {
    effectiveToken,
    nextPair,
    preference: internalSelection.handled ? internalSelection.preference : undefined,
    clearPreference: !internalSelection.handled && internalSelection.clearPreference,
    pairChanged,
    clearAmounts,
    nextPayAmount: !clearAmounts && input.editedSide === 'pay' && nextPair.first
      ? limitDecimalPlaces(input.payAmount, nextPair.first.decimals)
      : undefined,
    nextReceiveAmount: !clearAmounts && input.editedSide === 'receive' && nextPair.second
      ? limitDecimalPlaces(input.receiveAmount, nextPair.second.decimals)
      : undefined,
  };
}
