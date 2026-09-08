/** 展示契约仅包含数值和状态，不依赖链、钱包、ABI 或引擎报价。 */
export interface TokenTaxPillsView {
  buyTaxBps?: number;
  sellTaxBps?: number;
  transferTaxBps?: number;
  transferLoading?: boolean;
  transferUnavailable?: boolean;
}

export interface TaxBreakdownView {
  totalTaxBps?: number;
  pathTaxBps?: number;
  additionalTokenTaxBps?: number;
  tokenIn: TokenTaxPillsView;
  tokenOut: TokenTaxPillsView;
}

export type AutomaticTaxSource =
  | 'internal'
  | 'account-simulation'
  | 'path-simulation'
  | 'third-party'
  | 'failed'
  | 'manual';

export function hasTokenTaxPills(view: TokenTaxPillsView): boolean {
  return view.buyTaxBps !== undefined
    || view.sellTaxBps !== undefined
    || view.transferTaxBps !== undefined
    || Boolean(view.transferLoading);
}
