import { formatPercentFromBps } from '../../format/percent';
import { LoadingInline } from '../LoadingInline';
import { Tooltip } from '../Tooltip';
import { HelpCircleIcon } from '../HelpCircleIcon';
import { t } from '../../i18n';
import { TaxPill } from './TaxPill';
import { hasTokenTaxPills, type TokenTaxPillsView, type TaxBreakdownView, type AutomaticTaxSource } from './tax-view';

export interface TradeTaxPillsData {
  status: string;
  buyTaxBps: number | null;
  sellTaxBps: number | null;
  transferTaxBps: number | null;
}
export interface SwapTaxDetailsViewProps {
  internalTaxResult?: TradeTaxPillsData;
  showHandlerTax: boolean;
  showAdditionalTokenTax: boolean;
  totalTaxVisible: boolean;
  breakdown: TaxBreakdownView;
  source: AutomaticTaxSource;
  tokenInSymbol?: string;
  tokenOutSymbol?: string;
  pathLabel: string;
  taxBreakdownExpanded: boolean;
  onToggle: () => void;
  taxLoading?: boolean;
  taxDetails?: TradeTaxPillsData | null;
  additionalTaxBps?: number;
  additionalTokenTaxLoading: boolean;
  onchain: boolean;
  onchainLoading: boolean;
}

function formatOptionalTaxBps(bps: number | null): string {
  return bps === null ? '--' : formatPercentFromBps(bps);
}

function TaxPills(props: {
  result?: TradeTaxPillsData | null;
  loading?: boolean;
  showEmpty?: boolean;
  valueOnly?: boolean;
  hideTransfer?: boolean;
}) {
  if (!props.result && !props.showEmpty) return props.loading ? <LoadingInline label={t('Checking tax')} /> : null;
  const emptyValue = '-';
  if (props.valueOnly) {
    return (
      <span class={`tax-pill-row${props.result?.status === 'failed' ? ' tax-pill-row-failed' : ''}`}>
        <span>{props.result ? formatOptionalTaxBps(props.result.buyTaxBps) : emptyValue}</span>
        {props.loading ? <LoadingInline label={t('Checking tax')} /> : null}
      </span>
    );
  }
  return (
    <span class={`tax-pill-row${props.result?.status === 'failed' ? ' tax-pill-row-failed' : ''}`}>
      <TaxPill kind="buy" label={t('Buy')} value={props.result ? formatOptionalTaxBps(props.result.buyTaxBps) : emptyValue} />
      <TaxPill kind="sell" label={t('Sell')} value={props.result ? formatOptionalTaxBps(props.result.sellTaxBps) : emptyValue} />
      {!props.hideTransfer ? (
        <TaxPill kind="transfer" label={t('Transfer')} value={props.result ? formatOptionalTaxBps(props.result.transferTaxBps) : emptyValue} />
      ) : null}
      {props.loading ? <LoadingInline label={t('Checking tax')} /> : null}
    </span>
  );
}

function UnifiedTokenTaxPills(props: { view: TokenTaxPillsView }) {
  const showTransfer = props.view.transferTaxBps !== undefined
    || props.view.transferLoading
    || props.view.transferUnavailable;
  return (
    <span class="tax-pill-row unified-token-tax-pills">
      {props.view.buyTaxBps !== undefined ? (
        <TaxPill kind="buy" label={t('Buy')} value={formatPercentFromBps(props.view.buyTaxBps)} />
      ) : null}
      {props.view.sellTaxBps !== undefined ? (
        <TaxPill kind="sell" label={t('Sell')} value={formatPercentFromBps(props.view.sellTaxBps)} />
      ) : null}
      {showTransfer ? (
        <TaxPill
          kind="transfer"
          label={t('Transfer')}
          value={props.view.transferLoading
              ? <LoadingInline label={t('Checking tax')} />
              : props.view.transferTaxBps !== undefined
                ? formatPercentFromBps(props.view.transferTaxBps)
                : '-'}
        />
      ) : null}
    </span>
  );
}

function HandlerTaxRateLabel() {
  return (
    <span class="detail-label-with-help">
      <span>{t('Tax')}</span>
      <Tooltip
        className="tax-rate-help"
        label={t('Tax rate info')}
        content={
          <>
            <span class="tooltip-line">{t('Calculated by simulated trades')}</span>
            <span class="tooltip-line">{t('For reference only')}</span>
          </>
        }
      >
        <HelpCircleIcon />
      </Tooltip>
    </span>
  );
}

function AdditionalTokenTaxLabel() {
  return (
    <span class="detail-label-with-help">
      <span>{t('Additional token transaction tax')}</span>
      <Tooltip
        className="additional-token-tax-help"
        label={t('Additional token transaction tax info')}
        content={t('Charged by this token project. It may vary based on profit, holding period, trade amount, or trade scenario. The actual rate may change dynamically; refer to the token project documentation.')}
      >
        <HelpCircleIcon />
      </Tooltip>
    </span>
  );
}

function UnifiedTotalTaxLabel(props: { tokenInSymbol: string; tokenOutSymbol: string }) {
  return (
    <span class="detail-label-with-help">
      <span>{t('Total tax')}</span>
      <Tooltip
        className="unified-total-tax-help"
        label={t('Total tax info')}
        content={`${props.tokenInSymbol} → ${props.tokenOutSymbol} ${t('Tax required for this path trade')}`}
      >
        <HelpCircleIcon />
      </Tooltip>
    </span>
  );
}

function UnifiedPathTaxLabel(props: { path: string }) {
  return (
    <span class="detail-label-with-help">
      <span>{props.path}</span>
      <Tooltip
        className="unified-path-tax-help"
        label={`${props.path} ${t('Basic path tax info')}`}
        content={t(
          "{{path}} This path's base transaction tax.\nCalculated through a simulated trade and provided for reference only.",
          { path: props.path },
        )}
      >
        <HelpCircleIcon />
      </Tooltip>
    </span>
  );
}

function unifiedTaxSourceColorClass(source: AutomaticTaxSource): string {
  if (source === 'account-simulation') return 'tax-pill tax-pill-buy';
  if (source === 'path-simulation') return 'tax-pill unified-tax-source-simulator';
  if (source === 'third-party') return 'tax-pill tax-pill-transfer';
  if (source === 'failed') return 'tax-pill tax-pill-sell';
  return 'tax-pill unified-tax-source-manual';
}

export function SwapTaxDetailsView(props: SwapTaxDetailsViewProps) {
  const { internalTaxResult, showHandlerTax, showAdditionalTokenTax, totalTaxVisible, breakdown, source, tokenInSymbol, tokenOutSymbol, pathLabel, taxBreakdownExpanded, onToggle, taxLoading, taxDetails, additionalTaxBps, additionalTokenTaxLoading, onchain, onchainLoading } = props;
  return internalTaxResult || showHandlerTax || showAdditionalTokenTax || totalTaxVisible ? (
      <>
        {internalTaxResult ? (
          <div class="detail-row">
            <span>{t('Tax')}</span>
            <strong class="detail-value handler-tax-value">
              <TaxPills result={internalTaxResult} hideTransfer />
            </strong>
          </div>
        ) : null}
        {totalTaxVisible ? (
          <>
            <div class="detail-row unified-tax-total-row">
              <UnifiedTotalTaxLabel
                tokenInSymbol={tokenInSymbol ?? 'A'}
                tokenOutSymbol={tokenOutSymbol ?? 'B'}
              />
              <strong class="detail-value unified-tax-total-value">
                <span
                  class={`unified-tax-number unified-tax-source-pill ${unifiedTaxSourceColorClass(source)}`}
                  data-tax-source={source}
                >
                  {breakdown.totalTaxBps !== undefined
                    ? formatPercentFromBps(breakdown.totalTaxBps)
                    : '--'}
                </span>
                <button
                  class={`unified-tax-toggle${taxBreakdownExpanded ? ' expanded' : ''}`}
                  type="button"
                  aria-controls="unified-tax-breakdown"
                  aria-expanded={taxBreakdownExpanded}
                  aria-label={taxBreakdownExpanded ? t('Collapse tax details') : t('Expand tax details')}
                  onClick={onToggle}
                >
                  <span class="chevron-icon" aria-hidden="true" />
                </button>
              </strong>
            </div>
            <div
              class={`unified-tax-breakdown${taxBreakdownExpanded ? ' expanded' : ''}`}
              id="unified-tax-breakdown"
              aria-hidden={!taxBreakdownExpanded}
              inert={!taxBreakdownExpanded}
            >
              <div class="unified-tax-breakdown-inner">
                <div class="detail-row">
                  <UnifiedPathTaxLabel path={pathLabel} />
                  <strong class="unified-tax-number">
                    {breakdown.pathTaxBps !== undefined
                      ? formatPercentFromBps(breakdown.pathTaxBps)
                      : taxLoading
                        ? <LoadingInline label={t('Checking tax')} />
                        : '--'}
                  </strong>
                </div>
                <div class="detail-row">
                  <AdditionalTokenTaxLabel />
                  <strong class="detail-value additional-token-tax-value unified-tax-number">
                    {breakdown.additionalTokenTaxBps !== undefined
                      ? formatPercentFromBps(breakdown.additionalTokenTaxBps)
                      : additionalTokenTaxLoading
                        ? <LoadingInline label={t('Checking tax')} />
                        : '--'}
                  </strong>
                </div>
                {hasTokenTaxPills(breakdown.tokenIn) ? (
                  <div class="detail-row unified-token-tax-row">
                    <span>{tokenInSymbol ?? 'A'}</span>
                    <strong class="detail-value handler-tax-value">
                      <UnifiedTokenTaxPills view={breakdown.tokenIn} />
                    </strong>
                  </div>
                ) : null}
                {hasTokenTaxPills(breakdown.tokenOut) ? (
                  <div class="detail-row unified-token-tax-row">
                    <span>{tokenOutSymbol ?? 'B'}</span>
                    <strong class="detail-value handler-tax-value">
                      <UnifiedTokenTaxPills view={breakdown.tokenOut} />
                    </strong>
                  </div>
                ) : null}
              </div>
            </div>
          </>
        ) : showHandlerTax ? (
          <div class="detail-row">
            <HandlerTaxRateLabel />
            <strong class={`detail-value handler-tax-value${taxDetails?.status === 'failed' ? ' handler-tax-failed' : ''}`}>
              <TaxPills
                result={taxDetails}
                loading={Boolean(taxLoading || (onchainLoading && !taxDetails))}
                showEmpty={onchain}
              />
            </strong>
          </div>
        ) : null}
        {!totalTaxVisible && showAdditionalTokenTax ? (
          <div class="detail-row">
            <AdditionalTokenTaxLabel />
            <strong class="detail-value additional-token-tax-value">
              {additionalTaxBps !== undefined
                ? formatPercentFromBps(additionalTaxBps)
                : additionalTokenTaxLoading
                  ? <LoadingInline label={t('Checking tax')} />
                  : '--'}
            </strong>
          </div>
        ) : null}
      </>
    ) : null;
}
