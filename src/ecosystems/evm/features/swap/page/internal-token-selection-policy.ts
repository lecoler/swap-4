import { limitDecimalPlaces } from '../../../../../shared/amount';
import type { Token } from '../../../domains/trading/types';
import type { EditedSide } from '../core/quote-mode';
import { applySwapTokenPairSelection } from '../core/swap-token-pair-policy';
import type { SwapMode } from '../orchestration/local-selection';
import { sameTokenAddress } from './swap-address-helpers';

export function resolveInternalTokenSelectionAction(input: {
  chainId: number;
  activeSwapMode: SwapMode;
  side: EditedSide;
  selectedToken: Token;
  tokenIn?: Token;
  tokenOut?: Token;
  availableTokens: readonly Token[];
  editedSide: EditedSide;
  payAmount: string;
  receiveAmount: string;
}) {
  const effectiveToken = input.selectedToken;
  const nextPair = applySwapTokenPairSelection({
    chainId: input.chainId,
    current: { first: input.tokenIn, second: input.tokenOut },
    side: input.side === 'pay' ? 'first' : 'second',
    selectedToken: effectiveToken,
    availableTokens: input.availableTokens,
  });
  const pairChanged = !sameTokenAddress(input.tokenIn?.address, nextPair.first?.address)
    || !sameTokenAddress(input.tokenOut?.address, nextPair.second?.address);
  const bothSidesChanged = !sameTokenAddress(input.tokenIn?.address, nextPair.first?.address)
    && !sameTokenAddress(input.tokenOut?.address, nextPair.second?.address);
  const clearAmounts = nextPair.autoReplacedOpposite || bothSidesChanged;

  return {
    effectiveToken,
    nextPair,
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
