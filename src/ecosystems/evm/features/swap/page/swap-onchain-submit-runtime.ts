import { ZERO_ADDRESS } from '../../../config/chains';
import type { TradeRecord } from '../../../domains/history/trade-history';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { createSelectedWalletPublicClient } from '../../../domains/wallet/wallet-client';
import { t } from '../../../../../shared/i18n';
import type { Address, PreviewQuote, TxPayload } from '../../../domains/routefi/types';
import {
  prepareOnchainTransaction,
  type OnchainSubmitPublicClient,
} from '../../../domains/wallet/onchain-submit-precheck';
import {
  submitOnchainAtomicBatch,
  waitForOnchainAtomicBatchStatus,
} from '../../../domains/wallet/onchain-atomic-batch';
import type {
  OnchainSubmissionNamespace,
  PendingOnchainSubmission,
} from '../../../domains/wallet/onchain-submit-tracking';
import { isOnchainStandardQuoteSourceId, type QuoteResult } from '../../../domains/quotes/quote-source';
import { notifyTxFailed, notifyTxSubmitted, notifyTxSuccess } from '../../../domains/tx/tx-notifications';
import {
  buildSwapTradeContextKey,
  markSwapAllowanceSnapshotStale,
  refreshSwapAllowanceFromApproveTx,
  refreshSwapAllowanceSnapshot,
} from '../../../domains/wallet/swap-allowance-snapshot';
import {
  findPendingSwapApprovalStep,
  removePendingSwapApprovalSubmission,
  savePendingSwapApprovalSubmission,
} from '../../../domains/wallet/swap-approval-submissions';
import { buildPreviewRequest } from '../quote/quote-mapping';
import { buildSwapAsyncContext, sameSwapAsyncContext } from './swap-async-context';
import { refreshPostApprovalAllowance } from './swap-post-approval-allowance';
import {
  buildNativeMaxGasProfileKey,
  recordNativeMaxObservedGasLimit,
} from '../core/native-max-amount';
import type { UseSwapSubmitInput } from './swap-submit-runtime';
import {
  HandledOnchainSubmitError,
  type SubmittedAllowanceTarget,
} from './swap-onchain-submit-shared';

export interface SubmittedTradeSnapshot {
  preview?: PreviewQuote;
  quoteResult?: QuoteResult;
  payAmount: string;
  receiveAmount: string;
}

function onchainTrackingId(
  namespace: OnchainSubmissionNamespace,
  kind: 'approval' | 'batch',
  chainId: number,
  reference: string,
): string {
  return `${namespace}:${kind}:${chainId}:${reference.toLowerCase()}`;
}

function onchainPublicClient(wallet: WalletState): OnchainSubmitPublicClient {
  return createSelectedWalletPublicClient(wallet, { retryCount: 0 }) as unknown as OnchainSubmitPublicClient;
}

export interface OnchainSubmitDependencies {
  input: UseSwapSubmitInput;
  activeWallet: WalletState;
  initialRefreshed: {
    request: ReturnType<typeof buildPreviewRequest>;
    preview: PreviewQuote;
    quoteResult: QuoteResult;
  };
  loadFinalQuoteRuntime: () => Promise<typeof import('./swap-final-quote-runtime')>;
  submittedDisplayAmounts: (snapshot: SubmittedTradeSnapshot) => { amountIn: string; amountOut: string };
  recordSubmittedTrade: (
    swapHash: `0x${string}`,
    snapshot: SubmittedTradeSnapshot,
    allowanceSpender?: Address,
  ) => void;
  enrichConfirmedTradeExecutionPrice: (
    record: TradeRecord,
    snapshot: SubmittedTradeSnapshot,
  ) => void;
  markSwapSubmittedSuccess: (
    activeWallet: WalletState,
    swapHash?: `0x${string}`,
    notificationId?: string,
    onReceiptStatus?: (status: 'success' | 'failed') => void,
    allowanceTarget?: SubmittedAllowanceTarget,
  ) => void;
  releaseRoute?: () => void;
}

interface OnchainSubmitTrackingAdapter {
  namespace: OnchainSubmissionNamespace;
  findPendingApproval: (
    chainId: number,
    wallet: string,
    approveTx: TxPayload,
  ) => Extract<PendingOnchainSubmission, { kind: 'approval' }> | undefined;
  save: (entry: PendingOnchainSubmission) => void;
  remove: (chainId: number, wallet: string, id: string) => void;
}

export async function runOnchainSubmitRuntime({
  input,
  activeWallet,
  initialRefreshed,
  loadFinalQuoteRuntime,
  submittedDisplayAmounts,
  recordSubmittedTrade,
  enrichConfirmedTradeExecutionPrice,
  markSwapSubmittedSuccess,
  releaseRoute = () => undefined,
  tracking,
}: OnchainSubmitDependencies & { tracking: OnchainSubmitTrackingAdapter }): Promise<void> {
  if (!input.tokenIn || !input.tokenOut) throw new Error(t('Select trade tokens first.'));
  if (input.onchainRecipientRequired && !input.onchainRecipient) throw new Error('ROUTEFI_RECIPIENT_INVALID');
  const submitRecipient = input.onchainRecipient;
  const inputToken = input.tokenIn;
  const outputToken = input.tokenOut;
  const submitIntent = input.submitIntent ?? 'swap';
  const submitContext = buildSwapAsyncContext({
    quoteKey: input.currentQuoteKey,
    tokenIn: inputToken,
    tokenOut: outputToken,
    account: activeWallet.account,
  });
  const assertCurrentRouteFiContext = () => {
    if (!sameSwapAsyncContext(submitContext, input.latestSwapAsyncContextRef.current)) {
      throw new Error('ROUTEFI_SUBMIT_CONTEXT_CHANGED');
    }
    if (submitIntent === 'swap' && input.accountProtectionRequired && (
      input.accountProtectionReady === false
      || !input.accountProtectionIdentity
      || input.latestAccountAwareOutputIdentityRef?.current !== input.accountProtectionIdentity
    )) {
      throw new Error('ROUTEFI_ACCOUNT_OUTPUT_STALE');
    }
  };

  if (!isOnchainStandardQuoteSourceId(initialRefreshed.quoteResult.sourceId)) {
    throw new Error('ONCHAIN_SOURCE_CHANGED');
  }
  assertCurrentRouteFiContext();

  try {
    const { buildFinalQuoteForSource } = await loadFinalQuoteRuntime();
    const resolvedFinalQuote = await buildFinalQuoteForSource({
      chainId: input.chainId,
      quote: initialRefreshed.quoteResult,
      inputToken,
      outputToken,
      account: activeWallet.account,
      recipient: submitRecipient,
      baseSlippageBps: input.slippageBps,
      allowanceMode: 'cache-only',
      approvalMode: input.approvalMode,
    });
    assertCurrentRouteFiContext();
    const submissionSnapshot: SubmittedTradeSnapshot = {
      preview: initialRefreshed.preview,
      quoteResult: initialRefreshed.quoteResult,
      payAmount: input.payAmount,
      receiveAmount: input.receiveAmount,
    };
    input.setFinalQuote(resolvedFinalQuote);
    const rebuildAfterApproval = async () => {
      assertCurrentRouteFiContext();
      input.setFinalQuote(undefined);
      input.setExecutablePreviewKey('');
      input.setStatus('previewLoading');
      // 当前仍处于 buildingTransaction，立即 runNow 会被 quote pause 门禁丢弃。
      // 返回控制器后先切到 waitingDependencies，再由统一 readiness 流程发起同 key 刷新。
    };

    if (resolvedFinalQuote.needApprove && resolvedFinalQuote.approveTx) {
      if (submitIntent === 'swap' && input.batchGasSavingEnabled && !input.atomicBatchSupported) {
        throw new Error('ROUTEFI_ATOMIC_BATCH_UNAVAILABLE');
      }
      if (submitIntent === 'swap' && input.batchGasSavingEnabled && input.atomicBatchSupported) {
        assertCurrentRouteFiContext();
        input.setStatus('batchSubmitting');
        const { batchId } = await submitOnchainAtomicBatch(activeWallet, resolvedFinalQuote, {
          capabilityAlreadyRefreshed: true,
        });
        if (resolvedFinalQuote.approval) {
          markSwapAllowanceSnapshotStale({
            chainId: input.chainId,
            account: activeWallet.account,
            token: resolvedFinalQuote.approval.token,
            spender: resolvedFinalQuote.approval.spender,
          });
        }
        const createdAt = Date.now();
        const id = onchainTrackingId(tracking.namespace, 'batch', input.chainId, batchId);
        const routeLabel = submissionSnapshot.preview?.route?.label
          ?? submissionSnapshot.quoteResult?.routeLabel
          ?? submissionSnapshot.preview?.route?.protocols?.join(', ');
        const routeProtocols = submissionSnapshot.preview?.route?.protocols;
        const { amountIn, amountOut } = submittedDisplayAmounts(submissionSnapshot);
        const record: TradeRecord = {
          id,
          chainId: input.chainId,
          wallet: activeWallet.account,
          type: 'batch',
          status: 'submitted',
          title: t('Batch Transaction'),
          description: batchId,
          batchId,
          tokenInSymbol: inputToken.symbol,
          tokenOutSymbol: outputToken.symbol,
          amountIn,
          amountOut,
          routeLabel,
          routeProtocols,
          riskSeverity: input.tokenOutRiskSeverity,
          recipient: submitRecipient,
          createdAt,
        };
        notifyTxSubmitted({
          id,
          chainId: input.chainId,
          title: record.title ?? t('Batch Transaction'),
          description: batchId,
          createdAt,
          recipient: submitRecipient,
        });
        input.onTradeRecorded?.(record);
        tracking.save({
          kind: 'batch',
          id,
          chainId: input.chainId,
          wallet: activeWallet.account,
          batchId,
          context: {
            tokenInAddress: inputToken.address,
            spender: resolvedFinalQuote.swapTx.to,
          },
          record,
          createdAt,
        });

        const result = await waitForOnchainAtomicBatchStatus(activeWallet, batchId);
        if (result.state === 'failed') {
          if (resolvedFinalQuote.approval) {
            void refreshSwapAllowanceSnapshot({
              chainId: input.chainId,
              account: activeWallet.account,
              token: resolvedFinalQuote.approval.token,
              spender: resolvedFinalQuote.approval.spender,
            }).catch(() => undefined);
          }
          notifyTxFailed(id, result.txHash ? { txHash: result.txHash } : {});
          input.onTradeRecorded?.({ ...record, status: 'failed', txHash: result.txHash });
          tracking.remove(input.chainId, activeWallet.account, id);
          throw new HandledOnchainSubmitError('ROUTEFI_ATOMIC_BATCH_FAILED', 'error');
        }
        if (result.state === 'success') {
          notifyTxSuccess(id, { txHash: result.txHash });
          const settledRecord: TradeRecord = { ...record, status: 'success', txHash: result.txHash };
          input.onTradeRecorded?.(settledRecord);
          enrichConfirmedTradeExecutionPrice(settledRecord, submissionSnapshot);
          tracking.remove(input.chainId, activeWallet.account, id);
          markSwapSubmittedSuccess(activeWallet, result.txHash, undefined, undefined, {
            token: inputToken.address,
            spender: resolvedFinalQuote.swapTx.to,
          });
        } else {
          markSwapSubmittedSuccess(activeWallet);
        }
        return;
      }

      const approvalTxs = resolvedFinalQuote.approveTxs?.length
        ? resolvedFinalQuote.approveTxs
        : [resolvedFinalQuote.approveTx];
      if (submitIntent === 'swap') {
        input.setStatus('approveReady');
        return;
      }
      const semanticSteps = resolvedFinalQuote.approval?.decision.plan.steps ?? [];
      const stepIndex = semanticSteps.findIndex((step) => (
        submitIntent === 'resetApproval' ? step.kind === 'reset' : step.kind === 'approve'
      ));
      if (stepIndex < 0) {
        input.setStatus(resolvedFinalQuote.needApprove ? 'approveReady' : 'readyToSwap');
        return;
      }
      if (submitIntent === 'approve' && semanticSteps[0]?.kind === 'reset') {
        input.setStatus('approveReady');
        return;
      }
      const approvalTx = approvalTxs[stepIndex];
      if (approvalTx) {
        assertCurrentRouteFiContext();
        const stepKind = semanticSteps[stepIndex]?.kind ?? 'approve';
        const decision = resolvedFinalQuote.approval?.decision;
        const existingGenericApproval = decision
          ? findPendingSwapApprovalStep(
              input.chainId,
              activeWallet.account,
              decision.allowanceContextKey,
              stepKind,
            )
          : undefined;
        if (existingGenericApproval) {
          input.setStatus('approvalPending');
          const { waitForSubmittedTxReceipt } = await import('../../../domains/wallet/transactions');
          try {
            const receipt = await waitForSubmittedTxReceipt(activeWallet, existingGenericApproval.txHash);
            if (receipt.status === 'reverted') {
              await refreshSwapAllowanceFromApproveTx({
                chainId: input.chainId,
                account: activeWallet.account,
                approveTx: existingGenericApproval.tx,
              }).catch(() => undefined);
              removePendingSwapApprovalSubmission(
                input.chainId,
                activeWallet.account,
                existingGenericApproval.txHash,
              );
              throw new HandledOnchainSubmitError('ROUTEFI_APPROVE_REVERTED', 'error');
            }
            await refreshPostApprovalAllowance({
              wallet: activeWallet,
              approveTx: existingGenericApproval.tx,
            });
            removePendingSwapApprovalSubmission(
              input.chainId,
              activeWallet.account,
              existingGenericApproval.txHash,
            );
            await rebuildAfterApproval();
          } catch (error) {
            if (error instanceof HandledOnchainSubmitError) throw error;
            throw new HandledOnchainSubmitError('ROUTEFI_APPROVE_STATUS_UNKNOWN', 'approvalPending');
          }
          return;
        }
        const existingApproval = tracking.findPendingApproval(
          input.chainId,
          activeWallet.account,
          approvalTx,
        );
        if (existingApproval) {
          notifyTxSubmitted({
            id: existingApproval.id,
            chainId: existingApproval.chainId,
            title: existingApproval.record.title ?? t('Approval Transaction'),
            txHash: existingApproval.txHash,
            createdAt: existingApproval.createdAt,
          });
          input.onTradeRecorded?.(existingApproval.record);
          input.setStatus('approvalPending');
          const { waitForSubmittedTxReceipt } = await import('../../../domains/wallet/transactions');
          let receipt: Awaited<ReturnType<typeof waitForSubmittedTxReceipt>>;
          try {
            receipt = await waitForSubmittedTxReceipt(activeWallet, existingApproval.txHash);
          } catch {
            input.setStatus('approvalPending');
            return;
          }
          if (receipt.status === 'reverted') {
            notifyTxFailed(existingApproval.id);
            input.onTradeRecorded?.({ ...existingApproval.record, status: 'failed' });
            tracking.remove(input.chainId, activeWallet.account, existingApproval.id);
            throw new HandledOnchainSubmitError('ROUTEFI_APPROVE_REVERTED', 'error');
          }
          notifyTxSuccess(existingApproval.id);
          input.onTradeRecorded?.({ ...existingApproval.record, status: 'success' });
          await refreshPostApprovalAllowance({
            wallet: activeWallet,
            approveTx: existingApproval.approveTx,
          });
          tracking.remove(input.chainId, activeWallet.account, existingApproval.id);
          await rebuildAfterApproval();
          return;
        }

        input.setStatus('approving');
        const preparedApproveTx = await prepareOnchainTransaction({
          client: onchainPublicClient(activeWallet),
          account: activeWallet.account,
        tx: approvalTx,
        gasPriceWei: input.gasPriceWei ?? '',
        logScope: tracking.namespace === 'routefi' ? 'routefi-submit' : 'onchain-submit',
        });
        assertCurrentRouteFiContext();
        const preparedFinalQuote = {
          ...resolvedFinalQuote,
          approveTx: preparedApproveTx,
          approveTxs: [preparedApproveTx],
        };
        const { submitApproveTx, waitForSubmittedTxReceipt } = await import('../../../domains/wallet/transactions');
        assertCurrentRouteFiContext();
        await submitApproveTx(activeWallet, preparedFinalQuote, async (approveHash) => {
          input.setStatus('approvalPending');
          if (resolvedFinalQuote.approval) {
            markSwapAllowanceSnapshotStale({
              chainId: input.chainId,
              account: activeWallet.account,
              token: resolvedFinalQuote.approval.token,
              spender: resolvedFinalQuote.approval.spender,
            });
          }
          const createdAt = Date.now();
          const id = onchainTrackingId(tracking.namespace, 'approval', input.chainId, approveHash);
          const approvalTitle = stepKind === 'reset'
            ? t('Reset Approval Transaction')
            : t('Approval Transaction');
          const record: TradeRecord = {
            id,
            chainId: input.chainId,
            wallet: activeWallet.account,
            type: 'approve',
            status: 'submitted',
            title: approvalTitle,
            tokenInSymbol: inputToken.symbol,
            txHash: approveHash,
            createdAt,
          };
          notifyTxSubmitted({
            id,
            chainId: input.chainId,
            title: record.title ?? approvalTitle,
            txHash: approveHash,
            createdAt,
          });
          input.onTradeRecorded?.(record);
          if (resolvedFinalQuote.approval) {
            const approvalDecision = resolvedFinalQuote.approval.decision;
            savePendingSwapApprovalSubmission({
              schemaVersion: 1,
              stepKind,
              chainId: input.chainId,
              account: activeWallet.account,
              token: resolvedFinalQuote.approval.token,
              spender: resolvedFinalQuote.approval.spender,
              tokenSymbol: inputToken.symbol,
              approvalMode: resolvedFinalQuote.approval.mode,
              requiredAmount: resolvedFinalQuote.approval.requiredAmount.toString(),
              targetAmount: semanticSteps[stepIndex]?.amount.toString()
                ?? resolvedFinalQuote.approval.decision.plan.targetAmount.toString(),
              txHash: approveHash,
              tx: preparedApproveTx,
              allowanceContextKey: approvalDecision.allowanceContextKey,
              approvalDecisionKey: approvalDecision.approvalDecisionKey,
              tradeContextKey: buildSwapTradeContextKey({
                approvalDecisionKey: approvalDecision.approvalDecisionKey,
                tokenOut: outputToken.address,
                quoteSide: input.editedSide,
                recipient: submitRecipient ?? activeWallet.account,
                slippageBps: input.slippageBps,
                executableKey: submitContext.quoteKey,
                protectionSource: input.accountProtectionSource,
                protectionDigest: input.accountProtectionIdentity,
              }),
              createdAt,
            });
          }
          try {
            const receipt = await waitForSubmittedTxReceipt(activeWallet, approveHash);
            if (receipt.status === 'reverted') {
              await refreshSwapAllowanceFromApproveTx({
                chainId: input.chainId,
                account: activeWallet.account,
                approveTx: preparedApproveTx,
              }).catch(() => undefined);
              notifyTxFailed(id);
              input.onTradeRecorded?.({ ...record, status: 'failed' });
              removePendingSwapApprovalSubmission(input.chainId, activeWallet.account, approveHash);
              throw new HandledOnchainSubmitError('ROUTEFI_APPROVE_REVERTED', 'error');
            }
            notifyTxSuccess(id);
            input.onTradeRecorded?.({ ...record, status: 'success' });
            await refreshPostApprovalAllowance({
              wallet: activeWallet,
              approveTx: preparedApproveTx,
            });
            removePendingSwapApprovalSubmission(input.chainId, activeWallet.account, approveHash);
          } catch (receiptError) {
            if (receiptError instanceof HandledOnchainSubmitError) throw receiptError;
            throw new HandledOnchainSubmitError('ROUTEFI_APPROVE_STATUS_UNKNOWN', 'approvalPending');
          }
        });
      }
      await rebuildAfterApproval();
      return;
    }

    if (submitIntent !== 'swap') {
      input.setStatus('readyToSwap');
      return;
    }
    input.setStatus('swapSubmitting');
    const preparedSwapTx = await prepareOnchainTransaction({
      client: onchainPublicClient(activeWallet),
      account: activeWallet.account,
      tx: resolvedFinalQuote.swapTx,
      gasPriceWei: input.gasPriceWei ?? '',
      logScope: tracking.namespace === 'routefi' ? 'routefi-submit' : 'onchain-submit',
    });
    assertCurrentRouteFiContext();
    if (inputToken.address.toLowerCase() === ZERO_ADDRESS && preparedSwapTx.gas) {
      recordNativeMaxObservedGasLimit({
        profileKey: buildNativeMaxGasProfileKey({
          chainId: input.chainId,
          mode: initialRefreshed.quoteResult.sourceId === 'unified-v7' ? 'unified' : 'routefi',
          tokenIn: inputToken,
          tokenOut: outputToken,
          quoteResult: initialRefreshed.quoteResult,
        }),
        gasLimit: BigInt(preparedSwapTx.gas),
      });
    }
    const { submitSwapTx } = await import('../../../domains/wallet/transactions');
    assertCurrentRouteFiContext();
    const swapHash = await submitSwapTx(activeWallet, { ...resolvedFinalQuote, swapTx: preparedSwapTx });
    recordSubmittedTrade(swapHash, submissionSnapshot, resolvedFinalQuote.swapTx.to);
  } finally {
    releaseRoute();
  }
}
