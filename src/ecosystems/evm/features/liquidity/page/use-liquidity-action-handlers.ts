import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../../../../shared/i18n';
import type { TradeRecord } from '../../../domains/history/trade-history';
import type { Token } from '../../../domains/trading/types';
import type { GasSpeedKey } from '../../../domains/wallet/gas-speed';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import type { SwapApprovalMode } from '../../../domains/wallet/swap-approval-mode';
import type {
  LiquidityDexConfig,
  LiquidityDexType,
  LiquidityFeeTier,
  LiquidityPoolLookupResult,
  LiquidityTxPlan,
  LiquidityUserPositionResult,
} from '../types';
import type { useLiquiditySubmit } from '../use-liquidity-submit';
import type { V3RangeInput } from '../math/v3-range';

export type LiquiditySubmittingAction = 'add' | 'remove' | 'collect' | 'burn';

export interface PendingAddLiquidityApproval {
  approvalTxs: LiquidityTxPlan[];
  approvalSymbols: string[];
  approvalsConfirmed: boolean;
}

export interface LiquidityButtonState {
  disabled: boolean;
  label: string;
}

export interface UseLiquidityActionHandlersInput {
  approvalMode: SwapApprovalMode;
  amountA: string;
  amountB: string;
  batchGasSavingEnabled: boolean;
  canBuildClRangeAction: boolean;
  canBuildV3Action: boolean;
  chainId: number;
  gasPriceWei?: string;
  gasPriceBlocked?: boolean;
  refreshDefaultGasPrice: () => Promise<string | undefined>;
  dexType: LiquidityDexType | '';
  hasInsufficientLiquidityBalance: boolean;
  initialPriceInput: string;
  initialPriceTokens?: { token0: Token; token1: Token };
  liquiditySubmitting: boolean;
  hasV3ClaimableYield: boolean;
  onAddLiquidityConfirmed: () => void;
  onChainActionRecorded?: (record: TradeRecord) => void;
  pendingAddLiquidityApproval?: PendingAddLiquidityApproval;
  poolResult?: LiquidityPoolLookupResult;
  positionResult?: LiquidityUserPositionResult;
  reloadBalances: () => Promise<unknown> | void;
  reloadPool: () => Promise<unknown> | void;
  reloadPosition: () => Promise<unknown> | void;
  removeLiquidityButtonState: LiquidityButtonState;
  removePercent: string;
  runLiquiditySubmit: ReturnType<typeof useLiquiditySubmit>['runLiquiditySubmit'];
  selectedConfig?: LiquidityDexConfig;
  selectedFeeTier?: LiquidityFeeTier;
  selectedGasSpeed: GasSpeedKey;
  selectedPositionId: string;
  setActionError: (error: string) => void;
  setPendingAddLiquidityApproval: (value: PendingAddLiquidityApproval | undefined) => void;
  slippageBps: number;
  tickLowerInput: string;
  tickUpperInput: string;
  tokenA?: Token;
  tokenB?: Token;
  v3AddMode: 'mint' | 'increase';
  v3RangeInput?: V3RangeInput;
  v3PoolNeedsInitialization: boolean;
  wallet?: WalletState;
  assertCurrentAddInput?: () => void;
}

function addInputKey(input: UseLiquidityActionHandlersInput): string {
  return JSON.stringify([
    input.chainId, input.wallet?.chainId, input.wallet?.account, input.wallet?.walletId,
    input.tokenA?.address, input.tokenA?.decimals, input.tokenB?.address, input.tokenB?.decimals,
    input.dexType, input.selectedFeeTier?.fee, input.selectedConfig?.positionManager,
    input.amountA, input.amountB, input.initialPriceInput, input.v3AddMode, input.selectedPositionId,
    input.slippageBps, input.approvalMode, input.v3RangeInput, input.tickLowerInput, input.tickUpperInput,
  ]);
}

export function useLiquidityActionHandlers(input: UseLiquidityActionHandlersInput) {
  const [submittingLiquidityAction, setSubmittingLiquidityAction] = useState<LiquiditySubmittingAction>();
  const latestInput = useRef<UseLiquidityActionHandlersInput>();
  latestInput.current = input;
  useEffect(() => () => { latestInput.current = undefined; }, []);

  const submit = (action: Exclude<LiquiditySubmittingAction, 'burn'>) => async () => {
    if (submittingLiquidityAction) return;
    setSubmittingLiquidityAction(action);
    const key = addInputKey(input);
    try {
      const runtime = await import('./liquidity-action-runtime');
      await runtime.submitLiquidityAction(action, { ...input, assertCurrentAddInput: () => {
        if (!latestInput.current || latestInput.current.wallet?.provider !== input.wallet?.provider
          || addInputKey(latestInput.current) !== key) {
          throw new Error(t('Liquidity inputs changed. Review them and try again.'));
        }
      } });
    } catch {
      input.setActionError(t('Transaction failed'));
    } finally {
      setSubmittingLiquidityAction(undefined);
    }
  };

  return {
    addLiquiditySubmitting: submittingLiquidityAction === 'add',
    collectFeesSubmitting: submittingLiquidityAction === 'collect',
    removeLiquiditySubmitting: submittingLiquidityAction === 'remove',
    submitAddLiquidity: submit('add'),
    submitCollectFees: submit('collect'),
    submitRemoveLiquidity: submit('remove'),
  };
}
