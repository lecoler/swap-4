import { ZERO_ADDRESS } from '../../../config/chains';
import type { TradeRecord } from '../../../domains/history/trade-history';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { createSelectedWalletPublicClient } from '../../../domains/wallet/wallet-client';
import { t } from '../../../../../shared/i18n';
import type { Address, PreviewQuote } from '../../../domains/routefi/types';
import type { RouteFiOnchainRawQuote } from '../../../domains/routefi/onchain/types';
import { isUnifiedV7RawQuote } from '../../../domains/unified/core/types';
import {
  isRouteFiEstimateGasFallbackError,
  prepareRouteFiTransaction,
  type RouteFiEstimateGasInput,
  type RouteFiSubmitPublicClient,
} from '../../../domains/routefi/onchain/submit-precheck';
import { submitRouteFiAtomicBatch, waitForRouteFiAtomicBatchStatus } from '../../../domains/routefi/onchain/batch-submit';
import {
  findPendingRouteFiApproval,
  removePendingRouteFiSubmission,
  savePendingRouteFiSubmission,
} from '../../../domains/routefi/onchain/submit-tracking';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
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
import { buildRouteFiRouteCacheContext, claimRouteFiRoute } from '../quote/routefi-route-cache';
import { buildSwapAsyncContext, sameSwapAsyncContext } from './swap-async-context';
import { refreshPostApprovalAllowance } from './swap-post-approval-allowance';
import { toSourceQuoteSide } from './swap-quote-status-helpers';
import {
  buildNativeMaxGasProfileKey,
  recordNativeMaxObservedGasLimit,
} from '../core/native-max-amount';
import type { UseSwapSubmitInput } from './swap-submit-runtime';
import {
  HandledRouteFiSubmitError,
  type SubmittedAllowanceTarget,
} from './swap-routefi-submit-shared';

export interface SubmittedTradeSnapshot {
  preview?: PreviewQuote;
  quoteResult?: QuoteResult;
  payAmount: string;
  receiveAmount: string;
}

function routeFiTrackingId(kind: 'approval' | 'batch', chainId: number, reference: string): string {
  return `routefi:${kind}:${chainId}:${reference.toLowerCase()}`;
}

function routeFiPublicClient(wallet: WalletState): RouteFiSubmitPublicClient {
  return createSelectedWalletPublicClient(wallet) as unknown as RouteFiSubmitPublicClient;
}

async function estimateRouteFiGasWithPublicFallback(
  chainId: number,
  estimateInput: RouteFiEstimateGasInput,
): Promise<bigint> {
  const [{ createPublicReadEndpointClient }, { getSelectedRpcEndpoints }] = await Promise.all([
    import('../../../domains/rpc/public-read-client'),
    import('../../../domains/rpc/rpc-selector'),
  ]);
  const endpoints = getSelectedRpcEndpoints(chainId)
    .filter((endpoint) => !endpoint.disabled && Boolean(endpoint.url));
  let firstFailure: unknown;
  for (const endpoint of endpoints) {
    try {
      return await createPublicReadEndpointClient(endpoint).estimateGas(estimateInput);
    } catch (error) {
      if (!isRouteFiEstimateGasFallbackError(error)) throw error;
      firstFailure ??= error;
    }
  }
  throw firstFailure ?? new Error(`No RPC endpoint is available for RouteFi gas estimation on chain ${chainId}`);
}

interface RouteFiSubmitDependencies {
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
}

export async function runRouteFiSubmitRuntime({
  input,
  activeWallet,
  initialRefreshed,
  loadFinalQuoteRuntime,
  submittedDisplayAmounts,
  recordSubmittedTrade,
  enrichConfirmedTradeExecutionPrice,
  markSwapSubmittedSuccess,
}: RouteFiSubmitDependencies): Promise<void> {
  if (!input.tokenIn || !input.tokenOut) throw new Error(t('Select trade tokens first.'));
  if (input.routeFiRecipientRequired && !input.routeFiRecipient) throw new Error('ROUTEFI_RECIPIENT_INVALID');
  const submitRecipient = input.routeFiRecipient;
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

  if (initialRefreshed.quoteResult.sourceId !== 'routefi') throw new Error('ROUTEFI_SOURCE_CHANGED');
  assertCurrentRouteFiContext();

  const raw = initialRefreshed.quoteResult.raw as Partial<RouteFiOnchainRawQuote> | undefined;
  const fallbackEstimateGas = isUnifiedV7RawQuote(initialRefreshed.quoteResult.raw)
    ? undefined
    : (estimateInput: RouteFiEstimateGasInput) =>
        estimateRouteFiGasWithPublicFallback(input.chainId, estimateInput);
  const releaseRoute = raw?.quote?.route && !isUnifiedV7RawQuote(initialRefreshed.quoteResult.raw)
    ? claimRouteFiRoute(
        buildRouteFiRouteCacheContext({
          chainId: input.chainId,
          account: activeWallet.account,
          inputToken,
          outputToken,
          payAmount: input.payAmount,
          receiveAmount: input.receiveAmount,
          quoteSide: toSourceQuoteSide(initialRefreshed.request.quoteSide),
          slippageBps: initialRefreshed.request.slippageBps,
          feeMode: initialRefreshed.request.feeMode,
          feeConfigVersion: initialRefreshed.request.feeConfigVersion,
          exactOutTaxBps: initialRefreshed.request.exactOutTaxBps,
        }),
        raw.quote.route,
      )
    : () => undefined;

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
        const { batchId } = await submitRouteFiAtomicBatch(activeWallet, resolvedFinalQuote, {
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
        const id = routeFiTrackingId('batch', input.chainId, batchId);
        const routeLabel = submissionSnapshot.preview?.route?.label
          ?? submissionSnapshot.quoteResult?.routeLabel
          ?? submissionSnapshot.preview?.route?.protocols?.join(', ');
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
        savePendingRouteFiSubmission({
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

        const result = await waitForRouteFiAtomicBatchStatus(activeWallet, batchId);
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
          removePendingRouteFiSubmission(input.chainId, activeWallet.account, id);
          throw new HandledRouteFiSubmitError('ROUTEFI_ATOMIC_BATCH_FAILED', 'error');
        }
        if (result.state === 'success') {
          notifyTxSuccess(id, { txHash: result.txHash });
          const settledRecord: TradeRecord = { ...record, status: 'success', txHash: result.txHash };
          input.onTradeRecorded?.(settledRecord);
          enrichConfirmedTradeExecutionPrice(settledRecord, submissionSnapshot);
          removePendingRouteFiSubmission(input.chainId, activeWallet.account, id);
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
              throw new HandledRouteFiSubmitError('ROUTEFI_APPROVE_REVERTED', 'error');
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
            if (error instanceof HandledRouteFiSubmitError) throw error;
            throw new HandledRouteFiSubmitError('ROUTEFI_APPROVE_STATUS_UNKNOWN', 'approvalPending');
          }
          return;
        }
        const existingApproval = findPendingRouteFiApproval(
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
            removePendingRouteFiSubmission(input.chainId, activeWallet.account, existingApproval.id);
            throw new HandledRouteFiSubmitError('ROUTEFI_APPROVE_REVERTED', 'error');
          }
          notifyTxSuccess(existingApproval.id);
          input.onTradeRecorded?.({ ...existingApproval.record, status: 'success' });
          await refreshPostApprovalAllowance({
            wallet: activeWallet,
            approveTx: existingApproval.approveTx,
          });
          removePendingRouteFiSubmission(input.chainId, activeWallet.account, existingApproval.id);
          await rebuildAfterApproval();
          return;
        }

        input.setStatus('approving');
        const preparedApproveTx = await prepareRouteFiTransaction({
          client: routeFiPublicClient(activeWallet),
          account: activeWallet.account,
          tx: approvalTx,
          gasPriceWei: input.gasPriceWei ?? '',
          fallbackEstimateGas,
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
          const id = routeFiTrackingId('approval', input.chainId, approveHash);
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
              throw new HandledRouteFiSubmitError('ROUTEFI_APPROVE_REVERTED', 'error');
            }
            notifyTxSuccess(id);
            input.onTradeRecorded?.({ ...record, status: 'success' });
            await refreshPostApprovalAllowance({
              wallet: activeWallet,
              approveTx: preparedApproveTx,
            });
            removePendingSwapApprovalSubmission(input.chainId, activeWallet.account, approveHash);
          } catch (receiptError) {
            if (receiptError instanceof HandledRouteFiSubmitError) throw receiptError;
            throw new HandledRouteFiSubmitError('ROUTEFI_APPROVE_STATUS_UNKNOWN', 'approvalPending');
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
    const preparedSwapTx = await prepareRouteFiTransaction({
      client: routeFiPublicClient(activeWallet),
      account: activeWallet.account,
      tx: resolvedFinalQuote.swapTx,
      gasPriceWei: input.gasPriceWei ?? '',
      fallbackEstimateGas,
    });
    assertCurrentRouteFiContext();
    if (inputToken.address.toLowerCase() === ZERO_ADDRESS && preparedSwapTx.gas) {
      recordNativeMaxObservedGasLimit({
        profileKey: buildNativeMaxGasProfileKey({
          chainId: input.chainId,
          mode: 'routefi',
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
