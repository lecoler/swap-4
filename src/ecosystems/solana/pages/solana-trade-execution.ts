import type { Connection } from '@solana/web3.js';
import { t } from '../../../shared/i18n';
import { SOL_NATIVE_TOKEN_ID } from '../domains/config';
import { loadSolanaSdkModule } from '../domains/sdk-runtime';
import type { SolanaPriorityLevel, SolanaTrade } from '../domains/types';
import { sendSolanaTransaction, type SolanaWalletProvider } from '../domains/wallet';
import { isSolanaWrapPair } from '../domains/wrap-pair';

type TradeType = 'swap' | 'wrap' | 'unwrap';

interface SolanaTradeIntent {
  walletAddress: string;
  provider: SolanaWalletProvider;
  trade: SolanaTrade;
  priorityLevel: SolanaPriorityLevel;
  dynamicSlippage: boolean;
  getConnection: () => Promise<Connection>;
  isCurrent: () => boolean;
  onSubmitted: (signature: string, type: TradeType) => void;
}

/** Runs an immutable intent; the page owns feedback, not SDK loading or transaction construction. */
export async function executeSolanaTrade(intent: SolanaTradeIntent): Promise<{ signature: string; type: TradeType; }> {
  const { inputToken, outputToken } = intent.trade;
  const connection = await intent.getConnection();
  const assertCurrent = () => {
    if (!intent.isCurrent()) throw new Error(t('Trade details changed. Please try again.'));
  };
  assertCurrent();
  const type: TradeType = isSolanaWrapPair(inputToken.mint, outputToken.mint)
    ? inputToken.mint === SOL_NATIVE_TOKEN_ID ? 'wrap' : 'unwrap'
    : 'swap';
  const send: typeof sendSolanaTransaction = (
    provider,
    transaction,
    activeConnection) => {
    assertCurrent();
    return sendSolanaTransaction(
      provider,
      transaction,
      activeConnection,
      {
        onSubmitted: (signature) => intent.onSubmitted(signature, type),
      });
  };
  if (type !== 'swap') {
    const runtime = await loadSolanaSdkModule(() => import('../domains/wrap'));
    const transaction = type === 'wrap'
      ? await runtime.createWrapSolTransaction(connection, intent.walletAddress, BigInt(intent.trade.inputAmount))
      : await runtime.createUnwrapSolTransaction(connection, intent.walletAddress);
    return { type, signature: await send(intent.provider, transaction, connection) };
  }
  if (!intent.trade.quoteResponse) throw new Error(t('No quote'));
  const runtime = await loadSolanaSdkModule(() => import('../domains/swap'));
  assertCurrent();
  const signature = await runtime.executeSolanaSwap({
    quoteResponse: intent.trade.quoteResponse,
    userPublicKey: intent.walletAddress,
    inputMint: inputToken.mint,
    outputMint: outputToken.mint,
    priorityLevel: intent.priorityLevel,
    dynamicSlippage: intent.dynamicSlippage,
    hasToken2022: Boolean(intent.trade.hasToken2022 || inputToken.isToken2022 || outputToken.isToken2022),
    connection,
    provider: intent.provider,
    sendTransaction: send,
  });
  return { signature, type };
}
