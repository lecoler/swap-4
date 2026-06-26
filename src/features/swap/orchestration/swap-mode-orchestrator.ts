import { t } from '../../../shared/i18n';
import { buildHandlerDetectPoolTypesReadItem } from '../../../domains/handler/handler-pool-types';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import { logDevEvent } from '../../../shared/debug/dev-event-log';
import type { InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import { executeAggregateReadPlan, type AggregateReadResult } from '../../../domains/rpc/aggregate-read-plan';
import type { Token } from '../../../domains/routefi/types';
import { getNativeWrapPair } from '../../../domains/tokens/wrapped-native';
import { collectTokenBalanceReadValues } from '../../../domains/wallet/balance-read-items';
import type { TokenBalanceInfo } from '../../../domains/wallet/balances';
import { collectTokenMetadataReadValues, type TokenMetadataInfo } from '../../../domains/wallet/token-metadata-reader';
import { buildSelectionReadPlan } from './selection-read-items';

export type SwapMode = 'fourmeme' | 'flap' | 'openfour' | 'native-wrap' | 'routefi';

export interface SelectionOrchestratorResult {
  mode: SwapMode;
  internalMatch?: InternalPoolMatch;
  poolKinds: Record<string, HandlerPoolKind>;
  balances: Record<string, TokenBalanceInfo>;
  metadata: Record<string, TokenMetadataInfo>;
  warning?: string;
}

export interface SelectionOrchestratorInput {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  owner?: `0x${string}`;
  execute?: typeof executeAggregateReadPlan;
}

function isInternalKind(kind: HandlerPoolKind | SwapMode | undefined): kind is Exclude<SwapMode, 'native-wrap' | 'routefi'> {
  return kind === 'fourmeme' || kind === 'flap' || kind === 'openfour';
}

function resolveMode(input: {
  tokenIn: Token;
  tokenOut: Token;
  poolKinds: Record<string, HandlerPoolKind>;
}): SwapMode {
  const inputKind = input.poolKinds[input.tokenIn.address.toLowerCase()];
  if (isInternalKind(inputKind)) return inputKind;
  const outputKind = input.poolKinds[input.tokenOut.address.toLowerCase()];
  if (isInternalKind(outputKind)) return outputKind;
  return 'routefi';
}

function resolveInternalMatchFromPoolKinds(input: {
  mode: SwapMode;
  tokenIn: Token;
  tokenOut: Token;
  poolKinds: Record<string, HandlerPoolKind>;
}): InternalPoolMatch | undefined {
  if (!isInternalKind(input.mode)) return undefined;
  const inputKind = input.poolKinds[input.tokenIn.address.toLowerCase()];
  if (inputKind === input.mode) {
    return {
      kind: input.mode,
      mainTokenAddress: input.tokenIn.address.toLowerCase() as `0x${string}`,
      raisedTokenAddress: input.tokenOut.address.toLowerCase() as `0x${string}`,
      isSell: true,
    };
  }
  const outputKind = input.poolKinds[input.tokenOut.address.toLowerCase()];
  if (outputKind === input.mode) {
    return {
      kind: input.mode,
      mainTokenAddress: input.tokenOut.address.toLowerCase() as `0x${string}`,
      raisedTokenAddress: input.tokenIn.address.toLowerCase() as `0x${string}`,
      isSell: false,
    };
  }
  return undefined;
}

function fillRouteFiFallbacks(
  poolKinds: Record<string, HandlerPoolKind>,
  tokens: readonly Token[],
): Record<string, HandlerPoolKind> {
  const output = { ...poolKinds };
  for (const token of tokens) {
    output[token.address.toLowerCase()] = output[token.address.toLowerCase()] ?? 'routefi';
  }
  return output;
}

async function retryDetect(input: {
  chainId: number;
  tokens: readonly `0x${string}`[];
  execute: typeof executeAggregateReadPlan;
}): Promise<Record<string, HandlerPoolKind> | undefined> {
  const item = buildHandlerDetectPoolTypesReadItem({ chainId: input.chainId, tokens: input.tokens, allowFailure: true });
  if (!item) return {};
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const result = await input.execute({
      chainId: input.chainId,
      source: 'selection-orchestrator:detect-retry',
      plan: { items: [item] },
    });
    const detect = result.items[item.id];
    if (detect?.success && result.values[item.id]) return result.values[item.id] as Record<string, HandlerPoolKind>;
  }
  return undefined;
}

export async function runSelectionOrchestrator(input: SelectionOrchestratorInput): Promise<SelectionOrchestratorResult> {
  const execute = input.execute ?? executeAggregateReadPlan;
  const tokens = [input.tokenIn, input.tokenOut];
  const nativeWrapPair = getNativeWrapPair(input.chainId, input.tokenIn, input.tokenOut);
  const buildResult = buildSelectionReadPlan({
    chainId: input.chainId,
    owner: input.owner,
    tokens,
    skipHandlerDetect: Boolean(nativeWrapPair),
  });

  if (__DEV_EVENT_LOG__) {
    logDevEvent('swap-mode', 'selection:start', () => ({
      chainId: input.chainId,
      tokenIn: input.tokenIn.address,
      tokenOut: input.tokenOut.address,
      owner: input.owner,
      nativeWrap: Boolean(nativeWrapPair),
      itemCount: buildResult.plan.items.length,
      detectTokens: buildResult.detectTokens,
    }));
  }

  const selectionResult = await execute({
    chainId: input.chainId,
    source: 'selection-orchestrator',
    plan: buildResult.plan,
  });
  let poolKinds: Record<string, HandlerPoolKind> = {
    ...buildResult.defaultPoolKinds,
    ...((selectionResult.values['handler.detectTokenPoolTypes'] as Record<string, HandlerPoolKind> | undefined) ?? {}),
  };
  let warning: string | undefined;
  const detectWasRequested = buildResult.plan.items.some((item) => item.id === 'handler.detectTokenPoolTypes');
  const detectResult = selectionResult.items['handler.detectTokenPoolTypes'];
  if (detectWasRequested && (!detectResult?.success || !selectionResult.values['handler.detectTokenPoolTypes'])) {
    const retryResult = await retryDetect({
      chainId: input.chainId,
      tokens: buildResult.detectTokens,
      execute,
    });
    if (retryResult) {
      poolKinds = { ...poolKinds, ...retryResult };
    } else {
      warning = t('swap.poolTypeDetectFailed', undefined, 'zh-CN') === 'swap.poolTypeDetectFailed'
        ? '池子类型检测失败，已回退到 RouteFi 模式。'
        : t('swap.poolTypeDetectFailed');
      poolKinds = fillRouteFiFallbacks(poolKinds, tokens);
    }
  }

  const mode = nativeWrapPair ? 'native-wrap' : resolveMode({ tokenIn: input.tokenIn, tokenOut: input.tokenOut, poolKinds });
  const result: SelectionOrchestratorResult = {
    mode,
    internalMatch: resolveInternalMatchFromPoolKinds({
      mode,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      poolKinds,
    }),
    poolKinds,
    balances: collectTokenBalanceReadValues(selectionResult.values),
    metadata: collectTokenMetadataReadValues(selectionResult.values, input.chainId),
    warning,
  };

  if (__DEV_EVENT_LOG__) {
    logDevEvent('swap-mode', warning ? 'selection:error' : 'selection:end', () => ({
      chainId: input.chainId,
      mode,
      poolKinds,
      balanceCount: Object.keys(result.balances).length,
      metadataCount: Object.keys(result.metadata).length,
      warning,
    }));
  }
  return result;
}
