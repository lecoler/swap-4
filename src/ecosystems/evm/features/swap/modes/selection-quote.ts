import { getChain } from '../../../config/chains';
import type { QuoteRequestContext, QuoteSide, QuoteSourceId } from '../../../domains/quotes/quote-source';
import type { Address, Token } from '../../../domains/trading/types';
import type { QuoteRate } from '../../../domains/quotes/quote-estimate';
import type { TokenBalanceInfo } from '../../../domains/wallet/balances';
import { tokenKey } from '../../../domains/tokens/token-selector-model';
import { unitsToDecimal } from '../../../../../shared/amount';
import { resolveSeedAmount } from '../core/seed-amount';
import { resolveOnchainQuoteFeeModePolicy } from '../core/quote-mode';
import { getSwapQuoteRegistry } from './quote-registry';

export interface SelectionQuoteInput {
  chainId: number; tokenIn: Token; tokenOut: Token; owner?: Address; recipient?: Address; quoteSide: QuoteSide; slippageBps: number;
}
function contextFor(input: SelectionQuoteInput, amount = ''): QuoteRequestContext | undefined {
  const fee = resolveOnchainQuoteFeeModePolicy(input.chainId, input.tokenIn.address, input.tokenOut.address);
  if (!fee.allowed) return undefined;
  const eo = input.quoteSide === 'exactOut';
  return { chainId: input.chainId, inputToken: input.tokenIn, outputToken: input.tokenOut, account: input.owner, recipient: input.recipient,
    quoteSide: input.quoteSide, payAmount: eo ? '' : amount,
    receiveAmount: eo ? amount : '', slippageBps: input.slippageBps,
    feeMode: fee.feeMode, feeConfigVersion: getChain(input.chainId).feeConfigVersion };
}
export async function readSelectionQuoteRate(sourceId: QuoteSourceId, input: SelectionQuoteInput) {
  const context = contextFor(input);if (!context) return undefined;
  return (await getSwapQuoteRegistry().get(sourceId))?.selection?.readRate(context);
}
export async function warmSelectionQuote(sourceId: QuoteSourceId,
  input: SelectionQuoteInput & { balances: Record<string, TokenBalanceInfo> },
  options: { signal: AbortSignal; hasAmount: () => boolean; onRate: (rate: QuoteRate) => void }) {
  if (options.signal.aborted || options.hasAmount()) return;
  const token = input.quoteSide === 'exactOut' ? input.tokenOut : input.tokenIn;
  const balance = input.balances[tokenKey(token)];
  // Reuse the selection balance read. A connected account never falls back to a fixed seed.
  if (input.owner && (!balance || balance.raw <= 0n)) return;
  const amount = input.owner ? unitsToDecimal(balance.raw.toString(), token.decimals) : resolveSeedAmount(token);
  const context = contextFor(input, amount);if (!context) return;
  const source = await getSwapQuoteRegistry().get(sourceId);
  if (options.signal.aborted || options.hasAmount() || !source?.selection) return;
  await source.selection.warmup(context, { signal: options.signal, onRate: (rate) => {
    if (!options.signal.aborted && !options.hasAmount()) options.onRate(rate);
  } });
}
