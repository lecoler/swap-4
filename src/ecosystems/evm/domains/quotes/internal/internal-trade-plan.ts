import { encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../../../config/chains';
import { EVM_SWAP_TRANSACTION_POLICY } from '../../../config/swap-transaction-policy';
import type { FinalQuote, Token, TxPayload } from '../../routefi/types';
import { t } from '../../../../../shared/i18n';
import {
  fourMemeHelperTradeAbi,
  fourMemeStockRouterTradeAbi,
  fourMemeTradeAbi,
} from './fourmeme-trade-abi';
import { flapTradeAbi } from './flap-trade-abi';
import { OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF } from './openfour-contracts';
import { openFourTradeAbi } from './openfour-trade-abi';
import type { FourMemeRawQuote } from './fourmeme-quote-source';
import type { FlapRawQuote } from './flap-quote-source';
import type { OpenFourRawQuote } from './openfour-quote-source';
import type { QuoteResult } from '../quote-source';
import {
  buildSwapAllowanceContextKey,
  buildSwapApprovalDecisionKey,
  ensureSwapAllowanceSnapshot,
  getSwapAllowanceSnapshot,
  refreshSwapAllowanceSnapshot,
} from '../../wallet/swap-allowance-snapshot';
import { resolveSwapApprovalPlan, type SwapApprovalMode } from '../../wallet/swap-approval-mode';

type InternalRawQuote = FourMemeRawQuote | FlapRawQuote | OpenFourRawQuote;

interface BuildInternalFinalQuoteOptions {
  chainId: number;
  quote: QuoteResult;
  inputToken: Token;
  account: `0x${string}`;
  approvalMode?: SwapApprovalMode;
  allowanceMode?: 'refresh-if-needed' | 'cache-only' | 'force';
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

function sameAddress(left: string | undefined, right: string | undefined): boolean {
  return Boolean(left && right && left.toLowerCase() === right.toLowerCase());
}

async function readAllowance(
  chainId: number,
  token: Token,
  owner: `0x${string}`,
  spender: `0x${string}`,
  mode: 'refresh-if-needed' | 'cache-only' | 'force' = 'refresh-if-needed',
): Promise<{ allowance: bigint; revision: number }> {
  if (isNativeToken(token)) return { allowance: 0n, revision: 0 };
  const context = {
    chainId,
    token: token.address,
    account: owner,
    spender,
  };
  if (mode === 'cache-only') {
    const snapshot = getSwapAllowanceSnapshot(context);
    if (snapshot.status !== 'ready') throw new Error('SWAP_ALLOWANCE_NOT_READY');
    return snapshot;
  }
  const read = mode === 'force'
    ? refreshSwapAllowanceSnapshot
    : ensureSwapAllowanceSnapshot;
  const snapshot = await read(context);
  if (snapshot.status !== 'ready') throw new Error('SWAP_ALLOWANCE_NOT_READY');
  return snapshot;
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

function buildFourMemeSwapTx(
  raw: FourMemeRawQuote,
  inputToken: Token,
  account: `0x${string}`,
): TxPayload {
  if (raw.execution === 'native-buy') {
    if (raw.match.isSell || raw.quoteSide !== 'exactIn' || !isNativeToken(inputToken)) {
      throw new Error(t('This quote source does not support the current trade.'));
    }
    if (raw.nativeBuyRoute?.kind === 'pancake-v3-stock') {
      if (
        !sameAddress(raw.nativeBuyRoute.router, raw.contracts.stockRouter)
        || !sameAddress(raw.nativeBuyRoute.factory, raw.contracts.stockV3Factory)
        || !sameAddress(raw.nativeBuyRoute.tokenMiddle, raw.match.raisedTokenAddress)
        || sameAddress(raw.nativeBuyRoute.pool, ZERO_ADDRESS)
        || !Number.isInteger(raw.nativeBuyRoute.fee)
        || raw.nativeBuyRoute.fee <= 0
        || raw.nativeBuyRoute.fee > 1_000_000
      ) {
        throw new Error(t('This quote source does not support the current trade.'));
      }
      return {
        to: raw.nativeBuyRoute.router,
        data: encodeFunctionData({
          abi: fourMemeStockRouterTradeAbi,
          functionName: 'buyMemeToken2',
          args: [
            {
              route: 'v3',
              fee: raw.nativeBuyRoute.fee,
              factory: raw.nativeBuyRoute.factory,
              tokenMiddle: raw.nativeBuyRoute.tokenMiddle,
              token: raw.match.mainTokenAddress,
              recipient: account,
              deadline: BigInt(
                Math.floor(Date.now() / 1000) + EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
              ),
              amountIn: raw.inputAmount,
              amountOutMinimum: raw.minOutputAmount,
            },
          ],
        }),
        value: raw.inputAmount.toString(),
      };
    }
    if (raw.nativeBuyRoute?.kind !== 'helper3') {
      throw new Error(t('This quote source does not support the current trade.'));
    }
    return {
      to: raw.contracts.helper,
      data: encodeFunctionData({
        abi: fourMemeHelperTradeAbi,
        functionName: 'buyWithEth',
        args: [
          0n,
          raw.match.mainTokenAddress,
          account,
          raw.inputAmount,
          raw.minOutputAmount,
        ],
      }),
      value: raw.inputAmount.toString(),
    };
  }

  if (raw.match.isSell) {
    // FourMeme 卖出合约只暴露 sellToken(amount,minFunds)，exactOut 由报价层把 inputAmount 扩为最大可支付量并锁定 minFunds。
    return {
      to: raw.contracts.contract,
      data: encodeFunctionData({
        abi: fourMemeTradeAbi,
        functionName: 'sellToken',
        args: [raw.match.mainTokenAddress, raw.inputAmount, raw.minOutputAmount],
      }),
    };
  }

  if (raw.quoteSide === 'exactOut') {
    return {
      to: raw.contracts.contract,
      data: encodeFunctionData({
        abi: fourMemeTradeAbi,
        functionName: 'buyToken',
        args: [raw.match.mainTokenAddress, raw.outputAmount, raw.inputAmount],
      }),
      value: isNativeToken(inputToken) ? raw.inputAmount.toString() : undefined,
    };
  }

  return {
    to: raw.contracts.contract,
    data: encodeFunctionData({
      abi: fourMemeTradeAbi,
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
  if (
    raw.execution === 'native-buy'
    && (
      raw.match.isSell
      || !isNativeToken(inputToken)
      || !raw.tokenInfo.nativeToQuoteSwapEnabled
    )
  ) {
    throw new Error(t('This quote source does not support the current trade.'));
  }
  const quoteTokenAddress = resolveFlapContractQuoteToken(raw);
  const inputAddress = raw.match.isSell
    ? raw.match.mainTokenAddress
    : raw.execution === 'native-buy'
      ? ZERO_ADDRESS as `0x${string}`
      : quoteTokenAddress;
  const outputAddress = raw.match.isSell ? quoteTokenAddress : raw.match.mainTokenAddress;
  return {
    to: raw.contracts.contract,
    data: encodeFunctionData({
      abi: flapTradeAbi,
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
    return {
      to: raw.contracts.contract,
      data: encodeFunctionData({
        abi: openFourTradeAbi,
        functionName: 'sell',
        args: [raw.match.mainTokenAddress, raw.inputAmount, raw.minOutputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF],
      }),
    };
  }

  if (raw.quoteSide === 'exactOut') {
    return {
      to: raw.contracts.contract,
      data: encodeFunctionData({
        abi: openFourTradeAbi,
        functionName: 'buy',
        args: [raw.match.mainTokenAddress, raw.outputAmount, raw.inputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF],
      }),
      value: isNativeToken(inputToken) ? raw.inputAmount.toString() : undefined,
    };
  }

  return {
    to: raw.contracts.contract,
    data: encodeFunctionData({
      abi: openFourTradeAbi,
      functionName: 'buyByBudget',
      args: [raw.match.mainTokenAddress, raw.inputAmount, raw.minOutputAmount, OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF],
    }),
    value: isNativeToken(inputToken) ? raw.inputAmount.toString() : undefined,
  };
}

function buildSwapTx(
  raw: InternalRawQuote,
  inputToken: Token,
  account: `0x${string}`,
): TxPayload {
  if (raw.kind === 'fourmeme') return buildFourMemeSwapTx(raw, inputToken, account);
  if (raw.kind === 'openfour') return buildOpenFourSwapTx(raw, inputToken);
  return buildFlapSwapTx(raw, inputToken);
}

function resolveInternalSpender(raw: InternalRawQuote): `0x${string}` {
  return raw.kind === 'fourmeme' && raw.execution === 'native-buy'
    ? raw.contracts.helper
    : raw.contracts.contract;
}

export async function buildInternalFinalQuote(options: BuildInternalFinalQuoteOptions): Promise<FinalQuote> {
  const raw = options.quote.raw;
  if (!isInternalRawQuote(raw)) throw new Error(t('This quote source does not support the current trade.'));

  const spender = resolveInternalSpender(raw);
  const inputAmount = raw.inputAmount;
  const allowanceSnapshot = await readAllowance(
    options.chainId,
    options.inputToken,
    options.account,
    spender,
    options.allowanceMode,
  );
  const approvalPlan = resolveSwapApprovalPlan({
    chainId: options.chainId,
    token: options.inputToken.address,
    currentAllowance: allowanceSnapshot.allowance,
    requiredAmount: inputAmount,
    mode: options.approvalMode ?? 'unlimited',
  });
  const approveTxs = approvalPlan.approvalAmounts.map((amount) => (
    buildApproveTx(options.inputToken, spender, amount)
  ));
  const needApprove = approveTxs.length > 0;
  const allowanceContext = {
    chainId: options.chainId,
    account: options.account,
    token: options.inputToken.address,
    spender,
  };
  const allowanceContextKey = buildSwapAllowanceContextKey(allowanceContext);

  return {
    finalQuoteId: `internal-${raw.kind}-${options.quote.requestKey}`,
    needApprove,
    approval: isNativeToken(options.inputToken) ? undefined : {
      token: options.inputToken.address,
      spender,
      requiredAmount: inputAmount,
      mode: options.approvalMode ?? 'unlimited',
      snapshotRevision: allowanceSnapshot.revision,
      decision: {
        plan: approvalPlan,
        allowanceContextKey,
        approvalDecisionKey: buildSwapApprovalDecisionKey({
          ...allowanceContext,
          sourceId: raw.kind,
          snapshotRevision: allowanceSnapshot.revision,
          mode: options.approvalMode ?? 'unlimited',
          requiredAmount: inputAmount,
        }),
      },
    },
    approveTxs: needApprove ? approveTxs : undefined,
    approveTx: approveTxs[0],
    swapTx: buildSwapTx(raw, options.inputToken, options.account),
  };
}
