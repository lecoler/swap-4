export type Address = `0x${string}`;
export type QuoteSide = 'EXACT_INPUT' | 'EXACT_OUTPUT';
export type FeeMode = 'FROM_INPUT' | 'FROM_OUTPUT' | 'FROM_OUTPUT_CONVERT';

export interface TokenV2Routing {
  routerAddress: Address;
  additionalBaseAddresses: Address[];
  tokenListVersion?: string;
}
export interface Token {
  chainId: number;
  address: Address;
  symbol: string;
  name?: string;
  decimals: number;
  logoUrl?: string;
  imported?: boolean;
  importedAt?: number;
  internalListing?: boolean;
  v2Routing?: TokenV2Routing;
}

export interface RouteInfo {
  label?: string;
  path?: string[];
  protocols?: string[];
  pairAddress?: Address;
  poolAddress?: Address;
  pool?: Address;
  pair?: Address;
  lpAddress?: Address;
  riskLevel?: string;
  score?: number;
  selectedReason?: string;
  legs?: unknown[];
  branches?: unknown[];
}

export interface PreviewRequest {
  chainId: number;
  tokenIn: Address;
  tokenOut: Address;
  amountIn?: string;
  amountOut?: string;
  amountOutMin?: string;
  quoteSide: QuoteSide;
  slippageBps: number;
  feeMode: FeeMode;
  feeConfigVersion?: string;
  exactOutTaxBps?: number;
  internalIntentKey?: string;
  user?: Address;
}

export interface PreviewQuote {
  previewQuoteId: string;
  routeSnapshotKey?: string;
  quoteSide: QuoteSide;
  expectedAmountOut?: string;
  amountOutMin?: string;
  requiredAmountIn?: string;
  maxAmountIn?: string;
  requestedAmountOut?: string;
  rawExpectedAmountOut?: string;
  route?: RouteInfo;
  warnings?: string[];
  source?: string;
  cacheStatus?: string;
  ttlMs?: number;
  expiresAt?: string;
}

export interface FinalQuoteRequest extends PreviewRequest {
  previewQuoteId?: string;
  routeSnapshotKey?: string;
  user: Address;
  recipient: Address;
  deadline: string;
  feeConfigVersion: string;
  nonce: string;
}

export interface TxPayload {
  to: Address;
  data: `0x${string}`;
  value?: string;
  gas?: string;
  gasLimit?: string;
  gasPrice?: string;
  maxFeePerGas?: string;
  maxPriorityFeePerGas?: string;
  nonce?: string;
  /** 仅在 gas 模拟返回指定自定义 error selector 时使用的预广播 calldata 回退。 */
  estimateGasFallback?: {
    onRevertSelector: `0x${string}`;
    data: `0x${string}`;
  };
}

export interface FinalQuote {
  finalQuoteId: string;
  needApprove: boolean;
  approval?: {
    token: Address;
    spender: Address;
    requiredAmount: bigint;
    mode: import('../wallet/swap-approval-mode').SwapApprovalMode;
    snapshotRevision: number;
    decision: {
      plan: import('../wallet/swap-approval-mode').SwapApprovalPlan;
      allowanceContextKey: string;
      approvalDecisionKey: string;
    };
  };
  approveTxs?: TxPayload[];
  approveTx?: TxPayload;
  swapTx: TxPayload;
  expiresAt?: string;
  warnings?: string[];
}
