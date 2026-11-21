export const SUPPORTED_EVM_STORAGE_CHAIN_IDS = [56, 8453, 1, 42161, 860621, 196, 4663] as const;

export const EVM_LOCAL_STORAGE_PREFIXES = {
  swapTokenSelection: 'w.swapTokens.v1:',
  tradeHistory: 'w:tx-history:',
  bscLimitTargetPrice: 'w.bscLimitTargetPrice.v1:',
  pendingApprovalRevocations: 'w.pendingApprovalRevocations.v1:',
  swapApprovalSubmission: 'w.swapApprovalSubmission.v1:',
  routefiSubmission: 'w.routefiSubmission.v1:',
  unifiedSubmission: 'w.unifiedSubmission.v1:',
  aggregatorSubmission: 'w.swapAggregatorSubmission.v1:',
  tokenMetadata: 'w.tokenMetadata.v2:',
} as const;

export function evmSwapTokenSelectionKey(chainId: number): string {
  return `${EVM_LOCAL_STORAGE_PREFIXES.swapTokenSelection}${chainId}`;
}

export function evmTradeHistoryKey(chainId: number, account: string): string {
  return `${EVM_LOCAL_STORAGE_PREFIXES.tradeHistory}${chainId}:${account.toLowerCase()}`;
}

export function bscLimitTargetPriceKey(maker: string, orderHash: string): string {
  return EVM_LOCAL_STORAGE_PREFIXES.bscLimitTargetPrice + maker.toLowerCase() + ':' + orderHash.toLowerCase();
}

export function pendingApprovalRevocationsKey(chainId: number, account: string): string {
  return `${EVM_LOCAL_STORAGE_PREFIXES.pendingApprovalRevocations}${chainId}:${account.toLowerCase()}`;
}

export function swapApprovalSubmissionKey(chainId: number, account: string): string {
  return `${EVM_LOCAL_STORAGE_PREFIXES.swapApprovalSubmission}${chainId}:${account.toLowerCase()}`;
}

export function routefiSubmissionKey(chainId: number, account: string): string {
  return `${EVM_LOCAL_STORAGE_PREFIXES.routefiSubmission}${chainId}:${account.toLowerCase()}`;
}

export function unifiedSubmissionKey(chainId: number, account: string): string {
  return `${EVM_LOCAL_STORAGE_PREFIXES.unifiedSubmission}${chainId}:${account.toLowerCase()}`;
}

export function aggregatorSubmissionKey(chainId: number, account: string): string {
  return `${EVM_LOCAL_STORAGE_PREFIXES.aggregatorSubmission}${chainId}:${account.toLowerCase()}`;
}

export function tokenMetadataKey(chainId: number): string {
  return `${EVM_LOCAL_STORAGE_PREFIXES.tokenMetadata}${chainId}`;
}
