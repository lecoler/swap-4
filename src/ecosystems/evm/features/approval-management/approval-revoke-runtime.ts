import { getAddress, type Hex } from 'viem';
import { t } from '../../../../shared/i18n';
import type { TradeRecord } from '../../domains/history/trade-history';
import { createPublicReadClient } from '../../domains/rpc/public-read-client';
import type { Address } from '../../domains/trading/types';
import {
  notifyTxFailed,
  notifyTxSubmitted,
  notifyTxSuccess,
} from '../../domains/tx/tx-notifications';
import { readErc20Allowance } from '../../domains/wallet/allowance';
import type { ApprovalSpenderDescriptor } from '../../domains/wallet/approval-spender-registry';
import type { GasSpeedOverrides } from '../../domains/wallet/gas-overrides';
import {
  markSwapAllowanceSnapshotStale,
  writeSwapAllowanceSnapshot,
  writeSwapAllowanceUnknown,
} from '../../domains/wallet/swap-allowance-snapshot';
import { submitErc20ApprovalAmount, waitForSubmittedTxReceipt } from '../../domains/wallet/transactions';
import type { WalletState } from '../../domains/wallet/wallet-types';
import {
  readPendingApprovalRevocations,
  removePendingApprovalRevocation,
  savePendingApprovalRevocation,
} from './pending-approval-revocations';

export type RevokeApprovalResult =
  | { status: 'already-revoked'; allowance: 0n }
  | { status: 'changed'; allowance: bigint }
  | { status: 'confirmed'; allowance: bigint; txHash: `0x${string}` }
  | { status: 'reverted'; txHash: `0x${string}` }
  | { status: 'unknown'; txHash: `0x${string}` };

async function bytecode(chainId: number, address: Address): Promise<Hex> {
  return createPublicReadClient(chainId).request({
    method: 'eth_getCode',
    params: [address, 'latest'],
  }) as Promise<Hex>;
}

function matchesRegistry(
  spender: Address,
  registry: ApprovalSpenderDescriptor[],
): boolean {
  return registry.some((item) => item.address.toLowerCase() === spender.toLowerCase());
}

export async function revokeApproval(input: {
  wallet: WalletState;
  chainId: number;
  token: Address;
  spender: Address;
  expectedAllowance: bigint;
  registry: ApprovalSpenderDescriptor[];
  allowUnregisteredSpender?: boolean;
  gasOverrides?: GasSpeedOverrides;
  onTradeRecorded?: (record: TradeRecord) => void;
}): Promise<RevokeApprovalResult> {
  if (input.wallet.chainId !== input.chainId) throw new Error('WALLET_CHAIN_CHANGED');
  const token = getAddress(input.token);
  const spender = getAddress(input.spender);
  if (readPendingApprovalRevocations(input.chainId, input.wallet.account).some((entry) => (
    entry.token.toLowerCase() === token.toLowerCase()
    && entry.spender.toLowerCase() === spender.toLowerCase()
  ))) {
    throw new Error('APPROVAL_REVOKE_PENDING');
  }
  const registeredSpender = matchesRegistry(spender, input.registry);
  if (!registeredSpender && !input.allowUnregisteredSpender) {
    throw new Error('APPROVAL_SPENDER_NOT_REGISTERED');
  }
  const tokenCode = await bytecode(input.chainId, token);
  if (tokenCode === '0x') throw new Error('APPROVAL_CONTRACT_CODE_MISSING');
  if (registeredSpender && await bytecode(input.chainId, spender) === '0x') {
    throw new Error('APPROVAL_CONTRACT_CODE_MISSING');
  }

  const allowance = await readErc20Allowance({
    chainId: input.chainId,
    owner: input.wallet.account,
    token,
    spender,
  });
  if (allowance === 0n) {
    writeSwapAllowanceSnapshot({
      chainId: input.chainId,
      account: input.wallet.account,
      token,
      spender,
      allowance: 0n,
    });
    return { status: 'already-revoked', allowance: 0n };
  }
  if (allowance !== input.expectedAllowance) return { status: 'changed', allowance };

  markSwapAllowanceSnapshotStale({
    chainId: input.chainId,
    account: input.wallet.account,
    token,
    spender,
  });
  const txHash = await submitErc20ApprovalAmount({
    wallet: input.wallet,
    token,
    spender,
    amount: 0n,
    gasOverrides: input.gasOverrides,
  });
  const createdAt = Date.now();
  const id = `approval-revoke:${input.chainId}:${txHash.toLowerCase()}`;
  const title = t('Revoke approval');
  const record: TradeRecord = {
    id,
    chainId: input.chainId,
    wallet: input.wallet.account,
    type: 'approve',
    status: 'submitted',
    title,
    txHash,
    createdAt,
  };
  notifyTxSubmitted({ id, chainId: input.chainId, title, txHash, createdAt });
  input.onTradeRecorded?.(record);
  savePendingApprovalRevocation({
    chainId: input.chainId,
    account: input.wallet.account,
    token,
    spender,
    txHash,
    createdAt,
  });
  try {
    const receipt = await waitForSubmittedTxReceipt(input.wallet, txHash);
    if (receipt.status === 'reverted') {
      notifyTxFailed(id);
      input.onTradeRecorded?.({ ...record, status: 'failed' });
      removePendingApprovalRevocation(input.chainId, input.wallet.account, token, spender);
      return { status: 'reverted', txHash };
    }
  } catch {
    writeSwapAllowanceUnknown({
      chainId: input.chainId,
      account: input.wallet.account,
      token,
      spender,
    });
    return { status: 'unknown', txHash };
  }

  let confirmedAllowance: bigint;
  try {
    confirmedAllowance = await readErc20Allowance({
      chainId: input.chainId,
      owner: input.wallet.account,
      token,
      spender,
    });
    writeSwapAllowanceSnapshot({
      chainId: input.chainId,
      account: input.wallet.account,
      token,
      spender,
      allowance: confirmedAllowance,
    });
  } catch {
    writeSwapAllowanceUnknown({
      chainId: input.chainId,
      account: input.wallet.account,
      token,
      spender,
    });
    return { status: 'unknown', txHash };
  }
  removePendingApprovalRevocation(input.chainId, input.wallet.account, token, spender);
  notifyTxSuccess(id);
  input.onTradeRecorded?.({ ...record, status: 'success' });
  return { status: 'confirmed', allowance: confirmedAllowance, txHash };
}

export async function restorePendingApprovalRevocations(input: {
  wallet: WalletState;
  onSettled?: () => void;
}): Promise<void> {
  const pending = readPendingApprovalRevocations(input.wallet.chainId, input.wallet.account);
  await Promise.all(pending.map(async (entry) => {
    try {
      const receipt = await waitForSubmittedTxReceipt(input.wallet, entry.txHash);
      if (receipt.status === 'success') {
        try {
          const allowance = await readErc20Allowance({
            chainId: entry.chainId,
            owner: entry.account,
            token: entry.token,
            spender: entry.spender,
          });
          writeSwapAllowanceSnapshot({ ...entry, allowance });
        } catch {
          writeSwapAllowanceUnknown(entry);
        }
      }
      removePendingApprovalRevocation(entry.chainId, entry.account, entry.token, entry.spender);
      input.onSettled?.();
    } catch {
      // Keep the pending record until a later restore attempt can establish terminal state.
    }
  }));
}
