import { createPublicClient, custom, encodeFunctionData, erc20Abi } from 'viem';
import { getChain, toViemChain } from '../config/chains';
import { createSelectedWalletClient } from '../wallet/wallet-client';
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

function createWalletPublicClient(state: WalletState) {
  return createPublicClient({
    chain: toViemChain(getChain(state.chainId)),
    transport: custom(state.provider),
  });
}

export async function submitLiquidityTx(state: WalletState, tx: LiquidityTxPlan): Promise<`0x${string}`> {
  const client = createSelectedWalletClient(state);
  return client.sendTransaction({
    account: state.account,
    to: tx.to,
    data: tx.data,
    value: tx.value,
  });
}

export async function submitLiquidityTxAndWait(state: WalletState, tx: LiquidityTxPlan): Promise<`0x${string}`> {
  const hash = await submitLiquidityTx(state, tx);
  const publicClient = createWalletPublicClient(state);
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

async function submitErc20ApprovalIfNeeded(
  state: WalletState,
  approval: LiquidityErc20ApprovalRequest,
): Promise<`0x${string}` | undefined> {
  if (approval.amount <= 0n) return undefined;
  const publicClient = createWalletPublicClient(state);
  const allowance = await publicClient.readContract({
    address: approval.token,
    abi: erc20Abi,
    functionName: 'allowance',
    args: [state.account, approval.spender],
  });
  if (allowance >= approval.amount) return undefined;

  const hash = await submitLiquidityTx(state, {
    to: approval.token,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: 'approve',
      args: [approval.spender, approval.amount],
    }),
    description: 'approve liquidity spender',
  });
  // 授权交易必须确认后再提交 router 交易，否则 allowance 可能尚未生效。
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

async function submitPermit2ApprovalIfNeeded(
  state: WalletState,
  approval: LiquidityPermit2ApprovalRequest,
): Promise<`0x${string}` | undefined> {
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

  const hash = await submitLiquidityTx(state, {
    to: approval.permit2,
    data: buildPermit2ApproveCalldata(
      approval.token,
      approval.spender,
      MAX_PERMIT2_AMOUNT,
      MAX_PERMIT2_EXPIRATION,
    ),
    description: 'approve Permit2 liquidity spender',
  });
  // Permit2 二层授权确认后，PositionManager 才能通过 Permit2 拉取用户代币。
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

async function submitApprovalIfNeeded(state: WalletState, approval: LiquidityApprovalRequest): Promise<`0x${string}` | undefined> {
  if (approval.type === 'permit2') return submitPermit2ApprovalIfNeeded(state, approval);
  return submitErc20ApprovalIfNeeded(state, approval);
}

export async function submitLiquidityTxWithApprovals(
  state: WalletState,
  tx: LiquidityTxPlan,
  approvals: LiquidityApprovalRequest[],
): Promise<{ approveHashes: `0x${string}`[]; txHash: `0x${string}` }> {
  const approveHashes: `0x${string}`[] = [];
  for (const approval of approvals) {
    const hash = await submitApprovalIfNeeded(state, approval);
    if (hash) approveHashes.push(hash);
  }
  return { approveHashes, txHash: await submitLiquidityTx(state, tx) };
}
