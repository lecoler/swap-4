import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { readSwapSharePair, solanaSwapNetwork, swapNetworkFromPath, syncSwapSharePairUrl } from '../../../app/swap-share-url';
import { useSwapShareNavigation } from '../../../app/use-swap-share-navigation';
import { createLazyModuleLoader } from '../../../shared/async/lazy-module';
import { useAsyncResource } from '../../../shared/hooks/use-async-resource';
import { getSolanaTokenIdentityKey } from '../domains/address';
import { SOL_NATIVE_TOKEN_ID } from '../domains/config';
import { readSolanaCustomTokens } from '../domains/custom-tokens';
import { getSolanaTokenList, isSolanaCommonToken } from '../domains/token-list';
import { resolveStoredSolanaTokenSelection, storeSolanaTokenSelection } from '../domains/token-selection';
import type { SolanaToken } from '../domains/types';

const tokenKey = (token: SolanaToken) => getSolanaTokenIdentityKey(token.mint);
const loadMintPrograms = () => import('../domains/mint-program-observer');
const needsMintProgram = (token: SolanaToken | undefined): token is SolanaToken => Boolean(
  token && !token.isNative && !isSolanaCommonToken(token.mint) && token.isToken2022 === undefined,
);
export const loadSolanaStaticDataRuntime = /* @__PURE__ */ createLazyModuleLoader(() => import('../domains/static-data'));
const writeSolanaCustomTokens = async (
  storage: Storage,
  account: string,
  tokens: SolanaToken[]) => (
  (await import('../domains/custom-token-writer')).writeSolanaCustomTokens(storage, account, tokens)
);

function tokenListSignature(tokens: SolanaToken[]): string {
  return tokens
    .map((token) => [
      tokenKey(token),
      token.symbol,
      token.name,
      token.decimals,
      token.logoUrl ?? '',
      token.importedAt ?? '',
      // join keeps unknown (empty), legacy (false), and Token-2022 (true) distinct.
      token.isToken2022,
    ].join(':'))
    .join('|');
}

function readInitialImportedTokens(walletAddress: string | undefined): SolanaToken[] {
  return walletAddress && typeof window !== 'undefined'
    ? readSolanaCustomTokens(window.localStorage, walletAddress)
    : [];
}

/** Owns the wallet's catalog, program metadata and persisted pair selection. */
export function useSolanaTokens(props: { walletAddress?: string; secondaryRuntimeReady: boolean; selectorOpen: boolean; }) {
  const tokenSelectionTouchedRef = useRef(false);
  const externalShareLinkRef = useRef(readSwapSharePair(window.location.pathname, window.location.search).kind !== 'absent');
  const owner = useRef(props.walletAddress);
  owner.current = props.walletAddress;
  const secondaryRuntimeReady = props.secondaryRuntimeReady;
  const selectorSide = props.selectorOpen;
  const [importedTokens, setImportedTokens] = useState<SolanaToken[]>(() => readInitialImportedTokens(props.walletAddress));
  const [listedTokens, setListedTokens] = useState<SolanaToken[]>([]);
  const [sharedTokens, setSharedTokens] = useState<SolanaToken[]>([]);
  const [resolvedTokens, setResolvedTokens] = useState<SolanaToken[]>([]);
  const [importedTokensWalletAddress, setImportedTokensWalletAddress] = useState<string | undefined>(() => props.walletAddress);
  const tokens = useMemo(() => {
    const availableMints = new Set([...importedTokens, ...listedTokens, ...sharedTokens].map(tokenKey));
    return getSolanaTokenList(importedTokens, resolvedTokens.filter((token) => availableMints.has(tokenKey(token))), [...listedTokens, ...sharedTokens]);
  }, [importedTokens, listedTokens, resolvedTokens, sharedTokens]);
  const restoredPair = useMemo(() => resolveStoredSolanaTokenSelection(tokens, undefined, props.walletAddress), [tokens, props.walletAddress]);
  const [payToken, setPayToken] = useState<SolanaToken | undefined>(() => restoredPair.payToken);
  const [receiveToken, setReceiveToken] = useState<SolanaToken | undefined>(() => restoredPair.receiveToken);
  const [tokenSelectionReady, setTokenSelectionReady] = useState(false);
  const {
    pendingHistoryPairRef,
    navigationRevision: shareNavigationRevision,
    hydrated: shareUrlHydrated,
    setHydrated: setShareUrlHydrated,
  } = useSwapShareNavigation((pair) => {
    externalShareLinkRef.current = pair.kind !== 'absent';
    setTokenSelectionReady(false);
  });
  const [shareLinkError, setShareLinkError] = useState(false);
  const mintPrograms = useAsyncResource({
    key: loadMintPrograms,
    enabled: needsMintProgram(payToken) || needsMintProgram(receiveToken),
    load: loadMintPrograms,
    retryDelayMs: 1_000,
    retryOnOnline: true,
  });
  useEffect(() => {
    if (!secondaryRuntimeReady && !selectorSide) return undefined;
    let active = true;
    void loadSolanaStaticDataRuntime()
      .then((runtime) => runtime.loadCachedSolanaStaticTokens())
      .then((nextTokens) => {
        if (active) setListedTokens((current) => (
          tokenListSignature(current) === tokenListSignature(nextTokens) ? current : nextTokens
        ));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [secondaryRuntimeReady, Boolean(selectorSide)]);

  useEffect(() => {
    if (!selectorSide) return;
    const controller = new AbortController();
    let active = true;
    void loadSolanaStaticDataRuntime()
      .then((runtime) => runtime.refreshSolanaStaticTokens({ signal: controller.signal }))
      .then((nextTokens) => {
        if (active) setListedTokens((current) => (
          tokenListSignature(current) === tokenListSignature(nextTokens) ? current : nextTokens
        ));
      })
      .catch(() => undefined);
    return () => {
      active = false;
      controller.abort();
    };
  }, [Boolean(selectorSide)]);

  useEffect(() => {
    tokenSelectionTouchedRef.current = false;
    setTokenSelectionReady(false);
    const nextImportedTokens = readInitialImportedTokens(props.walletAddress);
    setImportedTokens((current) => (
      tokenListSignature(current) === tokenListSignature(nextImportedTokens) ? current : nextImportedTokens
    ));
    setImportedTokensWalletAddress(props.walletAddress);
  }, [props.walletAddress]);

  useEffect(() => {
    let active = true;
    const linkedNetwork = swapNetworkFromPath(window.location.pathname);
    const pair = externalShareLinkRef.current && linkedNetwork?.networkKind === 'solana'
      ? readSwapSharePair(window.location.pathname, window.location.search)
      : { kind: 'absent' } as const;
    tokenSelectionTouchedRef.current = false;
    setShareLinkError(pair.kind === 'invalid');
    if (pair.kind !== 'pair') {
      setSharedTokens([]);
      setShareUrlHydrated(true);
      return () => { active = false; };
    }
    setTokenSelectionReady(false);
    setShareUrlHydrated(false);
    setPayToken(undefined);
    setReceiveToken(undefined);
    void loadSolanaStaticDataRuntime()
      .then((runtime) => runtime.loadCachedSolanaStaticTokens())
      .catch(() => [] as SolanaToken[])
      .then(async (cachedTokens) => {
        const known = getSolanaTokenList(readInitialImportedTokens(props.walletAddress), [], cachedTokens);
        const { resolveSolanaSwapSharePair } = await import('./solana-share-selection');
        return resolveSolanaSwapSharePair(pair, known);
      })
      .then((resolved) => {
        if (!active || tokenSelectionTouchedRef.current) return;
        tokenSelectionTouchedRef.current = true;
        setSharedTokens(resolved.additions);
        setPayToken(resolved.payToken);
        setReceiveToken(resolved.receiveToken);
        setTokenSelectionReady(true);
        setShareUrlHydrated(true);
      })
      .catch(() => {
        if (!active || tokenSelectionTouchedRef.current) return;
        pendingHistoryPairRef.current = { kind: 'invalid' };
        setShareLinkError(true);
        setSharedTokens([]);
        setShareUrlHydrated(true);
      });
    return () => { active = false; };
  }, [props.walletAddress, shareNavigationRevision]);

  useEffect(() => {
    if (importedTokensWalletAddress !== props.walletAddress) return;
    if (!shareUrlHydrated) return;
    if (!tokenSelectionTouchedRef.current) {
      setPayToken(restoredPair.payToken);
      setReceiveToken(restoredPair.receiveToken);
    } else {
      setPayToken((current) => current ? tokens.find((token) => tokenKey(token) === tokenKey(current)) ?? current : restoredPair.payToken);
      setReceiveToken((current) => current ? tokens.find((token) => tokenKey(token) === tokenKey(current)) ?? current : restoredPair.receiveToken);
    }
    setTokenSelectionReady(true);
  }, [importedTokensWalletAddress, props.walletAddress, restoredPair.payToken, restoredPair.receiveToken, shareUrlHydrated, tokens]);

  useEffect(() => {
    if (!tokenSelectionReady || importedTokensWalletAddress !== props.walletAddress || !payToken || !receiveToken) return;
    storeSolanaTokenSelection(payToken, receiveToken, undefined, props.walletAddress);
  }, [importedTokensWalletAddress, payToken, props.walletAddress, receiveToken, tokenSelectionReady]);

  useEffect(() => {
    syncSwapSharePairUrl({
      network: solanaSwapNetwork(),
      input: payToken?.mint,
      output: receiveToken?.mint,
      nativeId: SOL_NATIVE_TOKEN_ID,
      ready: tokenSelectionReady && shareUrlHydrated,
      pendingHistoryPairRef,
      fallbackInput: restoredPair.payToken?.mint,
      fallbackOutput: restoredPair.receiveToken?.mint,
    });
  }, [payToken, receiveToken, restoredPair.payToken, restoredPair.receiveToken, shareUrlHydrated, tokenSelectionReady]);

  useEffect(() => {
    const unresolvedTokens = [payToken, receiveToken].filter(needsMintProgram);
    if (!mintPrograms.value || unresolvedTokens.length === 0) return;
    return mintPrograms.value.observeMintPrograms(unresolvedTokens, (token) => {
      // Selection, selector and balances consume one catalog's program metadata.
      setResolvedTokens((current) => [...current.filter((item) => item.mint !== token.mint), token]);
    });
  }, [payToken, receiveToken, mintPrograms.value]);

  const importToken = async (token: SolanaToken) => {
    if (!props.walletAddress) return { ok: false as const, reason: 'unavailable' as const };
    const result = await writeSolanaCustomTokens(localStorage, props.walletAddress, [
      token,
      ...importedTokens.filter((item) => tokenKey(item) !== tokenKey(token)),
    ]);
    if (result.ok && owner.current === props.walletAddress) setImportedTokens(result.tokens);
    return result;
  };

  const removeImportedToken = async (token: SolanaToken) => {
    if (!props.walletAddress) return;
    const result = await writeSolanaCustomTokens(localStorage, props.walletAddress, importedTokens.filter((item) => tokenKey(item) !== tokenKey(token)));
    if (result.ok && owner.current === props.walletAddress) setImportedTokens(result.tokens);
  };

  const clearImportedTokens = async () => {
    if (!props.walletAddress) return;
    const result = await writeSolanaCustomTokens(localStorage, props.walletAddress, []);
    if (result.ok && owner.current === props.walletAddress) setImportedTokens(result.tokens);
  };

  function choosePair(nextPayToken: SolanaToken | undefined, nextReceiveToken: SolanaToken | undefined) {
    tokenSelectionTouchedRef.current = true;
    externalShareLinkRef.current = false;
    pendingHistoryPairRef.current = null;
    setPayToken(nextPayToken);
    setReceiveToken(nextReceiveToken);
    setTokenSelectionReady(true);
    setShareUrlHydrated(true);
    setShareLinkError(false);
    if (tokenSelectionReady && importedTokensWalletAddress === props.walletAddress && nextPayToken && nextReceiveToken) {
      storeSolanaTokenSelection(nextPayToken, nextReceiveToken, undefined, props.walletAddress);
    }
  }
  return {
    tokens,
    importedTokens,
    listedTokens,
    payToken,
    receiveToken,
    ready: tokenSelectionReady && importedTokensWalletAddress === props.walletAddress,
    shareLinkError,
    choosePair,
    importToken,
    removeImportedToken,
    clearImportedTokens,
  };
}
