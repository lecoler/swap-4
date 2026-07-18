import { t } from '../../../../../shared/i18n';
import { buildHandlerDetectPoolTypesReadItem } from '../../../domains/handler/handler-pool-types';
import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import { logDevEvent } from '../../../../../shared/debug/dev-event-log';
import type { InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import { executeAggregateReadPlan } from '../../../domains/rpc/aggregate-read-plan';
import type { Token } from '../../../domains/routefi/types';
import { tokenKey } from '../../../domains/tokens/token-selector-model';
import { getNativeWrapPair } from '../../../domains/tokens/wrapped-native';
import { collectTokenBalanceReadValues } from '../../../domains/wallet/balance-read-items';
import type { TokenBalanceInfo } from '../../../domains/wallet/balances';
import {
  getTokenBalanceSnapshot,
  setCachedTokenBalance,
} from '../../../domains/wallet/token-balances';
import { collectTokenMetadataReadValues, type TokenMetadataInfo } from '../../../domains/wallet/token-metadata-reader';
import { consumeCustomTokenImportPoolKind } from '../../../domains/tokens/custom-token-import-probe';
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
  const knownPoolKinds = Object.fromEntries(
    tokens.flatMap((token) => {
      const kind = consumeCustomTokenImportPoolKind(input.chainId, token.address);
      return kind ? [[token.address.toLowerCase(), kind]] : [];
    }),
  );
  const balanceSnapshot = input.owner
    ? getTokenBalanceSnapshot(input.owner, tokens)
    : { balances: {}, states: {} };
  const freshBalances = Object.fromEntries(
    Object.entries(balanceSnapshot.balances).filter(([key]) => balanceSnapshot.states[key] === 'fresh'),
  );
  const buildResult = buildSelectionReadPlan({
    chainId: input.chainId,
    owner: input.owner,
    tokens,
    skipHandlerDetect: Boolean(nativeWrapPair),
    knownPoolKinds,
    skipBalanceKeys: new Set(Object.keys(freshBalances)),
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
      warning = t('Pool type detection failed. Falling back to RouteFi mode.');
      poolKinds = fillRouteFiFallbacks(poolKinds, tokens);
    }
  }

  const mode = nativeWrapPair ? 'native-wrap' : resolveMode({ tokenIn: input.tokenIn, tokenOut: input.tokenOut, poolKinds });
  const readBalances = collectTokenBalanceReadValues(selectionResult.values);
  if (input.owner) {
    for (const token of tokens) {
      const balance = readBalances[tokenKey(token)];
      if (balance) setCachedTokenBalance(input.owner, token, balance);
    }
  }
  const result: SelectionOrchestratorResult = {
    mode,
    internalMatch: resolveInternalMatchFromPoolKinds({
      mode,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      poolKinds,
    }),
    poolKinds,
    balances: { ...freshBalances, ...readBalances },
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
