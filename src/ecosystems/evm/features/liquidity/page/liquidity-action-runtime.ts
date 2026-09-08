import type { TxHistoryType } from '../../../domains/history/trade-history';
import {
  notifyTxFailed,
  notifyTxSubmitted,
  notifyTxSuccess,
} from '../../../domains/tx/tx-notifications';
import { decimalToUnits } from '../../../../../shared/amount';
import { t } from '../../../../../shared/i18n';
import { loadLiquidityAdapter } from '../adapters/liquidity-adapter-registry';
import type {
  LiquidityApprovalRequest,
  SubmitLiquidityTxOptions,
} from '../liquidity-transactions';
import {
  isNativeToken,
  percentOf,
  toPercentBps,
  uniqueApprovalSymbols,
} from '../liquidity-page-helpers';
import type { LiquiditySubmitTask } from '../use-liquidity-submit';
import type {
  LiquiditySubmittingAction,
  UseLiquidityActionHandlersInput,
} from './use-liquidity-action-handlers';
import { resolveV3Range } from '../math/v3-range';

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

export async function submitLiquidityAction(
  action: Exclude<LiquiditySubmittingAction, 'burn'>,
  input: UseLiquidityActionHandlersInput,
): Promise<void> {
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
  ) => input.runLiquiditySubmit(async (controls) => {
    const result = await task(controls);
    if (!result?.hash) return result;

    const hash = result.hash as `0x${string}`;
    const title = liquidityTxTitle(action);
    const notification = notifyTxSubmitted({
      chainId: input.chainId,
      title,
      txHash: hash,
    });
    if (input.wallet) {
      input.onChainActionRecorded?.({
        id: `${Date.now()}-${hash}`,
        chainId: input.chainId,
        wallet: input.wallet.account,
        type: liquidityTxHistoryType(action),
        status: 'submitted',
        title,
        txHash: hash,
        createdAt: Date.now(),
      });
    }

    if (action === 'add') {
      controls.setStatus(controls.labels.submitted);
      const { waitForLiquidityTxReceipt } = await import('../liquidity-transactions');
      const receipt = await waitForLiquidityTxReceipt(input.chainId, hash);
      if (receipt.status !== 'success') {
        notifyTxFailed(notification.id);
        throw new Error(t('Transaction failed'));
      }
      notifyTxSuccess(notification.id);
      input.onAddLiquidityConfirmed();
      await refreshLiquidityView();
    }

    return result;
  });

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
    const assertValidCurrentRange = () => {
      input.assertCurrentAddInput?.();
      if (!input.canBuildClRangeAction || input.v3AddMode === 'increase') return undefined;
      const range = input.v3RangeInput && resolveV3Range(input.v3RangeInput);
      if (!range) throw new Error(t('Enter a valid price range.'));
      return range;
    };
    const addGasSubmitOptions = (): SubmitLiquidityTxOptions => ({
      ...currentGasSubmitOptions(), assertBeforeWalletRequest: assertValidCurrentRange,
    });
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
    const buildCurrentAddLiquidityTx = async () => {
      assertValidCurrentRange();
      const adapter = await loadLiquidityAdapter(dexType, input.chainId);
      const range = assertValidCurrentRange();
      const tickLower = range?.tickLower;
      const tickUpper = range?.tickUpper;
      let initialSqrtPriceX96: string | undefined;
      if (input.v3AddMode !== 'increase' && input.v3PoolNeedsInitialization) {
        if (!input.initialPriceTokens || !input.initialPriceInput.trim()) {
          throw new Error(t('Enter the starting price first.'));
        }
        const { encodeInitialSqrtPriceX96 } = await import('../math/v3-price');
        initialSqrtPriceX96 = encodeInitialSqrtPriceX96(
          input.initialPriceInput,
          input.initialPriceTokens.token0,
          input.initialPriceTokens.token1,
        ).toString();
      }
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
      assertValidCurrentRange();
      return tx;
    };
    const resolveCurrentAddReadiness = async () => {
      const approvals = buildAddLiquidityApprovals();
      const {
        resolveLiquidityApprovalTxs,
        resolveLiquidityBalanceShortfalls,
      } = await import('../liquidity-transactions');
      const [approvalTxs, balanceShortfalls] = await Promise.all([
        resolveLiquidityApprovalTxs(wallet, approvals, input.approvalMode),
        resolveLiquidityBalanceShortfalls(wallet, approvals),
      ]);
      return { approvals, approvalTxs, balanceShortfalls };
    };
    if (input.pendingAddLiquidityApproval) {
      await runTrackedLiquiditySubmit('add', async ({ setError, setStatus, labels }) => {
        assertValidCurrentRange();
        const submitOptions = addGasSubmitOptions();
        const {
          submitLiquidityApprovalTxs,
          submitLiquidityTx,
        } = await import('../liquidity-transactions');
        const readiness = await resolveCurrentAddReadiness();
        assertValidCurrentRange();
        if (readiness.balanceShortfalls.length) {
          setError(t('Insufficient balance'));
          void Promise.resolve(input.reloadBalances()).catch(() => undefined);
          return { status: '' };
        }
        if (!input.pendingAddLiquidityApproval?.approvalsConfirmed) {
          if (!readiness.approvalTxs.length) {
            input.setPendingAddLiquidityApproval({
              ...input.pendingAddLiquidityApproval!,
              approvalTxs: [],
              approvalsConfirmed: true,
            });
            return { status: '' };
          }
          setStatus(labels.approvingTokens);
          await submitLiquidityApprovalTxs(wallet, readiness.approvalTxs, submitOptions);
          assertValidCurrentRange();
          const remainingReadiness = await resolveCurrentAddReadiness();
          assertValidCurrentRange();
          if (remainingReadiness.balanceShortfalls.length) {
            setError(t('Insufficient balance'));
            void Promise.resolve(input.reloadBalances()).catch(() => undefined);
            return { status: '' };
          }
          input.setPendingAddLiquidityApproval({
            ...input.pendingAddLiquidityApproval!,
            approvalTxs: remainingReadiness.approvalTxs,
            approvalsConfirmed: remainingReadiness.approvalTxs.length === 0,
          });
          return { status: '' };
        }
        // 授权确认和最终提交之间，余额、allowance、滑点与交易 deadline 都可能变化。
        // 最终 Router 调用必须消费当前事实，并重新构造 calldata，不能复用授权前的交易快照。
        if (readiness.approvalTxs.length) {
          input.setPendingAddLiquidityApproval({
            ...input.pendingAddLiquidityApproval,
            approvalTxs: readiness.approvalTxs,
            approvalsConfirmed: false,
          });
          return { status: '' };
        }
        setStatus(labels.submitting);
        const txHash = await submitLiquidityTx(wallet, await buildCurrentAddLiquidityTx(), submitOptions);
        input.setPendingAddLiquidityApproval(undefined);
        return { hash: txHash };
      });
      return;
    }
    await runTrackedLiquiditySubmit('add', async ({ setError, labels }) => {
      const submitOptions = addGasSubmitOptions();
      const {
        resolveLiquidityGasOverrides,
        submitLiquidityTx,
      } = await import('../liquidity-transactions');
      const tx = await buildCurrentAddLiquidityTx();
      const readiness = await resolveCurrentAddReadiness();
      assertValidCurrentRange();
      if (readiness.balanceShortfalls.length) {
        setError(t('Insufficient balance'));
        void Promise.resolve(input.reloadBalances()).catch(() => undefined);
        return { status: '' };
      }
      if (readiness.approvalTxs.length) {
        const { submitAtomicBatchIfAvailable } = await import('../../../domains/wallet/tx-batch');
        const batchSupported = input.batchGasSavingEnabled
          && await (await import('../../../domains/wallet/wallet-capabilities-cache')).loadAtomicBatchSupport(wallet);
        const batchGasOverrides = input.batchGasSavingEnabled
          ? await resolveLiquidityGasOverrides(submitOptions)
          : submitOptions.gasOverrides;
        assertValidCurrentRange();
        const batchResult = await submitAtomicBatchIfAvailable(wallet, [...readiness.approvalTxs, tx], {
          allowBatch: batchSupported,
          skipSupportCheck: batchSupported,
          // 默认档在批量钱包请求前也即时刷新；固定档仍严格使用用户选择值。
          gasOverrides: batchGasOverrides,
        });
        if (batchResult.submitted) {
          return { hash: batchResult.txHash, status: labels.submitted };
        }
        assertValidCurrentRange();
        input.setPendingAddLiquidityApproval({
          approvalTxs: readiness.approvalTxs,
          approvalSymbols: uniqueApprovalSymbols(readiness.approvals, tokenA, tokenB),
          approvalsConfirmed: false,
        });
        return { status: '' };
      }
      const txHash = await submitLiquidityTx(wallet, tx, submitOptions);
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
      let currentLpBalance = 0n;
      let currentPairAddress: `0x${string}` | undefined;
      if (!input.canBuildV3Action) {
        // V2 撤池前重新读取 LP 余额，并让授权额度与 Router calldata 共同使用这一份快照。
        const currentPosition = await adapter.getUserPosition({
          chainId: input.chainId,
          dexType,
          tokenA,
          tokenB,
          fee: input.selectedFeeTier?.fee,
          account: wallet.account,
        });
        currentLpBalance = BigInt(currentPosition.lpBalance ?? '0');
        currentPairAddress = currentPosition.pairAddress;
        if (!currentPosition.hasPosition || currentLpBalance <= 0n || !currentPairAddress) {
          throw new Error(t('This wallet has no position in the selected pair.'));
        }
      }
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
        liquidityRaw: input.canBuildV3Action ? undefined : currentLpBalance.toString(),
      });
      const { submitLiquidityTx, submitLiquidityTxWithApprovals, submitLiquidityTxWithApprovalsAndWait } = await import('../liquidity-transactions');
      const approvals = input.selectedConfig?.router && currentPairAddress
        ? [{ token: currentPairAddress, spender: input.selectedConfig.router, amount: percentOf(currentLpBalance, percentBps) }]
        : [];
      const shouldAutoBurnEmptyPosition = percentBps === 10_000 && Boolean(input.selectedPositionId) && input.canBuildV3Action;
      const result = shouldAutoBurnEmptyPosition
        ? await submitLiquidityTxWithApprovalsAndWait(wallet, tx, approvals, input.approvalMode, submitOptions)
        : await submitLiquidityTxWithApprovals(wallet, tx, approvals, input.approvalMode, submitOptions);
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

  if (action === 'add') {
    await submitAddLiquidity();
    return;
  }
  if (action === 'remove') {
    await submitRemoveLiquidity();
    return;
  }
  await submitCollectFees();
}
