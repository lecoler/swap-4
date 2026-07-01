import { encodeFunctionData } from 'viem';
import { t } from '../../../../../shared/i18n';
import type { FinalQuote, Token, TxPayload } from '../../routefi/types';
import { getNativeWrapPair } from '../../tokens/wrapped-native';

export const WETH9_ABI = [
  {
    type: 'function',
    name: 'deposit',
    stateMutability: 'payable',
    inputs: [],
    outputs: [],
  },
  {
    type: 'function',
    name: 'withdraw',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'wad', type: 'uint256' }],
    outputs: [],
  },
] as const;

interface BuildNativeWrapFinalQuoteOptions {
  chainId: number;
  inputToken: Token;
  outputToken: Token;
  inputAmount: string;
  account: `0x${string}`;
  now?: () => number;
}

function buildWrapTx(wrappedAddress: `0x${string}`, inputAmount: string): TxPayload {
  // wrap 直接调用 WETH9 deposit，并把用户输入作为原生币 value。
  return {
    to: wrappedAddress,
    data: encodeFunctionData({ abi: WETH9_ABI, functionName: 'deposit' }),
    value: inputAmount,
  };
}

function buildUnwrapTx(wrappedAddress: `0x${string}`, inputAmount: string): TxPayload {
  // unwrap 直接调用 WETH9 withdraw，交易本身不携带原生币 value。
  return {
    to: wrappedAddress,
    data: encodeFunctionData({ abi: WETH9_ABI, functionName: 'withdraw', args: [BigInt(inputAmount)] }),
    value: '0',
  };
}

export async function buildNativeWrapFinalQuote(options: BuildNativeWrapFinalQuoteOptions): Promise<FinalQuote> {
  const pair = getNativeWrapPair(options.chainId, options.inputToken, options.outputToken);
  if (!pair) throw new Error(t('This quote source does not support the current trade.'));

  const now = options.now ?? Date.now;
  const expiresAt = new Date(now() + 10 * 60 * 1000).toISOString();
  const swapTx =
    pair.direction === 'wrap'
      ? buildWrapTx(pair.wrappedAddress, options.inputAmount)
      : buildUnwrapTx(pair.wrappedAddress, options.inputAmount);

  return {
    finalQuoteId: `native-wrap-${options.chainId}-${pair.direction}-${now()}`,
    needApprove: false,
    swapTx,
    expiresAt,
  };
}
