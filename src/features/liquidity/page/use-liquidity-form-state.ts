import { useState } from 'preact/hooks';
import type { Token } from '../../../domains/routefi/types';
import { applyTokenPairSelection } from '../../../domains/tokens/token-pair-selection';

export type LiquidityTokenSide = 'tokenA' | 'tokenB';

export function useLiquidityFormState() {
  const [tokenA, setTokenA] = useState<Token>();
  const [tokenB, setTokenB] = useState<Token>();
  const [selectorSide, setSelectorSide] = useState<LiquidityTokenSide | null>(null);
  const [amountA, setAmountA] = useState('');
  const [amountB, setAmountB] = useState('');
  const [liquidityEditedSide, setLiquidityEditedSide] = useState<LiquidityTokenSide>();
  const [removePercent, setRemovePercent] = useState('100');
  const [selectedPositionId, setSelectedPositionId] = useState('');
  const selectedToken = selectorSide === 'tokenA' ? tokenA : tokenB;

  const selectToken = (token: Token) => {
    if (selectorSide === 'tokenA') {
      const nextPair = applyTokenPairSelection({ first: tokenA, second: tokenB }, 'first', token);
      setTokenA(nextPair.first);
      setTokenB(nextPair.second);
    }
    if (selectorSide === 'tokenB') {
      const nextPair = applyTokenPairSelection({ first: tokenA, second: tokenB }, 'second', token);
      setTokenA(nextPair.first);
      setTokenB(nextPair.second);
    }
    setSelectorSide(null);
  };

  return {
    tokenA,
    tokenB,
    setTokenA,
    setTokenB,
    selectorSide,
    setSelectorSide,
    amountA,
    amountB,
    setAmountA,
    setAmountB,
    liquidityEditedSide,
    setLiquidityEditedSide,
    removePercent,
    setRemovePercent,
    selectedPositionId,
    setSelectedPositionId,
    selectedToken,
    selectToken,
  };
}
