import type { QuoteSourceId } from '../../../domains/quotes/quote-source';
import { SwapSubmitAction, type SwapSubmitActionProps } from '../components/submit/SwapSubmitAction';
import { PreparingSwapButton } from '../components/submit/SwapTransactionButtons';
import { SwapActionButton } from '../components/submit/SwapActionButton';
import { ErrorBanner } from '../../../../../shared/components/ErrorBanner';
import { useTradeMode } from './use-trade-mode';
import { t } from '../../../../../shared/i18n';

export function ModeTradeButton(props: SwapSubmitActionProps & { sourceId?: QuoteSourceId; modeKey?: string }) {
  const contextKey = [props.modeKey ?? '', props.input.tokenIn?.chainId, props.input.tokenOut?.chainId,
    props.input.tokenIn?.address.toLowerCase(), props.input.tokenOut?.address.toLowerCase()].join(':');
  const resource = useTradeMode(contextKey, props.sourceId);
  if (!resource.sourceId) return <SwapSubmitAction {...props} />;
  if (resource.status !== 'ready') {
    if (resource.status === 'error') return <>
      <ErrorBanner message={t('Transaction module failed to load. Please retry.')} />
      <SwapActionButton onClick={resource.retry}>{t('Retry')}</SwapActionButton>
    </>;
    return <PreparingSwapButton label={t('Preparing trade')} />;
  }
  const Button = resource.mode?.TradeButton ?? SwapSubmitAction;
  return <Button {...props} />;
}
