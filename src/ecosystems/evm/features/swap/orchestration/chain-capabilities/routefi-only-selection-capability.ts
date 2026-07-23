import type { HandlerPoolKind } from '../../../../domains/handler/handler-types';
import type { EvmChainSelectionCapability } from '../chain-selection-capability';

export const ROUTEFI_ONLY_SELECTION_CAPABILITY = {
  buildPoolSelectionPlan: ({ tokens }) => ({
    items: [],
    defaultPoolKinds: Object.fromEntries(
      tokens.map((token) => [token.address.toLowerCase(), 'routefi' satisfies HandlerPoolKind]),
    ),
    detectTokens: [],
  }),
  resolvePoolSelection: async ({ plan }) => ({
    poolKinds: plan.defaultPoolKinds,
  }),
} satisfies EvmChainSelectionCapability;
