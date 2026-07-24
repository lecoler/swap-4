import { t } from '../../../../../shared/i18n';
import type { TradeRecord } from '../../../domains/history/trade-history';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Address, FinalQuote, PreviewQuote } from '../../../domains/routefi/types';
import { notifyTx, notifyTxSubmitted } from '../../../domains/tx/tx-notifications';
import { refreshApprovedAllowanceFromTx } from '../../../domains/wallet/allowance-readiness';
import type { GasSpeedOverrides } from '../../../domains/wallet/gas-overrides';
import { loadAtomicBatchSupport } from '../../../domains/wallet/wallet-capabilities-cache';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { buildSwapAsyncContext, sameSwapAsyncContext } from './swap-async-context';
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

  if (input.status === 'approveReady' && input.finalQuote) {
    const approveContext = buildSwapAsyncContext({
      quoteKey: input.currentQuoteKey,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      account: activeWallet.account,
    });
    input.setStatus('approving');
    const { submitApproveTx } = await import('../../../domains/wallet/transactions');
    const approveHash = await submitApproveTx(
      activeWallet,
      input.finalQuote,
      undefined,
      { gasOverrides: currentGasOverrides() },
    );
    if (approveHash) {
      const title = t('Approval Transaction');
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
    }
    await refreshApprovedAllowanceFromTx({
      chainId: input.chainId,
      owner: activeWallet.account,
      approveTx: input.finalQuote.approveTx,
    });
    if (!sameSwapAsyncContext(approveContext, input.latestSwapAsyncContextRef.current)) return true;

    const { approveTx: _approvedTx, ...approvedFinalQuote } = input.finalQuote;
    let nextFinalQuote: FinalQuote = { ...approvedFinalQuote, needApprove: false };
    if (input.quoteResult && input.tokenIn && input.tokenOut) {
      try {
        const { buildFinalQuoteForSource } = await loadFinalQuoteRuntime();
        const recheckedFinalQuote = await buildFinalQuoteForSource({
          chainId: input.chainId,
          quote: input.quoteResult,
          inputToken: input.tokenIn,
          outputToken: input.tokenOut,
          account: activeWallet.account,
        });
        if (recheckedFinalQuote && !recheckedFinalQuote.needApprove) nextFinalQuote = recheckedFinalQuote;
      } catch {
        // 授权已确认；allowance 复查失败时沿用移除 approveTx 的交易，避免重复授权。
      }
    }
    if (!sameSwapAsyncContext(approveContext, input.latestSwapAsyncContextRef.current)) return true;
    input.setFinalQuote(nextFinalQuote);
    input.setStatus('readyToSwap');
    return true;
  }

  if (input.status === 'readyToSwap' && input.finalQuote) {
    input.setStatus('swapSubmitting');
    const { submitSwapTx } = await import('../../../domains/wallet/transactions');
    const swapHash = await submitSwapTx(
      activeWallet,
      input.finalQuote,
      { gasOverrides: currentGasOverrides() },
    );
    recordSubmittedTrade(swapHash, undefined, input.finalQuote.swapTx.to);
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

  let nextFinal = input.finalQuote;
  if (!nextFinal) {
    if (!input.tokenIn || !input.tokenOut) throw new Error(t('Select trade tokens first.'));
    const { buildFinalQuoteForSource } = await loadFinalQuoteRuntime();
    nextFinal = await buildFinalQuoteForSource({
      chainId: input.chainId,
      quote: refreshed.quoteResult,
      inputToken: input.tokenIn,
      outputToken: input.tokenOut,
      account: activeWallet.account,
    });
  }
  if (!nextFinal) throw new Error(t('Quote preview is unavailable. Please try again.'));
  const resolvedFinalQuote = nextFinal;
  const submissionSnapshot: SubmittedTradeSnapshot = {
    preview: refreshed.preview,
    quoteResult: refreshed.quoteResult,
    payAmount: input.payAmount,
    receiveAmount: input.receiveAmount,
  };
  input.setFinalQuote(resolvedFinalQuote);

  if (resolvedFinalQuote.needApprove) {
    if (input.batchGasSavingEnabled) {
      const batchSupported = await loadAtomicBatchSupport(activeWallet);
      if (batchSupported) {
        input.setStatus('batchSubmitting');
        const { submitBatchedFinalQuote } = await import('../../../domains/wallet/transactions');
        const result = await submitBatchedFinalQuote(
          activeWallet,
          resolvedFinalQuote,
          { gasOverrides: currentGasOverrides() },
        );
        if (result.swapHash) {
          recordSubmittedTrade(result.swapHash, submissionSnapshot, resolvedFinalQuote.swapTx.to);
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
            input.tokenIn ? { token: input.tokenIn.address, spender: resolvedFinalQuote.swapTx.to } : undefined,
          );
        }
        return;
      }
    }
    input.setStatus('approveReady');
    return;
  }

  input.setStatus('swapSubmitting');
  const { submitSwapTx } = await import('../../../domains/wallet/transactions');
  const swapHash = await submitSwapTx(
    activeWallet,
    resolvedFinalQuote,
    { gasOverrides: currentGasOverrides() },
  );
  recordSubmittedTrade(swapHash, submissionSnapshot, resolvedFinalQuote.swapTx.to);
}
