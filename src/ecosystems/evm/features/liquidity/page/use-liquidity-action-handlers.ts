import { useState } from 'preact/hooks';
import type { GasSpeedKey } from '../../../domains/wallet/gas-speed';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import type { TradeRecord, TxHistoryType } from '../../../domains/history/trade-history';
import { notifyTxSubmitted } from '../../../domains/tx/tx-notifications';
import type { Token } from '../../../domains/routefi/types';
import { decimalToUnits } from '../../../../../shared/amount';
import { t } from '../../../../../shared/i18n';
import { loadLiquidityAdapter } from '../adapters/liquidity-adapter-registry';
import type {
  LiquidityDexConfig,
  LiquidityDexType,
  LiquidityFeeTier,
  LiquidityPoolLookupResult,
  LiquidityTxPlan,
  LiquidityUserPositionResult,
} from '../types';
import type {
  LiquidityApprovalRequest,
  SubmitLiquidityTxOptions,
} from '../liquidity-transactions';
import {
  isNativeToken,
  parseTick,
  percentOf,
  toPercentBps,
  uniqueApprovalSymbols,
} from '../liquidity-page-helpers';
import { encodeInitialSqrtPriceX96 } from '../math/v3-price';
import type { LiquiditySubmitTask, useLiquiditySubmit } from '../use-liquidity-submit';

export type LiquiditySubmittingAction = 'add' | 'remove' | 'collect' | 'burn';

export interface PendingAddLiquidityApproval {
  tx: LiquidityTxPlan;
  approvalTxs: LiquidityTxPlan[];
  approvalSymbols: string[];
  approvalsConfirmed: boolean;
}

interface LiquidityButtonState {
  disabled: boolean;
  label: string;
}

interface UseLiquidityActionHandlersInput {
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
  v3PoolNeedsInitialization: boolean;
  wallet?: WalletState;
}

function liquidityTxTitle(action: LiquiditySubmittingAction): string {
  if (action === 'add') return t('Add Liquidity');
  if (action === 'remove') return t('Remove Liquidity');
  if (action === 'collect') return t('Collect Yield');
  return t('Clean Position');
}

function liquidityTxHistoryType(action: LiquiditySubmittingAction): TxHistoryType {
  if (action === 'add') return 'add-liquidity';
  if (action === 'remove') return 'remove-liquidity';
  if (action === 'collect') return 'collect-yield';
  return 'burn-position';
}

export function useLiquidityActionHandlers(input: UseLiquidityActionHandlersInput) {
  const [submittingLiquidityAction, setSubmittingLiquidityAction] = useState<LiquiditySubmittingAction>();

  const currentGasSubmitOptions = (): SubmitLiquidityTxOptions => {
    if (input.selectedGasSpeed === 'default') {
      return { refreshGasPriceWei: input.refreshDefaultGasPrice };
    }
    return {
      gasOverrides: input.gasPriceWei ? { gasPrice: input.gasPriceWei } : {},
    };
  };

  const rejectBlockedGasPrice = (): boolean => {
    if (!input.gasPriceBlocked) return false;
    input.setActionError(t('The configured gas price is below the current network requirement.'));
    return true;
  };

  const refreshLiquidityView = async () => {
    // 链上操作成功后重新读取当前页面数据，避免继续展示过期余额、仓位或收益。
    await Promise.allSettled([
      Promise.resolve(input.reloadPool()),
      Promise.resolve(input.reloadPosition()),
      Promise.resolve(input.reloadBalances()),
    ]);
  };

  const runTrackedLiquiditySubmit = async (
    action: LiquiditySubmittingAction,
    task: LiquiditySubmitTask,
  ) => {
    setSubmittingLiquidityAction(action);
    try {
      const result = await input.runLiquiditySubmit(task);
      if (result?.hash) {
        const title = liquidityTxTitle(action);
        notifyTxSubmitted({
          chainId: input.chainId,
          title,
          txHash: result.hash as `0x${string}`,
        });
        if (input.wallet) {
          input.onChainActionRecorded?.({
            id: `${Date.now()}-${result.hash}`,
            chainId: input.chainId,
            wallet: input.wallet.account,
            type: liquidityTxHistoryType(action),
            status: 'submitted',
            title,
            txHash: result.hash as `0x${string}`,
            createdAt: Date.now(),
          });
        }
      }
      return result;
    } finally {
      setSubmittingLiquidityAction(undefined);
    }
  };

  const buildAddLiquidityApprovals = (): LiquidityApprovalRequest[] => {
    if (!input.tokenA || !input.tokenB) return [];
    const approvalSpender = input.canBuildV3Action ? input.selectedConfig?.positionManager : input.selectedConfig?.router;
    if (!approvalSpender) return [];
    const approvals: LiquidityApprovalRequest[] = [];
    if (!isNativeToken(input.tokenA)) {
      const amount = BigInt(decimalToUnits(input.amountA, input.tokenA.decimals));
      approvals.push({ token: input.tokenA.address, spender: approvalSpender, amount });
    }
    if (!isNativeToken(input.tokenB)) {
      const amount = BigInt(decimalToUnits(input.amountB, input.tokenB.decimals));
      approvals.push({ token: input.tokenB.address, spender: approvalSpender, amount });
    }
    return approvals;
  };

  const submitAddLiquidity = async () => {
    if (rejectBlockedGasPrice()) return;
    const tokenA = input.tokenA;
    const tokenB = input.tokenB;
    const dexType = input.dexType;
    if (!input.wallet || !tokenA || !tokenB || !dexType || !input.amountA || !input.amountB) {
      input.setActionError(t('Fill in all required fields first.'));
      return;
    }
    if (input.hasInsufficientLiquidityBalance) {
      input.setActionError(t('Insufficient balance'));
      return;
    }
    if (input.v3AddMode === 'increase' && input.canBuildV3Action && !input.selectedPositionId) {
      input.setActionError(t('No existing V3 position is available for this wallet.'));
      return;
    }
    const wallet = input.wallet;
    if (input.pendingAddLiquidityApproval) {
      await runTrackedLiquiditySubmit('add', async ({ setStatus, labels }) => {
        const submitOptions = currentGasSubmitOptions();
        const { submitLiquidityApprovalTxs, submitLiquidityTx } = await import('../liquidity-transactions');
        if (!input.pendingAddLiquidityApproval?.approvalsConfirmed) {
          setStatus(labels.approvingTokens);
          await submitLiquidityApprovalTxs(wallet, input.pendingAddLiquidityApproval!.approvalTxs, submitOptions);
          input.setPendingAddLiquidityApproval({
            ...input.pendingAddLiquidityApproval!,
            approvalsConfirmed: true,
          });
          return { status: '' };
        }
        setStatus(labels.submitting);
        const txHash = await submitLiquidityTx(wallet, input.pendingAddLiquidityApproval.tx, submitOptions);
        input.setPendingAddLiquidityApproval(undefined);
        await refreshLiquidityView();
        return { hash: txHash };
      });
      return;
    }
    await runTrackedLiquiditySubmit('add', async ({ setError, labels }) => {
      const submitOptions = currentGasSubmitOptions();
      const adapter = await loadLiquidityAdapter(dexType, input.chainId);
      const tickLower = input.canBuildClRangeAction && input.v3AddMode !== 'increase' ? parseTick(input.tickLowerInput) : undefined;
      const tickUpper = input.canBuildClRangeAction && input.v3AddMode !== 'increase' ? parseTick(input.tickUpperInput) : undefined;
      let initialSqrtPriceX96: string | undefined;
      if (input.v3AddMode !== 'increase' && input.v3PoolNeedsInitialization) {
        if (!input.initialPriceTokens || !input.initialPriceInput.trim()) {
          setError(t('Enter the starting price first.'));
          return { status: '' };
        }
        initialSqrtPriceX96 = encodeInitialSqrtPriceX96(
          input.initialPriceInput,
          input.initialPriceTokens.token0,
          input.initialPriceTokens.token1,
        ).toString();
      }
      const {
        resolveLiquidityApprovalTxs,
        resolveLiquidityGasOverrides,
        submitLiquidityTx,
      } = await import('../liquidity-transactions');
      const tx = input.v3AddMode === 'increase' && input.canBuildV3Action
        ? await adapter.buildIncreaseLiquidityTx?.({
            chainId: input.chainId,
            dexType,
            tokenA,
            tokenB,
            fee: input.selectedFeeTier?.fee,
            account: wallet.account,
            positionId: input.selectedPositionId,
            amountA: input.amountA,
            amountB: input.amountB,
            slippageBps: input.slippageBps,
          })
        : await adapter.buildAddLiquidityTx({
            chainId: input.chainId,
            dexType,
            tokenA,
            tokenB,
            fee: input.selectedFeeTier?.fee,
            tickLower,
            tickUpper,
            account: wallet.account,
            amountA: input.amountA,
            amountB: input.amountB,
            slippageBps: input.slippageBps,
            initialSqrtPriceX96,
          });
      if (!tx) throw new Error(t('Liquidity management for this DEX is not connected yet.'));
      const approvals = buildAddLiquidityApprovals();
      const approvalTxs = await resolveLiquidityApprovalTxs(wallet, approvals);
      if (approvalTxs.length) {
        const { submitAtomicBatchIfAvailable } = await import('../../../domains/wallet/tx-batch');
        const batchGasOverrides = input.batchGasSavingEnabled
          ? await resolveLiquidityGasOverrides(submitOptions)
          : submitOptions.gasOverrides;
        const batchResult = await submitAtomicBatchIfAvailable(wallet, [...approvalTxs, tx], {
          allowBatch: input.batchGasSavingEnabled,
          // 默认档在批量钱包请求前也即时刷新；固定档仍严格使用用户选择值。
          gasOverrides: batchGasOverrides,
        });
        if (batchResult.submitted) {
          await refreshLiquidityView();
          return { hash: batchResult.txHash, status: labels.submitted };
        }
        input.setPendingAddLiquidityApproval({
          tx,
          approvalTxs,
          approvalSymbols: uniqueApprovalSymbols(approvals, tokenA, tokenB),
          approvalsConfirmed: false,
        });
        return { status: '' };
      }
      const txHash = await submitLiquidityTx(wallet, tx, submitOptions);
      await refreshLiquidityView();
      return { hash: txHash };
    });
  };

  const submitRemoveLiquidity = async () => {
    if (rejectBlockedGasPrice()) return;
    if (input.removeLiquidityButtonState.disabled) {
      input.setActionError(input.removeLiquidityButtonState.label);
      return;
    }
    const tokenA = input.tokenA;
    const tokenB = input.tokenB;
    const dexType = input.dexType;
    if (!input.wallet || !tokenA || !tokenB || !dexType) {
      input.setActionError(t('Fill in all required fields first.'));
      return;
    }
    if (input.canBuildV3Action && !input.selectedPositionId) {
      input.setActionError(t('This wallet has no manageable V3 position.'));
      return;
    }
    const wallet = input.wallet;
    await runTrackedLiquiditySubmit('remove', async ({ setStatus, setHash, labels }) => {
      const submitOptions = currentGasSubmitOptions();
      const percentBps = toPercentBps(input.removePercent);
      const adapter = await loadLiquidityAdapter(dexType, input.chainId);
      const tx = await adapter.buildRemoveLiquidityTx({
        chainId: input.chainId,
        dexType,
        tokenA,
        tokenB,
        fee: input.selectedFeeTier?.fee,
        account: wallet.account,
        positionId: input.selectedPositionId || undefined,
        percentBps,
        slippageBps: input.slippageBps,
      });
      const { submitLiquidityTx, submitLiquidityTxWithApprovals, submitLiquidityTxWithApprovalsAndWait } = await import('../liquidity-transactions');
      const lpBalance = BigInt(input.positionResult?.lpBalance ?? '0');
      const approvals = input.selectedConfig?.router && input.poolResult?.poolAddress
        ? [{ token: input.poolResult.poolAddress, spender: input.selectedConfig.router, amount: percentOf(lpBalance, percentBps) }]
        : [];
      const shouldAutoBurnEmptyPosition = percentBps === 10_000 && Boolean(input.selectedPositionId) && input.canBuildV3Action;
      const result = shouldAutoBurnEmptyPosition
        ? await submitLiquidityTxWithApprovalsAndWait(wallet, tx, approvals, submitOptions)
        : await submitLiquidityTxWithApprovals(wallet, tx, approvals, submitOptions);
      let finalHash = result.txHash;
      setHash(finalHash);
      if (shouldAutoBurnEmptyPosition) {
        try {
          const burnTx = await adapter.buildBurnPositionTx?.({
            chainId: input.chainId,
            dexType,
            tokenA,
            tokenB,
            fee: input.selectedFeeTier?.fee,
            account: wallet.account,
            positionId: input.selectedPositionId,
          });
          if (burnTx) {
            setStatus(labels.burningEmptyPosition);
            const burnHash = await submitLiquidityTx(wallet, burnTx, submitOptions);
            finalHash = burnHash;
            setHash(finalHash);
          }
        } catch {
          // 撤出 100% 已经成功时，空仓位清理只是附加动作，失败不覆盖主流程结果。
        }
      }
      await refreshLiquidityView();
      return { hash: finalHash, status: labels.submitted };
    });
  };

  const submitCollectFees = async () => {
    if (rejectBlockedGasPrice()) return;
    const tokenA = input.tokenA;
    const tokenB = input.tokenB;
    const dexType = input.dexType;
    if (!input.wallet || !tokenA || !tokenB || !dexType || !input.selectedPositionId) {
      input.setActionError(t('This wallet has no manageable V3 position.'));
      return;
    }
    if (input.canBuildV3Action && !input.hasV3ClaimableYield) {
      return;
    }
    const wallet = input.wallet;
    await runTrackedLiquiditySubmit('collect', async () => {
      const submitOptions = currentGasSubmitOptions();
      const adapter = await loadLiquidityAdapter(dexType, input.chainId);
      const tx = await adapter.buildCollectFeesTx?.({
        chainId: input.chainId,
        dexType,
        tokenA,
        tokenB,
        fee: input.selectedFeeTier?.fee,
        account: wallet.account,
        positionId: input.selectedPositionId,
      });
      if (!tx) throw new Error(t('Liquidity management for this DEX is not connected yet.'));
      const { submitLiquidityTx } = await import('../liquidity-transactions');
      const result = await submitLiquidityTx(wallet, tx, submitOptions);
      await refreshLiquidityView();
      return { hash: result };
    });
  };

  return {
    addLiquiditySubmitting: input.liquiditySubmitting && submittingLiquidityAction === 'add',
    collectFeesSubmitting: input.liquiditySubmitting && submittingLiquidityAction === 'collect',
    removeLiquiditySubmitting: input.liquiditySubmitting && submittingLiquidityAction === 'remove',
    submitAddLiquidity,
    submitCollectFees,
    submitRemoveLiquidity,
  };
}
