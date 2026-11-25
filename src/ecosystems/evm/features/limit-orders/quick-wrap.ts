import { t } from '../../../../shared/i18n';
import { BSC_WRAPPED_NATIVE_TOKEN } from '../../config/profiles/bsc/tokens';
import { readTradeHistory, saveTradeRecord, type TradeRecord } from '../../domains/history/trade-history';
import { buildNativeWrapFinalQuote } from '../../domains/quotes/native-wrap/native-wrap-final-quote';
import type { Token } from '../../domains/trading/types';
import { notifyTxFailed, notifyTxSubmitted, notifyTxSuccess } from '../../domains/tx/tx-notifications';
import { sendTxPayload, waitForSubmittedTxReceipt } from '../../domains/wallet/transactions';
import type { WalletState } from '../../domains/wallet/wallet-types';

type SubmittedWrap = TradeRecord & { txHash: NonNullable<TradeRecord['txHash']>; amountIn: string };

export function pendingLimitWrap(wallet: WalletState | undefined) {
  if (wallet?.chainId !== 56) return;
  return readTradeHistory(56, wallet.account).find((record): record is SubmittedWrap =>
    record?.type === 'wrap' && record.status === 'submitted' && record.chainId === 56 &&
    typeof record.wallet === 'string' && record.wallet.toLowerCase() === wallet.account.toLowerCase() &&
    typeof record.amountIn === 'string' && typeof record.txHash === 'string' &&
    /^0x[\da-f]{64}$/i.test(record.txHash) && record.id === 'limit-wrap:' + record.txHash);
}

export async function sendLimitWrap(wallet: WalletState, bnb: Token, amount: string, units: string,
  gasPrice: string | undefined, checkIntent: () => void): Promise<SubmittedWrap> {
  const { swapTx } = await buildNativeWrapFinalQuote({ chainId: 56, inputToken: bnb, outputToken: BSC_WRAPPED_NATIVE_TOKEN,
    inputAmount: units, account: wallet.account });
  const txHash = await sendTxPayload(wallet, swapTx, { onWalletRequest: checkIntent, gasOverrides: { gasPrice } });
  const record: SubmittedWrap = { id: 'limit-wrap:' + txHash, type: 'wrap', title: t('Wrap BNB to WBNB'),
    wallet: wallet.account, chainId: 56, status: 'submitted', txHash, amountIn: amount, amountOut: amount,
    tokenInSymbol: 'BNB', tokenOutSymbol: 'WBNB', createdAt: Date.now() };
  saveTradeRecord(record);
  notifyTxSubmitted({ id: record.id, chainId: 56, txHash, title: t('Wrap BNB to WBNB'), description: amount + ' BNB → WBNB' });
  return record;
}

export async function confirmLimitWrap(wallet: WalletState, record: SubmittedWrap) {
  const receipt = await waitForSubmittedTxReceipt(wallet, record.txHash);
  const success = receipt.status === 'success';
  saveTradeRecord({ ...record, status: success ? 'success' : 'failed' });
  if (success) notifyTxSuccess(record.id);
  else notifyTxFailed(record.id);
  return success;
}
