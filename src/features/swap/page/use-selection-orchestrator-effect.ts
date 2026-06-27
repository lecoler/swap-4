import { useEffect, type Dispatch, type StateUpdater } from 'preact/hooks';
import { getChain } from '../../../config/chains';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import type { InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import { buildRouteFiQuoteResultFromRaw } from '../../../domains/quotes/routefi-onchain-quote-source';
import { executeAggregateReadPlan } from '../../../domains/rpc/aggregate-read-plan';
import type { RouteFiOnchainQuoteResult } from '../../../domains/routefi/onchain/types';
import type { Address, Token } from '../../../domains/routefi/types';
import { tokenKey } from '../../../domains/tokens/token-selector-model';
import { buildQuoteCacheKey, setCachedPreview } from '../quote/quote-cache';
import { buildQuoteRate, type QuoteRate } from '../quote/quote-estimate';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import { buildPreviewRequest } from '../quote/quote-mapping';
import { resolveSeedAmount } from '../core/seed-amount';
import { buildRouteFiModeInitPlan, buildRouteFiSeedContext } from '../modes/routefi/routefi-mode-init';
import { runSelectionOrchestrator, type SwapMode } from '../orchestration/swap-mode-orchestrator';
import {
  isAbortError,
  isInternalSwapMode,
  scheduleSelectionOrchestratorIdle,
} from './swap-page-helpers';
import type { InternalModeInitState } from './swap-page-types';

interface SelectionOrchestratorEffectInput {
  chainId: number;
  tokenIn?: Token;
  tokenOut?: Token;
  owner?: Address;
  tokenSelectionReady: boolean;
  selectionPoolTypeKey: string;
  selectionTaxExpectedOutKey: string;
  balanceDirtyKey: string;
  slippageBps: number;
  activeAmountRef: { current: string };
  balanceDirtyKeyRef: { current: string };
  setActiveSwapMode: Dispatch<StateUpdater<SwapMode>>;
  setActiveInternalMatch: Dispatch<StateUpdater<InternalPoolMatch | undefined>>;
  setInternalModeInitState: Dispatch<StateUpdater<InternalModeInitState | undefined>>;
  setInternalModeKind: Dispatch<StateUpdater<Exclude<SwapMode, 'native-wrap' | 'routefi'> | undefined>>;
  setSelectionPoolKinds: Dispatch<StateUpdater<Record<string, HandlerPoolKind>>>;
  setSelectionPoolKindReadyKey: Dispatch<StateUpdater<string>>;
  setSelectionTaxExpectedOutByToken: Dispatch<StateUpdater<Record<string, bigint>>>;
  setSelectionTaxExpectedOutReadyKey: Dispatch<StateUpdater<string>>;
  setError: Dispatch<StateUpdater<string>>;
  setPayBalance: Dispatch<StateUpdater<string | undefined>>;
  setReceiveBalance: Dispatch<StateUpdater<string | undefined>>;
  setQuoteRate: Dispatch<StateUpdater<QuoteRate | undefined>>;
  setSeedQuoteResult: Dispatch<StateUpdater<QuoteResult | undefined>>;
}

export function useSelectionOrchestratorEffect(input: SelectionOrchestratorEffectInput): void {
  useEffect(() => {
    if (!input.tokenSelectionReady || !input.tokenIn || !input.tokenOut) return undefined;
    const { tokenIn, tokenOut } = input;
    const quoteSide = 'EXACT_INPUT' as const;
    let cancelled = false;
    input.setSelectionPoolKinds({});
    input.setSelectionPoolKindReadyKey('');
    input.setSelectionTaxExpectedOutByToken({});
    input.setSelectionTaxExpectedOutReadyKey('');
    const cancelWarmup = scheduleSelectionOrchestratorIdle(async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const selection = await runSelectionOrchestrator({
          chainId: input.chainId,
          tokenIn,
          tokenOut,
          owner: input.owner,
        });
        if (cancelled) return;
        input.setActiveSwapMode(selection.mode);
        input.setActiveInternalMatch(selection.internalMatch);
        if (!selection.internalMatch) input.setInternalModeInitState(undefined);
        input.setInternalModeKind(isInternalSwapMode(selection.mode) ? selection.mode : undefined);
        input.setSelectionPoolKinds(selection.poolKinds);
        input.setSelectionPoolKindReadyKey(input.selectionPoolTypeKey);
        if (selection.warning) input.setError(selection.warning);
        const pay = selection.balances[tokenKey(tokenIn)]?.formatted;
        const receive = selection.balances[tokenKey(tokenOut)]?.formatted;
        if (pay !== undefined || receive !== undefined) {
          input.setPayBalance(pay);
          input.setReceiveBalance(receive);
          if (input.balanceDirtyKey) input.balanceDirtyKeyRef.current = input.balanceDirtyKey;
        }
        if (selection.mode === 'routefi') {
          const seedAmount = resolveSeedAmount(tokenIn);
          const request = buildPreviewRequest({
            chainId: input.chainId,
            tokenIn,
            tokenOut,
            payAmount: seedAmount,
            receiveAmount: '',
            quoteSide,
            slippageBps: input.slippageBps,
            feeMode: 'FROM_INPUT',
            feeConfigVersion: getChain(input.chainId).feeConfigVersion,
          });
          const quoteKey = buildQuoteCacheKey(request);
          const initPlan = buildRouteFiModeInitPlan({
            chainId: input.chainId,
            tokenIn,
            tokenOut,
            seedAmount,
            slippageBps: input.slippageBps,
            feeConfigVersion: getChain(input.chainId).feeConfigVersion,
            account: input.owner,
          });
          const init = await executeAggregateReadPlan({
            chainId: input.chainId,
            source: 'routefi:init',
            plan: initPlan,
          });
          if (cancelled) return;
          const nextExpectedOut: Record<string, bigint> = {};
          for (const [id, value] of Object.entries(init.values)) {
            if (!id.startsWith('handler.taxExpectedOut.')) continue;
            const entry = value as { token?: Token; expectedOut?: bigint };
            if (entry.token && entry.expectedOut && entry.expectedOut > 0n) {
              nextExpectedOut[entry.token.address.toLowerCase()] = entry.expectedOut;
            }
          }
          input.setSelectionTaxExpectedOutByToken(nextExpectedOut);
          input.setSelectionTaxExpectedOutReadyKey(input.selectionTaxExpectedOutKey);
          const rawSeed = init.values['routefi.seedQuote'] as RouteFiOnchainQuoteResult | undefined;
          if (!input.activeAmountRef.current && rawSeed?.ok) {
            const seedContext = buildRouteFiSeedContext({
              chainId: input.chainId,
              tokenIn,
              tokenOut,
              seedAmount,
              slippageBps: input.slippageBps,
              feeConfigVersion: getChain(input.chainId).feeConfigVersion,
              account: input.owner,
            });
            const seedResult = buildRouteFiQuoteResultFromRaw({
              context: seedContext,
              requestKey: quoteKey,
              quote: rawSeed,
            });
            const seedPreview = seedResult.preview;
            if (seedPreview) {
              const nextRate = buildQuoteRate(request, seedPreview, 'seed');
              if (nextRate) input.setQuoteRate(nextRate);
              setCachedPreview(quoteKey, seedPreview);
              input.setSeedQuoteResult(undefined);
            }
          }
        } else {
          input.setSelectionTaxExpectedOutByToken({});
          input.setSelectionTaxExpectedOutReadyKey('');
        }
      } catch (selectionError) {
        if (!cancelled && !isAbortError(selectionError)) {
          input.setActiveSwapMode('routefi');
          input.setActiveInternalMatch(undefined);
          input.setInternalModeInitState(undefined);
          input.setSelectionPoolKinds({});
          input.setSelectionPoolKindReadyKey(input.selectionPoolTypeKey);
        }
      }
    });

    return () => {
      cancelled = true;
      cancelWarmup();
    };
  }, [
    input.activeAmountRef,
    input.balanceDirtyKeyRef,
    input.chainId,
    input.tokenIn,
    input.tokenOut,
    input.owner,
    input.tokenSelectionReady,
    input.selectionPoolTypeKey,
    input.selectionTaxExpectedOutKey,
    input.balanceDirtyKey,
    input.slippageBps,
  ]);
}
