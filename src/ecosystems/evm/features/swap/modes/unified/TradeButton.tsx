import { SwapSubmitAction, type SwapSubmitActionProps } from '../../components/submit/SwapSubmitAction';

/** 控制器由当前交易会话持有；按钮挂载不创建报价、授权或模拟任务。 */
export function TradeButton(props: SwapSubmitActionProps) {
  return <SwapSubmitAction {...props} />;
}
