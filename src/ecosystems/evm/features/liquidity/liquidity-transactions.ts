import { encodeFunctionData, erc20Abi, type TransactionReceipt } from 'viem';
import { createSelectedWalletClient } from '../../domains/wallet/wallet-client';
import { applyGasOverridesToTx, type GasSpeedOverrides } from '../../domains/wallet/gas-overrides';
import type { WalletState } from '../../domains/wallet/wallet-types';
import { createPublicReadClient } from '../../domains/rpc/public-read-client';
import { normalizeEvmTxHash } from '../../domains/wallet/tx-hash';
import { resolveSubmittedGasLimit, toOptionalBigInt } from '../../domains/wallet/tx-gas';
import type { LiquidityTxPlan } from './types';
import { shouldEstimateLiquidityContractGas } from './config/dex-config';
import { resolveSwapApprovalPlan, type SwapApprovalMode } from '../../domains/wallet/swap-approval-mode';
import { getChain } from '../../config/chains';
import { sendLegacyWalletTransaction } from '../../domains/wallet/legacy-transaction';
import type { TxPayload } from '../../domains/trading/types';
import { prepareEvmTransactionForSubmission } from '../../domains/wallet/transaction-preflight';
import { t } from '../../../../shared/i18n';

export type LiquidityApprovalRequest = LiquidityErc20ApprovalRequest;

export interface LiquidityErc20ApprovalRequest {
  type?: 'erc20';
  token: `0x${string}`;
  spender: `0x${string}`;
  amount: bigint;
}

export interface LiquidityBalanceShortfall {
  token: `0x${string}`;
  requiredAmount: bigint;
  currentBalance: bigint;
}

export interface SubmitLiquidityTxOptions {
  gasOverrides?: GasSpeedOverrides;
  refreshGasPriceWei?: () => Promise<string | undefined>;
  assertBeforeWalletRequest?: () => void;
}

export async function resolveLiquidityGasOverrides(
  options: SubmitLiquidityTxOptions,
): Promise<GasSpeedOverrides> {
  if (!options.refreshGasPriceWei) return options.gasOverrides ?? {};
  try {
    const gasPrice = await options.refreshGasPriceWei();
    return gasPrice ? { gasPrice } : {};
  } catch {
    // 默认档刷新失败时交由钱包在发送瞬间补全费用，不能继续使用过期快照。
    return {};
  }
}

function toLiquidityTxPayload(tx: LiquidityTxPlan): TxPayload {
  return {
    to: tx.to,
    data: tx.data,
    value: tx.value?.toString(),
    gas: tx.gas,
    gasLimit: tx.gasLimit,
    gasPrice: tx.gasPrice,
    maxFeePerGas: tx.maxFeePerGas,
    maxPriorityFeePerGas: tx.maxPriorityFeePerGas,
  };
}

async function submitLiquidityTxOnce(
  state: WalletState,
  tx: LiquidityTxPlan,
  gasOverrides: GasSpeedOverrides,
  assertBeforeWalletRequest?: () => void,
): Promise<`0x${string}`> {
  assertBeforeWalletRequest?.();
  const resolvedTx = applyGasOverridesToTx(tx, gasOverrides);
  const transactionType = getChain(state.chainId).transactionType;
  if (transactionType === 'legacy') {
    return sendLegacyWalletTransaction(state, resolvedTx, assertBeforeWalletRequest);
  }

  const txPayload = toLiquidityTxPayload(resolvedTx);
  // 所有非批量流动性方法使用选中的内置节点执行一次预估，并统一增加 20% GasLimit 余量。
  const preparedTx = shouldEstimateLiquidityContractGas(state.chainId) && txPayload.data !== '0x'
    ? await prepareEvmTransactionForSubmission(state, txPayload)
    : txPayload;
  const client = createSelectedWalletClient(state);
  const request: Record<string, unknown> = {
    account: state.account,
    to: preparedTx.to,
    data: preparedTx.data,
    value: toOptionalBigInt(preparedTx.value),
  };
  const gas = resolveSubmittedGasLimit(preparedTx);
  const gasPrice = toOptionalBigInt(preparedTx.gasPrice);
  const maxFeePerGas = toOptionalBigInt(preparedTx.maxFeePerGas);
  const maxPriorityFeePerGas = toOptionalBigInt(preparedTx.maxPriorityFeePerGas);
  if (gas) request.gas = gas;
  if (transactionType) {
    request.type = transactionType;
    request.chain = client.chain;
  }
  if (maxFeePerGas || maxPriorityFeePerGas) {
    if (maxFeePerGas) request.maxFeePerGas = maxFeePerGas;
    if (maxPriorityFeePerGas) request.maxPriorityFeePerGas = maxPriorityFeePerGas;
  } else if (gasPrice) {
    request.gasPrice = gasPrice;
  }
  assertBeforeWalletRequest?.();
  return normalizeEvmTxHash(await client.sendTransaction(request as Parameters<typeof client.sendTransaction>[0]));
}

export async function submitLiquidityTx(
  state: WalletState,
  tx: LiquidityTxPlan,
  options: SubmitLiquidityTxOptions = {},
): Promise<`0x${string}`> {
  return submitLiquidityTxOnce(
    state,
    tx,
    await resolveLiquidityGasOverrides(options),
    options.assertBeforeWalletRequest,
  );
}

export function waitForLiquidityTxReceipt(
  chainId: number,
  hash: `0x${string}`,
): Promise<TransactionReceipt> {
  return createPublicReadClient(chainId).waitForTransactionReceipt({ hash });
}

async function submitLiquidityTxAndWait(
  state: WalletState,
  tx: LiquidityTxPlan,
  options: SubmitLiquidityTxOptions = {},
): Promise<`0x${string}`> {
  const hash = await submitLiquidityTx(state, tx, options);
  await waitForLiquidityTxReceipt(state.chainId, hash);
  return hash;
}

async function buildErc20ApprovalTxsIfNeeded(
  state: WalletState,
  approval: LiquidityErc20ApprovalRequest,
  approvalMode: SwapApprovalMode,
): Promise<LiquidityTxPlan[]> {
  if (approval.amount <= 0n) return [];
  const publicClient = createPublicReadClient(state.chainId);
  const allowance = await publicClient.readContract({
    address: approval.token,
    abi: erc20Abi,
    functionName: 'allowance',
    args: [state.account, approval.spender],
  });
  const plan = resolveSwapApprovalPlan({
    chainId: state.chainId,
    token: approval.token,
    currentAllowance: allowance,
    requiredAmount: approval.amount,
    mode: approvalMode,
  });
  return plan.steps.map(({ amount }) => ({
    to: approval.token,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: 'approve',
      args: [approval.spender, amount],
    }),
    description: amount === 0n ? 'reset liquidity spender approval' : 'approve liquidity spender',
  }));
}

async function buildApprovalTxsIfNeeded(
  state: WalletState,
  approval: LiquidityApprovalRequest,
  approvalMode: SwapApprovalMode,
): Promise<LiquidityTxPlan[]> {
  return buildErc20ApprovalTxsIfNeeded(state, approval, approvalMode);
}

export async function resolveLiquidityApprovalTxs(
  state: WalletState,
  approvals: LiquidityApprovalRequest[],
  approvalMode: SwapApprovalMode,
): Promise<LiquidityTxPlan[]> {
  const txs: LiquidityTxPlan[] = [];
  for (const approval of approvals) {
    txs.push(...await buildApprovalTxsIfNeeded(state, approval, approvalMode));
  }
  return txs;
}

export async function resolveLiquidityBalanceShortfalls(
  state: WalletState,
  approvals: LiquidityApprovalRequest[],
): Promise<LiquidityBalanceShortfall[]> {
  const requiredByToken = new Map<`0x${string}`, bigint>();
  for (const approval of approvals) {
    const token = approval.token.toLowerCase() as `0x${string}`;
    const previous = requiredByToken.get(token) ?? 0n;
    if (approval.amount > previous) requiredByToken.set(token, approval.amount);
  }
  if (!requiredByToken.size) return [];

  const publicClient = createPublicReadClient(state.chainId);
  const balances = await Promise.all(
    [...requiredByToken].map(async ([token, requiredAmount]) => ({
      token,
      requiredAmount,
      currentBalance: await publicClient.readContract({
        address: token,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [state.account],
      }),
    })),
  );
  return balances.filter(({ currentBalance, requiredAmount }) => currentBalance < requiredAmount);
}

export async function submitLiquidityApprovalTxs(
  state: WalletState,
  approvalTxs: LiquidityTxPlan[],
  options: SubmitLiquidityTxOptions = {},
): Promise<`0x${string}`[]> {
  const publicClient = createPublicReadClient(state.chainId);
  const approveHashes: `0x${string}`[] = [];
  for (const tx of approvalTxs) {
    const hash = await submitLiquidityTx(state, tx, options);
    // 授权交易必须确认后再提交 router/position manager 交易，否则 allowance 可能尚未生效。
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error(t('Transaction failed'));
    approveHashes.push(hash);
  }
  return approveHashes;
}

async function submitLiquidityApprovalsAndAssertReady(
  state: WalletState,
  approvals: LiquidityApprovalRequest[],
  approvalMode: SwapApprovalMode,
  options: SubmitLiquidityTxOptions,
): Promise<`0x${string}`[]> {
  const balanceShortfalls = await resolveLiquidityBalanceShortfalls(state, approvals);
  if (balanceShortfalls.length) throw new Error(t('Insufficient balance'));

  const approveHashes = await submitLiquidityApprovalTxs(
    state,
    await resolveLiquidityApprovalTxs(state, approvals, approvalMode),
    options,
  );
  // 授权交易确认后重新读取余额与 allowance；部分代币可能没有按请求额度落账，且等待签名期间余额也可能变化。
  const [remainingApprovals, remainingBalanceShortfalls] = await Promise.all([
    resolveLiquidityApprovalTxs(state, approvals, approvalMode),
    resolveLiquidityBalanceShortfalls(state, approvals),
  ]);
  if (remainingBalanceShortfalls.length) throw new Error(t('Insufficient balance'));
  if (remainingApprovals.length) throw new Error(t('Transaction failed'));
  return approveHashes;
}

export async function submitLiquidityTxWithApprovals(
  state: WalletState,
  tx: LiquidityTxPlan,
  approvals: LiquidityApprovalRequest[],
  approvalMode: SwapApprovalMode,
  options: SubmitLiquidityTxOptions = {},
): Promise<{ approveHashes: `0x${string}`[]; txHash: `0x${string}` }> {
  const approveHashes = await submitLiquidityApprovalsAndAssertReady(
    state,
    approvals,
    approvalMode,
    options,
  );
  return { approveHashes, txHash: await submitLiquidityTx(state, tx, options) };
}

export async function submitLiquidityTxWithApprovalsAndWait(
  state: WalletState,
  tx: LiquidityTxPlan,
  approvals: LiquidityApprovalRequest[],
  approvalMode: SwapApprovalMode,
  options: SubmitLiquidityTxOptions = {},
): Promise<{ approveHashes: `0x${string}`[]; txHash: `0x${string}` }> {
  const approveHashes = await submitLiquidityApprovalsAndAssertReady(
    state,
    approvals,
    approvalMode,
    options,
  );
  return { approveHashes, txHash: await submitLiquidityTxAndWait(state, tx, options) };
}
