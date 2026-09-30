let selectionRuntimePromise: Promise<typeof import('./selection-orchestrator-runtime')> | undefined;

export function preloadSelectionOrchestratorRuntime(chainId?: number) {
  selectionRuntimePromise ??= import('./selection-orchestrator-runtime').catch((error) => {
    selectionRuntimePromise = undefined;throw error;
  });
  if (chainId !== undefined) void selectionRuntimePromise.then((runtime) => runtime.preloadSelectionChainRuntime(chainId)).catch(() => undefined);
  return selectionRuntimePromise;
}
