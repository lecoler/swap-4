import { useEffect, useRef, useState } from 'preact/hooks';
import { getFullRangeTicks, priceToUsableTick, tickToHumanPrice } from '../math/tick-price';
import type { V3SortedTokens } from '../math/v3-price';
import type { V3ManualRangeSource } from '../math/v3-range';
import { deriveV3CurrentTickFromPrice, getDefaultV3RangeMode, V3_RECOMMENDED_RANGE_PERCENT, type V3RangeMode } from '../v3-simple-add-flow';
import { formatInvertedPriceInput, formatRangePriceInput, parsePositivePriceInput, parseV3RangePercentInput } from './liquidity-input-format';

interface RangeDraft {
  mode: V3RangeMode;
  source: V3ManualRangeSource;
  lowerPrice: string;
  upperPrice: string;
  lowerTick: string;
  upperTick: string;
  initialPrice: string;
  initialPriceInverted: boolean;
  percent: number;
  customPercent: string;
}

interface RangeContext {
  key: string;
  enabled: boolean;
  tokens?: V3SortedTokens;
  tickSpacing?: number;
  poolStatus?: string;
  poolTick?: number;
  needsInitialization: boolean;
  marketPrice?: number;
  paused: boolean;
}

function emptyDraft(tickSpacing?: number): RangeDraft {
  const ticks = tickSpacing ? getFullRangeTicks(tickSpacing) : undefined;
  return {
    mode: 'full',
    source: 'price',
    lowerPrice: '',
    upperPrice: '',
    lowerTick: ticks ? String(ticks.tickLower) : '',
    upperTick: ticks ? String(ticks.tickUpper) : '',
    initialPrice: '',
    initialPriceInverted: false,
    percent: V3_RECOMMENDED_RANGE_PERCENT,
    customPercent: '',
  };
}

/** Price drafts and execution ticks change together; invalid input clears authority. */
function editPrice(
  draft: RangeDraft,
  context: RangeContext,
  side: 'lower' | 'upper',
  value: string): RangeDraft {
  let tick = '';
  if (context.tokens && context.tickSpacing && value.trim()) {
    try {
      tick = String(priceToUsableTick({
        priceToken1PerToken0: value,
        token0Decimals: context.tokens.token0.decimals,
        token1Decimals: context.tokens.token1.decimals,
        tickSpacing: context.tickSpacing,
        direction: side === 'lower' ? 'down' : 'up',
      }));
    } catch { /* Keep the draft visible, without retaining a previously valid tick. */ }
  }
  return side === 'lower'
    ? { ...draft, source: 'price', lowerPrice: value, lowerTick: tick }
    : { ...draft, source: 'price', upperPrice: value, upperTick: tick };
}

function chooseMode(
  draft: RangeDraft,
  context: RangeContext,
  price: number | undefined,
  mode: V3RangeMode,
  percent = draft.percent,
  source: 'preset' | 'custom' = 'preset'): RangeDraft {
  let next: RangeDraft = { ...draft, mode, source: 'price' };
  if (mode === 'recommended') {
    next = { ...next, percent, customPercent: source === 'preset' ? '' : next.customPercent };
  }
  if (mode === 'manual' || !context.tickSpacing) return next;
  const full = getFullRangeTicks(context.tickSpacing);
  if (mode === 'full' || !price) {
    return { ...next, lowerPrice: '', upperPrice: '', lowerTick: String(full.tickLower), upperTick: String(full.tickUpper) };
  }
  const normalized = parseV3RangePercentInput(String(percent)) ?? V3_RECOMMENDED_RANGE_PERCENT;
  // A 100% lower bound is exactly zero, represented by the protocol's minimum tick.
  next = normalized === 100
    ? { ...next, lowerPrice: '0', lowerTick: String(full.tickLower) }
    : editPrice(next, context, 'lower', formatRangePriceInput(price * (1 - normalized / 100)));
  return editPrice(next, context, 'upper', formatRangePriceInput(price * (1 + normalized / 100)));
}

export function useLiquidityV3Range(context: RangeContext) {
  const [state, setState] = useState(() => ({ key: context.key, draft: emptyDraft(context.tickSpacing) }));
  const draft = state.key === context.key ? state.draft : emptyDraft(context.tickSpacing);
  const initialPrice = context.needsInitialization ? parsePositivePriceInput(draft.initialPrice) : undefined;
  const poolPrice = context.enabled && context.tokens && context.poolTick !== undefined
    ? tickToHumanPrice({ tick: context.poolTick, token0Decimals: context.tokens.token0.decimals, token1Decimals: context.tokens.token1.decimals })
    : undefined;
  const fallbackPrice = context.poolStatus === 'exists' ? context.marketPrice : undefined;
  const currentPrice = context.needsInitialization ? initialPrice : poolPrice ?? fallbackPrice;
  const currentTick = context.enabled && context.tokens
    ? context.poolTick ?? deriveV3CurrentTickFromPrice({
      priceToken1PerToken0: context.needsInitialization ? initialPrice : fallbackPrice,
      token0Decimals: context.tokens.token0.decimals,
      token1Decimals: context.tokens.token1.decimals,
    }) : undefined;
  const lastDefaultKey = useRef('');
  const change = (update: (current: RangeDraft) => RangeDraft) => {
    setState((current) => ({ key: context.key, draft: update(current.key === context.key ? current.draft : emptyDraft(context.tickSpacing)) }));
  };

  useEffect(() => {
    if (context.paused || draft.mode === 'manual') return;
    if (!context.enabled) { lastDefaultKey.current = ''; return; }
    const priceKey = context.needsInitialization ? 'initializing' : currentPrice ?? 'none';
    const key = `${context.key}:${context.poolStatus ?? 'none'}:${priceKey}`;
    if (key === lastDefaultKey.current) return;
    lastDefaultKey.current = key;
    change((current) => chooseMode(
      current,
      context,
      currentPrice,
      getDefaultV3RangeMode({
        canBuildV3Action: context.enabled,
        hasCurrentPrice: Boolean(currentPrice),
        poolNeedsInitialization: context.needsInitialization,
      })));
  }, [context.key, context.enabled, context.paused, context.poolStatus, context.tickSpacing, context.needsInitialization, currentPrice, draft.mode]);

  return {
    draft,
    currentPrice,
    currentTick,
    controlsDisabled: Boolean(context.needsInitialization && !initialPrice),
    editPrice: (side: 'lower' | 'upper', value: string) => change((current) => editPrice(current, context, side, value)),
    editTick: (side: 'lower' | 'upper', value: string) => change((current) => {
      let price = '';
      if (context.tokens && /^-?\d+$/.test(value.trim())) {
        try {
          price = formatRangePriceInput(tickToHumanPrice({
            tick: Number(value),
            token0Decimals: context.tokens.token0.decimals,
            token1Decimals: context.tokens.token1.decimals,
          }));
        } catch { /* Invalid advanced ticks must also clear their visible price. */ }
      }
      return side === 'lower'
        ? { ...current, source: 'ticks', lowerTick: value, lowerPrice: price }
        : { ...current, source: 'ticks', upperTick: value, upperPrice: price };
    }),
    chooseMode: (mode: V3RangeMode, percent?: number) => change((current) => chooseMode(current, context, currentPrice, mode, percent)),
    editCustomPercent: (value: string) => change((current) => {
      const number = Number(value.trim());
      const customPercent = Number.isFinite(number) && number > 100 ? '100' : value;
      const percent = parseV3RangePercentInput(customPercent);
      const next = { ...current, customPercent };
      return percent === undefined ? next : chooseMode(next, context, currentPrice, 'recommended', percent, 'custom');
    }),
    editInitialPrice: (value: string, inverted = false) => change((current) => ({ ...current, initialPrice: inverted ? formatInvertedPriceInput(value) : value })),
    toggleInitialPriceDirection: () => change((current) => ({ ...current, initialPriceInverted: !current.initialPriceInverted })),
  };
}
