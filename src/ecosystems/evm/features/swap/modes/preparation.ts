/** Prerequisites are owned by the current submit attempt, not by a mode's button. */
export interface TradePreparationContext {
  deadline: number;
  waitForQuote(): Promise<boolean>;
  /** Present only when the active quote has a pending route-tax prerequisite. */
  waitForTaxEvidence?: () => Promise<boolean>;
}
