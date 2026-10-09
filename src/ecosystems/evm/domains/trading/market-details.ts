import type { Token } from './types';
import type { TradeTaxEvidence } from './tax-evidence';

/** 展示字段与税率、执行身份分开；progressRate 只能使用 0–1。 */
export interface MarketDetails {
  tokenAddress: string;
  progressRate?: number;
  availableAmount?: string;
  availableTokenAddress?: string;
  raisedAmount?: string;
  raisedTokenAddress?: string;
  saleRaisedAmount?: string;
}

export interface TokenTaxPolicy {
  source: 'official' | 'third-party';
  buyTaxBps?: number;
  sellTaxBps?: number;
  transferTaxBps?: number;
  /** 官方报价已经扣除的部分不能再次作为额外损耗。 */
  buyBasisBps?: number;
  sellBasisBps?: number;
  /** Pool fees apply only when the mode confirms this scope in the current route. */
  routeScope?: string;
  buyExactOutBasisBps?: number;
  sellExactOutBasisBps?: number;
}

export interface TradeTaxPolicy {
  id: string;
  showPathTax: boolean;
  probeTransferTax: boolean;
  tokens: Readonly<Record<string, TokenTaxPolicy>>;
}

export interface ResolvedTradeTaxes {
  policy: TradeTaxPolicy;
  tokenIn?: Omit<TokenTaxPolicy, 'source'>;
  tokenOut?: Omit<TokenTaxPolicy, 'source'>;
  evidence?: TradeTaxEvidence;
  thirdPartyTaxBps?: number;
  valuationTaxBps?: number;
}

export interface MarketDetailsSnapshot {
  chainId: number;
  tokenAddresses: readonly string[];
  sourceId: string;
  revision: string;
  updatedAt: number;
  status: 'ready' | 'unavailable';
  details: readonly MarketDetails[];
  /** Mode-provided fundraising pairs for the existing token selector tab. */
  pairTokens?: readonly Token[];
  taxPolicy?: TradeTaxPolicy;
}

export interface MarketDetailsContext {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
}

export interface MarketDetailsBinding {
  /** 标识必须包含部署/来源修订，不含账户、金额或交易方向。 */
  id: string;
  chainId: number;
  revision: string;
  sourceId: string;
  tokenAddresses: readonly string[];
  initial?: MarketDetailsSnapshot;
  load(context: MarketDetailsContext, signal: AbortSignal): Promise<MarketDetailsSnapshot>;
}

export interface MarketDetailsProvider {
  /** 仅选择能力，不发起 RPC。实际读取由公共调度调用 binding.load。 */
  bind(context: MarketDetailsContext): MarketDetailsBinding | undefined;
}

export function selectMarketDetails(snapshot: MarketDetailsSnapshot | undefined, tokenIn?: Token, tokenOut?: Token) {
  if (!snapshot || !tokenIn || !tokenOut || !matchesMarketContext(snapshot, { chainId: tokenIn.chainId, tokenIn, tokenOut })) return undefined;
  const hasFields = (d: MarketDetails) => d.progressRate !== undefined || d.availableAmount !== undefined
    || d.raisedAmount !== undefined || d.saleRaisedAmount !== undefined;
  const find = (token: Token) => snapshot.details.find((d) => d.tokenAddress.toLowerCase() === token.address.toLowerCase() && hasFields(d));
  return find(tokenOut) ?? find(tokenIn);
}

export function matchesMarketContext(snapshot: MarketDetailsSnapshot, context: MarketDetailsContext): boolean {
  const addresses = snapshot.tokenAddresses.map((address) => address.toLowerCase());
  return snapshot.chainId === context.chainId && context.tokenIn.chainId === context.chainId && context.tokenOut.chainId === context.chainId
    && addresses.includes(context.tokenIn.address.toLowerCase()) && addresses.includes(context.tokenOut.address.toLowerCase());
}
