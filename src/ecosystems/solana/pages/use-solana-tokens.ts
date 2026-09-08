import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { createLazyModuleLoader } from '../../../shared/async/lazy-module';
import { useAsyncResource } from '../../../shared/hooks/use-async-resource';
import { getSolanaTokenIdentityKey } from '../domains/address';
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
  const owner = useRef(props.walletAddress);
  owner.current = props.walletAddress;
  const secondaryRuntimeReady = props.secondaryRuntimeReady;
  const selectorSide = props.selectorOpen;
  const [importedTokens, setImportedTokens] = useState<SolanaToken[]>(() => readInitialImportedTokens(props.walletAddress));
  const [listedTokens, setListedTokens] = useState<SolanaToken[]>([]);
  const [resolvedTokens, setResolvedTokens] = useState<SolanaToken[]>([]);
  const [importedTokensWalletAddress, setImportedTokensWalletAddress] = useState<string | undefined>(() => props.walletAddress);
  const tokens = useMemo(() => {
    const availableMints = new Set([...importedTokens, ...listedTokens].map(tokenKey));
    return getSolanaTokenList(importedTokens, resolvedTokens.filter((token) => availableMints.has(tokenKey(token))), listedTokens);
  }, [importedTokens, listedTokens, resolvedTokens]);
  const restoredPair = useMemo(() => resolveStoredSolanaTokenSelection(tokens, undefined, props.walletAddress), [tokens, props.walletAddress]);
  const [payToken, setPayToken] = useState<SolanaToken | undefined>(() => restoredPair.payToken);
  const [receiveToken, setReceiveToken] = useState<SolanaToken | undefined>(() => restoredPair.receiveToken);
  const [tokenSelectionReady, setTokenSelectionReady] = useState(false);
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
    if (importedTokensWalletAddress !== props.walletAddress) return;
    if (!tokenSelectionTouchedRef.current) {
      setPayToken(restoredPair.payToken);
      setReceiveToken(restoredPair.receiveToken);
    } else {
      setPayToken((current) => current ? tokens.find((token) => tokenKey(token) === tokenKey(current)) ?? current : restoredPair.payToken);
      setReceiveToken((current) => current ? tokens.find((token) => tokenKey(token) === tokenKey(current)) ?? current : restoredPair.receiveToken);
    }
    setTokenSelectionReady(true);
  }, [importedTokensWalletAddress, props.walletAddress, restoredPair.payToken, restoredPair.receiveToken, tokens]);

  useEffect(() => {
    if (!tokenSelectionReady || importedTokensWalletAddress !== props.walletAddress || !payToken || !receiveToken) return;
    storeSolanaTokenSelection(payToken, receiveToken, undefined, props.walletAddress);
  }, [importedTokensWalletAddress, payToken, props.walletAddress, receiveToken, tokenSelectionReady]);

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
    setPayToken(nextPayToken);
    setReceiveToken(nextReceiveToken);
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
    choosePair,
    importToken,
    removeImportedToken,
    clearImportedTokens,
  };
}
