import { t } from '../../../../../shared/i18n';
import type { TradeRecord } from '../../../domains/history/trade-history';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Address, FinalQuote, PreviewQuote } from '../../../domains/routefi/types';
import { notifyTx, notifyTxSubmitted } from '../../../domains/tx/tx-notifications';
import {
  buildSwapTradeContextKey,
  markSwapAllowanceSnapshotStale,
  refreshSwapAllowanceFromApproveTx,
} from '../../../domains/wallet/swap-allowance-snapshot';
import {
  findPendingSwapApprovalStep,
  removePendingSwapApprovalSubmission,
  savePendingSwapApprovalSubmission,
} from '../../../domains/wallet/swap-approval-submissions';
import type { GasSpeedOverrides } from '../../../domains/wallet/gas-overrides';
import { loadAtomicBatchSupport } from '../../../domains/wallet/wallet-capabilities-cache';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { isBscInternalAggregatorRawQuote } from '../../../domains/quotes/internal/aggregator/bsc-internal-aggregator-types';
import { buildSwapAsyncContext, sameSwapAsyncContext } from './swap-async-context';
import { refreshPostApprovalAllowance } from './swap-post-approval-allowance';
import type { UseSwapSubmitInput } from './swap-submit-runtime';

interface SubmittedTradeSnapshot {
  preview?: PreviewQuote;
  quoteResult?: QuoteResult;
  payAmount: string;
  receiveAmount: string;
}

interface SubmittedAllowanceTarget {
  token: Address;
  spender: Address;
}

interface StandardSubmitDependencies {
  input: UseSwapSubmitInput;
  activeWallet: WalletState;
  currentGasOverrides: () => GasSpeedOverrides;
  loadFinalQuoteRuntime: () => Promise<typeof import('./swap-final-quote-runtime')>;
  recordSubmittedTrade: (
    swapHash: `0x${string}`,
    snapshot?: SubmittedTradeSnapshot,
    allowanceSpender?: Address,
  ) => void;
  markSwapSubmittedSuccess: (
    activeWallet: WalletState,
    swapHash?: `0x${string}`,
    notificationId?: string,
    onReceiptStatus?: (status: 'success' | 'failed') => void,
    allowanceTarget?: SubmittedAllowanceTarget,
  ) => void;
}

function markApprovalStale(
  chainId: number,
  account: Address,
  finalQuote: FinalQuote,
): void {
  if (!finalQuote.approval) return;
  markSwapAllowanceSnapshotStale({
    chainId,
    account,
    token: finalQuote.approval.token,
    spender: finalQuote.approval.spender,
  });
}

function sameAddress(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

/**
 * 独立授权只消费 readiness 已产出的 token/spender/required amount 决策，不需要为了
 * approve 再发现一次可能变化的 Swap Route。这里仍完整绑定当前 quote、输入和账户，
 * 避免把旧授权计划带到新的交易上下文。
 */
export function canSubmitExistingBscInternalAggregatorApproval(input: UseSwapSubmitInput): boolean {
  const quote = input.quoteResult;
  const raw = quote?.raw;
  const finalQuote = input.finalQuote;
  const approval = finalQuote?.approval;
  if (
    (input.submitIntent ?? 'swap') === 'swap'
    || input.status !== 'approveReady'
    || !input.isPreviewFresh
    || !quote
    || !isBscInternalAggregatorRawQuote(raw)
    || !finalQuote?.needApprove
    || !approval
    || !input.tokenIn
    || !input.tokenOut
    || quote.requestKey !== input.currentQuoteKey
    || input.executablePreviewKey !== input.currentQuoteKey
    || approval.mode !== input.approvalMode
    || approval.requiredAmount !== raw.params.amountIn
    || !sameAddress(approval.token, input.tokenIn.address)
    || !sameAddress(approval.token, raw.selectedInputToken)
    || !sameAddress(approval.spender, raw.approvalSpender)
  ) return false;
  return sameSwapAsyncContext(
    buildSwapAsyncContext({
      quoteKey: input.currentQuoteKey,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      account: input.wallet?.account,
    }),
    input.latestSwapAsyncContextRef.current,
  );
}

export async function runExistingStandardSubmit(
  dependencies: StandardSubmitDependencies,
): Promise<boolean> {
  const {
    input,
    activeWallet,
    currentGasOverrides,
    loadFinalQuoteRuntime,
    recordSubmittedTrade,
  } = dependencies;
  const submitIntent = input.submitIntent ?? 'swap';

  let currentFinalQuote = input.finalQuote;
  if (
    !canSubmitExistingBscInternalAggregatorApproval(input) &&
    (input.status === 'approveReady' || input.status === 'readyToSwap')
    && input.quoteResult
    && input.tokenIn
    && input.tokenOut
  ) {
    const { buildFinalQuoteForSource } = await loadFinalQuoteRuntime();
    currentFinalQuote = await buildFinalQuoteForSource({
      chainId: input.chainId,
      quote: input.quoteResult,
      inputToken: input.tokenIn,
      outputToken: input.tokenOut,
      account: activeWallet.account,
      baseSlippageBps: input.slippageBps,
      approvalMode: input.approvalMode,
      allowanceMode: 'cache-only',
    });
    input.setFinalQuote(currentFinalQuote);
    if (input.status === 'approveReady' && !currentFinalQuote.needApprove) {
      input.setStatus('readyToSwap');
      return true;
    }
    if (input.status === 'readyToSwap' && currentFinalQuote.needApprove) {
      input.setStatus('approveReady');
      return true;
    }
  }

  if (currentFinalQuote?.needApprove && submitIntent !== 'swap') {
    const steps = currentFinalQuote.approval?.decision.plan.steps ?? [];
    const stepIndex = steps.findIndex((step) => (
      submitIntent === 'resetApproval' ? step.kind === 'reset' : step.kind === 'approve'
    ));
    if (stepIndex < 0 || (submitIntent === 'approve' && steps[0]?.kind === 'reset')) {
      input.setStatus('approveReady');
      return true;
    }
    const approvalTxs = currentFinalQuote.approveTxs?.length
      ? currentFinalQuote.approveTxs
      : currentFinalQuote.approveTx ? [currentFinalQuote.approveTx] : [];
    const selectedApprovalTx = approvalTxs[stepIndex];
    if (!selectedApprovalTx) {
      input.setStatus('approveReady');
      return true;
    }
    const approveContext = buildSwapAsyncContext({
      quoteKey: input.currentQuoteKey,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      account: activeWallet.account,
    });
    input.setStatus('approving');
    const decision = currentFinalQuote.approval?.decision;
    const stepKind = steps[stepIndex]?.kind ?? 'approve';
    const existingPending = decision
      ? findPendingSwapApprovalStep(
          input.chainId,
          activeWallet.account,
          decision.allowanceContextKey,
          stepKind,
        )
      : undefined;
    const { submitApproveTx, waitForSubmittedTxReceipt } = await import('../../../domains/wallet/transactions');
    const settlePostApprovalState = async (approveTx: FinalQuote['approveTx']) => {
      await refreshPostApprovalAllowance({ wallet: activeWallet, approveTx });
      if (!sameSwapAsyncContext(approveContext, input.latestSwapAsyncContextRef.current)) return;

      if (isBscInternalAggregatorRawQuote(input.quoteResult?.raw)) {
        // 聚合报价有效期短于一次钱包确认/上链等待的常见耗时。授权 receipt 后不能用
        // 已过期 raw quote 重建 FinalQuote，否则会把正常授权结果误报为 identity changed。
        // allowance 已强制回读；释放提交会话后按相同输入获取新的可执行 Route。
        input.setFinalQuote(undefined);
        input.setExecutablePreviewKey('');
        input.setStatus('previewLoading');
        input.requestExecutableQuoteRefresh(input.currentQuoteKey);
        return;
      }

      const { approveTx: _approvedTx, approveTxs: _approvedTxs, ...approvedFinalQuote } = currentFinalQuote;
      let nextFinalQuote: FinalQuote = { ...approvedFinalQuote, needApprove: false };
      if (input.quoteResult && input.tokenIn && input.tokenOut) {
        const { buildFinalQuoteForSource } = await loadFinalQuoteRuntime();
        nextFinalQuote = await buildFinalQuoteForSource({
          chainId: input.chainId,
          quote: input.quoteResult,
          inputToken: input.tokenIn,
          outputToken: input.tokenOut,
          account: activeWallet.account,
          baseSlippageBps: input.slippageBps,
          approvalMode: input.approvalMode,
          allowanceMode: 'cache-only',
        });
      }
      if (!sameSwapAsyncContext(approveContext, input.latestSwapAsyncContextRef.current)) return;
      // Standard/内盘已经拿到 receipt 并强制复查 allowance，无需清空同一份可执行报价
      // 再等待一次异步 quote scheduler；直接用最新 allowance revision 重建按钮决策。
      input.setFinalQuote(nextFinalQuote);
      input.setStatus(nextFinalQuote.needApprove ? 'approveReady' : 'readyToSwap');
    };
    if (existingPending) {
      input.setStatus('approvalPending');
      const receipt = await waitForSubmittedTxReceipt(activeWallet, existingPending.txHash);
      if (receipt.status === 'reverted') {
        await refreshSwapAllowanceFromApproveTx({
          chainId: input.chainId,
          account: activeWallet.account,
          approveTx: existingPending.tx,
        }).catch(() => undefined);
        removePendingSwapApprovalSubmission(input.chainId, activeWallet.account, existingPending.txHash);
        throw new Error('SWAP_APPROVE_REVERTED');
      }
      removePendingSwapApprovalSubmission(input.chainId, activeWallet.account, existingPending.txHash);
      await settlePostApprovalState(existingPending.tx);
      return true;
    }
    let submittedApprovalHash: `0x${string}` | undefined;
    let approveHash: `0x${string}` | undefined;
    try {
      approveHash = await submitApproveTx(
        activeWallet,
        {
          ...currentFinalQuote,
          approveTx: selectedApprovalTx,
          approveTxs: [selectedApprovalTx],
        },
        async (hash) => {
          submittedApprovalHash = hash;
          markApprovalStale(input.chainId, activeWallet.account, currentFinalQuote);
          input.setStatus('approvalPending');
          if (currentFinalQuote.approval && input.tokenOut) {
            const approvalDecision = currentFinalQuote.approval.decision;
            savePendingSwapApprovalSubmission({
              schemaVersion: 1,
              stepKind,
              chainId: input.chainId,
              account: activeWallet.account,
              token: currentFinalQuote.approval.token,
              spender: currentFinalQuote.approval.spender,
              tokenSymbol: input.tokenIn?.symbol,
              approvalMode: currentFinalQuote.approval.mode,
              requiredAmount: currentFinalQuote.approval.requiredAmount.toString(),
              targetAmount: steps[stepIndex]?.amount.toString()
                ?? currentFinalQuote.approval.decision.plan.targetAmount.toString(),
              txHash: hash,
              tx: selectedApprovalTx,
              allowanceContextKey: approvalDecision.allowanceContextKey,
              approvalDecisionKey: approvalDecision.approvalDecisionKey,
              tradeContextKey: buildSwapTradeContextKey({
                approvalDecisionKey: approvalDecision.approvalDecisionKey,
                tokenOut: input.tokenOut.address,
                quoteSide: input.editedSide,
                recipient: activeWallet.account,
                slippageBps: input.slippageBps,
                executableKey: input.currentQuoteKey,
              }),
              createdAt: Date.now(),
            });
          }
          const receipt = await waitForSubmittedTxReceipt(activeWallet, hash);
          if (receipt.status === 'reverted') {
            await refreshSwapAllowanceFromApproveTx({
              chainId: input.chainId,
              account: activeWallet.account,
              approveTx: selectedApprovalTx,
            }).catch(() => undefined);
            throw new Error('SWAP_APPROVE_REVERTED');
          }
        },
        { gasOverrides: currentGasOverrides() },
      );
    } catch (error) {
      if (submittedApprovalHash && error instanceof Error && error.message === 'SWAP_APPROVE_REVERTED') {
        removePendingSwapApprovalSubmission(input.chainId, activeWallet.account, submittedApprovalHash);
      }
      throw error;
    }
    if (approveHash) {
      const title = stepKind === 'reset'
        ? t('Reset Approval Transaction')
        : t('Approval Transaction');
      notifyTx({
        chainId: input.chainId,
        title,
        txHash: approveHash,
        status: 'success',
      });
      input.onTradeRecorded?.({
        id: `${Date.now()}-${approveHash}`,
        chainId: input.chainId,
        wallet: activeWallet.account,
        type: 'approve',
        status: 'success',
        title,
        txHash: approveHash,
        createdAt: Date.now(),
      });
      removePendingSwapApprovalSubmission(input.chainId, activeWallet.account, approveHash);
    }
    await settlePostApprovalState(selectedApprovalTx);
    return true;
  }

  if (submitIntent !== 'swap' && currentFinalQuote && !currentFinalQuote.needApprove) {
    input.setStatus('readyToSwap');
    return true;
  }

  if (submitIntent === 'swap' && currentFinalQuote && !currentFinalQuote.needApprove) {
    const { submitSwapTx } = await import('../../../domains/wallet/transactions');
    const swapHash = await submitSwapTx(
      activeWallet,
      currentFinalQuote,
      {
        gasOverrides: currentGasOverrides(),
        onWalletRequest: () => input.setStatus('swapSubmitting'),
      },
    );
    recordSubmittedTrade(swapHash, undefined, currentFinalQuote.approval?.spender);
    return true;
  }

  return false;
}

export async function runQuotedStandardSubmit(
  dependencies: StandardSubmitDependencies & {
    refreshed: { preview: PreviewQuote; quoteResult: QuoteResult };
  },
): Promise<void> {
  const {
    input,
    activeWallet,
    currentGasOverrides,
    loadFinalQuoteRuntime,
    recordSubmittedTrade,
    markSwapSubmittedSuccess,
    refreshed,
  } = dependencies;

  if (!input.tokenIn || !input.tokenOut) throw new Error(t('Select trade tokens first.'));
  const { buildFinalQuoteForSource } = await loadFinalQuoteRuntime();
  const nextFinal = await buildFinalQuoteForSource({
    chainId: input.chainId,
    quote: refreshed.quoteResult,
    inputToken: input.tokenIn,
    outputToken: input.tokenOut,
    account: activeWallet.account,
    baseSlippageBps: input.slippageBps,
    approvalMode: input.approvalMode,
    allowanceMode: 'cache-only',
  });
  if (!nextFinal) throw new Error(t('Quote preview is unavailable. Please try again.'));
  const resolvedFinalQuote = nextFinal;
  const submitIntent = input.submitIntent ?? 'swap';
  const submissionSnapshot: SubmittedTradeSnapshot = {
    preview: refreshed.preview,
    quoteResult: refreshed.quoteResult,
    payAmount: input.payAmount,
    receiveAmount: input.receiveAmount,
  };
  input.setFinalQuote(resolvedFinalQuote);

  if (resolvedFinalQuote.needApprove) {
    if (
      submitIntent === 'swap'
      && input.batchGasSavingEnabled
      && !resolvedFinalQuote.swapTx.estimateGasFallback
    ) {
      const batchSupported = await loadAtomicBatchSupport(activeWallet);
      if (batchSupported) {
        input.setStatus('batchSubmitting');
        const { submitBatchedFinalQuote } = await import('../../../domains/wallet/transactions');
        const result = await submitBatchedFinalQuote(
          activeWallet,
          resolvedFinalQuote,
          { gasOverrides: currentGasOverrides() },
        );
        markApprovalStale(input.chainId, activeWallet.account, resolvedFinalQuote);
        if (result.swapHash) {
          recordSubmittedTrade(result.swapHash, submissionSnapshot, resolvedFinalQuote.approval?.spender);
        } else {
          const title = t('Batch Transaction');
          notifyTxSubmitted({ chainId: input.chainId, title, description: result.batchId });
          const record: TradeRecord = {
            id: `${Date.now()}-${result.batchId}`,
            chainId: input.chainId,
            wallet: activeWallet.account,
            type: 'batch',
            status: 'submitted',
            title,
            description: result.batchId,
            createdAt: Date.now(),
          };
          input.onTradeRecorded?.(record);
          markSwapSubmittedSuccess(
            activeWallet,
            result.swapHash,
            undefined,
            undefined,
            input.tokenIn && resolvedFinalQuote.approval
              ? { token: input.tokenIn.address, spender: resolvedFinalQuote.approval.spender }
              : undefined,
          );
        }
        return;
      }
    }
    if (submitIntent !== 'swap') {
      input.setFinalQuote(resolvedFinalQuote);
      input.setStatus('approveReady');
      await runExistingStandardSubmit({ ...dependencies, input: { ...input, finalQuote: resolvedFinalQuote } });
      return;
    }
    input.setStatus('approveReady');
    return;
  }

  if (submitIntent !== 'swap') {
    input.setStatus('readyToSwap');
    return;
  }
  const { submitSwapTx } = await import('../../../domains/wallet/transactions');
  const swapHash = await submitSwapTx(
    activeWallet,
    resolvedFinalQuote,
    {
      gasOverrides: currentGasOverrides(),
      onWalletRequest: () => input.setStatus('swapSubmitting'),
    },
  );
  recordSubmittedTrade(swapHash, submissionSnapshot, resolvedFinalQuote.approval?.spender);
}
