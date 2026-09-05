import { t } from '../../../../../../shared/i18n';
import { buildHandlerDetectPoolTypesReadItem } from '../../../../domains/handler/handler-pool-types';
import type { HandlerPoolKind } from '../../../../domains/handler/handler-types';
import type { executeAggregateReadPlan } from '../../../../domains/rpc/aggregate-read-plan';
import type { Token } from '../../../../domains/routefi/types';
import { isCommonToken } from '../../../../domains/tokens/common-tokens';
import { consumeCustomTokenImportPoolKind } from '../../../../domains/tokens/custom-token-import-pool-kind-cache';
import { tokenKey } from '../../../../domains/tokens/token-selector-model';
import { ZERO_ADDRESS } from '../../../../config/chains';
import {
  buildBscOpenFourPhaseReadItems,
  refineBscOpenFourPoolKinds,
} from '../../../../domains/unified/chains/bsc/helper-client';
import type {
  ChainPoolSelectionPlan,
  ChainPoolSelectionOutcome,
  EvmChainSelectionCapability,
} from '../chain-selection-capability';

const DETECT_ITEM_ID = 'handler.detectTokenPoolTypes';

function normalizeAddress(address: string): `0x${string}` {
  return address.toLowerCase() as `0x${string}`;
}

function uniqueTokens(tokens: readonly Token[]): Token[] {
  return Array.from(new Map(tokens.map((token) => [tokenKey(token), token])).values());
}

function buildPoolCandidates(input: {
  chainId: number;
  tokens: readonly Token[];
}): Pick<ChainPoolSelectionPlan, 'defaultPoolKinds' | 'detectTokens'> {
  const defaultPoolKinds: Record<string, HandlerPoolKind> = {};
  const detectTokens: `0x${string}`[] = [];
  const seen = new Set<string>();

  for (const token of uniqueTokens(input.tokens)) {
    const address = normalizeAddress(token.address);
    const knownPoolKind = consumeCustomTokenImportPoolKind(input.chainId, token.address);
    if (knownPoolKind && knownPoolKind !== 'unknown') {
      defaultPoolKinds[address] = knownPoolKind;
      continue;
    }
    if (address === ZERO_ADDRESS || isCommonToken(token)) {
      defaultPoolKinds[address] = 'routefi';
      continue;
    }
    if (seen.has(address)) continue;
    seen.add(address);
    detectTokens.push(address);
  }
  return { defaultPoolKinds, detectTokens };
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
  const item = buildHandlerDetectPoolTypesReadItem({
    chainId: input.chainId,
    tokens: input.tokens,
    allowFailure: true,
  });
  if (!item) return {};
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const result = await input.execute({
      chainId: input.chainId,
      source: 'selection-orchestrator:detect-retry',
      plan: { items: [item] },
    });
    const detect = result.items[item.id];
    if (detect?.success && result.values[item.id]) {
      return result.values[item.id] as Record<string, HandlerPoolKind>;
    }
  }
  return undefined;
}

function finalizePoolSelection(input: {
  poolKinds: Record<string, HandlerPoolKind>;
  phaseValues: Record<string, unknown>;
  warning?: string;
}): ChainPoolSelectionOutcome {
  const refined = refineBscOpenFourPoolKinds({
    poolKinds: input.poolKinds,
    phaseValues: input.phaseValues,
  });
  return {
    poolKinds: refined.poolKinds,
    warning: input.warning ?? (refined.phaseUnavailable
      ? t('Pool type detection failed. Using the standard quote mode.')
      : undefined),
  };
}

export const BSC_SELECTION_CAPABILITY = {
  buildPoolSelectionPlan: (input) => {
    const candidates = buildPoolCandidates(input);
    const detectItem = input.skipPoolDetection
      ? undefined
      : buildHandlerDetectPoolTypesReadItem({
          chainId: input.chainId,
          tokens: candidates.detectTokens,
          allowFailure: true,
        });
    const knownOpenFourTokens = Object.entries(candidates.defaultPoolKinds)
      .filter(([, kind]) => kind === 'openfour')
      .map(([address]) => address as `0x${string}`);
    const phaseItems = input.skipPoolDetection
      ? []
      : buildBscOpenFourPhaseReadItems([
          ...candidates.detectTokens,
          ...knownOpenFourTokens,
        ]);
    return {
      items: [
        ...(detectItem ? [detectItem] : []),
        ...phaseItems,
      ],
      ...candidates,
      detectItemId: detectItem?.id,
    };
  },
  resolvePoolSelection: async (input) => {
    let poolKinds: Record<string, HandlerPoolKind> = {
      ...input.plan.defaultPoolKinds,
      ...((input.result.values[DETECT_ITEM_ID] as Record<string, HandlerPoolKind> | undefined) ?? {}),
    };
    if (!input.plan.detectItemId) {
      return finalizePoolSelection({ poolKinds, phaseValues: input.result.values });
    }
    const detectResult = input.result.items[input.plan.detectItemId];
    if (detectResult?.success && input.result.values[input.plan.detectItemId]) {
      return finalizePoolSelection({ poolKinds, phaseValues: input.result.values });
    }

    const retryResult = await retryDetect({
      chainId: input.chainId,
      tokens: input.plan.detectTokens,
      execute: input.execute,
    });
    if (retryResult) {
      return finalizePoolSelection({
        poolKinds: { ...poolKinds, ...retryResult },
        phaseValues: input.result.values,
      });
    }
    poolKinds = fillRouteFiFallbacks(poolKinds, input.tokens);
    return finalizePoolSelection({
      poolKinds,
      phaseValues: input.result.values,
      warning: t('Pool type detection failed. Using the standard quote mode.'),
    });
  },
} satisfies EvmChainSelectionCapability;
