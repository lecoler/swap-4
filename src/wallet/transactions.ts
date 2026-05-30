import type { FinalQuote, TxPayload } from '../routefi/types';
import { createPublicClient, custom } from 'viem';
import { createSelectedWalletClient } from './eip1193';
import type { WalletState } from './wallet-types';
import { getChain, toViemChain } from '../config/chains';

function toBigIntValue(value?: string): bigint | undefined {
  if (!value || value === '0') return undefined;
  return BigInt(value);
}

export async function sendTxPayload(state: WalletState, tx: TxPayload): Promise<`0x${string}`> {
  const client = createSelectedWalletClient(state);
  return client.sendTransaction({
    account: state.account,
    to: tx.to,
    data: tx.data,
    value: toBigIntValue(tx.value),
  });
}

export async function submitFinalQuote(
  state: WalletState,
  finalQuote: FinalQuote,
  waitForReceipt: (hash: `0x${string}`) => Promise<void> = (hash) =>
    waitForTxReceipt(state, hash),
): Promise<{ approveHash?: `0x${string}`; swapHash: `0x${string}` }> {
  let approveHash: `0x${string}` | undefined;
  if (finalQuote.needApprove && finalQuote.approveTx) {
    approveHash = await sendTxPayload(state, finalQuote.approveTx);
    // 必须等待授权上链后再提交 swap，否则部分钱包/节点会因为 allowance 未生效而失败。
    await waitForReceipt(approveHash);
  }
  const swapHash = await sendTxPayload(state, finalQuote.swapTx);
  return { approveHash, swapHash };
}

export async function waitForTxReceipt(state: WalletState, hash: `0x${string}`): Promise<void> {
  const client = createPublicClient({
    chain: toViemChain(getChain(state.chainId)),
    transport: custom(state.provider),
  });
  await client.waitForTransactionReceipt({ hash });
}
