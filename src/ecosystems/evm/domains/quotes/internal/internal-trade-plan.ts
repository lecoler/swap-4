import { encodeFunctionData, toFunctionSelector } from 'viem';
import { ZERO_ADDRESS } from '../../../config/chains';
import type { FinalQuote, Token, TxPayload } from '../../routefi/types';
import { t } from '../../../../../shared/i18n';
import { fourMemeHelperTradeAbi, fourMemeTradeAbi } from './fourmeme-trade-abi';
import { flapTradeAbi } from './flap-trade-abi';
import { OPEN_FOUR_OPTIONS, OPEN_FOUR_PROOF } from './openfour-contracts';
import { openFourTradeAbi } from './openfour-trade-abi';
import type { FourMemeRawQuote } from './fourmeme-quote-source';
import type { FlapRawQuote } from './flap-quote-source';
import type { OpenFourRawQuote } from './openfour-quote-source';
import { buildOpenFourCapabilityRevision } from './openfour-mapper';
import { resolveInternalExecutionRoute } from './internal-execution';
import { cheeseTradeAbi } from './cheese-trade-abi';
import { getCheeseContracts } from './cheese-contracts';
import type { CheeseRawQuote } from './cheese-quote-model';
import type { QuoteResult } from '../quote-source';
import {
  buildSwapAllowanceContextKey,
  buildSwapApprovalDecisionKey,
  ensureSwapAllowanceSnapshot,
  getSwapAllowanceSnapshot,
  refreshSwapAllowanceSnapshot,
} from '../../wallet/swap-allowance-snapshot';
import { buildErc20ApprovalTransaction } from '../../wallet/approval-transaction';
import { resolveSwapApprovalPlan, type SwapApprovalMode } from '../../wallet/swap-approval-mode';

type InternalRawQuote = FourMemeRawQuote | FlapRawQuote | OpenFourRawQuote | CheeseRawQuote;

const AUTO_FINALIZE_ABORTED_SELECTOR = toFunctionSelector('AutoFinalizeAborted()');

interface BuildInternalFinalQuoteOptions {
  chainId: number;
  quote: QuoteResult;
  inputToken: Token;
  outputToken?: Token;
  account: `0x${string}`;
  approvalMode?: SwapApprovalMode;
  allowanceMode?: 'refresh-if-needed' | 'cache-only' | 'force';
  baseSlippageBps?: number;
  recipient?: `0x${string}`;
}

function isInternalRawQuote(value: unknown): value is InternalRawQuote {
  return Boolean(value && typeof value === 'object' && 'kind' in value);
}

function isNativeToken(token: Token): boolean {
  return token.address.toLowerCase() === ZERO_ADDRESS;
}

function sameAddress(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

function requireOfficialNativeTradeIdentity(
  raw: FourMemeRawQuote | FlapRawQuote,
  inputToken: Token,
): void {
  const nativeRoute = raw.executionRoute === 'native-direct'
    || raw.executionRoute === 'fourmeme-native-bridge'
    || raw.executionRoute === 'flap-native-bridge';
  if (!nativeRoute) return;

  const direction = raw.match.isSell ? 'sell' : 'buy';
  const expectedInput = raw.match.isSell ? raw.match.mainTokenAddress : ZERO_ADDRESS;
  if (
    raw.direction !== direction
    || raw.intent.kind !== raw.kind
    || raw.intent.direction !== direction
    || raw.intent.executionRoute !== raw.executionRoute
    || (raw.executionRoute === 'native-direct' && raw.intent.settlementPreference !== 'raised')
    || (raw.executionRoute !== 'native-direct' && raw.intent.settlementPreference !== 'native')
    || raw.intent.capabilityRevision !== raw.capabilityRevision
    || !sameAddress(raw.intent.mainTokenAddress, raw.match.mainTokenAddress)
    || !sameAddress(raw.intent.actualRaisedTokenAddress, raw.actualRaisedTokenAddress)
    || !sameAddress(raw.actualRaisedTokenAddress, raw.match.raisedTokenAddress)
    || !sameAddress(raw.settlementTokenAddress, ZERO_ADDRESS)
    || !sameAddress(inputToken.address, expectedInput)
  ) throw new Error('INTERNAL_EXECUTION_IDENTITY_CHANGED');

  if (raw.kind === 'fourmeme') {
    const expectedTarget = raw.executionRoute === 'fourmeme-native-bridge'
      ? raw.contracts.helper
      : raw.contracts.contract;
    if (!sameAddress(raw.swapTarget, expectedTarget)) {
      throw new Error('INTERNAL_EXECUTION_IDENTITY_CHANGED');
    }
    return;
  }

  const expectedContractInput = raw.match.isSell ? raw.match.mainTokenAddress : ZERO_ADDRESS;
  const expectedContractOutput = raw.match.isSell ? ZERO_ADDRESS : raw.match.mainTokenAddress;
  if (
    !sameAddress(raw.swapTarget, raw.contracts.contract)
    || !sameAddress(raw.contractInputTokenAddress, expectedContractInput)
    || !sameAddress(raw.contractOutputTokenAddress, expectedContractOutput)
    || (raw.match.isSell && !sameAddress(raw.approvalSpender ?? '', raw.contracts.contract))
  ) throw new Error('INTERNAL_EXECUTION_IDENTITY_CHANGED');
}

function requireOpenFourTradeIdentity(
  chainId: number,
  raw: OpenFourRawQuote,
  inputToken: Token,
  account: `0x${string}`,
): void {
  const direction = raw.match.isSell ? 'sell' : 'buy';
  const expectedRoute = resolveInternalExecutionRoute({
    chainId,
    kind: 'openfour',
    actualRaisedTokenAddress: raw.actualRaisedTokenAddress,
    settlementPreference: 'raised',
  });
  const expectedSettlement = expectedRoute === 'native-direct'
    ? ZERO_ADDRESS
    : raw.actualRaisedTokenAddress;
  const expectedInput = raw.match.isSell
    ? raw.match.mainTokenAddress
    : expectedSettlement;
  const expectedCapabilityRevision = buildOpenFourCapabilityRevision({
    chainId,
    match: raw.match,
    runtime: raw.runtime,
  });
  if (
    raw.direction !== direction
    || raw.executionRoute !== expectedRoute
    || raw.intent.kind !== 'openfour'
    || raw.intent.direction !== direction
    || raw.intent.executionRoute !== expectedRoute
    || raw.intent.settlementPreference !== 'raised'
    || raw.intent.capabilityRevision !== raw.capabilityRevision
    || raw.capabilityRevision !== expectedCapabilityRevision
    || !sameAddress(raw.intent.mainTokenAddress, raw.match.mainTokenAddress)
    || !sameAddress(raw.intent.actualRaisedTokenAddress, raw.actualRaisedTokenAddress)
    || !sameAddress(raw.match.raisedTokenAddress, raw.actualRaisedTokenAddress)
    || !sameAddress(raw.runtime.token ?? '', raw.match.mainTokenAddress)
    || !sameAddress(raw.runtime.quoteAsset ?? '', raw.actualRaisedTokenAddress)
    || !sameAddress(raw.settlementTokenAddress, expectedSettlement)
    || !sameAddress(raw.swapTarget, raw.contracts.contract)
    || !sameAddress(raw.approvalSpender, raw.contracts.contract)
    || !sameAddress(inputToken.address, expectedInput)
    || !raw.recipient
    || !sameAddress(raw.recipient, account)
  ) throw new Error('OPENFOUR_EXECUTION_IDENTITY_CHANGED');
}

function resolveCheeseTradeContract(
  chainId: number,
  raw: CheeseRawQuote,
  inputToken: Token,
): `0x${string}` {
  const contracts = getCheeseContracts(chainId);
  if (!contracts) throw new Error('CHEESE_UNSUPPORTED_CHAIN');
  if (
    inputToken.chainId !== chainId
    || raw.quoteSide !== 'exactIn'
    || raw.runtime.state !== 0
    || !sameAddress(raw.runtime.token, raw.match.mainTokenAddress)
    || !sameAddress(raw.runtime.quoteToken, raw.match.raisedTokenAddress)
  ) {
    throw new Error('CHEESE_TRADE_IDENTITY_CHANGED');
  }

  const expectedInput = raw.match.isSell ? raw.runtime.token : raw.runtime.quoteToken;
  if (!sameAddress(inputToken.address, expectedInput)) {
    throw new Error('CHEESE_INPUT_TOKEN_CHANGED');
  }
  return contracts.contract;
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

function buildFourMemeSwapTx(raw: FourMemeRawQuote, inputToken: Token): TxPayload {
  if (raw.executionRoute === 'fourmeme-native-bridge') {
    if (!raw.recipient) throw new Error('FOURMEME_RECIPIENT_MISSING');
    if (raw.quoteSide !== 'exactIn') throw new Error('FOURMEME_NATIVE_EXACT_OUT_UNSUPPORTED');
    if (raw.match.isSell) {
      return {
        to: raw.swapTarget,
        data: encodeFunctionData({
          abi: fourMemeHelperTradeAbi,
          functionName: 'sellForEth',
          // 当前生产 Helper 的显式 from/to 重载会对普通钱包回滚 `TO`；
          // 官方无费率重载以 msg.sender 同时作为来源和 BNB 接收方。
          args: [0n, raw.match.mainTokenAddress, raw.inputAmount, raw.minOutputAmount],
        }),
      };
    }
    return {
      to: raw.swapTarget,
      data: encodeFunctionData({
        abi: fourMemeHelperTradeAbi,
        functionName: 'buyWithEth',
        args: [0n, raw.match.mainTokenAddress, raw.recipient, raw.inputAmount, raw.minOutputAmount],
      }),
      value: raw.inputAmount.toString(),
    };
  }
  if (raw.match.isSell) {
    // FourMeme 卖出合约只暴露 sellToken(amount,minFunds)，exactOut 由报价层把 inputAmount 扩为最大可支付量并锁定 minFunds。
    return {
      to: raw.swapTarget,
      data: encodeFunctionData({
        abi: fourMemeTradeAbi,
        functionName: 'sellToken',
        args: [raw.match.mainTokenAddress, raw.inputAmount, raw.minOutputAmount],
      }),
    };
  }

  if (raw.quoteSide === 'exactOut') {
    return {
      to: raw.swapTarget,
      data: encodeFunctionData({
        abi: fourMemeTradeAbi,
        functionName: 'buyToken',
        args: [raw.match.mainTokenAddress, raw.outputAmount, raw.inputAmount],
      }),
      value: isNativeToken(inputToken) ? raw.inputAmount.toString() : undefined,
    };
  }

  return {
    to: raw.swapTarget,
    data: encodeFunctionData({
      abi: fourMemeTradeAbi,
      functionName: 'buyTokenAMAP',
      args: [raw.match.mainTokenAddress, raw.inputAmount, raw.minOutputAmount],
    }),
    value: isNativeToken(inputToken) ? raw.inputAmount.toString() : undefined,
  };
}

function buildFlapSwapTx(raw: FlapRawQuote): TxPayload {
  return {
    to: raw.swapTarget,
    data: encodeFunctionData({
      abi: flapTradeAbi,
      functionName: 'swapExactInput',
      args: [
        {
          inputToken: raw.contractInputTokenAddress,
          outputToken: raw.contractOutputTokenAddress,
          inputAmount: raw.inputAmount,
          minOutputAmount: raw.minOutputAmount,
          permitData: '0x',
        },
      ],
    }),
    value: sameAddress(raw.contractInputTokenAddress, ZERO_ADDRESS)
      ? raw.inputAmount.toString()
      : undefined,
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

function buildCheeseSwapTx(
  raw: CheeseRawQuote,
  inputToken: Token,
  tradeContract: `0x${string}`,
): TxPayload {
  if (raw.match.isSell) {
    return {
      to: tradeContract,
      data: encodeFunctionData({
        abi: cheeseTradeAbi,
        functionName: 'sellBondingCurve',
        args: [raw.runtime.fundManager, raw.inputAmount, raw.minOutputAmount],
      }),
    };
  }

  const args = [raw.runtime.fundManager, raw.inputAmount, raw.minOutputAmount] as const;
  return {
    to: tradeContract,
    data: encodeFunctionData({
      abi: cheeseTradeAbi,
      functionName: 'buyBondingCurveAndGraduate',
      args,
    }),
    value: isNativeToken(inputToken) ? raw.inputAmount.toString() : undefined,
    estimateGasFallback: {
      onRevertSelector: AUTO_FINALIZE_ABORTED_SELECTOR,
      data: encodeFunctionData({
        abi: cheeseTradeAbi,
        functionName: 'buyBondingCurve',
        args,
      }),
    },
  };
}

function buildSwapTx(
  raw: InternalRawQuote,
  inputToken: Token,
  cheeseTradeContract?: `0x${string}`,
): TxPayload {
  if (raw.kind === 'fourmeme') return buildFourMemeSwapTx(raw, inputToken);
  if (raw.kind === 'openfour') return buildOpenFourSwapTx(raw, inputToken);
  if (raw.kind === 'flap') return buildFlapSwapTx(raw);
  if (!cheeseTradeContract) throw new Error('CHEESE_UNSUPPORTED_CHAIN');
  return buildCheeseSwapTx(raw, inputToken, cheeseTradeContract);
}

export async function buildInternalFinalQuote(options: BuildInternalFinalQuoteOptions): Promise<FinalQuote> {
  const raw = options.quote.raw;
  if (
    raw
    && typeof raw === 'object'
    && (raw as { executionProvider?: unknown }).executionProvider === 'bsc-internal-aggregator-v1'
  ) {
    if (!options.outputToken) throw new Error('BSC_INTERNAL_AGGREGATOR_OUTPUT_TOKEN_MISSING');
    const { buildBscInternalAggregatorFinalQuote } = await import(
      './aggregator/bsc-internal-aggregator-final-quote',
    );
    return buildBscInternalAggregatorFinalQuote({
      chainId: options.chainId,
      quote: options.quote,
      inputToken: options.inputToken,
      outputToken: options.outputToken,
      account: options.account,
      recipient: options.recipient,
      effectiveSlippageBps: options.baseSlippageBps,
      approvalMode: options.approvalMode,
      allowanceMode: options.allowanceMode,
    });
  }
  if (!isInternalRawQuote(raw)) throw new Error(t('This quote source does not support the current trade.'));

  if (raw.kind === 'fourmeme' || raw.kind === 'flap') {
    requireOfficialNativeTradeIdentity(raw, options.inputToken);
  }
  if (raw.kind === 'openfour') {
    requireOpenFourTradeIdentity(options.chainId, raw, options.inputToken, options.account);
  }

  const cheeseTradeContract = raw.kind === 'cheese'
    ? resolveCheeseTradeContract(options.chainId, raw, options.inputToken)
    : undefined;
  const explicitSpender = raw.kind === 'fourmeme' || raw.kind === 'flap' || raw.kind === 'openfour'
    ? raw.approvalSpender
    : undefined;
  if (
    raw.kind === 'fourmeme'
    && raw.executionRoute === 'fourmeme-native-bridge'
    && raw.match.isSell
    && !raw.approvalSpender
  ) throw new Error('FOURMEME_APPROVAL_SPENDER_MISSING');
  const spender = cheeseTradeContract ?? explicitSpender ?? raw.contracts.contract;
  if (
    !isNativeToken(options.inputToken)
    && (!spender || sameAddress(spender, ZERO_ADDRESS))
  ) throw new Error('INTERNAL_APPROVAL_SPENDER_MISSING');
  if (
    raw.kind === 'fourmeme'
    && raw.executionRoute === 'fourmeme-native-bridge'
    && (!raw.recipient || !sameAddress(raw.recipient, options.account))
  ) throw new Error('FOURMEME_RECIPIENT_CHANGED');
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
    buildErc20ApprovalTransaction(options.inputToken.address, spender, amount)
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
    swapTx: buildSwapTx(raw, options.inputToken, cheeseTradeContract),
  };
}
