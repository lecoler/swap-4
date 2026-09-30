import { useEffect } from 'preact/hooks';
import type { MarketDetailsSnapshot } from '../../../domains/trading/market-details';
import { useMarketDetails } from './use-market-details';

/** 详情读取随选币加载，控制器不进入 Swap 首屏核心包。 */
export function MarketDetailsEffectHost(props: Parameters<typeof useMarketDetails>[0] & {
  onSnapshot: (snapshot: MarketDetailsSnapshot | undefined) => void;
}): null {
  const snapshot = useMarketDetails(props);
  useEffect(() => { props.onSnapshot(snapshot); }, [snapshot, props.onSnapshot]);
  return null;
}
