import type { ComponentType } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { QuoteSourceId } from '../../../domains/quotes/quote-source';
import { SwapSubmitAction, type SwapSubmitActionProps } from '../components/submit/SwapSubmitAction';
import { PreparingSwapButton } from '../components/submit/SwapTransactionButtons';
import { getSwapQuoteRegistry } from '../page/quote-registry-runtime';
import { t } from '../../../../../shared/i18n';

export function ModeTradeButton(props: SwapSubmitActionProps & { sourceId?: QuoteSourceId; modeKey?: string }) {
  const contextKey = [props.modeKey ?? '', props.input.tokenIn?.chainId, props.input.tokenOut?.chainId,
    props.input.tokenIn?.address.toLowerCase(), props.input.tokenOut?.address.toLowerCase()].join(':');
  const retainedSource = useRef<{ contextKey: string; sourceId?: QuoteSourceId }>({ contextKey: '' });
  if (retainedSource.current.contextKey !== contextKey) retainedSource.current = { contextKey };
  if (props.sourceId) retainedSource.current.sourceId = props.sourceId;
  // 金额和滑点刷新会暂时清空 quote，不能因此卸载模式按钮。只保留组件来源，
  // 其表单、授权与提交状态仍消费当前 props；切换链、币对或模式立即隔离。
  const sourceId = props.sourceId ?? retainedSource.current.sourceId;
  const [loaded, setLoaded] = useState<{
    sourceId: QuoteSourceId;
    Button: ComponentType<SwapSubmitActionProps>;
  }>();
  useEffect(() => {
    if (!sourceId) return;
    let active = true;
    void getSwapQuoteRegistry().get(sourceId).then(async (source) => {
      const mode = await source?.loadMode?.();
      if (active) setLoaded({ sourceId, Button: mode?.TradeButton ?? SwapSubmitAction });
    }).catch(() => {
      // 加载失败维持不可提交状态；切换交易上下文后可重新加载。
    });
    return () => { active = false; };
  }, [sourceId]);
  if (!sourceId) return <SwapSubmitAction {...props} />;
  if (loaded?.sourceId !== sourceId) return <PreparingSwapButton label={t('Preparing trade')} />;
  const Button = loaded.Button;
  return <Button {...props} />;
}
