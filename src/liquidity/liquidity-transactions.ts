import { createPublicClient, custom, encodeFunctionData, erc20Abi } from 'viem';
import { getChain, toViemChain } from '../config/chains';
import { createSelectedWalletClient } from '../wallet/wallet-client';
import { applyGasOverridesToTx, type GasSpeedOverrides } from '../wallet/gas-overrides';
import type { WalletState } from '../wallet/wallet-types';
import type { LiquidityTxPlan } from './types';
import {
  buildPermit2ApproveCalldata,
  buildPermit2AllowanceArgs,
  MAX_PERMIT2_AMOUNT,
  MAX_PERMIT2_EXPIRATION,
  permit2Abi,
} from './adapters/v4/v4-permit2';

export type LiquidityApprovalRequest =
  | LiquidityErc20ApprovalRequest
  | LiquidityPermit2ApprovalRequest;

export interface LiquidityErc20ApprovalRequest {
  type?: 'erc20';
  token: `0x${string}`;
  spender: `0x${string}`;
  amount: bigint;
}

export interface LiquidityPermit2ApprovalRequest {
  type: 'permit2';
  token: `0x${string}`;
  permit2: `0x${string}`;
  spender: `0x${string}`;
  amount: bigint;
}

interface SubmitLiquidityTxOptions {
  gasOverrides?: GasSpeedOverrides;
}

function createWalletPublicClient(state: WalletState) {
  return createPublicClient({
    chain: toViemChain(getChain(state.chainId)),
    transport: custom(state.provider),
  });
}

function toBigIntValue(value?: string): bigint | undefined {
  if (!value || value === '0') return undefined;
  return BigInt(value);
}

export async function submitLiquidityTx(
  state: WalletState,
  tx: LiquidityTxPlan,
  options: SubmitLiquidityTxOptions = {},
): Promise<`0x${string}`> {
  const client = createSelectedWalletClient(state);
  const resolvedTx = applyGasOverridesToTx(tx, options.gasOverrides ?? {});
  const request: Record<string, unknown> = {
    account: state.account,
    to: resolvedTx.to,
    data: resolvedTx.data,
    value: resolvedTx.value,
  };
  const gas = toBigIntValue(resolvedTx.gas ?? resolvedTx.gasLimit);
  const gasPrice = toBigIntValue(resolvedTx.gasPrice);
  const maxFeePerGas = toBigIntValue(resolvedTx.maxFeePerGas);
  const maxPriorityFeePerGas = toBigIntValue(resolvedTx.maxPriorityFeePerGas);
  if (gas) request.gas = gas;
  if (maxFeePerGas || maxPriorityFeePerGas) {
    if (maxFeePerGas) request.maxFeePerGas = maxFeePerGas;
    if (maxPriorityFeePerGas) request.maxPriorityFeePerGas = maxPriorityFeePerGas;
  } else if (gasPrice) {
    request.gasPrice = gasPrice;
  }
  return client.sendTransaction(request as Parameters<typeof client.sendTransaction>[0]);
}

export async function submitLiquidityTxAndWait(
  state: WalletState,
  tx: LiquidityTxPlan,
  options: SubmitLiquidityTxOptions = {},
): Promise<`0x${string}`> {
  const hash = await submitLiquidityTx(state, tx, options);
  const publicClient = createWalletPublicClient(state);
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

async function buildErc20ApprovalTxIfNeeded(
  state: WalletState,
  approval: LiquidityErc20ApprovalRequest,
): Promise<LiquidityTxPlan | undefined> {
  if (approval.amount <= 0n) return undefined;
  const publicClient = createWalletPublicClient(state);
  const allowance = await publicClient.readContract({
    address: approval.token,
    abi: erc20Abi,
    functionName: 'allowance',
    args: [state.account, approval.spender],
  });
  if (allowance >= approval.amount) return undefined;

  return {
    to: approval.token,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: 'approve',
      args: [approval.spender, approval.amount],
    }),
    description: 'approve liquidity spender',
  };
}

async function buildPermit2ApprovalTxIfNeeded(
  state: WalletState,
  approval: LiquidityPermit2ApprovalRequest,
): Promise<LiquidityTxPlan | undefined> {
  if (approval.amount <= 0n) return undefined;
  const publicClient = createWalletPublicClient(state);
  const [allowance, expiration] = await publicClient.readContract({
    address: approval.permit2,
    abi: permit2Abi,
    functionName: 'allowance',
    args: buildPermit2AllowanceArgs(state.account, approval.token, approval.spender),
  });
  const now = Math.floor(Date.now() / 1000);
  const hasEnoughPermit2Allowance = allowance >= approval.amount && Number(expiration) > now + 15 * 60;
  if (hasEnoughPermit2Allowance) return undefined;

  return {
    to: approval.permit2,
    data: buildPermit2ApproveCalldata(
      approval.token,
      approval.spender,
      MAX_PERMIT2_AMOUNT,
      MAX_PERMIT2_EXPIRATION,
    ),
    description: 'approve Permit2 liquidity spender',
  };
}

async function buildApprovalTxIfNeeded(state: WalletState, approval: LiquidityApprovalRequest): Promise<LiquidityTxPlan | undefined> {
  if (approval.type === 'permit2') return buildPermit2ApprovalTxIfNeeded(state, approval);
  return buildErc20ApprovalTxIfNeeded(state, approval);
}

export async function resolveLiquidityApprovalTxs(
  state: WalletState,
  approvals: LiquidityApprovalRequest[],
): Promise<LiquidityTxPlan[]> {
  const txs: LiquidityTxPlan[] = [];
  for (const approval of approvals) {
    const tx = await buildApprovalTxIfNeeded(state, approval);
    if (tx) txs.push(tx);
  }
  return txs;
}

export async function submitLiquidityApprovalTxs(
  state: WalletState,
  approvalTxs: LiquidityTxPlan[],
  options: SubmitLiquidityTxOptions = {},
): Promise<`0x${string}`[]> {
  const publicClient = createWalletPublicClient(state);
  const approveHashes: `0x${string}`[] = [];
  for (const tx of approvalTxs) {
    const hash = await submitLiquidityTx(state, tx, options);
    // 授权交易必须确认后再提交 router/position manager 交易，否则 allowance 可能尚未生效。
    await publicClient.waitForTransactionReceipt({ hash });
    approveHashes.push(hash);
  }
  return approveHashes;
}

export async function submitLiquidityTxWithApprovals(
  state: WalletState,
  tx: LiquidityTxPlan,
  approvals: LiquidityApprovalRequest[],
  options: SubmitLiquidityTxOptions = {},
): Promise<{ approveHashes: `0x${string}`[]; txHash: `0x${string}` }> {
  const approveHashes = await submitLiquidityApprovalTxs(state, await resolveLiquidityApprovalTxs(state, approvals), options);
  return { approveHashes, txHash: await submitLiquidityTx(state, tx, options) };
}

export async function submitLiquidityTxWithApprovalsAndWait(
  state: WalletState,
  tx: LiquidityTxPlan,
  approvals: LiquidityApprovalRequest[],
  options: SubmitLiquidityTxOptions = {},
): Promise<{ approveHashes: `0x${string}`[]; txHash: `0x${string}` }> {
  const approveHashes = await submitLiquidityApprovalTxs(state, await resolveLiquidityApprovalTxs(state, approvals), options);
  return { approveHashes, txHash: await submitLiquidityTxAndWait(state, tx, options) };
}
