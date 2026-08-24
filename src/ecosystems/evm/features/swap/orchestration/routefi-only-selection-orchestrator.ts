import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import { executeAggregateReadPlan } from '../../../domains/rpc/aggregate-read-plan';
import type { Token } from '../../../domains/routefi/types';
import { tokenKey } from '../../../domains/tokens/token-selector-model';
import { collectTokenBalanceReadValues } from '../../../domains/wallet/balance-read-items';
import {
  getTokenBalanceSnapshot,
  setCachedTokenBalance,
} from '../../../domains/wallet/token-balances';
import { collectTokenMetadataReadValues } from '../../../domains/wallet/token-metadata-reader';
import {
  resolveLocalSelectionContext,
  resolveSelectionMode,
} from './local-selection';
import { buildSelectionReadPlan } from './selection-read-items';
import type { SelectionOrchestratorResult } from './selection-orchestrator-types';

export interface RouteFiOnlySelectionOrchestratorInput {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  owner?: `0x${string}`;
}

/**
 * Base / Ethereum / Arbitrum 不做内盘池识别，仅聚合读取当前交易对的余额与
 * 缺失 metadata。独立入口避免这些链先加载 BSC pool capability 和通用池
 * 分流逻辑，同时仍保留原生币包装模式。
 */
export async function runRouteFiOnlySelectionOrchestrator(
  input: RouteFiOnlySelectionOrchestratorInput,
): Promise<SelectionOrchestratorResult> {
  const tokens = [input.tokenIn, input.tokenOut];
  const local = resolveLocalSelectionContext(input);
  const balanceSnapshot = input.owner
    ? getTokenBalanceSnapshot(input.owner, tokens)
    : { balances: {}, states: {} };
  const freshBalances = Object.fromEntries(
    Object.entries(balanceSnapshot.balances).filter(
      ([key]) => balanceSnapshot.states[key] === 'fresh',
    ),
  );
  const poolKinds: Record<string, HandlerPoolKind> = Object.fromEntries(
    tokens.map((token) => [
      token.address.toLowerCase(),
      'routefi',
    ]),
  );
  const { plan } = buildSelectionReadPlan({
    chainId: input.chainId,
    owner: input.owner,
    tokens,
    skipBalanceKeys: new Set(Object.keys(freshBalances)),
  });
  const selectionResult = await executeAggregateReadPlan({
    chainId: input.chainId,
    source: 'selection-orchestrator:routefi-only',
    plan,
  });
  const readBalances = collectTokenBalanceReadValues(selectionResult.values);
  if (input.owner) {
    for (const token of tokens) {
      const balance = readBalances[tokenKey(token)];
      if (balance) setCachedTokenBalance(input.owner, token, balance);
    }
  }
  return {
    mode: resolveSelectionMode({
      chainId: input.chainId,
      local,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      poolKinds,
    }),
    poolKinds,
    balances: { ...freshBalances, ...readBalances },
    metadata: collectTokenMetadataReadValues(selectionResult.values, input.chainId),
  };
}
