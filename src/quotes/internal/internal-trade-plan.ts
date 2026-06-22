import { encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../../config/chains';
import type { FinalQuote, Token, TxPayload } from '../../routefi/types';
import { t } from '../../i18n';
import { createInternalPublicClient } from './internal-public-client';
import { fourMemeAbi } from './fourmeme-contracts';
import { flapAbi } from './flap-contracts';
import { OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF, openFourMemeAbi } from './openfour-contracts';
import type { FourMemeRawQuote } from './fourmeme-quote-source';
import type { FlapRawQuote } from './flap-quote-source';
import type { OpenFourRawQuote } from './openfour-quote-source';
import type { QuoteResult } from '../quote-source';
import { MAX_UINT256_APPROVAL } from '../../wallet/approval';

type InternalRawQuote = FourMemeRawQuote | FlapRawQuote | OpenFourRawQuote;

interface BuildInternalFinalQuoteOptions {
  chainId: number;
  quote: QuoteResult;
  inputToken: Token;
  account: `0x${string}`;
}

const erc20AllowanceApproveAbi = [
  {
    inputs: [
      { internalType: 'address', name: 'owner', type: 'address' },
      { internalType: 'address', name: 'spender', type: 'address' },
    ],
    name: 'allowance',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'spender', type: 'address' },
      { internalType: 'uint256', name: 'amount', type: 'uint256' },
    ],
    name: 'approve',
    outputs: [{ internalType: 'bool', name: '', type: 'bool' }],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const;

function isInternalRawQuote(value: unknown): value is InternalRawQuote {
  return Boolean(value && typeof value === 'object' && 'kind' in value);
}

function isNativeToken(token: Token): boolean {
  return token.address.toLowerCase() === ZERO_ADDRESS;
}

async function readAllowance(
  chainId: number,
  token: Token,
  owner: `0x${string}`,
  spender: `0x${string}`,
): Promise<bigint> {
  if (isNativeToken(token)) return 0n;
  const client = createInternalPublicClient(chainId);
  return client.readContract({
    address: token.address,
    abi: erc20AllowanceApproveAbi,
    functionName: 'allowance',
    args: [owner, spender],
  });
}

function buildApproveTx(token: Token, spender: `0x${string}`, amount: bigint): TxPayload {
  return {
    to: token.address,
    data: encodeFunctionData({
      abi: erc20AllowanceApproveAbi,
      functionName: 'approve',
      args: [spender, amount],
    }),
  };
}

function buildFourMemeSwapTx(raw: FourMemeRawQuote, inputToken: Token): TxPayload {
  if (raw.match.isSell) {
    // FourMeme 卖出合约只暴露 sellToken(amount,minFunds)，exactOut 由报价层把 inputAmount 扩为最大可支付量并锁定 minFunds。
    return {
      to: raw.contracts.contract,
      data: encodeFunctionData({
        abi: fourMemeAbi,
        functionName: 'sellToken',
        args: [raw.match.mainTokenAddress, raw.inputAmount, raw.minOutputAmount],
      }),
    };
  }

  if (raw.quoteSide === 'exactOut') {
    return {
      to: raw.contracts.contract,
      data: encodeFunctionData({
        abi: fourMemeAbi,
        functionName: 'buyToken',
        args: [raw.match.mainTokenAddress, raw.outputAmount, raw.inputAmount],
      }),
      value: isNativeToken(inputToken) ? raw.inputAmount.toString() : undefined,
    };
  }

  return {
    to: raw.contracts.contract,
    data: encodeFunctionData({
      abi: fourMemeAbi,
      functionName: 'buyTokenAMAP',
      args: [raw.match.mainTokenAddress, raw.inputAmount, raw.minOutputAmount],
    }),
    value: isNativeToken(inputToken) ? raw.inputAmount.toString() : undefined,
  };
}

function resolveFlapContractQuoteToken(raw: FlapRawQuote): `0x${string}` {
  // Flap 内部按 quoteTokenAddress 识别 WBNB 等计价币；UI 的原生币 ZERO_ADDRESS 只用于 value 支付。
  return (raw.tokenInfo.quoteTokenAddress || raw.match.raisedTokenAddress) as `0x${string}`;
}

function buildFlapSwapTx(raw: FlapRawQuote, inputToken: Token): TxPayload {
  const quoteTokenAddress = resolveFlapContractQuoteToken(raw);
  const inputAddress = raw.match.isSell ? raw.match.mainTokenAddress : quoteTokenAddress;
  const outputAddress = raw.match.isSell ? quoteTokenAddress : raw.match.mainTokenAddress;
  return {
    to: raw.contracts.contract,
    data: encodeFunctionData({
      abi: flapAbi,
      functionName: 'swapExactInput',
      args: [
        {
          inputToken: inputAddress,
          outputToken: outputAddress,
          inputAmount: raw.inputAmount,
          minOutputAmount: raw.minOutputAmount,
          permitData: '0x',
        },
      ],
    }),
    value: isNativeToken(inputToken) ? raw.inputAmount.toString() : undefined,
  };
}

function buildOpenFourSwapTx(raw: OpenFourRawQuote, inputToken: Token): TxPayload {
  if (raw.match.isSell) {
    if (raw.quoteSide === 'exactOut') throw new Error(t('swap.openfourExactOutSellUnsupported'));
    return {
      to: raw.contracts.contract,
      data: encodeFunctionData({
        abi: openFourMemeAbi,
        functionName: 'sell',
        args: [raw.match.mainTokenAddress, raw.inputAmount, raw.minOutputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF],
      }),
    };
  }

  if (raw.quoteSide === 'exactOut') {
    return {
      to: raw.contracts.contract,
      data: encodeFunctionData({
        abi: openFourMemeAbi,
        functionName: 'buy',
        args: [raw.match.mainTokenAddress, raw.outputAmount, raw.inputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF],
      }),
      value: isNativeToken(inputToken) ? raw.inputAmount.toString() : undefined,
    };
  }

  return {
    to: raw.contracts.contract,
    data: encodeFunctionData({
      abi: openFourMemeAbi,
      functionName: 'buyByBudget',
      args: [raw.match.mainTokenAddress, raw.inputAmount, raw.minOutputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF],
    }),
    value: isNativeToken(inputToken) ? raw.inputAmount.toString() : undefined,
  };
}

function buildSwapTx(raw: InternalRawQuote, inputToken: Token): TxPayload {
  if (raw.kind === 'fourmeme') return buildFourMemeSwapTx(raw, inputToken);
  if (raw.kind === 'openfour') return buildOpenFourSwapTx(raw, inputToken);
  return buildFlapSwapTx(raw, inputToken);
}

export async function buildInternalFinalQuote(options: BuildInternalFinalQuoteOptions): Promise<FinalQuote> {
  const raw = options.quote.raw;
  if (!isInternalRawQuote(raw)) throw new Error(t('swap.unsupportedQuoteSource'));

  const spender = raw.contracts.contract;
  const inputAmount = raw.inputAmount;
  const allowance = await readAllowance(options.chainId, options.inputToken, options.account, spender);
  const needApprove = !isNativeToken(options.inputToken) && allowance < inputAmount;
  // 授权触发仍按本次输入金额判断；真正 approve 使用无限额度，减少后续重复授权。
  const approveTx = needApprove ? buildApproveTx(options.inputToken, spender, MAX_UINT256_APPROVAL) : undefined;

  return {
    finalQuoteId: `internal-${raw.kind}-${options.quote.requestKey}`,
    needApprove,
    approveTx,
    swapTx: buildSwapTx(raw, options.inputToken),
  };
}
