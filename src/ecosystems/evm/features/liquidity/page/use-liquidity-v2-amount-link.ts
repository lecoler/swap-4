import { useEffect } from 'preact/hooks';
import type { Token } from '../../../domains/routefi/types';
import type { LiquidityPoolLookupResult } from '../types';
import { calculateV2CounterAmount } from '../liquidity-page-helpers';
import type { LiquidityTokenSide } from './use-liquidity-form-state';

interface V2AmountLinkInput {
  canBuildV2Action: boolean;
  poolResult?: LiquidityPoolLookupResult;
  tokenA?: Token;
  tokenB?: Token;
  liquidityEditedSide?: LiquidityTokenSide;
  amountA: string;
  amountB: string;
  tokenAReserve?: string;
  tokenBReserve?: string;
  setAmountA: (value: string) => void;
  setAmountB: (value: string) => void;
}

export function useLiquidityV2AmountLink(input: V2AmountLinkInput) {
  const {
    canBuildV2Action,
    poolResult,
    tokenA,
    tokenB,
    liquidityEditedSide,
    amountA,
    amountB,
    tokenAReserve,
    tokenBReserve,
    setAmountA,
    setAmountB,
  } = input;
  useEffect(() => {
    if (!canBuildV2Action || poolResult?.status !== 'exists' || !tokenA || !tokenB || !liquidityEditedSide) return;
    try {
      if (liquidityEditedSide === 'tokenA') {
        const nextAmountB = calculateV2CounterAmount({
          value: amountA,
          inputToken: tokenA,
          outputToken: tokenB,
          inputReserve: tokenAReserve,
          outputReserve: tokenBReserve,
        });
        if (nextAmountB !== undefined && nextAmountB !== amountB) setAmountB(nextAmountB);
        return;
      }
      const nextAmountA = calculateV2CounterAmount({
        value: amountB,
        inputToken: tokenB,
        outputToken: tokenA,
        inputReserve: tokenBReserve,
        outputReserve: tokenAReserve,
      });
      if (nextAmountA !== undefined && nextAmountA !== amountA) setAmountA(nextAmountA);
    } catch {
      // 输入中间态交给按钮校验展示，不在自动配比阶段打断用户输入。
    }
  }, [
    amountA,
    amountB,
    canBuildV2Action,
    liquidityEditedSide,
    poolResult,
    tokenA,
    tokenAReserve,
    tokenB,
    tokenBReserve,
  ]);
}
