import type { ComponentType } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { QuoteSourceId } from '../../../domains/quotes/quote-source';
import { SwapSubmitAction, type SwapSubmitActionProps } from '../components/submit/SwapSubmitAction';
import { PreparingSwapButton } from '../components/submit/SwapTransactionButtons';
import { getSwapQuoteRegistry } from '../page/quote-registry-runtime';
import { t } from '../../../../../shared/i18n';

export function ModeTradeButton(props: SwapSubmitActionProps & { sourceId?: QuoteSourceId }) {
  const [loaded, setLoaded] = useState<{
    sourceId: QuoteSourceId;
    Button: ComponentType<SwapSubmitActionProps>;
  }>();
  useEffect(() => {
    const sourceId = props.sourceId;
    if (!sourceId) return;
    let active = true;
    void getSwapQuoteRegistry().get(sourceId).then(async (source) => {
      const mode = await source?.loadMode?.();
      if (active) setLoaded({ sourceId, Button: mode?.TradeButton ?? SwapSubmitAction });
    }).catch(() => {
      // 加载失败维持不可提交状态；切换交易上下文后可重新加载。
    });
    return () => { active = false; };
  }, [props.sourceId]);
  if (!props.sourceId) return <SwapSubmitAction {...props} />;
  if (loaded?.sourceId !== props.sourceId) return <PreparingSwapButton label={t('Preparing trade')} />;
  const Button = loaded.Button;
  return <Button {...props} />;
}
